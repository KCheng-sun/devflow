import type { DatabaseSync } from 'node:sqlite';
import { rowToTask, type TaskRow } from '../db';
import type { Task, TaskCreate, TaskPatch } from '../../shared/types';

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
    .prepare('SELECT * FROM tasks ORDER BY status_id, position, id')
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
  return rowToTask(getTaskRow(db, Number(r.lastInsertRowid)));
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
  db.prepare(
    'UPDATE tasks SET status_id = ?, position = ?, completed_at = ?, updated_at = ? WHERE id = ?',
  ).run(targetStatusId, nextPosition(db, targetStatusId), targetDone ? now() : null, now(), id);
  return rowToTask(getTaskRow(db, id));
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
