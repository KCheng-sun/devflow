import type { Status, Task } from '../shared/types';
import { api } from './api';
import { closeWithFade } from './anim';
import { autoHideScrollbar } from './scrollbar';

/** 归档列表弹窗：浏览已归档任务，选择目标状态恢复（不走流转校验） */
export async function openArchiveDialog(refresh: () => Promise<void>): Promise<void> {
  const [archived, statuses] = await Promise.all([api.tasksListArchived(), api.statusesList()]);
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const modal = document.createElement('form');
  modal.className = 'modal modal-wide';
  autoHideScrollbar(modal);
  modal.addEventListener('submit', (e) => e.preventDefault());

  const heading = document.createElement('h3');
  heading.textContent = `归档 (${archived.length})`;
  modal.appendChild(heading);

  const list = document.createElement('div');
  list.className = 'archive-list';
  modal.appendChild(list);

  const renderRows = (rows: Task[]) => {
    list.replaceChildren();
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'archive-empty';
      empty.textContent = '暂无归档任务';
      list.appendChild(empty);
      return;
    }
    for (const t of rows) {
      const row = document.createElement('div');
      row.className = 'archive-row';

      const info = document.createElement('div');
      info.className = 'archive-info';
      const name = document.createElement('div');
      name.className = 'archive-title';
      name.textContent = t.title;
      info.appendChild(name);
      const meta = document.createElement('div');
      meta.className = 'archive-meta';
      const ts = (iso: string | null) =>
        iso
          ? new Date(iso).toLocaleString('zh-CN', {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '';
      meta.textContent = [
        t.completed_at ? `完成 ${ts(t.completed_at)}` : '',
        `归档 ${ts(t.archived_at)}`,
      ]
        .filter(Boolean)
        .join(' · ');
      info.appendChild(meta);
      row.appendChild(info);

      const select = document.createElement('select');
      for (const s of statuses) {
        const opt = document.createElement('option');
        opt.value = String(s.id);
        opt.textContent = s.name;
        opt.selected = s.id === t.status_id;
        select.appendChild(opt);
      }
      row.appendChild(select);

      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'primary';
      restore.textContent = '恢复';
      restore.addEventListener('click', async () => {
        try {
          await api.tasksUnarchive(t.id, Number(select.value));
          await refresh();
          renderRows(await api.tasksListArchived()); // 重拉归档列表刷新计数
        } catch (e) {
          alert(e instanceof Error ? e.message : String(e));
        }
      });
      row.appendChild(restore);
      list.appendChild(row);
    }
  };
  renderRows(archived);

  const buttons = document.createElement('div');
  buttons.className = 'modal-buttons';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  close.addEventListener('click', () => closeWithFade(overlay));
  buttons.appendChild(close);
  modal.appendChild(buttons);

  overlay.appendChild(modal);
  overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === overlay) closeWithFade(overlay);
  });
  document.body.appendChild(overlay);
}
