import type { Project } from '../shared/api-types';
import { api } from './api';
import type { CurrentProject } from './api';
import { confirmText, promptText } from './prompt';

/** 左上角项目下拉的 DOM 锚点（index.html 里的 id） */
export interface ProjectMenuElements {
  triggerName: HTMLElement;
  list: HTMLElement;
  renameBtn: HTMLElement;
  deleteBtn: HTMLElement;
}

/** 渲染下拉内容：当前项目名 + 项目列表（owner 绿点）+ owner 专属操作显隐 */
export function renderProjectMenu(
  els: ProjectMenuElements,
  projects: Project[],
  current: CurrentProject | null,
  onSelect: (p: Project) => void,
): void {
  els.triggerName.textContent = current ? current.name : '选择项目';
  els.list.replaceChildren();
  if (projects.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'pm-empty';
    empty.textContent = '暂无项目';
    els.list.appendChild(empty);
  }
  for (const p of projects) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'pm-item' + (current?.id === p.id ? ' pm-current' : '');
    const name = document.createElement('span');
    name.className = 'pm-name';
    name.textContent = p.name;
    row.appendChild(name);
    if (p.role === 'owner') {
      const dot = document.createElement('span');
      dot.className = 'pm-dot';
      dot.title = '我创建的项目';
      row.appendChild(dot);
    }
    row.addEventListener('click', () => onSelect(p));
    els.list.appendChild(row);
  }
  // 改名/删除仅 owner 且已选中项目
  const owner = current != null && current.role === 'owner';
  els.renameBtn.hidden = !owner;
  els.deleteBtn.hidden = !owner;
}

export async function handleCreate(): Promise<void> {
  const name = await promptText('新项目名称');
  if (!name) return;
  try {
    const p = await api.projectsCreate(name);
    await api.projectsSelect(p.id); // 建完即选中
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

export async function handleJoin(): Promise<void> {
  const input = await promptText('加入项目', '', '粘贴邀请链接或邀请码');
  if (!input) return;
  // 兼容整条链接：只取 /join/ 后面的 token（截掉可能的 ?#/ 尾巴）
  const token = (
    input.includes('/join/') ? input.split('/join/')[1]! : input
  ).split(/[?#]/)[0]!;
  try {
    await api.joinProject(token);
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

export async function handleRename(
  current: CurrentProject | null,
): Promise<void> {
  if (!current) return;
  const name = await promptText('项目新名称', current.name);
  if (!name || name === current.name) return;
  try {
    await api.projectsRename(name);
    await reloadAll();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

export async function handleDelete(
  current: CurrentProject | null,
): Promise<void> {
  if (!current) return;
  if (
    !(await confirmText(
      `删除项目「${current.name}」？全体成员的任务都会一起删除，不可恢复。`,
      '删除',
      true,
    ))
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
