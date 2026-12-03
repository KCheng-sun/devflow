import type { Project } from '../shared/api-types';
import { api } from './api';
import { promptText } from './prompt';
import type { CurrentProject } from './api';

/** 项目下拉（含操作项：新建/加入/改名/删除）。onChange 只在选择了真实项目时回调。 */
export function buildProjectSelect(
  select: HTMLSelectElement,
  projects: Project[],
  current: CurrentProject | null,
  onChange: (p: Project) => void,
): void {
  select.replaceChildren();
  if (projects.length === 0) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = '暂无项目';
    empty.selected = true;
    select.appendChild(empty);
  }
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = String(p.id);
    opt.textContent = p.role === 'owner' ? `${p.name}（我创建）` : p.name;
    opt.selected = current?.id === p.id;
    select.appendChild(opt);
  }
  const group = document.createElement('optgroup');
  group.label = '操作';
  const actions: [string, string][] = [
    ['__new', '＋ 新建项目…'],
    ['__join', '🔗 加入项目…'],
    ['__rename', '✏️ 改名…'],
    ['__delete', '🗑 删除项目…'],
  ];
  for (const [value, label] of actions) {
    // 改名/删除仅 owner；没选项目时这两项不可用
    if (
      (value === '__rename' || value === '__delete') &&
      current?.role !== 'owner'
    )
      continue;
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    group.appendChild(opt);
  }
  select.appendChild(group);

  select.onchange = () => {
    const v = select.value;
    // 回显当前项目（操作走完自行刷新）
    const restore = () => {
      select.value = current?.id != null ? String(current.id) : '';
    };
    if (v === '__new') {
      void handleCreate().then(() => restore(), restore);
      return;
    }
    if (v === '__join') {
      void handleJoin().then(() => restore(), restore);
      return;
    }
    if (v === '__rename') {
      void handleRename(current).then(() => restore(), restore);
      return;
    }
    if (v === '__delete') {
      void handleDelete(current).then(() => restore(), restore);
      return;
    }
    const p = projects.find((x) => x.id === Number(v));
    if (p) onChange(p);
  };
}

export async function handleCreate(): Promise<void> {
  const name = await promptText('新项目名称');
  if (!name) return;
  try {
    const p = await api.projectsCreate(name.trim());
    await api.projectsSelect(p.id); // 建完即选中
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

export async function handleJoin(): Promise<void> {
  const input = await promptText('加入项目', '', '粘贴邀请链接或邀请码');
  if (!input) return;
  try {
    await api.joinProject(input);
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function handleRename(current: CurrentProject | null): Promise<void> {
  if (!current) return;
  const name = await promptText('项目新名称', current.name);
  if (!name) return;
  try {
    await api.projectsRename(name.trim());
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function handleDelete(current: CurrentProject | null): Promise<void> {
  if (!current) return;
  if (
    !confirm(
      `删除项目「${current.name}」？全体成员的任务都会一起删除，不可恢复。`,
    )
  )
    return;
  try {
    await api.projectsDelete();
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

/** 操作后全量刷新：选区 + 看板（renderer.ts 提供实现） */
let reloader: () => Promise<void> = async () => {};
export function setReloadAll(fn: () => Promise<void>): void {
  reloader = fn;
}
async function reloadAll(): Promise<void> {
  await reloader();
}
