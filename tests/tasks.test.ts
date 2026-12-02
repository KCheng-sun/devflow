import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/main/db';
import { createTask, deleteTask, listTasks, markNotified, moveTask, reorderTasks, setProgress, updateTask } from '../src/main/store/tasks';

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

  it('新建任务排在列内末尾；移动进新状态也排末尾；reorder 重排', () => {
    const db = fresh();
    const a = createTask(db, { title: 'a', status_id: 1 });
    const b = createTask(db, { title: 'b', status_id: 1 });
    expect(a.position).toBe(1);
    expect(b.position).toBe(2);

    const moved = moveTask(db, a.id, 2); // 待办 → 进行中：列末尾
    expect(moved.status_id).toBe(2);
    expect(moved.position).toBe(1); // 进行中原本为空

    const c = createTask(db, { title: 'c', status_id: 2 });
    expect(c.position).toBe(2); // a=1, c=2

    // 手工重排：c 在前 a 在后
    reorderTasks(db, 2, [c.id, a.id]);
    expect(listTasks(db).filter((t) => t.status_id === 2).map((t) => t.id)).toEqual([c.id, a.id]);

    // 从完成态回退到进行中 → 排在末尾
    const d = createTask(db, { title: 'd', status_id: 3 }); // 待验证
    moveTask(db, d.id, 4); // 待验证 → 完成
    const back = moveTask(db, d.id, 2); // 完成 → 进行中（回退）
    expect(back.position).toBe(3); // c=1, a=2, d=3
  });

  it('reorder 拒绝不属于该状态的任务', () => {
    const db = fresh();
    const a = createTask(db, { title: 'a', status_id: 1 });
    const b = createTask(db, { title: 'b', status_id: 2 });
    expect(() => reorderTasks(db, 1, [a.id, b.id])).toThrow(/状态/);
  });

  it('setProgress 夹取 0-100，未启用进度时改值不动列', () => {
    const db = fresh();
    const t = createTask(db, { title: 'a', status_id: 2 });
    expect(t.progress).toBe(0);
    expect(setProgress(db, t.id, 150).progress).toBe(100);
    expect(setProgress(db, t.id, -5).progress).toBe(0);
    const p100 = setProgress(db, t.id, 100);
    expect(p100.progress).toBe(100);
    expect(p100.status_id).toBe(2); // 未配置 progress_enabled，停在原地
  });

  it('progress 100 在启用进度的状态自动流转到列序最前目标并清零', () => {
    const db = fresh();
    db.exec("UPDATE statuses SET progress_enabled = 1 WHERE id = 2"); // 进行中→待验证
    const t = createTask(db, { title: 'a', status_id: 2 });
    const moved = setProgress(db, t.id, 100);
    expect(moved.status_id).toBe(3); // 待验证
    expect(moved.progress).toBe(0);
    expect(moved.completed_at).toBeNull();
  });

  it('启用进度但无流转目标时停在 100；moveTask 换列清零 progress', () => {
    const db = fresh();
    db.exec("UPDATE statuses SET progress_enabled = 1, allowed_next = '[]' WHERE id = 1");
    const t = createTask(db, { title: 'a', status_id: 1 });
    expect(setProgress(db, t.id, 100).status_id).toBe(1); // 无处可去

    db.exec("UPDATE statuses SET progress_enabled = 1 WHERE id = 2");
    const t2 = createTask(db, { title: 'b', status_id: 2 });
    setProgress(db, t2.id, 60);
    const moved = moveTask(db, t2.id, 3); // 手动拖到待验证
    expect(moved.progress).toBe(0);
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
