import { app, ipcMain } from 'electron';
import type { ApiClient } from './net/client';
import { readConfig, writeConfig } from './net/config';
import { generateReport } from './report/generate';
import type { PeriodKind } from './report/prompt';
import type {
  Project,
  Status,
  StatusInput,
  TaskCreate,
  TaskPatch,
} from '../shared/api-types';

/** 服务端按 user 存的设置键；其余（llm_*）走本地 config */
const SERVER_SETTING_KEYS = new Set(['reminder_lead_minutes']);

export interface CurrentProject {
  id: number;
  name: string;
  role: string; // owner | admin | member
}

export interface ProjectContext {
  get(): CurrentProject | null;
  /** 选项目：查列表验证成员资格（不在则抛错）；null = 回到选择空态 */
  select(id: number | null): Promise<CurrentProject | null>;
}

/** 薄胶水：handler 调 ApiClient；当前项目上下文由主进程持有（config.lastProjectId 持久化） */
export function registerIpc(client: ApiClient): ProjectContext {
  let current: CurrentProject | null = null;

  const pid = (): number => {
    if (!current) throw new Error('尚未选择项目');
    return current.id;
  };

  // ---- 项目 ----
  ipcMain.handle('projects:List', () => client.listProjects());
  ipcMain.handle('projects:Create', (_e, name: string) =>
    client.createProject(name),
  );
  ipcMain.handle('projects:Rename', async (_e, name: string) => {
    const id = pid();
    await client.renameProject(id, name);
    // 同步内存里的当前项目名：projects:Info 读的是这份缓存
    if (current?.id === id) current = { ...current, name };
    return true;
  });
  ipcMain.handle('projects:Delete', async (_e) => {
    const id = pid();
    await client.deleteProject(id);
    if (current?.id === id) current = null;
    writeConfig({ lastProjectId: undefined });
    return true;
  });
  ipcMain.handle('projects:Select', (_e, id: number | null) => select(id));
  ipcMain.handle('projects:Info', () => current);

  // ---- 成员 / 邀请 ----
  ipcMain.handle('members:List', () => client.listMembers(pid()));
  ipcMain.handle('members:SetRole', (_e, uid: number, role: string) =>
    client.setMemberRole(pid(), uid, role),
  );
  ipcMain.handle('members:Remove', (_e, uid: number) =>
    client.removeMember(pid(), uid),
  );
  ipcMain.handle('invites:Create', () => client.createInvite(pid()));
  ipcMain.handle('join:Project', (_e, token: string) =>
    client.joinProject(token),
  );

  // ---- 任务 ----
  ipcMain.handle('tasks:List', (_e, scope: 'mine' | 'all') =>
    client.listTasks(pid(), scope),
  );
  ipcMain.handle('tasks:Create', (_e, input: TaskCreate) =>
    client.createTask(pid(), input),
  );
  ipcMain.handle('tasks:Update', (_e, id: number, patch: TaskPatch) =>
    client.patchTask(id, patch),
  );
  ipcMain.handle('tasks:Delete', async (_e, id: number) => {
    await client.deleteTask(id);
    return true;
  });
  ipcMain.handle(
    'tasks:Move',
    (_e, id: number, targetStatusId: number, columnIds?: number[]) =>
      client.moveTask(id, targetStatusId, columnIds),
  );
  // 同列纯重排：服务端语义 = move 到原状态带整列新顺序（取任一列内任务触发）
  ipcMain.handle(
    'tasks:Reorder',
    (_e, statusId: number, orderedIds: number[]) => {
      if (orderedIds.length === 0) return Promise.resolve(true);
      return client
        .moveTask(orderedIds[0], statusId, orderedIds)
        .then(() => true);
    },
  );
  ipcMain.handle('tasks:SetProgress', (_e, id: number, progress: number) =>
    client.setProgress(id, progress),
  );
  ipcMain.handle('tasks:Archive', async (_e, ids: number[]) => {
    await client.archiveBatch(pid(), ids);
    return true;
  });
  ipcMain.handle('tasks:ListArchived', (_e, scope?: 'mine' | 'all') =>
    client.listTasks(
      pid(),
      scope ?? (rank(current?.role) >= 2 ? 'all' : 'mine'),
      true,
    ),
  );
  ipcMain.handle('tasks:Unarchive', (_e, id: number, targetStatusId: number) =>
    client.unarchiveTask(id, targetStatusId),
  );

  // ---- 状态 ----
  ipcMain.handle(
    'statuses:List',
    (): Promise<Status[]> => client.listStatuses(pid()),
  );
  ipcMain.handle('statuses:Save', (_e, input: StatusInput[]) =>
    client.saveStatuses(pid(), input),
  );

  // ---- 汇报（数据从服务端拉，LLM 配置本地）----
  ipcMain.handle(
    'report:Generate',
    (_e, kind: PeriodKind, custom: { from: string; to: string } | null) => {
      const llm = {
        baseUrl: getLocalSetting('llm_base_url', 'https://api.deepseek.com'),
        apiKey: getLocalSetting('llm_api_key', ''),
        model: getLocalSetting('llm_model', 'deepseek-chat'),
        template: getLocalSetting('llm_report_template', ''),
      };
      return generateReport(
        client,
        pid(),
        rank(current?.role) >= 2 ? 'all' : 'mine',
        llm,
        kind,
        custom ?? undefined,
      );
    },
  );

  // ---- 设置：服务端键走 API，其余走本地 config ----
  ipcMain.handle('settings:Get', async (_e, key: string, fallback: string) => {
    if (SERVER_SETTING_KEYS.has(key)) {
      const m = await client.getSettings();
      return m[key] ?? fallback;
    }
    return getLocalSetting(key, fallback);
  });
  ipcMain.handle('settings:Set', async (_e, key: string, value: string) => {
    if (SERVER_SETTING_KEYS.has(key)) {
      await client.putSettings({ [key]: value });
    } else {
      writeConfig({ llm: { ...readConfig().llm, [key]: value } });
    }
    return true;
  });
  ipcMain.handle(
    'settings:GetAutostart',
    () => app.getLoginItemSettings().openAtLogin,
  );
  ipcMain.handle('settings:SetAutostart', (_e, enabled: boolean) => {
    app.setLoginItemSettings({ openAtLogin: enabled });
    return true;
  });

  // ---- 提醒确认（v1 markNotified 的服务端版）----
  ipcMain.handle(
    'reminder:MarkNotified',
    (_e, id: number, kind: 'upcoming' | 'due') =>
      client.ackReminder(id, kind).then(() => true),
  );

  async function select(id: number | null): Promise<CurrentProject | null> {
    current = null;
    writeConfig({ lastProjectId: id ?? undefined });
    if (id == null) return null;
    const list: Project[] = await client.listProjects();
    const p = list.find((x) => x.id === id);
    if (!p) throw new Error('项目不存在或你已不在该项目中');
    current = { id: p.id, name: p.name, role: p.role };
    return current;
  }

  return { get: () => current, select };
}

function rank(role: string | undefined): number {
  if (role === 'owner') return 3;
  if (role === 'admin') return 2;
  return 1;
}

function getLocalSetting(key: string, fallback: string): string {
  return readConfig().llm?.[key] ?? fallback;
}
