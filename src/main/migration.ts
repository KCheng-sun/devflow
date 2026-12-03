import { existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ApiClient } from './net/client';
import { readConfig, writeConfig } from './net/config';

/**
 * v1 → v2 一次性迁移：本地 SQLite（单项目）搬到服务端新项目。
 * 幂等：config.pendingMigrationProject 记半成品，重试先删再重来；
 * 无本地库/已迁移直接跳过。归档任务不搬（v2 归档语义属服务端项目，手动恢复无对应输入）。
 */
export async function migrateV1Data(
  client: ApiClient,
  userDataDir: string,
): Promise<number | null> {
  const cfg = readConfig();
  if (cfg.migrated) return null;
  const dbPath = path.join(userDataDir, 'devflow.db');
  if (!existsSync(dbPath)) {
    writeConfig({ migrated: true });
    return null;
  }

  // 半成品清理：上次迁移中断留下的项目删掉重来
  const pending = cfg.pendingMigrationProject;
  if (pending != null) {
    try {
      await client.deleteProject(pending);
    } catch {
      // 项目已不存在/无权限：继续
    }
    writeConfig({ pendingMigrationProject: undefined });
  }

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const statuses = db
      .prepare('SELECT * FROM statuses ORDER BY position')
      .all() as Array<{
      id: number;
      name: string;
      position: number;
      color: string | null;
      is_done: number;
      progress_enabled: number;
      allowed_next: string;
    }>;
    const tasks = db
      .prepare(
        'SELECT * FROM tasks WHERE archived_at IS NULL ORDER BY status_id, position',
      )
      .all() as Array<{
      title: string;
      description: string;
      status_id: number;
      position: number;
      progress: number;
      start_at: string | null;
      due_at: string | null;
    }>;
    if (statuses.length === 0) {
      // 空库也算迁移完成
      writeConfig({ migrated: true });
      return null;
    }
    // shortcut: v1 允许零完成态（服务端必拒），挑一个补成完成态——名字带“完成”优先，否则取末位
    if (!statuses.some((s) => s.is_done === 1)) {
      const target =
        statuses.find(
          (s) => s.name.includes('完成') || s.name.includes('已'),
        ) ?? statuses[statuses.length - 1];
      target.is_done = 1;
    }

    const project = await client.createProject('我的看板（v1 迁移）');
    writeConfig({ pendingMigrationProject: project.id }); // 先记后搬：中断可重试

    // 整表保存：key 用 v1 id，服务端按数组序定 position；allowed_next 引同批次 key，服务端换成新 id
    const keyOf = (oldId: number) => `v${oldId}`;
    const saved = await client.saveStatuses(
      project.id,
      statuses.map((s) => ({
        key: keyOf(s.id),
        name: s.name,
        color: s.color ?? undefined,
        is_done: s.is_done === 1,
        progress_enabled: s.progress_enabled === 1,
        allowed_next: (JSON.parse(s.allowed_next) as number[]).map(keyOf),
      })),
    );
    // v1 状态 id → 服务端新 id（按 name+position 对齐，不依赖返回顺序）
    const idMap = new Map<number, number>();
    for (const old of statuses) {
      const match = saved.find(
        (s) => s.name === old.name && s.position === old.position,
      );
      if (match) idMap.set(old.id, match.id);
    }

    for (const t of tasks) {
      const statusId = idMap.get(t.status_id);
      if (statusId == null) continue; // 孤儿任务（状态已删）：跳过
      const created = await client.createTask(project.id, {
        title: t.title,
        description: t.description,
        status_id: statusId,
        assignee_id: 0, // 自己
        start_at: t.start_at ?? undefined,
        due_at: t.due_at ?? undefined,
      });
      if (t.progress > 0) await client.setProgress(created.id, t.progress);
    }

    writeConfig({
      migrated: true,
      pendingMigrationProject: undefined,
      lastProjectId: project.id,
    });
    return project.id;
  } finally {
    db.close();
  }
}
