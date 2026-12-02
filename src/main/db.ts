import { DatabaseSync } from 'node:sqlite';
import type { Status, Task } from '../shared/types';

export interface StatusRow {
  id: number;
  name: string;
  position: number;
  color: string | null;
  is_done: number;
  progress_enabled: number;
  allowed_next: string;
}

export interface TaskRow {
  id: number;
  title: string;
  description: string;
  status_id: number;
  position: number;
  progress: number;
  archived_at: string | null;
  start_at: string | null;
  due_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  notified_upcoming: number;
  notified_due: number;
}

export function rowToStatus(r: StatusRow): Status {
  return {
    id: r.id,
    name: r.name,
    position: r.position,
    color: r.color,
    is_done: r.is_done === 1,
    progress_enabled: r.progress_enabled === 1,
    allowed_next: JSON.parse(r.allowed_next) as number[],
  };
}

export function rowToTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    status_id: r.status_id,
    position: r.position,
    progress: r.progress,
    archived_at: r.archived_at,
    start_at: r.start_at,
    due_at: r.due_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
    completed_at: r.completed_at,
    notified_upcoming: r.notified_upcoming === 1,
    notified_due: r.notified_due === 1,
  };
}

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS statuses (
      id           INTEGER PRIMARY KEY,
      name         TEXT NOT NULL UNIQUE,
      position     INTEGER NOT NULL,
      color        TEXT,
      is_done      INTEGER NOT NULL DEFAULT 0,
      progress_enabled INTEGER NOT NULL DEFAULT 0,
      allowed_next TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id                INTEGER PRIMARY KEY,
      title             TEXT NOT NULL,
      description       TEXT NOT NULL DEFAULT '',
      status_id         INTEGER NOT NULL REFERENCES statuses(id),
      position          INTEGER NOT NULL DEFAULT 0,
      progress          INTEGER NOT NULL DEFAULT 0,
      archived_at       TEXT,
      start_at          TEXT,
      due_at            TEXT,
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL,
      completed_at      TEXT,
      notified_upcoming INTEGER NOT NULL DEFAULT 0,
      notified_due      INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS task_events (
      id         INTEGER PRIMARY KEY,
      task_id    INTEGER NOT NULL,
      task_title TEXT NOT NULL,
      type       TEXT NOT NULL,
      detail     TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
  `);

  // 旧库迁移：无 position 列时补上，并按既有视觉顺序（到期升序、无到期排后）回填
  const cols = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'position')) {
    db.exec('ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0');
    const rows = db
      .prepare(
        'SELECT id, status_id FROM tasks ORDER BY status_id, due_at IS NULL, due_at, created_at',
      )
      .all() as { id: number; status_id: number }[];
    const next = new Map<number, number>();
    const upd = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
    for (const r of rows) {
      const p = (next.get(r.status_id) ?? 0) + 1;
      next.set(r.status_id, p);
      upd.run(p, r.id);
    }
  }

  // 旧库迁移：补 progress 相关列（独立于 position 迁移，逐列判断）
  {
    const stCols = db.prepare('PRAGMA table_info(statuses)').all() as { name: string }[];
    if (!stCols.some((c) => c.name === 'progress_enabled')) {
      db.exec('ALTER TABLE statuses ADD COLUMN progress_enabled INTEGER NOT NULL DEFAULT 0');
    }
    const tCols = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[];
    if (!tCols.some((c) => c.name === 'progress')) {
      db.exec('ALTER TABLE tasks ADD COLUMN progress INTEGER NOT NULL DEFAULT 0');
    }
    if (!tCols.some((c) => c.name === 'archived_at')) {
      db.exec('ALTER TABLE tasks ADD COLUMN archived_at TEXT');
    }
  }

  const statusCount = (db.prepare('SELECT COUNT(*) AS c FROM statuses').get() as { c: number }).c;
  if (statusCount === 0) {
    const insert = db.prepare(
      'INSERT INTO statuses (id, name, position, color, is_done, progress_enabled, allowed_next) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insert.run(1, '待办', 1, '#6b7280', 0, 0, JSON.stringify([2]));
    insert.run(2, '进行中', 2, '#2563eb', 0, 0, JSON.stringify([3]));
    insert.run(3, '待验证', 3, '#d97706', 0, 0, JSON.stringify([4]));
    insert.run(4, '完成', 4, '#16a34a', 1, 0, JSON.stringify([2]));
  }

  const settingsCount = (db.prepare('SELECT COUNT(*) AS c FROM settings').get() as { c: number }).c;
  if (settingsCount === 0) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('reminder_lead_minutes', '1440');
  }

  return db;
}
