import type { Status, Task } from '../shared/api-types';
import { autoHideScrollbar } from './scrollbar';

/** 列按 position 升序；列内按任务 position 升序（手动/进入顺序） */
export function groupTasks(
  tasks: Task[],
  statuses: Status[],
): { status: Status; tasks: Task[] }[] {
  const sorted = [...statuses].sort((a, b) => a.position - b.position);
  return sorted.map((status) => ({
    status,
    tasks: tasks
      .filter((t) => t.status_id === status.id)
      .sort((a, b) => a.position - b.position),
  }));
}

/** 到期行文案与配色：逾期红、临期橙、其余灰（完成态任务不走此路径） */
function dueInfo(
  t: Task,
  leadMinutes: number,
): { text: string; cls: string } | null {
  if (!t.due_at) return null;
  const due = new Date(t.due_at);
  const now = Date.now();
  const text = `截止 ${due.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
  if (now > due.getTime()) return { text: `${text} · 已逾期`, cls: 'due-over' };
  if (now >= due.getTime() - leadMinutes * 60_000)
    return { text: `${text} · 临期`, cls: 'due-soon' };
  return { text, cls: 'due-normal' };
}

let dragTask: Task | null = null; // 拖拽进行中的任务（模块级，供 dragover 判定目标列合法性）
let dragTaskAllowed: number[] = []; // 被拖任务当前状态的 allowed_next

export function renderBoard(
  container: HTMLElement,
  state: {
    tasks: Task[];
    statuses: Status[];
    leadMinutes: number;
    totals: Map<number, number>;
  },
  onEdit: (task: Task) => void,
  onMove: (
    taskId: number,
    targetStatusId: number,
    columnIds?: number[],
  ) => void,
  onReorder: (statusId: number, orderedIds: number[]) => void,
  onSetProgress: (taskId: number, progress: number) => void,
  onArchive: (ids: number[]) => void,
): void {
  // 重渲染前记录各列滚动位置，渲染后恢复（分页追加/刷新不跳顶）
  const prevScroll = new Map<number, number>();
  container.querySelectorAll<HTMLElement>('.column').forEach((col) => {
    const cards = col.querySelector<HTMLElement>('.cards');
    if (cards && col.dataset.statusId)
      prevScroll.set(Number(col.dataset.statusId), cards.scrollTop);
  });
  container.replaceChildren();
  for (const { status, tasks } of groupTasks(state.tasks, state.statuses)) {
    const col = document.createElement('div');
    col.className = 'column' + (status.is_done ? ' column-done' : '');
    col.dataset.statusId = String(status.id);
    const total = state.totals.get(status.id) ?? tasks.length;

    // 拖拽目标列：合法流转目标或原列（原列内 = 手工重排）
    const isDropTarget = () =>
      dragTask !== null &&
      (dragTask.status_id === status.id || dragTaskAllowed.includes(status.id));
    col.addEventListener('dragover', (e) => {
      if (dragTask && isDropTarget()) {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'move';
        col.classList.add('drop-ok');
      }
    });
    col.addEventListener('dragleave', (e) => {
      // 指针只是从列背景移到卡片（或反向）时会触发 leave，其实并未出列：不取消高亮
      const related = e.relatedTarget as Node | null;
      if (related && col.contains(related)) return;
      col.classList.remove('drop-ok');
    });
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('drop-ok');
      if (!dragTask) return;
      if (dragTask.status_id === status.id) {
        // 同列松手（未落在具体卡片上）→ 挪到列尾；已在列尾则不动
        const ids = tasks.filter((t) => t.id !== dragTask!.id).map((t) => t.id);
        if (tasks[tasks.length - 1]?.id !== dragTask.id)
          onReorder(status.id, [...ids, dragTask.id]);
      } else {
        // move 带目标列其余任务 id：服务端据此统一重排（追加列尾）
        onMove(
          dragTask.id,
          status.id,
          tasks.filter((t) => t.id !== dragTask!.id).map((t) => t.id),
        );
      }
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
    title.textContent = `${status.name} (${total})`;
    head.appendChild(title);
    if (status.is_done && tasks.length > 0) {
      const archiveAll = document.createElement('button');
      archiveAll.type = 'button';
      archiveAll.className = 'col-archive';
      archiveAll.textContent = '归档全部';
      archiveAll.title = '把本列全部任务移入归档，不显示在看板';
      archiveAll.addEventListener('click', () =>
        onArchive(tasks.map((t) => t.id)),
      );
      head.appendChild(archiveAll);
    }
    col.appendChild(head);

    const cards = document.createElement('div');
    cards.className = 'cards';
    autoHideScrollbar(cards);
    col.appendChild(cards);

    // v2 全量返回，无分页

    for (const t of tasks) {
      const card = document.createElement('div');
      card.className = 'card';

      // 头部：标题 + 拖拽手柄（唯一拖拽源）+ 归档（完成态）
      const head = document.createElement('div');
      head.className = 'card-head';
      const name = document.createElement('div');
      name.className = 'card-title';
      name.textContent = t.title;
      head.appendChild(name);
      if (t.assignee_username) {
        const who = document.createElement('span');
        who.className = 'card-assignee';
        who.textContent = `@${t.assignee_username}`;
        head.appendChild(who);
      }

      // 整卡可拖；但按在进度条/归档按钮等交互元素上时禁用拖拽，避免吞掉交互
      card.draggable = true;
      card.addEventListener('mousedown', (e) => {
        const interactive = (e.target as HTMLElement).closest(
          'button, input, select, textarea, .progress-track',
        );
        card.draggable = interactive === null;
      });
      card.addEventListener('dragstart', (e) => {
        dragTask = t;
        dragTaskAllowed =
          state.statuses.find((s) => s.id === t.status_id)?.allowed_next ?? [];
        e.dataTransfer!.setData('text/plain', String(t.id));
        e.dataTransfer!.effectAllowed = 'move';
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        dragTask = null;
        card.classList.remove('dragging');
        card.classList.remove('insert-above', 'insert-below');
      });

      if (status.is_done) {
        const archive = document.createElement('button');
        archive.type = 'button';
        archive.className = 'card-archive';
        archive.textContent = '归档';
        archive.title = '移入归档，不显示在看板';
        archive.addEventListener('click', () => onArchive([t.id]));
        head.appendChild(archive);
      }
      card.appendChild(head);

      // 同列卡片上方/下方插入指示
      card.addEventListener('dragover', (e) => {
        if (
          !dragTask ||
          dragTask.status_id !== status.id ||
          dragTask.id === t.id
        )
          return;
        e.preventDefault(); // 允许落在卡片上（精确插入点）
        const rect = card.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        card.classList.toggle('insert-above', before);
        card.classList.toggle('insert-below', !before);
      });
      card.addEventListener('dragleave', () =>
        card.classList.remove('insert-above', 'insert-below'),
      );
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        const before = card.classList.contains('insert-above');
        card.classList.remove('insert-above', 'insert-below');
        if (!dragTask) return;
        if (dragTask.status_id !== status.id) return; // 跨列落卡片上：冒泡给列级 onMove
        if (dragTask.id === t.id) return;
        e.stopPropagation(); // 同列精确插入已处理，别再触发列级逻辑
        const ids = tasks.filter((x) => x.id !== dragTask!.id).map((x) => x.id);
        const idx = ids.indexOf(t.id) + (before ? 0 : 1);
        onReorder(status.id, [
          ...ids.slice(0, idx),
          dragTask.id,
          ...ids.slice(idx),
        ]);
        dragTask = null;
      });

      if (status.progress_enabled) {
        // 进度：按住进度条左右拖动调整，实时预览，松手提交
        const prog = document.createElement('div');
        prog.className = 'progress-row';
        prog.title = '按住进度条拖动调整';
        const track = document.createElement('div');
        track.className = 'progress-track';
        const fill = document.createElement('div');
        fill.className = 'progress-fill';
        fill.style.width = `${t.progress}%`;
        track.appendChild(fill);
        const pct = document.createElement('span');
        pct.className = 'progress-pct';
        pct.textContent = `${t.progress}%`;

        const valueFrom = (clientX: number) => {
          const rect = track.getBoundingClientRect();
          const ratio =
            rect.width === 0 ? 0 : (clientX - rect.left) / rect.width;
          return Math.max(0, Math.min(100, Math.round(ratio * 100)));
        };
        let current = t.progress;
        track.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          track.setPointerCapture(e.pointerId);
          current = valueFrom(e.clientX);
          fill.style.width = `${current}%`;
          pct.textContent = `${current}%`;
        });
        track.addEventListener('pointermove', (e) => {
          if (!track.hasPointerCapture(e.pointerId)) return;
          current = valueFrom(e.clientX);
          fill.style.width = `${current}%`;
          pct.textContent = `${current}%`;
        });
        track.addEventListener('pointerup', (e) => {
          if (!track.hasPointerCapture(e.pointerId)) return;
          track.releasePointerCapture(e.pointerId);
          if (current !== t.progress) onSetProgress(t.id, current);
        });

        prog.append(track, pct);
        card.appendChild(prog);
      }
      if (status.is_done) {
        // 完成态：不显示截止/逾期，改示完成时间
        if (t.completed_at) {
          const done = document.createElement('div');
          done.className = 'card-due due-done';
          done.textContent = `完成 ${new Date(t.completed_at).toLocaleString(
            'zh-CN',
            {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit', // 秒级精度：同分钟内重新完成也能看出时间已更新
            },
          )}`;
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
      card.addEventListener('dblclick', (e) => {
        if (
          (e.target as HTMLElement).closest(
            'button, input, select, textarea, .progress-row',
          )
        )
          return;
        onEdit(t);
      });
      cards.appendChild(card);
    }
    container.appendChild(col);
  }
  // 恢复各列滚动位置
  for (const col of container.querySelectorAll<HTMLElement>('.column')) {
    const sid = Number(col.dataset.statusId);
    const cards = col.querySelector<HTMLElement>('.cards');
    if (cards && prevScroll.has(sid)) cards.scrollTop = prevScroll.get(sid)!;
  }
}
