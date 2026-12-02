import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/main/db';
import { createTask, listTasks, moveTask } from '../src/main/store/tasks';

const dbs: DatabaseSync[] = [];
const fresh = () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), 'devflow-move-')), 'devflow.db'));
  dbs.push(db);
  return db;
};
afterAll(() => {
  for (const db of dbs) db.close();
});

describe('moveTask', () => {
  it('合法相邻流转成功', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 1 });
    const moved = moveTask(db, t.id, 2); // 待办 → 进行中
    expect(moved.status_id).toBe(2);
    expect(moved.completed_at).toBeNull();
    expect(moved.updated_at >= t.updated_at).toBe(true);
  });

  it('非法目标抛错（待办 → 完成）', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 1 });
    expect(() => moveTask(db, t.id, 4)).toThrow(/流转/);
    expect(listTasks(db).find((x) => x.id === t.id)!.status_id).toBe(1);
  });

  it('进入完成态记 completed_at', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 3 }); // 待验证 → 完成
    const moved = moveTask(db, t.id, 4);
    expect(moved.status_id).toBe(4);
    expect(moved.completed_at).not.toBeNull();
  });

  it('从完成态回退清空 completed_at', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 3 });
    moveTask(db, t.id, 4);
    const back = moveTask(db, t.id, 2); // 完成 → 进行中（出厂回退规则）
    expect(back.status_id).toBe(2);
    expect(back.completed_at).toBeNull();
  });

  it('从完成态回退清空 completed_at，再进完成态重新记录时间', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 3 });
    const done1 = moveTask(db, t.id, 4);
    expect(done1.completed_at).not.toBeNull();
    const back = moveTask(db, t.id, 2); // 完成 → 进行中
    expect(back.completed_at).toBeNull();
    moveTask(db, back.id, 3); // 进行中 → 待验证
    const done2 = moveTask(db, back.id, 4); // 待验证 → 完成
    expect(done2.completed_at).not.toBeNull();
    expect(done2.completed_at! > done1.completed_at!).toBe(true);
  });

  it('目标为脏 allowed_next 中的已删 id 也不放行', () => {
    const db = fresh();
    const t = createTask(db, { title: 't', status_id: 1 });
    // 手工把待办的 allowed_next 改成不存在的 id（模拟脏数据）
    db.prepare('UPDATE statuses SET allowed_next = ? WHERE id = 1').run(JSON.stringify([999]));
    expect(() => moveTask(db, t.id, 999)).toThrow(/流转|状态/);
  });
});
