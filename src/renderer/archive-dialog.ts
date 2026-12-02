import type { Status, Task } from '../shared/types';
import { api } from './api';
import { closeWithFade } from './anim';
import { autoHideScrollbar } from './scrollbar';

const PAGE = 50;

/** 归档列表弹窗：分页浏览已归档任务，滚动触底加载；恢复可选任意状态（不走流转校验） */
export async function openArchiveDialog(refresh: () => Promise<void>): Promise<void> {
  const [statuses, first] = await Promise.all([api.statusesList(), api.tasksListArchivedPage(0, PAGE)]);
  const rows: Task[] = [...first.tasks];
  let total = first.total;
  let loadingMore = false;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const modal = document.createElement('form');
  modal.className = 'modal modal-wide';
  autoHideScrollbar(modal);
  modal.addEventListener('submit', (e) => e.preventDefault());

  const heading = document.createElement('h3');
  modal.appendChild(heading);

  const list = document.createElement('div');
  list.className = 'archive-list';
  modal.appendChild(list);

  const ts = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';

  const updateHeading = () => {
    heading.textContent = `归档 (${rows.length}/${total})`;
  };

  const buildRow = (t: Task): HTMLElement => {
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
        // 本地移除该行，同步计数
        const idx = rows.indexOf(t);
        if (idx >= 0) {
          rows.splice(idx, 1);
          total -= 1;
          updateHeading();
        }
        row.remove();
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    });
    row.appendChild(restore);
    return row;
  };

  const renderRows = () => {
    list.replaceChildren();
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'archive-empty';
      empty.textContent = '暂无归档任务';
      list.appendChild(empty);
      return;
    }
    for (const t of rows) list.appendChild(buildRow(t));
  };
  renderRows();
  updateHeading();

  // 滚动触底加载下一页
  modal.addEventListener(
    'scroll',
    () => {
      if (loadingMore || rows.length >= total) return;
      if (modal.scrollTop + modal.clientHeight > modal.scrollHeight - 80) {
        loadingMore = true;
        void api
          .tasksListArchivedPage(rows.length, PAGE)
          .then((page) => {
            rows.push(...page.tasks);
            for (const t of page.tasks) list.appendChild(buildRow(t));
            updateHeading();
          })
          .catch((e: unknown) => alert(e instanceof Error ? e.message : String(e)))
          .finally(() => {
            loadingMore = false;
          });
      }
    },
    { passive: true },
  );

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
