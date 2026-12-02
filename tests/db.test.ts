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
