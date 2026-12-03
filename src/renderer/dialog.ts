import type { Status, Task, TaskPatch } from '../shared/api-types';
import { api } from './api';
import { closeWithFade } from './anim';
import { confirmText } from './prompt';
import { autoHideScrollbar } from './scrollbar';

/** datetime-local 需要 'YYYY-MM-DDTHH:mm' 的本地时间字符串 */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 输入框本地时间 → UTC ISO 存储 */
function fromLocalInput(v: string): string | null {
  return v === '' ? null : new Date(v).toISOString();
}

/** 编辑：当前状态 + allowed_next 目标可选；新建：全部状态可选 */
function statusOptions(
  task: Task | null,
  statuses: Status[],
): { id: number; name: string }[] {
  if (!task) return statuses.map((s) => ({ id: s.id, name: s.name }));
  const current = statuses.find((s) => s.id === task.status_id);
  const targets = statuses.filter((s) => current?.allowed_next.includes(s.id));
  return [
    ...(current ? [{ id: current.id, name: current.name }] : []),
    ...targets.map((s) => ({ id: s.id, name: s.name })),
  ];
}

export async function openTaskDialog(
  task: Task | null,
  statuses: Status[],
  refresh: () => Promise<void>,
): Promise<void> {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const modal = document.createElement('form');
  modal.className = 'modal';
  autoHideScrollbar(modal);

  const addField = (label: string, el: HTMLElement) => {
    const l = document.createElement('label');
    l.textContent = label;
    l.appendChild(el);
    modal.appendChild(l);
  };

  // datetime-local 空值时藏掉原生灰色分段占位（设透明），浮层显示提示文字
  const dtField = (input: HTMLInputElement): HTMLElement => {
    const wrap = document.createElement('span');
    wrap.className = 'dt-wrap';
    const hint = document.createElement('span');
    hint.className = 'dt-hint';
    hint.textContent = '未设置，点击选择';
    const sync = () => {
      const empty = !input.value;
      hint.hidden = !empty;
      input.classList.toggle('dt-empty', empty);
    };
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    sync();
    wrap.append(input, hint);
    return wrap;
  };

  const title = document.createElement('input');
  title.type = 'text';
  title.value = task?.title ?? '';
  title.required = true;
  addField('标题', title);

  const description = document.createElement('textarea');
  description.rows = 3;
  description.value = task?.description ?? '';
  addField('描述', description);

  const select = document.createElement('select');
  const options = statusOptions(task, statuses);
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = String(o.id);
    opt.textContent = o.name;
    opt.selected = task ? o.id === task.status_id : o.id === options[0]?.id;
    select.appendChild(opt);
  }
  addField('状态', select);

  // v2：指派人（新建必填；编辑仅管理员可改）。普通成员新建固定指派给自己
  try {
    const [me, members] = await Promise.all([
      api.authGetMe(),
      api.membersList(),
    ]);
    const myRole = me
      ? (members.find((m) => m.user_id === me.id)?.role ?? 'member')
      : 'member';
    if (myRole === 'owner' || myRole === 'admin') {
      const who = document.createElement('select');
      const preselect = task ? task.assignee_id : me?.id;
      for (const m of [...members].sort((a, b) =>
        a.username.localeCompare(b.username),
      )) {
        const opt = document.createElement('option');
        opt.value = String(m.user_id);
        opt.textContent = m.username;
        opt.selected = m.user_id === preselect;
        who.appendChild(opt);
      }
      addField('指派给', who);
      (
        modal as HTMLElement & { _assigneeSelect?: HTMLSelectElement }
      )._assigneeSelect = who;
    }
  } catch {
    // 离线/无权限：新建留空即指派自己；编辑保持原指派
  }

  const start = document.createElement('input');
  start.type = 'datetime-local';
  start.value = toLocalInput(task?.start_at ?? null);
  addField('开始时间（可选）', dtField(start));

  const due = document.createElement('input');
  due.type = 'datetime-local';
  due.value = toLocalInput(task?.due_at ?? null);
  addField('截止时间（可选，设置后启用提醒）', dtField(due));

  const close = () => closeWithFade(overlay);

  const buttons = document.createElement('div');
  buttons.className = 'modal-buttons';

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = '取消';
  cancel.addEventListener('click', close);
  buttons.appendChild(cancel);

  if (task) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger';
    del.textContent = '删除';
    del.addEventListener('click', async () => {
      if (!(await confirmText(`删除任务「${task.title}」？`, '删除', true)))
        return;
      try {
        await api.tasksDelete(task.id);
        close();
        await refresh();
      } catch (e) {
        alert(String(e));
      }
    });
    buttons.appendChild(del);
  }

  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'primary';
  save.textContent = '保存';
  buttons.appendChild(save);
  modal.appendChild(buttons);

  modal.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const targetStatusId = Number(select.value);
    const patch: TaskPatch = {
      title: title.value,
      description: description.value,
      start_at: fromLocalInput(start.value) ?? '',
      due_at: fromLocalInput(due.value) ?? '',
    };
    try {
      if (task) {
        if (targetStatusId !== task.status_id)
          await api.tasksMove(task.id, targetStatusId);
        const who = (
          modal as HTMLElement & { _assigneeSelect?: HTMLSelectElement }
        )._assigneeSelect;
        if (who && Number(who.value) !== task.assignee_id) {
          patch.assignee_id = Number(who.value); // 仅管理员有此下拉
        }
        await api.tasksUpdate(task.id, patch);
      } else {
        const who = (
          modal as HTMLElement & { _assigneeSelect?: HTMLSelectElement }
        )._assigneeSelect;
        await api.tasksCreate({
          ...patch,
          title: title.value,
          description: description.value,
          status_id: targetStatusId,
          assignee_id: who ? Number(who.value) : 0,
        });
      }
      close();
      await refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  });

  overlay.appendChild(modal);
  overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === overlay) close();
  });
  document.body.appendChild(overlay);
  title.focus();
}
