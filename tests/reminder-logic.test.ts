import { describe, expect, it } from 'vitest';
import {
  findDueNotifications,
  notificationText,
  type ReminderTask,
} from '../src/main/reminder/logic';

const NOW = new Date('2026-12-02T12:00:00');
const minutes = (n: number) => n * 60_000;
const iso = (msFromNow: number) =>
  new Date(NOW.getTime() + msFromNow).toISOString();

const task = (over: Partial<ReminderTask> = {}): ReminderTask => ({
  id: 1,
  title: '登录页 UI',
  due_at: iso(minutes(60)),
  completed_at: null,
  reminded_upcoming: false,
  reminded_due: false,
  ...over,
});

describe('findDueNotifications', () => {
  it('now == due-lead → upcoming', () => {
    // due 在 1440 分钟后，lead 1440 → 恰好进入窗口
    const result = findDueNotifications(
      [task({ due_at: iso(minutes(1440)) })],
      NOW,
      1440,
    );
    expect(result).toEqual([
      {
        task_id: 1,
        kind: 'upcoming',
        title: '登录页 UI',
        due_at: iso(minutes(1440)),
      },
    ]);
  });

  it('无 due_at / 已完成 / 已提醒过 → 跳过', () => {
    expect(findDueNotifications([task({ due_at: null })], NOW, 1440)).toEqual(
      [],
    );
    expect(
      findDueNotifications([task({ completed_at: iso(0) })], NOW, 1440),
    ).toEqual([]);
    expect(
      findDueNotifications([task({ reminded_upcoming: true })], NOW, 1440),
    ).toEqual([]);
    expect(
      findDueNotifications(
        [task({ due_at: iso(minutes(-30)), reminded_due: true })],
        NOW,
        1440,
      ),
    ).toEqual([]);
  });

  it('已逾期 → kind = due（不补发 upcoming）', () => {
    const result = findDueNotifications(
      [task({ due_at: iso(minutes(-30)) })],
      NOW,
      1440,
    );
    expect(result).toEqual([
      {
        task_id: 1,
        kind: 'due',
        title: '登录页 UI',
        due_at: iso(minutes(-30)),
      },
    ]);
  });

  it('多条任务各自判定', () => {
    const result = findDueNotifications(
      [
        task({ id: 1, due_at: iso(minutes(120)) }),
        task({ id: 2, due_at: iso(minutes(-10)) }),
        task({ id: 3, due_at: iso(minutes(3000)) }),
      ],
      NOW,
      1440,
    );
    expect(result.map((r) => r.task_id)).toEqual([1, 2]);
    expect(result.map((r) => r.kind)).toEqual(['upcoming', 'due']);
  });
});

describe('notificationText', () => {
  it('不足 1 小时用分钟，至少 1', () => {
    expect(
      notificationText(task({ due_at: iso(minutes(40)) }), 'upcoming', NOW),
    ).toBe('《登录页 UI》还有 40 分钟到期');
    expect(
      notificationText(task({ due_at: iso(minutes(0)) }), 'due', NOW),
    ).toContain('已逾期 1 分钟');
  });

  it('超过 1 小时用小时（四舍五入）', () => {
    expect(
      notificationText(task({ due_at: iso(minutes(90)) }), 'upcoming', NOW),
    ).toContain('1.5 小时');
  });
});
