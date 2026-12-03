import { describe, expect, it } from 'vitest';
import { groupTasks } from '../src/renderer/board';
import type { Status, Task } from '../src/shared/api-types';

const status = (id: number, position: number, name = `S${id}`): Status => ({
  id,
  name,
  position,
  color: undefined,
  is_done: false,
  progress_enabled: false,
  allowed_next: [],
});

const task = (
  id: number,
  status_id: number,
  over: Partial<Task> = {},
): Task => ({
  id,
  project_id: 1,
  title: `T${id}`,
  description: '',
  status_id,
  assignee_id: 1,
  assignee_username: 'me',
  created_by: 1,
  position: id,
  progress: 0,
  archived_at: undefined,
  start_at: undefined,
  due_at: undefined,
  created_at: '2026-12-01T00:00:00',
  updated_at: '2026-12-01T00:00:00',
  completed_at: undefined,
  ...over,
});

describe('groupTasks', () => {
  it('列按 status.position 排序；列内按任务 position 升序', () => {
    const statuses = [status(1, 2), status(2, 1), status(3, 3)];
    const result = groupTasks(
      [task(1, 1, { position: 3 }), task(2, 1, { position: 1 }), task(3, 2)],
      statuses,
    );
    expect(result.map((c) => c.status.id)).toEqual([2, 1, 3]);
    expect(result[1].tasks.map((t) => t.id)).toEqual([2, 1]);
  });

  it('列内排序由 position 决定（不再按到期时间）', () => {
    const result = groupTasks(
      [
        task(1, 1, { position: 1, due_at: '2026-12-05T10:00:00' }),
        task(2, 1, { position: 2, due_at: '2026-12-03T10:00:00' }),
        task(3, 1, { position: 3 }),
        task(4, 1, { position: 4 }),
      ],
      [status(1, 1)],
    );
    expect(result[0].tasks.map((t) => t.id)).toEqual([1, 2, 3, 4]);
  });

  it('空状态也生成空列', () => {
    const result = groupTasks([], [status(1, 1)]);
    expect(result).toHaveLength(1);
    expect(result[0].tasks).toEqual([]);
  });
});
