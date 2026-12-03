import { BrowserWindow, Notification } from 'electron';
import type { ApiClient } from '../net/client';
import {
  findDueNotifications,
  notificationText,
  type ReminderTask,
} from './logic';
import { showReminderPopup } from './popup';

/**
 * 每分钟拉一次「指派给我的任务」（全部项目）→ 纯判定 → 逐条 ack + toast/弹窗。
 * 行为同 v1：只提醒自己的任务；断网静默跳过本轮。
 */
export function startTicker(
  client: ApiClient,
  getWin: () => BrowserWindow | null,
  onTick?: (overdueCount: number) => void,
): () => void {
  const tick = async () => {
    try {
      const my = await client.myTasks();
      const lead =
        Number((await client.getSettings())['reminder_lead_minutes']) || 1440;
      const now = new Date();
      const tasks: ReminderTask[] = my.map((m) => ({
        id: m.task.id,
        title: m.task.title,
        due_at: m.task.due_at ?? null,
        completed_at: m.task.completed_at ?? null,
        reminded_upcoming: m.reminded_upcoming,
        reminded_due: m.reminded_due,
      }));
      const openTask = (taskId: number) => {
        const win = getWin();
        if (!win) return;
        win.show();
        win.webContents.send('open-task', taskId); // 任务已删则 renderer 忽略
      };
      for (const n of findDueNotifications(tasks, now, lead)) {
        const task = tasks.find((t) => t.id === n.task_id);
        if (!task) continue;
        try {
          await client.ackReminder(n.task_id, n.kind);
        } catch {
          continue; // ack 失败就不打扰（下一轮重试）
        }
        const text = notificationText(task, n.kind, now);
        console.log(`[reminder] ${n.kind}: ${text}`);
        // 系统 toast 照发（能显示的机器上双保险），应用内弹窗保底
        const notif = new Notification({ title: 'DevFlow', body: text });
        notif.on('click', () => openTask(n.task_id));
        notif.show();
        showReminderPopup(text, n.task_id, openTask);
      }
      onTick?.(
        tasks.filter(
          (t) =>
            t.due_at &&
            !t.completed_at &&
            now.getTime() > new Date(t.due_at).getTime(),
        ).length,
      );
    } catch {
      // 离线/未登录：本轮跳过
    }
  };

  void tick();
  const timer = setInterval(tick, 60_000);
  return () => clearInterval(timer); // 登出时停表
}
