import type { DatabaseSync } from 'node:sqlite';

export interface TaskEvent {
  id: number;
  task_id: number;
  task_title: string; // 快照：任务删除后事件仍可读
  type: 'created' | 'moved' | 'progress' | 'archived' | 'unarchived';
  detail: Record<string, unknown>;
  created_at: string;
}

type EventType = TaskEvent['type'];

/** 记一条任务事件（事务由调用方保证原子性时可不包裹；单条写入本身原子） */
export function recordEvent(
  db: DatabaseSync,
  task: { id: number; title: string },
  type: EventType,
  detail: Record<string, unknown>,
  ts: string,
): void {
  db.prepare('INSERT INTO task_events (task_id, task_title, type, detail, created_at) VALUES (?, ?, ?, ?, ?)').run(
    task.id,
    task.title,
    type,
    JSON.stringify(detail),
    ts,
  );
}

/** 时间范围内事件（左闭右开），时间升序 */
export function listEvents(db: DatabaseSync, fromISO: string, toISO: string): TaskEvent[] {
  const rows = db
    .prepare('SELECT * FROM task_events WHERE created_at >= ? AND created_at < ? ORDER BY created_at, id')
    .all(fromISO, toISO) as unknown as (Omit<TaskEvent, 'detail'> & { detail: string })[];
  return rows.map((r) => ({ ...r, detail: JSON.parse(r.detail) as Record<string, unknown> }));
}
