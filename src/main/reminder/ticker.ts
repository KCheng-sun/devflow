import { BrowserWindow, Notification } from 'electron';
import type { DatabaseSync } from 'node:sqlite';
import { findDueNotifications, notificationText } from './logic';
import { listStatuses } from '../store/statuses';
import { getSetting } from '../store/settings';
import { listTasks, markNotified } from '../store/tasks';
import type { Task } from '../../shared/types';

/** 每分钟扫描一次：已完成任务不提醒 */
function activeTasks(db: DatabaseSync): Task[] {
  const doneIds = new Set(listStatuses(db).filter((s) => s.is_done).map((s) => s.id));
  return listTasks(db).filter((t) => !doneIds.has(t.status_id));
}

export function startTicker(
  db: DatabaseSync,
  getWin: () => BrowserWindow | null,
  onTick?: (overdueCount: number) => void,
): void {
  const tick = () => {
    const tasks = activeTasks(db);
    const lead = Number(getSetting(db, 'reminder_lead_minutes', '1440')) || 1440;
    const now = new Date();
    for (const n of findDueNotifications(tasks, now, lead)) {
      const task = tasks.find((t) => t.id === n.task_id);
      if (!task) continue;
      markNotified(db, task.id, n.kind);
      console.log(`[reminder] ${n.kind}: ${notificationText(task, n.kind, now)}`);
      const notif = new Notification({ title: 'devflow', body: notificationText(task, n.kind, now) });
      notif.on('click', () => {
        const win = getWin();
        if (!win) return;
        win.show();
        win.webContents.send('open-task', task.id); // 任务已删则 renderer 忽略
      });
      notif.show();
    }
    onTick?.(tasks.filter((t) => t.due_at && now.getTime() > new Date(t.due_at).getTime()).length);
  };

  tick();
  setInterval(tick, 60_000);
}
