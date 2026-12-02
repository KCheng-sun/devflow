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
}

let state: BoardState = { tasks: [], statuses: [], leadMinutes: 1440 };
const boardEl = document.getElementById('board')!;
autoHideScrollbar(boardEl); // 列挤不下时的横向滚动条同样只滚动时可见

async function refresh(): Promise<void> {
  const [tasks, statuses, lead] = await Promise.all([
    api.tasksList(),
    api.statusesList(),
    api.settingsGet('reminder_lead_minutes', '1440'),
  ]);
  state = { tasks, statuses, leadMinutes: Number(lead) || 1440 };
  renderBoard(
    boardEl,
    state,
    (task) => openTaskDialog(task, state.statuses, refresh),
    async (taskId, targetStatusId) => {
      try {
        await api.tasksMove(taskId, targetStatusId);
        await refresh();
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
    async (statusId, orderedIds) => {
      try {
        await api.tasksReorder(statusId, orderedIds);
        await refresh();
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
    async (taskId, progress) => {
      try {
        await api.tasksSetProgress(taskId, progress);
        await refresh();
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
    async (ids) => {
      try {
        await api.tasksArchive(ids);
        await refresh();
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
  );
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
