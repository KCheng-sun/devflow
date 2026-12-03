import './renderer/style.css';
import { api } from './renderer/api';
import { renderBoard } from './renderer/board';
import { openArchiveDialog } from './renderer/archive-dialog';
import { openReportDialog } from './renderer/report-dialog';
import { autoHideScrollbar } from './renderer/scrollbar';
import { openTaskDialog } from './renderer/dialog';
import { openSettingsDialog } from './renderer/settings-dialog';
import {
  handleCreate,
  handleDelete,
  handleJoin,
  handleRename,
  renderProjectMenu,
  setReloadAll,
} from './renderer/project-bar';
import { openMembersDialog } from './renderer/members-dialog';
import type { Project, Status, Task } from './shared/api-types';
import type { CurrentProject } from './renderer/api';

interface BoardState {
  tasks: Task[];
  statuses: Status[];
  leadMinutes: number;
  totals: Map<number, number>;
}

let project: CurrentProject | null = null;
let projects: Project[] = [];
let scope: 'mine' | 'all' = 'all';
let boardState: BoardState = {
  tasks: [],
  statuses: [],
  leadMinutes: 1440,
  totals: new Map(),
};
let offline = false;

const boardEl = document.getElementById('board')!;
const bannerEl = document.getElementById('offline-banner')!;
const projectMenu = document.getElementById('project-menu')!;
const projectEls = {
  triggerName: document.getElementById('project-trigger-name')!,
  list: document.getElementById('project-list')!,
  renameBtn: document.getElementById('pm-rename')!,
  deleteBtn: document.getElementById('pm-delete')!,
};
const scopeToggle = document.getElementById('scope-toggle') as HTMLLabelElement;
const scopeMine = document.getElementById('scope-mine') as HTMLInputElement;
autoHideScrollbar(boardEl); // 列挤不下时的横向滚动条同样只滚动时可见

function setOffline(next: boolean): void {
  if (offline === next) return;
  offline = next;
  bannerEl.hidden = !next;
  document.body.classList.toggle('offline', next);
}

/** 头部按当前项目角色刷新（scope 开关与成员入口 admin+） */
function syncHeader(): void {
  scopeToggle.hidden = !(
    project &&
    (project.role === 'owner' || project.role === 'admin')
  );
  scopeMine.checked = scope === 'mine';
  (document.getElementById('menu-members') as HTMLElement).hidden = !project;
  renderProjectMenu(projectEls, projects, project, (p) => {
    void selectProject(p.id);
  });
}

async function selectProject(id: number | null): Promise<void> {
  try {
    project = await api.projectsSelect(id);
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
    project = await api.projectsSelect(null);
  }
  await reloadAll();
}

/** 项目列表 + 当前项目 + 看板一次刷齐 */
async function reloadAll(): Promise<void> {
  const [list, info] = await Promise.all([
    api.projectsList(),
    api.projectsInfo(),
  ]);
  projects = list;
  project = info;
  await refresh();
  syncHeader();
}

/** 看板数据（含服务端设置） */
async function refresh(): Promise<void> {
  if (!project) {
    setOffline(false); // 空态也代表连接正常，别让旧横幅卡住
    renderEmptyState();
    return;
  }
  try {
    const [statuses, tasks, lead] = await Promise.all([
      api.statusesList(),
      api.tasksList(scope),
      api.settingsGet('reminder_lead_minutes', '1440'),
    ]);
    setOffline(false);
    const totals = new Map<number, number>();
    for (const t of tasks)
      totals.set(t.status_id, (totals.get(t.status_id) ?? 0) + 1);
    boardState = { tasks, statuses, leadMinutes: Number(lead) || 1440, totals };
    rerender();
  } catch (e) {
    // 项目被删/被移出：回到选择态（下次 projectsList 会发现），不算断网
    if (e instanceof Error && e.message.includes('项目不存在')) {
      await selectProject(null);
      return;
    }
    setOffline(true);
  }
}

