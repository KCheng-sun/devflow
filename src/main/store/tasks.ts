import type { DatabaseSync } from 'node:sqlite';
import { rowToTask, type TaskRow } from '../db';
import type { Task, TaskCreate, TaskPatch } from '../../shared/types';
import { recordEvent } from './events';

const now = () => new Date().toISOString();

function getTaskRow(db: DatabaseSync, id: number): TaskRow {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
  if (!row) throw new Error(`任务不存在: ${id}`);
  return row;
}

/** 校验标题与时间；start/due 任一为 null 则跳过时间比较 */
function validate(title: string | undefined, start: string | null | undefined, due: string | null | undefined) {
  if (title !== undefined && title.trim() === '') throw new Error('标题不能为空');
  if (start && due && due <= start) throw new Error('截止时间必须晚于开始时间');
}

function statusExists(db: DatabaseSync, statusId: number): boolean {
  return (db.prepare('SELECT COUNT(*) AS c FROM statuses WHERE id = ?').get(statusId) as { c: number }).c > 0;
}

export function listTasks(db: DatabaseSync): Task[] {
  const rows = db
    .prepare("SELECT * FROM tasks WHERE archived_at IS NULL ORDER BY status_id, position, id")
    .all() as unknown as TaskRow[];
  return rows.map(rowToTask);
}

/** 列内末尾序号 */
function nextPosition(db: DatabaseSync, statusId: number): number {
  return ((db.prepare('SELECT MAX(position) AS m FROM tasks WHERE status_id = ?').get(statusId) as { m: number | null }).m ?? 0) + 1;
}

