import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/main/db';
import { listStatuses, saveStatuses } from '../src/main/store/statuses';
import type { Status, StatusInput } from '../src/shared/types';

const dbs: DatabaseSync[] = [];
const fresh = () => {
  const db = openDb(join(mktempDir(), 'devflow.db'));
  dbs.push(db);
  return db;
};
const mktempDir = () => mkdtempSync(join(tmpdir(), 'devflow-statuses-'));
afterAll(() => {
  for (const db of dbs) db.close();
});

/** 把当前状态列表转成 StatusInput（key 规则：既有 id → `k<id>`） */
const toInput = (list: Status[]): StatusInput[] =>
  list.map((s) => ({
    key: `k${s.id}`,
    id: s.id,
    name: s.name,
    color: s.color,
    is_done: s.is_done,
    progress_enabled: s.progress_enabled,
    allowed_next: s.allowed_next.map((id) => `k${id}`),
  }));

describe('saveStatuses', () => {
  it('reorder/rename 后按新顺序返回，且保留 id 的状态 id 不变', () => {
    const db = fresh();
    const input = toInput(listStatuses(db)).reverse();
    input.forEach((i) => {
      if (i.name === '进行中') i.name = 'Doing';
    });
    const result = saveStatuses(db, input);
    expect(result.map((s) => s.name)).toEqual(['完成', '待验证', 'Doing', '待办']);
    expect(result.map((s) => s.position)).toEqual([1, 2, 3, 4]);
    expect(result.find((s) => s.name === '完成')?.id).toBe(4);
  });

  it('新增状态并把它加入既有 allowed_next', () => {
    const db = fresh();
    const input = toInput(listStatuses(db));
    input.find((i) => i.name === '待办')!.allowed_next = ['k2', 'blk'];
    input.push({ key: 'blk', name: '阻塞', color: null, is_done: false, progress_enabled: false, allowed_next: [] });
    const result = saveStatuses(db, input);
    const blocked = result.find((s) => s.name === '阻塞');
    expect(blocked).toBeDefined();
    expect(result.find((s) => s.name === '待办')?.allowed_next).toEqual([2, blocked!.id]);
  });

  it('删除状态时从其他状态 allowed_next 移除引用（悬空 key 被丢弃）', () => {
    const db = fresh();
    const input = toInput(listStatuses(db)).filter((i) => i.name !== '待验证');
    // 进行中.allowed_next 仍引用待验证的 key 'k3'
    const result = saveStatuses(db, input);
    expect(result.map((s) => s.name)).not.toContain('待验证');
    expect(result.find((s) => s.name === '进行中')?.allowed_next).toEqual([]);
  });

  it('删除仍挂任务的状态 → 抛错', () => {
    const db = fresh();
    db.prepare(
      'INSERT INTO tasks (title, status_id, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ).run('t', 3, '2026-12-02T00:00:00', '2026-12-02T00:00:00');
    const input = toInput(listStatuses(db)).filter((i) => i.name !== '待验证');
    expect(() => saveStatuses(db, input)).toThrow(/任务/);
  });

  it('重名（含 trim 后）→ 抛错', () => {
    const db = fresh();
    const input = toInput(listStatuses(db));
    input[1].name = ' A ';
    input[0].name = 'A';
    expect(() => saveStatuses(db, input)).toThrow(/重复/);
  });

  it('progress_enabled 随保存往返', () => {
    const db = fresh();
    let list = saveStatuses(db, toInput(listStatuses(db)));
    expect(list.every((s) => !s.progress_enabled)).toBe(true);

    const input = toInput(list);
    input.find((i) => i.name === '进行中')!.progress_enabled = true;
    list = saveStatuses(db, input);
    expect(list.find((s) => s.name === '进行中')?.progress_enabled).toBe(true);
    expect(list.find((s) => s.name === '待办')?.progress_enabled).toBe(false);
  });

  it('空列表 → 抛错；无 is_done → 抛错', () => {
    const db = fresh();
    expect(() => saveStatuses(db, [])).toThrow(/至少/);
    const input = toInput(listStatuses(db));
    input.forEach((i) => (i.is_done = false));
    expect(() => saveStatuses(db, input)).toThrow(/完成/);
  });

  it('换名腾位：一次保存中 A 改成 B 的旧名 → 成功（不受 UNIQUE 约束影响）', () => {
    const db = fresh();
    const input = toInput(listStatuses(db));
    // 待办(id1) → 改名为「进行中」（旧名将腾出）；进行中(id2) → 改名为「开发中」
    input.find((i) => i.id === 1)!.name = '进行中';
    input.find((i) => i.id === 2)!.name = '开发中';
    const result = saveStatuses(db, input);
    expect(result.map((s) => s.name).sort()).toEqual(['开发中', '完成', '进行中', '待验证'].sort());
    expect(new Set(result.map((s) => s.name)).size).toBe(4);
  });

  it('未知 id → 抛错（信任边界）', () => {
    const db = fresh();
    const input = toInput(listStatuses(db));
    input[0].id = 999;
    expect(() => saveStatuses(db, input)).toThrow(/未知/);
  });
});

describe('listStatuses', () => {
  it('按 position 升序返回，字段映射正确', () => {
    const db = fresh();
    const list = listStatuses(db);
    expect(list.map((s) => s.position)).toEqual([1, 2, 3, 4]);
    expect(list.find((s) => s.name === '完成')?.is_done).toBe(true);
    expect(list.find((s) => s.name === '待办')?.allowed_next).toEqual([2]);
  });
});
