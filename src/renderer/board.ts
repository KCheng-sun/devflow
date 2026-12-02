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

/** 到期行文案与配色：逾期红、临期橙、其余灰 */
function dueInfo(t: Task, leadMinutes: number): { text: string; cls: string } | null {
  if (!t.due_at) return null;
  const due = new Date(t.due_at);
  const now = Date.now();
  const text = `截止 ${due.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
  if (now > due.getTime()) return { text: `${text} · 已逾期`, cls: 'due-over' };
  if (now >= due.getTime() - leadMinutes * 60_000) return { text: `${text} · 临期`, cls: 'due-soon' };
  return { text, cls: 'due-normal' };
}

export function renderBoard(
  container: HTMLElement,
  state: { tasks: Task[]; statuses: Status[]; leadMinutes: number },
  onEdit: (task: Task) => void,
): void {
  container.replaceChildren();
  for (const { status, tasks } of groupTasks(state.tasks, state.statuses)) {
    const col = document.createElement('div');
    col.className = 'column' + (status.is_done ? ' column-done' : '');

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

    for (const t of tasks) {
      const card = document.createElement('div');
      card.className = 'card';
      const name = document.createElement('div');
      name.className = 'card-title';
      name.textContent = t.title;
      card.appendChild(name);
      const info = dueInfo(t, state.leadMinutes);
      if (info) {
        const due = document.createElement('div');
        due.className = `card-due ${info.cls}`;
        due.textContent = info.text;
        card.appendChild(due);
      }
      card.addEventListener('dblclick', () => onEdit(t));
      col.appendChild(card);
    }
    container.appendChild(col);
  }
}