export function createTask(db: DatabaseSync, input: TaskCreate): Task {
  const title = input.title.trim();
  validate(title, input.start_at ?? null, input.due_at ?? null);
  if (!statusExists(db, input.status_id)) throw new Error(`状态不存在: ${input.status_id}`);
  const ts = now();
  const r = db
    .prepare(
      `INSERT INTO tasks (title, description, status_id, position, start_at, due_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(title, input.description ?? '', input.status_id, nextPosition(db, input.status_id), input.start_at ?? null, input.due_at ?? null, ts, ts);
  const task = rowToTask(getTaskRow(db, Number(r.lastInsertRowid)));
  const statusName = (db.prepare('SELECT name FROM statuses WHERE id = ?').get(input.status_id) as { name: string }).name;
  recordEvent(db, { id: task.id, title: task.title }, 'created', { status: statusName }, ts);
  return task;
}

export function updateTask(db: DatabaseSync, id: number, patch: TaskPatch): Task {
  if ('status_id' in patch) throw new Error('状态变更必须走 moveTask，不允许 update status_id');
  const current = rowToTask(getTaskRow(db, id));
  const title = 'title' in patch ? patch.title!.trim() : undefined;
  const start = 'start_at' in patch ? patch.start_at! : undefined;
  const due = 'due_at' in patch ? patch.due_at! : undefined;
  validate(title, start ?? current.start_at, due ?? current.due_at);

  const nextTitle = title ?? current.title;
  const nextDesc = 'description' in patch ? patch.description! : current.description;
  const nextStart = start ?? current.start_at;
  const nextDue = due ?? current.due_at;
  // 改截止时间 → 提醒标志清零（延期的任务重新进入提醒窗口）
  const dueChanged = 'due_at' in patch && patch.due_at !== current.due_at;

  db.prepare(
    `UPDATE tasks
     SET title = ?, description = ?, start_at = ?, due_at = ?, updated_at = ?,
         notified_upcoming = CASE WHEN ? THEN 0 ELSE notified_upcoming END,
         notified_due      = CASE WHEN ? THEN 0 ELSE notified_due END
     WHERE id = ?`,
  ).run(nextTitle, nextDesc, nextStart, nextDue, now(), dueChanged ? 1 : 0, dueChanged ? 1 : 0, id);

  return rowToTask(getTaskRow(db, id));
}

export function deleteTask(db: DatabaseSync, id: number): void {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
}

export function markNotified(db: DatabaseSync, id: number, kind: 'upcoming' | 'due'): void {
  const col = kind === 'upcoming' ? 'notified_upcoming' : 'notified_due';
  db.prepare(`UPDATE tasks SET ${col} = 1 WHERE id = ?`).run(id);
}

export function moveTask(db: DatabaseSync, id: number, targetStatusId: number): Task {
  const task = rowToTask(getTaskRow(db, id));
  const targetRow = db.prepare('SELECT * FROM statuses WHERE id = ?').get(targetStatusId) as
    | { id: number; name: string; is_done: number }
    | undefined;
  if (!targetRow) throw new Error(`状态不存在: ${targetStatusId}`);
  const currentRow = db
    .prepare('SELECT * FROM statuses WHERE id = ?')
    .get(task.status_id) as { name: string; allowed_next: string };
  const allowed = JSON.parse(currentRow.allowed_next) as number[];
  if (!allowed.includes(targetStatusId)) {
    throw new Error(`「${currentRow.name}」不允许流转到「${targetRow.name}」`);
  }
  const targetDone = targetRow.is_done === 1;
  const ts = now();
  db.prepare(
    'UPDATE tasks SET status_id = ?, position = ?, progress = 0, completed_at = ?, updated_at = ? WHERE id = ?',
  ).run(targetStatusId, nextPosition(db, targetStatusId), targetDone ? ts : null, ts, id);
  recordEvent(db, { id, title: task.title }, 'moved', { from: currentRow.name, to: targetRow.name }, ts);
  return rowToTask(getTaskRow(db, id));
}

/** 设进度（夹取 0-100）。启用进度的状态打满 100 时自动流转到 allowed_next 顺序首个目标，并清零 */
export function setProgress(db: DatabaseSync, id: number, progress: number): Task {
  const task = rowToTask(getTaskRow(db, id));
  const p = Math.max(0, Math.min(100, Math.round(progress)));
  if (p !== task.progress) {
    const ts = now();
    db.prepare('UPDATE tasks SET progress = ?, updated_at = ? WHERE id = ?').run(p, ts, id);
    recordEvent(db, { id, title: task.title }, 'progress', { from: task.progress, to: p }, ts);
  }
  if (p === 100) {
    const st = db
      .prepare('SELECT * FROM statuses WHERE id = (SELECT status_id FROM tasks WHERE id = ?)')
      .get(id) as { progress_enabled: number; allowed_next: string; name: string } | undefined;
    if (st?.progress_enabled === 1) {
      // 取 allowed_next 顺序中的第一个有效目标（勾选顺序 = 用户定义的“下一个”优先级）
      const allowed = JSON.parse(st.allowed_next) as number[];
      const target = allowed
        .map((id) => db.prepare('SELECT * FROM statuses WHERE id = ?').get(id) as { id: number; position: number; is_done: number; name: string } | undefined)
        .find((r) => r !== undefined);
      if (target) {
        const ts = now();
        db.prepare(
          'UPDATE tasks SET status_id = ?, position = ?, progress = 0, completed_at = ?, updated_at = ? WHERE id = ?',
        ).run(target.id, nextPosition(db, target.id), target.is_done === 1 ? ts : null, ts, id);
        recordEvent(db, { id, title: task.title }, 'moved', { from: st.name, to: target.name }, ts);
      }
    }
  }
  return rowToTask(getTaskRow(db, id));
}

/** 归档：不出现在看板与提醒；批量（单卡传 [id]，整列传全部） */
export function archiveTasks(db: DatabaseSync, ids: number[]): void {
  if (ids.length === 0) return;
  const upd = db.prepare('UPDATE tasks SET archived_at = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL');
  const ts = now();
  db.exec('BEGIN');
  try {
    for (const id of ids) {
      const t = rowToTask(getTaskRow(db, id));
      upd.run(ts, ts, id);
      recordEvent(db, { id, title: t.title }, 'archived', {}, ts);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** 归档列表：最近归档在前 */
export function listArchived(db: DatabaseSync): Task[] {
  const rows = db
    .prepare('SELECT * FROM tasks WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, id DESC')
    .all() as unknown as TaskRow[];
  return rows.map(rowToTask);
}

/** 归档列表分页（最近归档在前） */
export function listArchivedPage(db: DatabaseSync, offset: number, limit: number): { tasks: Task[]; total: number } {
  const total = (db.prepare('SELECT COUNT(*) AS c FROM tasks WHERE archived_at IS NOT NULL').get() as { c: number }).c;
  const rows = db
    .prepare('SELECT * FROM tasks WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, id DESC LIMIT ? OFFSET ?')
    .all(limit, offset) as unknown as TaskRow[];
  return { tasks: rows.map(rowToTask), total };
}

/** 按状态分页取任务（position 升序），附总数 */
export function listTasksByStatus(db: DatabaseSync, statusId: number, offset: number, limit: number): { tasks: Task[]; total: number } {
  const total = (db.prepare('SELECT COUNT(*) AS c FROM tasks WHERE status_id = ? AND archived_at IS NULL').get(statusId) as { c: number }).c;
  const rows = db
    .prepare('SELECT * FROM tasks WHERE status_id = ? AND archived_at IS NULL ORDER BY position, id LIMIT ? OFFSET ?')
    .all(statusId, limit, offset) as unknown as TaskRow[];
  return { tasks: rows.map(rowToTask), total };
}

/** 恢复：可选任意状态（不走流转校验），列尾落位；回完成态保留完成时间 */
export function unarchiveTask(db: DatabaseSync, id: number, targetStatusId: number): Task {
  const target = db.prepare('SELECT * FROM statuses WHERE id = ?').get(targetStatusId) as
    | { id: number; is_done: number }
    | undefined;
  if (!target) throw new Error(`状态不存在: ${targetStatusId}`);
  db.prepare(
    `UPDATE tasks SET archived_at = NULL, status_id = ?, position = ?, progress = 0,
       completed_at = CASE WHEN ? = 1 THEN COALESCE(completed_at, ?) ELSE NULL END,
       updated_at = ?
     WHERE id = ?`,
  ).run(targetStatusId, nextPosition(db, targetStatusId), target.is_done, now(), now(), id);
  const t = rowToTask(getTaskRow(db, id));
  const toName = (db.prepare('SELECT name FROM statuses WHERE id = ?').get(targetStatusId) as { name: string }).name;
  recordEvent(db, { id, title: t.title }, 'unarchived', { to: toName }, now());
  return t;
}

/** 手工重排：orderedIds 为该状态内完整的新顺序 */
export function reorderTasks(db: DatabaseSync, statusId: number, orderedIds: number[]): void {
  const rows = db.prepare('SELECT id FROM tasks WHERE status_id = ?').all(statusId) as { id: number }[];
  const inStatus = new Set(rows.map((r) => r.id));
  for (const id of orderedIds) {
    if (!inStatus.has(id)) throw new Error(`任务 ${id} 不属于该状态，无法重排`);
  }
  const upd = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    orderedIds.forEach((id, idx) => upd.run(idx + 1, id));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
