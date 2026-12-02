import type { Status, Task } from '../shared/types';

/** 列按 position 升序；列内 due_at 升序，无到期排最后（按 created_at 升序） */
export function groupTasks(tasks: Task[], statuses: Status[]): { status: Status; tasks: Task[] }[] {
  const sorted = [...statuses].sort((a, b) => a.position - b.position);
  return sorted.map((status) => ({
    status,
    tasks: tasks
      .filter((t) => t.status_id === status.id)
      .sort((a, b) => {
        if (a.due_at && b.due_at) return a.due_at < b.due_at ? -1 : a.due_at > b.due_at ? 1 : 0;
        if (a.due_at) return -1;
        if (b.due_at) return 1;
        return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
      }),
  }));
}

/** 到期行文案与配色：逾期红、临期橙、其余灰（完成态任务不走此路径） */
function dueInfo(t: Task, leadMinutes: number): { text: string; cls: string } | null {
  if (!t.due_at) return null;
  const due = new Date(t.due_at);
  const now = Date.now();
  const text = `截止 ${due.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
  if (now > due.getTime()) return { text: `${text} · 已逾期`, cls: 'due-over' };
  if (now >= due.getTime() - leadMinutes * 60_000) return { text: `${text} · 临期`, cls: 'due-soon' };
  return { text, cls: 'due-normal' };
}

let dragTask: Task | null = null; // 拖拽进行中的任务（模块级，供 dragover 判定目标列合法性）
let dragTaskAllowed: number[] = []; // 被拖任务当前状态的 allowed_next

export function renderBoard(
  container: HTMLElement,
  state: { tasks: Task[]; statuses: Status[]; leadMinutes: number },
  onEdit: (task: Task) => void,
  onMove: (taskId: number, targetStatusId: number) => void,
): void {
  container.replaceChildren();
  for (const { status, tasks } of groupTasks(state.tasks, state.statuses)) {
    const col = document.createElement('div');
    col.className = 'column' + (status.is_done ? ' column-done' : '');

    // 拖拽目标列：仅当列在当前任务允许流转目标里（或就是原列）时才接受放置
    const isDropTarget = () =>
      dragTask !== null && (dragTask.status_id === status.id || dragTaskAllowed.includes(status.id));
    col.addEventListener('dragover', (e) => {
      if (dragTask && isDropTarget()) {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'move';
        col.classList.add('drop-ok');
      }
    });
    col.addEventListener('dragleave', () => col.classList.remove('drop-ok'));
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('drop-ok');
      if (dragTask && dragTask.status_id !== status.id) onMove(dragTask.id, status.id);
      dragTask = null;
    });

    const head = document.createElement('div');
    head.className = 'column-head';
    if (status.color) {
      const dot = document.createElement('span');
      dot.className = 'status-dot';
      dot.style.background = status.color;
      head.appendChild(dot);
    }
    const title = document.createElement('span');
    title.textContent = `${status.name} (${tasks.length})`;
    head.appendChild(title);
    col.appendChild(head);

    const cards = document.createElement('div');
    cards.className = 'cards';
    col.appendChild(cards);

    for (const t of tasks) {
      const card = document.createElement('div');
      card.className = 'card';
      card.draggable = true;
      card.addEventListener('dragstart', (e) => {
        dragTask = t;
        dragTaskAllowed = state.statuses.find((s) => s.id === t.status_id)?.allowed_next ?? [];
        e.dataTransfer!.setData('text/plain', String(t.id));
        e.dataTransfer!.effectAllowed = 'move';
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        dragTask = null;
        card.classList.remove('dragging');
      });
      const name = document.createElement('div');
      name.className = 'card-title';
      name.textContent = t.title;
      card.appendChild(name);
      if (status.is_done) {
        // 完成态：不显示截止/逾期，改示完成时间
        if (t.completed_at) {
          const done = document.createElement('div');
          done.className = 'card-due due-done';
          done.textContent = `完成 ${new Date(t.completed_at).toLocaleString('zh-CN', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit', // 秒级精度：同分钟内重新完成也能看出时间已更新
          })}`;
          card.appendChild(done);
        }
      } else {
        const info = dueInfo(t, state.leadMinutes);
        if (info) {
          const due = document.createElement('div');
          due.className = `card-due ${info.cls}`;
          due.textContent = info.text;
          card.appendChild(due);
        }
      }
      card.addEventListener('dblclick', () => onEdit(t));
      cards.appendChild(card);
    }
    container.appendChild(col);
  }
}
