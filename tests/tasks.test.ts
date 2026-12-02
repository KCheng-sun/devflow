import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/main/db';
import { createTask, deleteTask, listTasks, markNotified, updateTask } from '../src/main/store/tasks';

const dbs: DatabaseSync[] = [];
const fresh = () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), 'devflow-tasks-')), 'devflow.db'));
  dbs.push(db);
  return db;
};
afterAll(() => {
  for (const db of dbs) db.close();
});

describe('task crud', () => {
  it('创建/列出/更新/删除往返', () => {
    const db = fresh();
    const t = createTask(db, {
      title: '登录页 UI',
      description: '含暗色模式',
      status_id: 1,
      start_at: '2026-12-01T09:00:00',
      due_at: '2026-12-05T18:00:00',
    });
    expect(t.id).toBeGreaterThan(0);
    expect(t.title).toBe('登录页 UI');
    expect(t.notified_upcoming).toBe(false);
    expect(t.notified_due).toBe(false);
    expect(listTasks(db).map((x) => x.id)).toContain(t.id);

    const updated = updateTask(db, t.id, { title: '登录页 UI v2', due_at: '2026-12-06T18:00:00' });
    expect(updated.title).toBe('登录页 UI v2');
    expect(updated.due_at).toBe('2026-12-06T18:00:00');
    expect(updated.updated_at >= t.updated_at).toBe(true);

    deleteTask(db, t.id);
    expect(listTasks(db).map((x) => x.id)).not.toContain(t.id);
  });

  it('空标题/纯空格 → 抛错（create 与 update）', () => {
    const db = fresh();
    expect(() => createTask(db, { title: '   ', status_id: 1 })).toThrow(/标题/);
    const t = createTask(db, { title: 't', status_id: 1 });
    expect(() => updateTask(db, t.id, { title: '' })).toThrow(/标题/);
  });

  it('due 早于 start → 抛错（create 与 update）', () => {
    const db = fresh();
    expect(() =>
      createTask(db, { title: 't', status_id: 1, start_at: '2026-12-05T00:00:00', due_at: '2026-12-04T00:00:00' }),
    ).toThrow(/截止/);
    const t = createTask(db, { title: 't', status_id: 1, start_at: '2026-12-05T00:00:00' });
    expect(() => updateTask(db, t.id, { due_at: '2026-12-04T12:00:00' })).toThrow(/截止/);
  });

  it('status_id 不存在 → 抛错', () => {
    const db = fresh();
    expect(() => createTask(db, { title: 't', status_id: 999 })).toThrow(/状态/);
  });

  it('update 携带 status_id → 抛错', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 1 });
    expect(() => updateTask(db, t.id, { status_id: 2 } as never)).toThrow(/status_id/);
  });

  it('改 due_at 重置 notified 标志；不改则保留', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 1, due_at: '2026-12-05T00:00:00' });
    markNotified(db, t.id, 'upcoming');
    markNotified(db, t.id, 'due');

    const kept = updateTask(db, t.id, { title: '改名' });
    expect(kept.notified_upcoming).toBe(true);
    expect(kept.notified_due).toBe(true);

    const reset = updateTask(db, t.id, { due_at: '2026-12-10T00:00:00' });
    expect(reset.notified_upcoming).toBe(false);
    expect(reset.notified_due).toBe(false);
  });

  it('markNotified 置位对应列', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 1 });
    markNotified(db, t.id, 'upcoming');
    let row = listTasks(db).find((x) => x.id === t.id)!;
    expect(row.notified_upcoming).toBe(true);
    expect(row.notified_due).toBe(false);
    markNotified(db, t.id, 'due');
    row = listTasks(db).find((x) => x.id === t.id)!;
    expect(row.notified_due).toBe(true);
  });
});