function renderEmptyState(): void {
  boardState = {
    tasks: [],
    statuses: [],
    leadMinutes: 1440,
    totals: new Map(),
  };
  boardEl.replaceChildren();
  const empty = document.createElement('div');
  empty.className = 'empty-state';

  const box = document.createElement('div');
  box.className = 'empty-box';
  const title = document.createElement('div');
  title.className = 'empty-title';
  title.textContent = projects.length > 0 ? '选择一个项目' : '还没有项目';
  box.appendChild(title);

  if (projects.length > 0) {
    const chips = document.createElement('div');
    chips.className = 'empty-projects';
    for (const p of projects) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'empty-project-chip';
      chip.textContent = p.name;
      chip.addEventListener('click', () => void selectProject(p.id));
      chips.appendChild(chip);
    }
    box.appendChild(chips);
  }

  const actions = document.createElement('div');
  actions.className = 'empty-actions';
  const create = document.createElement('button');
  create.type = 'button';
  create.className = 'primary';
  create.textContent = '＋ 新建项目';
  create.addEventListener('click', () => void handleCreate());
  const join = document.createElement('button');
  join.type = 'button';
  join.textContent = '🔗 加入项目';
  join.addEventListener('click', () => void handleJoin());
  actions.append(create, join);
  box.appendChild(actions);

  empty.appendChild(box);
  boardEl.appendChild(empty);
}

function rerender(): void {
  renderBoard(
    boardEl,
    boardState,
    (task) => openTaskDialog(task, boardState.statuses, refresh),
    moveAndRefresh,
    reorderAndRefresh,
    setProgressAndRefresh,
    archiveAndRefresh,
  );
}

async function moveAndRefresh(
  taskId: number,
  targetStatusId: number,
  columnIds?: number[],
): Promise<void> {
  try {
    await api.tasksMove(taskId, targetStatusId, columnIds);
    await refresh();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function reorderAndRefresh(
  statusId: number,
  orderedIds: number[],
): Promise<void> {
  try {
    await api.tasksReorder(statusId, orderedIds);
    await refresh();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function setProgressAndRefresh(
  taskId: number,
  progress: number,
): Promise<void> {
  try {
    await api.tasksSetProgress(taskId, progress);
    await refresh();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function archiveAndRefresh(ids: number[]): Promise<void> {
  try {
    await api.tasksArchive(ids);
    await refresh();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

document.getElementById('new-task')!.addEventListener('click', () => {
  if (!project) {
    alert('请先选择一个项目');
    return;
  }
  openTaskDialog(null, boardState.statuses, refresh);
});
// ⋯ 菜单：点按钮开合，点外部/选完项收起
const headerMenu = document.getElementById('header-menu')!;
document.getElementById('open-menu')!.addEventListener('click', (e) => {
  e.stopPropagation();
  headerMenu.hidden = !headerMenu.hidden;
});
document.addEventListener('click', () => {
  headerMenu.hidden = true;
  projectMenu.hidden = true;
});
const needProject = (action: () => void) => () => {
  if (!project) {
    alert('请先选择一个项目');
    return;
  }
  action();
};

document.getElementById('menu-archive')!.addEventListener(
  'click',
  needProject(() => void openArchiveDialog(refresh)),
);
document.getElementById('menu-report')!.addEventListener(
  'click',
  needProject(() => void openReportDialog()),
);
document.getElementById('menu-members')!.addEventListener(
  'click',
  needProject(() => void openMembersDialog()),
);
document
  .getElementById('menu-settings')!
  .addEventListener('click', () => void openSettingsDialog(refresh));

// 左上角项目下拉：点按钮开合，点外部/选完项收起（菜单项点击冒泡到 document）
document.getElementById('project-trigger')!.addEventListener('click', (e) => {
  e.stopPropagation();
  projectMenu.hidden = !projectMenu.hidden;
});
document
  .getElementById('pm-create')!
  .addEventListener('click', () => void handleCreate());
document
  .getElementById('pm-join')!
  .addEventListener('click', () => void handleJoin());
document
  .getElementById('pm-rename')!
  .addEventListener('click', () => void handleRename(project));
document
  .getElementById('pm-delete')!
  .addEventListener('click', () => void handleDelete(project));
document
  .getElementById('pm-switch')!
  .addEventListener('click', () => void api.authLogout());
document
  .getElementById('pm-logout')!
  .addEventListener('click', () => void api.appQuit());

scopeMine.addEventListener('change', () => {
  scope = scopeMine.checked ? 'mine' : 'all';
  void refresh();
});

// 轮询：30s + 窗口重新聚焦时（多人协作下尽快看到队友的改动）
const POLL_MS = 30_000;
setInterval(() => void refresh(), POLL_MS);
window.addEventListener('focus', () => void refresh());

// Task 8：点系统通知聚焦并打开任务
api.onOpenTask((taskId) => {
  const task = boardState.tasks.find((t) => t.id === taskId);
  if (task) openTaskDialog(task, boardState.statuses, refresh);
});

setReloadAll(reloadAll);
reloadAll().catch(() => setOffline(true));
