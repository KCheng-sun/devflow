/** 提醒判定的最小输入（MyTask 展平）；completed_at 非空 = 处于完成态（服务端不变式） */
export interface ReminderTask {
  id: number;
  title: string;
  due_at: string | null;
  completed_at: string | null;
  reminded_upcoming: boolean;
  reminded_due: boolean;
}

export interface DueNotif {
  task_id: number;
  kind: 'upcoming' | 'due';
  title: string;
  due_at: string;
}

/**
 * 纯判定：哪些任务该发通知。规则：
 * - now > due（已逾期）：kind = due（不补发 upcoming，逾期文案已覆盖）
 * - now >= due - lead（临期窗口内）：kind = upcoming
 * - 对应 reminded 标志已置位则跳过；无 due_at / 已完成忽略
 */
export function findDueNotifications(
  tasks: ReminderTask[],
  now: Date,
  leadMinutes: number,
): DueNotif[] {
  const result: DueNotif[] = [];
  for (const t of tasks) {
    if (!t.due_at || t.completed_at) continue;
    const due = new Date(t.due_at).getTime();
    const nowMs = now.getTime();
    if (nowMs > due) {
      if (!t.reminded_due)
        result.push({
          task_id: t.id,
          kind: 'due',
          title: t.title,
          due_at: t.due_at,
        });
    } else if (nowMs >= due - leadMinutes * 60_000) {
      if (!t.reminded_upcoming)
        result.push({
          task_id: t.id,
          kind: 'upcoming',
          title: t.title,
          due_at: t.due_at,
        });
    }
  }
  return result;
}

/** 「《标题》还有 X 分钟/小时到期」/「已逾期 X 分钟/小时」：不足 1 小时用分钟；小时取一位小数 */
export function notificationText(
  task: Pick<ReminderTask, 'title' | 'due_at'>,
  kind: 'upcoming' | 'due',
  now: Date,
): string {
  const due = new Date(task.due_at!).getTime();
  const diffMinutes = Math.round(Math.abs(due - now.getTime()) / 60_000);
  const text =
    diffMinutes < 60
      ? `${Math.max(1, diffMinutes)} 分钟`
      : `${(Math.max(60, diffMinutes) / 60).toFixed(1).replace(/\.0$/, '')} 小时`;
  return kind === 'upcoming'
    ? `《${task.title}》还有 ${text}到期`
    : `《${task.title}》已逾期 ${text}`;
}
