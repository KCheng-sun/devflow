import type { DatabaseSync } from 'node:sqlite';
import { rowToStatus, type StatusRow } from '../db';
import type { Status, StatusInput } from '../../shared/types';

export function listStatuses(db: DatabaseSync): Status[] {
  const rows = db.prepare('SELECT * FROM statuses ORDER BY position').all() as unknown as StatusRow[];
  return rows.map(rowToStatus);
}

export function saveStatuses(db: DatabaseSync, input: StatusInput[]): Status[] {
  // ① 全量校验
  if (input.length === 0) throw new Error('至少需要一个状态');
  const names = input.map((i) => i.name.trim());
  if (names.some((n) => n === '')) throw new Error('状态名不能为空');
  if (new Set(names).size !== names.length) throw new Error('状态名不能重复');
  if (!input.some((i) => i.is_done)) throw new Error('至少需要一个完成态状态');

  const dbRows = db.prepare('SELECT * FROM statuses').all() as unknown as StatusRow[];
  const dbIds = new Set(dbRows.map((r) => r.id));
  for (const item of input) {
    if (item.id !== undefined && !dbIds.has(item.id)) throw new Error(`未知状态 id: ${item.id}`);
  }
  const keptIds = new Set(input.flatMap((i) => (i.id !== undefined ? [i.id] : [])));
  for (const row of dbRows) {
    if (keptIds.has(row.id)) continue;
    const c = (db.prepare('SELECT COUNT(*) AS c FROM tasks WHERE status_id = ?').get(row.id) as { c: number }).c;
    if (c > 0) throw new Error(`状态「${row.name}」上还有 ${c} 个任务，不能删除`);
  }

  // ② upsert，构建 key→id 映射
  const keyToId = new Map<string, number>();
  const update = db.prepare('UPDATE statuses SET name = ?, position = ?, color = ?, is_done = ?, progress_enabled = ? WHERE id = ?');
  const insert = db.prepare(
    'INSERT INTO statuses (name, position, color, is_done, progress_enabled, allowed_next) VALUES (?, ?, ?, ?, ?, ?)',
  );

  db.exec('BEGIN');
  try {
    // 两阶段写入名字：先写临时名避免逐行 UPDATE 撞 UNIQUE（换名腾位场景），再回写真名
    const realNames: { id: number; name: string }[] = [];
    input.forEach((item, idx) => {
      const tempName = `__tmp_${idx}__`;
      const pos = idx + 1;
      if (item.id !== undefined) {
        update.run(tempName, pos, item.color, item.is_done ? 1 : 0, item.progress_enabled ? 1 : 0, item.id);
        keyToId.set(item.key, item.id);
        realNames.push({ id: item.id, name: item.name.trim() });
      } else {
        const r = insert.run(tempName, pos, item.color, item.is_done ? 1 : 0, item.progress_enabled ? 1 : 0, '[]');
        const newId = Number(r.lastInsertRowid);
        keyToId.set(item.key, newId);
        realNames.push({ id: newId, name: item.name.trim() });
      }
    });
    const writeName = db.prepare('UPDATE statuses SET name = ? WHERE id = ?');
    for (const { id, name } of realNames) writeName.run(name, id);

    // ③ 二遍回写 allowed_next（悬空 key 丢弃 = 删除状态时清理引用）
    const writeNext = db.prepare('UPDATE statuses SET allowed_next = ? WHERE id = ?');
    for (const item of input) {
      const ids = item.allowed_next
        .map((k) => keyToId.get(k))
        .filter((v): v is number => v !== undefined);
      const selfId = keyToId.get(item.key);
      if (selfId !== undefined) writeNext.run(JSON.stringify(ids), selfId);
    }

    // ④ 删除不在最终集合中的行（既有保留 id + 新插入 id）
    const finalIds = [...new Set(keyToId.values())];
    if (finalIds.length > 0) {
      const placeholders = finalIds.map(() => '?').join(', ');
      db.prepare(`DELETE FROM statuses WHERE id NOT IN (${placeholders})`).run(...finalIds);
    } else {
      db.prepare('DELETE FROM statuses').run();
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return listStatuses(db);
}
