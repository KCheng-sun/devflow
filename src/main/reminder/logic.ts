import type { DueNotif, Task } from '../../shared/types';

/**
 * 纯判定：哪些任务该发通知。规则：
 * - now > due（已逾期）：kind = due（不补发 upcoming，逾期文案已覆盖）
 * - now >= due - lead（临期窗口内）：kind = upcoming
 * - 对应 notified 标志已置位则跳过；无 due_at 忽略
 */
export function findDueNotifications(tasks: Task[], now: Date, leadMinutes: number): DueNotif[] {
  const result: DueNotif[] = [];
  for (const t of tasks) {
    if (!t.due_at) continue;
    const due = new Date(t.due_at).getTime();
    const nowMs = now.getTime();
    if (nowMs > due) {
      if (!t.notified_due) result.push({ task_id: t.id, kind: 'due', title: t.title, due_at: t.due_at });
    } else if (nowMs >= due - leadMinutes * 60_000) {
      if (!t.notified_upcoming) result.push({ task_id: t.id, kind: 'upcoming', title: t.title, due_at: t.due_at });
    }
  }
  return result;
}

/** 「《标题》还有 X 小时到期」/「《标题》已逾期 X 小时」，X 四舍五入、不足 1 显示 1 */
export function notificationText(task: Task, kind: 'upcoming' | 'due', now: Date): string {
  const due = new Date(task.due_at!).getTime();
  const diffHours = Math.abs(due - now.getTime()) / 3_600_000;
  const hours = Math.max(1, Math.round(diffHours));
  return kind === 'upcoming' ? `《${task.title}》还有 ${hours} 小时到期` : `《${task.title}》已逾期 ${hours} 小时`;
}
