import { describe, expect, it } from 'vitest';
import { groupTasks } from '../src/renderer/board';
import type { Status, Task } from '../src/shared/types';

const status = (id: number, position: number, name = `S${id}`): Status => ({
  id,
  name,
  position,
  color: null,
  is_done: false,
  allowed_next: [],
});

const task = (id: number, status_id: number, over: Partial<Task> = {}): Task => ({
  id,
  title: `T${id}`,
  description: '',
  status_id,
  start_at: null,
  due_at: null,
  created_at: '2026-12-01T00:00:00',
  updated_at: '2026-12-01T00:00:00',
  completed_at: null,
  notified_upcoming: false,
  notified_due: false,
  ...over,
});

describe('groupTasks', () => {
  it('列按 status.position 排序', () => {
    const statuses = [status(1, 2), status(2, 1), status(3, 3)];
    const result = groupTasks([task(1, 1)], statuses);
    expect(result.map((c) => c.status.id)).toEqual([2, 1, 3]);
  });

  it('列内 due_at 升序，null 在最后按 created_at 升序', () => {
    const result = groupTasks(
      [
        task(1, 1, { due_at: '2026-12-05T10:00:00' }),
        task(2, 1, { due_at: '2026-12-03T10:00:00' }),
        task(3, 1, { created_at: '2026-12-02T00:00:00' }),
        task(4, 1, { created_at: '2026-12-01T12:00:00' }),
      ],
      [status(1, 1)],
    );
    expect(result[0].tasks.map((t) => t.id)).toEqual([2, 1, 4, 3]);
  });

  it('空状态也生成空列', () => {
    const result = groupTasks([], [status(1, 1)]);
    expect(result).toHaveLength(1);
    expect(result[0].tasks).toEqual([]);
  });
});
