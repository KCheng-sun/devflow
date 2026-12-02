import { describe, expect, it } from 'vitest';
import { findDueNotifications, notificationText } from '../src/main/reminder/logic';
import type { Task } from '../src/shared/types';

const NOW = new Date('2026-12-02T12:00:00');
const minutes = (n: number) => n * 60_000;
const iso = (msFromNow: number) => new Date(NOW.getTime() + msFromNow).toISOString();

const task = (over: Partial<Task> = {}): Task => ({
  id: 1,
  title: '登录页 UI',
  description: '',
  status_id: 1,
  position: 1,
  progress: 0,
  archived_at: null,
  start_at: null,
  due_at: iso(minutes(60)),
  created_at: NOW.toISOString(),
  updated_at: NOW.toISOString(),
  completed_at: null,
  notified_upcoming: false,
  notified_due: false,
  ...over,
});

describe('findDueNotifications', () => {
  it('now == due-lead → upcoming', () => {
    // due 在 1440 分钟后，lead 1440 → 恰好进入窗口
    const result = findDueNotifications([task({ due_at: iso(minutes(1440)) })], NOW, 1440);
    expect(result).toEqual([{ task_id: 1, kind: 'upcoming', title: '登录页 UI', due_at: iso(minutes(1440)) }]);
  });

  it('now > due 且未通知 → due', () => {
    const result = findDueNotifications([task({ due_at: iso(-minutes(30)) })], NOW, 1440);
    expect(result).toEqual([{ task_id: 1, kind: 'due', title: '登录页 UI', due_at: iso(-minutes(30)) }]);
  });

  it('已置位标志 → 不再返回', () => {
    const inWindow = task({ due_at: iso(minutes(1440)), notified_upcoming: true });
    expect(findDueNotifications([inWindow], NOW, 1440)).toEqual([]);
    const overdue = task({ due_at: iso(-minutes(30)), notified_due: true });
    expect(findDueNotifications([overdue], NOW, 1440)).toEqual([]);
  });

  it('无 due_at → 忽略', () => {
    expect(findDueNotifications([task({ due_at: null })], NOW, 1440)).toEqual([]);
  });

  it('now < due-lead → 空', () => {
    expect(findDueNotifications([task({ due_at: iso(minutes(2000)) })], NOW, 1440)).toEqual([]);
  });

  it('边界外一分钟 → 空', () => {
    // 窗口开启前 1 分钟
    expect(findDueNotifications([task({ due_at: iso(minutes(1441)) })], NOW, 1440)).toEqual([]);
  });

  it('已逾期但 upcoming 未通知 → 只发 due，不补发 upcoming', () => {
    const result = findDueNotifications([task({ due_at: iso(-minutes(30)) })], NOW, 1440);
    expect(result.map((r) => r.kind)).toEqual(['due']);
  });
});

describe('notificationText', () => {
  it('临期：≥1 小时用小时，不足 1 小时用分钟', () => {
    const t = task({ due_at: iso(minutes(150)) }); // 2.5h → 3
    expect(notificationText(t, 'upcoming', NOW)).toBe('《登录页 UI》还有 3 小时到期');
    const t5 = task({ due_at: iso(minutes(5)) });
    expect(notificationText(t5, 'upcoming', NOW)).toBe('《登录页 UI》还有 5 分钟到期');
  });

  it('逾期：≥1 小时用小时，不足 1 小时用分钟', () => {
    const t1 = task({ due_at: iso(-minutes(90)) });
    expect(notificationText(t1, 'due', NOW)).toBe('《登录页 UI》已逾期 2 小时');
    const t2 = task({ due_at: iso(-minutes(10)) });
    expect(notificationText(t2, 'due', NOW)).toBe('《登录页 UI》已逾期 10 分钟');
  });
});
