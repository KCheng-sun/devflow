import './renderer/style.css';
import { api } from './renderer/api';
import { renderBoard } from './renderer/board';
import { openArchiveDialog } from './renderer/archive-dialog';
import { openReportDialog } from './renderer/report-dialog';
import { autoHideScrollbar } from './renderer/scrollbar';
import { openTaskDialog } from './renderer/dialog';
import { openSettingsDialog } from './renderer/settings-dialog';
import type { Status, Task } from './shared/types';

interface BoardState {
  tasks: Task[];
  statuses: Status[];
  leadMinutes: number;
  totals: Map<number, number>;
}

const PAGE = 50;

let state: BoardState = { tasks: [], statuses: [], leadMinutes: 1440, totals: new Map() };
const boardEl = document.getElementById('board')!;
autoHideScrollbar(boardEl); // 列挤不下时的横向滚动条同样只滚动时可见

/** 重渲染（不重新拉取数据） */
function rerender(): void {
  renderBoard(
    boardEl,
    state,
    (task) => openTaskDialog(task, state.statuses, refresh),
    moveAndRefresh,
    reorderAndRefresh,
    setProgressAndRefresh,
    archiveAndRefresh,
    fetchMore,
  );
}

let fetchingMore = false;
/** 分页：拉某列下一页并追加渲染（保留滚动位置） */
async function fetchMore(statusId: number): Promise<void> {
  if (fetchingMore) return;
  const inCol = state.tasks.filter((t) => t.status_id === statusId);
  const total = state.totals.get(statusId) ?? inCol.length;
  if (inCol.length >= total) return;
  fetchingMore = true;
  try {
    const { tasks } = await api.tasksPage(statusId, inCol.length, PAGE);
    state = { ...state, tasks: [...state.tasks, ...tasks] };
    rerender();
  } finally {
    fetchingMore = false;
  }
}

async function refresh(): Promise<void> {
  const [statuses, lead] = await Promise.all([
    api.statusesList(),
    api.settingsGet('reminder_lead_minutes', '1440'),
  ]);
  // 保留各列已加载条数（刷新后不丢已分页加载的内容）
  const prevLoaded = new Map<number, number>();
  for (const t of state.tasks) prevLoaded.set(t.status_id, (prevLoaded.get(t.status_id) ?? 0) + 1);
  const tasks: Task[] = [];
  const totals = new Map<number, number>();
  await Promise.all(
    statuses.map(async (s) => {
      const keep = prevLoaded.get(s.id) ?? PAGE;
      const page = await api.tasksPage(s.id, 0, Math.max(PAGE, keep));
      tasks.push(...page.tasks);
      totals.set(s.id, page.total);
    }),
  );
  state = { tasks, statuses, leadMinutes: Number(lead) || 1440, totals };
  rerender();
}

async function moveAndRefresh(taskId: number, targetStatusId: number): Promise<void> {
  try {
    await api.tasksMove(taskId, targetStatusId);
    await refresh();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function reorderAndRefresh(statusId: number, orderedIds: number[]): Promise<void> {
  try {
    await api.tasksReorder(statusId, orderedIds);
    await refresh();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

async function setProgressAndRefresh(taskId: number, progress: number): Promise<void> {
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
  openTaskDialog(null, state.statuses, refresh);
});
document.getElementById('open-archive')!.addEventListener('click', () => {
  void openArchiveDialog(refresh);
});
document.getElementById('open-report')!.addEventListener('click', () => {
  openReportDialog();
});

document.getElementById('open-settings')!.addEventListener('click', () => {
  void openSettingsDialog(refresh);
});

// Task 8：点系统通知聚焦并打开任务
api.onOpenTask((taskId) => {
  const task = state.tasks.find((t) => t.id === taskId);
  if (task) openTaskDialog(task, state.statuses, refresh);
});

refresh();
