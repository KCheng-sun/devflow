import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { migrateV1Data } from '../src/main/migration';
import type { ApiClient } from '../src/main/net/client';
import { initPersistence, writeConfig } from '../src/main/net/config';

/** v1 → v2 迁移：key 映射 / 幂等 / 半成品清理。用假 ApiClient 验状态调用序列 */
/** 每用例独立目录（Windows 文件锁 + 残留隔离） */
function freshDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'devflow-mig-'));
}
function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

function seedV1Db(dir: string): string {
  const db = new DatabaseSync(path.join(dir, 'devflow.db'));
  db.exec(`CREATE TABLE statuses (
    id INTEGER PRIMARY KEY, name TEXT, position INTEGER, color TEXT,
    is_done INTEGER, progress_enabled INTEGER, allowed_next TEXT)`);
  db.exec(`CREATE TABLE tasks (
    id INTEGER PRIMARY KEY, title TEXT, description TEXT, status_id INTEGER, position INTEGER,
    progress INTEGER, archived_at TEXT, start_at TEXT, due_at TEXT, created_at TEXT, updated_at TEXT,
    completed_at TEXT, notified_upcoming INTEGER, notified_due INTEGER)`);
  db.prepare(
    'INSERT INTO statuses (name, position, color, is_done, progress_enabled, allowed_next) VALUES (?,?,?,?,?,?)',
  ).run('待办', 1, null, 0, 0, JSON.stringify([2]));
  db.prepare(
    'INSERT INTO statuses (name, position, color, is_done, progress_enabled, allowed_next) VALUES (?,?,?,?,?,?)',
  ).run('完成', 2, '#0a0', 1, 0, '[]');
  const ins = db.prepare(
    'INSERT INTO tasks (title, description, status_id, position, progress, start_at, due_at) VALUES (?,?,?,?,?,?,?)',
  );
  ins.run('任务A', '详情', 1, 1, 30, null, '2026-12-05T10:00:00Z');
  ins.run('任务B', '', 1, 2, 0, null, null);
  ins.run('已归档的旧任务', '', 1, 3, 0, null, null); // 归档任务不搬
  db.prepare('UPDATE tasks SET archived_at = ? WHERE title = ?').run(
    '2026-12-01T00:00:00Z',
    '已归档的旧任务',
  );
  db.close();
  return path.join(dir, 'devflow.db');
}

/** 假 client：记录调用并回可控数据 */
function fakeClient(over: Partial<Record<string, unknown>> = {}) {
  const calls: Array<{ m: string; args: unknown[] }> = [];
  let statusSeq = 100;
  const wrap = <T extends Record<string, (...a: never[]) => unknown>>(
    obj: T,
  ): T =>
    Object.fromEntries(
      Object.entries(obj).map(([k, fn]) => [
        k,
        (...args: never[]) => {
          calls.push({ m: k, args });
          return fn(...args);
        },
      ]),
    ) as T;
  const client = wrap({
    createProject: (name: string) => ({ id: 7, name, role: 'owner' }),
    saveStatuses: (
      _pid: number,
      input: Array<{ key: string; name: string; allowed_next: string[] }>,
    ) => {
      statusSeq += 10;
      return input.map((it, i) => ({
        id: statusSeq + i,
        name: it.name,
        position: i + 1,
        color: null,
        is_done: false,
        progress_enabled: false,
        allowed_next: it.allowed_next,
      }));
    },
    createTask: (_pid: number, input: { title: string }) => ({
      id: input.title.length,
      ...input,
    }),
    setProgress: (_id: number, p: number) => ({ progress: p }),
    deleteProject: (id: number) => {
      if (over.deleted === false) throw new Error('项目不存在');
      return undefined;
    },
    ...over,
  }) as unknown as ApiClient; // 只实现迁移用到的子集
  return { client, calls };
}

let cfgDir = ''; // config.json 所在（每用例重置）
beforeEach(() => {
  // config 写进临时目录，别污染仓库根
  cfgDir = freshDir();
  initPersistence(cfgDir, undefined); // 测试：明文兜底
  writeConfig({
    migrated: undefined,
    pendingMigrationProject: undefined,
    lastProjectId: undefined,
  });
});
afterEach(() => {
  if (cfgDir) cleanup(cfgDir);
});

describe('migrateV1Data', () => {
  it('搬状态与未归档任务；progress 恢复；config 落 migrated+lastProjectId', async () => {
    const dir = freshDir();
    seedV1Db(dir);
    const { client, calls } = fakeClient();
    const pid = await migrateV1Data(client, dir);
    cleanup(dir);
    expect(pid).toBe(7);
    const save = calls.find((c) => c.m === 'saveStatuses')!;
    // allowed_next 引 key（服务端换 id）；两次保存任务 A/B 且无归档任务
    expect(save.args[1]).toEqual([
      expect.objectContaining({ key: 'v1', allowed_next: ['v2'] }),
      expect.objectContaining({ key: 'v2', allowed_next: [] }),
    ]);
    const created = calls
      .filter((c) => c.m === 'createTask')
      .map((c) => (c.args[1] as { title: string }).title);
    expect(created).toEqual(['任务A', '任务B']);
    expect(calls.filter((c) => c.m === 'setProgress')).toEqual([
      { m: 'setProgress', args: [3, 30] },
    ]);
    const { readConfig } = await import('../src/main/net/config');
    expect(readConfig().migrated).toBe(true);
    expect(readConfig().lastProjectId).toBe(7);
  });

  it('无本地库 → 只标记 migrated', async () => {
    const { client, calls } = fakeClient();
    const dir = freshDir();
    const pid = await migrateV1Data(client, dir);
    cleanup(dir);
    expect(pid).toBeNull();
    expect(calls.map((c) => c.m)).toEqual([]);
    const { readConfig } = await import('../src/main/net/config');
    expect(readConfig().migrated).toBe(true);
  });

  it('半成品：先删 pending 项目再重搬', async () => {
    const dir = freshDir();
    seedV1Db(dir);
    writeConfig({ pendingMigrationProject: 66 });
    const { client, calls } = fakeClient();
    const pid = await migrateV1Data(client, dir);
    cleanup(dir);
    expect(pid).toBe(7);
    expect(calls[0]).toEqual({ m: 'deleteProject', args: [66] });
  });

  it('已迁移 → 直接跳过', async () => {
    const dir = freshDir();
    seedV1Db(dir);
    writeConfig({ migrated: true });
    const { client, calls } = fakeClient();
    expect(await migrateV1Data(client, dir)).toBeNull();
    cleanup(dir);
    expect(calls).toEqual([]);
  });

  it('中途失败 → pendingMigrationProject 已记，可重试', async () => {
    const dir = freshDir();
    seedV1Db(dir);
    let fail = true;
    const { client } = fakeClient({
      createTask: (pid: number, input: { title: string }) => {
        if (fail && input.title === '任务B') throw new Error('boom');
        return { id: 1, ...input, project_id: pid };
      },
    });
    await expect(migrateV1Data(client, dir)).rejects.toThrow('boom');
    const { readConfig } = await import('../src/main/net/config');
    expect(readConfig().pendingMigrationProject).toBe(7);
    expect(readConfig().migrated).toBeUndefined();
    fail = false;
    await expect(migrateV1Data(client, dir)).resolves.toBe(7);
    expect(readConfig().migrated).toBe(true);
    cleanup(dir);
  });
});
