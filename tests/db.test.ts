import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb, rowToStatus, type StatusRow } from '../src/main/db';

const dir = mkdtempSync(join(tmpdir(), 'devflow-db-'));
const dbPath = join(dir, 'devflow.db');
const dbs: DatabaseSync[] = [];
const fresh = () => {
  const db = openDb(dbPath);
  dbs.push(db);
  return db;
};

afterAll(() => {
  for (const db of dbs) db.close();
});

describe('openDb', () => {
  it('tables exist', () => {
    const db = fresh();
    const rows = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN ('statuses','tasks','settings')`)
      .all() as { name: string }[];
    expect(rows.map((r) => r.name).sort()).toEqual(['settings', 'statuses', 'tasks']);
  });

  it('seeds factory statuses', () => {
    const db = fresh();
    const rows = db.prepare('SELECT * FROM statuses ORDER BY position').all() as unknown as StatusRow[];
    const statuses = rows.map(rowToStatus);
    expect(statuses.map((s) => s.name)).toEqual(['待办', '进行中', '待验证', '完成']);
    expect(statuses.map((s) => s.position)).toEqual([1, 2, 3, 4]);
    expect(statuses.filter((s) => s.is_done)).toEqual([expect.objectContaining({ name: '完成' })]);
    expect(statuses.find((s) => s.name === '待办')?.allowed_next).toEqual([2]);
    expect(statuses.find((s) => s.name === '完成')?.allowed_next).toEqual([2]);
  });

  it('seeds default settings', () => {
    const db = fresh();
    const row = db.prepare(`SELECT value FROM settings WHERE key='reminder_lead_minutes'`).get() as { value: string };
    expect(row.value).toBe('1440');
  });

  it('旧库迁移：自动补 position/progress 列（statuses.progress_enabled、tasks.progress）', () => {
    // 手工建一个无 position 列的旧库
    const oldPath = join(mkdtempSync(join(tmpdir(), 'devflow-mig-')), 'old.db');
    const raw = new DatabaseSync(oldPath);
    raw.exec(
      `CREATE TABLE statuses (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, position INTEGER NOT NULL, color TEXT, is_done INTEGER NOT NULL DEFAULT 0, allowed_next TEXT NOT NULL DEFAULT '[]');
       CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status_id INTEGER NOT NULL REFERENCES statuses(id), start_at TEXT, due_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT, notified_upcoming INTEGER NOT NULL DEFAULT 0, notified_due INTEGER NOT NULL DEFAULT 0);
       CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
    );
    raw.prepare('INSERT INTO statuses (id,name,position,is_done,allowed_next) VALUES (?,?,?,?,?)').run(1, '待办', 1, 0, '[]');
    const ins = raw.prepare('INSERT INTO tasks (title,status_id,due_at,created_at,updated_at) VALUES (?,?,?,?,?)');
    ins.run('晚到期', 1, '2026-12-05T00:00:00', '2026-12-01T00:00:00', '2026-12-01T00:00:00');
    ins.run('早到期', 1, '2026-12-03T00:00:00', '2026-12-02T00:00:00', '2026-12-02T00:00:00');
    ins.run('无到期', 1, null, '2026-12-04T00:00:00', '2026-12-04T00:00:00');
    raw.close();

    const db = openDb(oldPath);
    const order = db.prepare('SELECT title FROM tasks ORDER BY position').all() as { title: string }[];
    expect(order.map((r) => r.title)).toEqual(['早到期', '晚到期', '无到期']);
    expect((db.prepare('SELECT progress_enabled FROM statuses WHERE id = 1').get() as { progress_enabled: number }).progress_enabled).toBe(0);
    expect((db.prepare('SELECT progress FROM tasks LIMIT 1').get() as { progress: number }).progress).toBe(0);
    expect((db.prepare('SELECT archived_at FROM tasks LIMIT 1').get() as { archived_at: unknown }).archived_at).toBeNull();
  });

  it('openDb 幂等：二次打开不报错不重 seed', () => {
    const db1 = fresh();
    dbs.splice(dbs.indexOf(db1), 1); // 测试内手动关闭，避免 afterAll 重复 close
    db1.close();
    const db2 = fresh();
    const count = (db2.prepare('SELECT COUNT(*) c FROM statuses').get() as { c: number }).c;
    const settingsCount = (db2.prepare('SELECT COUNT(*) c FROM settings').get() as { c: number }).c;
    expect(count).toBe(4);
    expect(settingsCount).toBe(1);
  });
});
