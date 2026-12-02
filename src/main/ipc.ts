import { app, ipcMain } from 'electron';
import type { DatabaseSync } from 'node:sqlite';
import { getSetting, setSetting } from './store/settings';
import { listStatuses, saveStatuses } from './store/statuses';
import { archiveTasks, createTask, deleteTask, listArchived, listArchivedPage, listTasks, listTasksByStatus, markNotified, moveTask, reorderTasks, setProgress, unarchiveTask, updateTask } from './store/tasks';
import { generateReport } from './report/generate';
import type { PeriodKind } from './report/prompt';
import type { StatusInput, TaskCreate, TaskPatch } from '../shared/types';

/** 薄胶水：handle 直接调 store，store 抛的 Error 经 invoke 变成 renderer 侧 rejection */
export function registerIpc(db: DatabaseSync): void {
  ipcMain.handle('tasks:List', () => listTasks(db));
  ipcMain.handle('tasks:Create', (_e, input: TaskCreate) => createTask(db, input));
  ipcMain.handle('tasks:Update', (_e, id: number, patch: TaskPatch) => updateTask(db, id, patch));
  ipcMain.handle('tasks:Delete', (_e, id: number) => {
    deleteTask(db, id);
    return true;
  });
  ipcMain.handle('tasks:Move', (_e, id: number, targetStatusId: number) => moveTask(db, id, targetStatusId));
  ipcMain.handle('tasks:Reorder', (_e, statusId: number, orderedIds: number[]) => {
    reorderTasks(db, statusId, orderedIds);
    return true;
  });
  ipcMain.handle('tasks:SetProgress', (_e, id: number, progress: number) => setProgress(db, id, progress));
  ipcMain.handle('tasks:Archive', (_e, ids: number[]) => {
    archiveTasks(db, ids);
    return true;
  });
  ipcMain.handle('tasks:ListArchived', () => listArchived(db));
  ipcMain.handle('tasks:ListArchivedPage', (_e, offset: number, limit: number) => listArchivedPage(db, offset, limit));
  ipcMain.handle('tasks:Page', (_e, statusId: number, offset: number, limit: number) =>
    listTasksByStatus(db, statusId, offset, limit),
  );
  ipcMain.handle('tasks:Unarchive', (_e, id: number, targetStatusId: number) => unarchiveTask(db, id, targetStatusId));
  ipcMain.handle('report:Generate', async (_e, kind: PeriodKind, custom: { from: string; to: string } | null) => {
    const llm = {
      baseUrl: getSetting(db, 'llm_base_url', 'https://api.deepseek.com'),
      apiKey: getSetting(db, 'llm_api_key', ''),
      model: getSetting(db, 'llm_model', 'deepseek-chat'),
      template: getSetting(db, 'llm_report_template', ''),
    };
    return generateReport(db, llm, kind, custom ?? undefined);
  });
  ipcMain.handle('statuses:List', () => listStatuses(db));
  ipcMain.handle('statuses:Save', (_e, input: StatusInput[]) => saveStatuses(db, input));
  ipcMain.handle('settings:Get', (_e, key: string, fallback: string) => getSetting(db, key, fallback));
  ipcMain.handle('settings:Set', (_e, key: string, value: string) => {
    setSetting(db, key, value);
    return true;
  });
  ipcMain.handle('settings:GetAutostart', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('settings:SetAutostart', (_e, enabled: boolean) => {
    app.setLoginItemSettings({ openAtLogin: enabled });
    return true;
  });
  // Task 8 的 ticker 消费（提前注册，避免 preload 再改）
  ipcMain.handle('reminder:MarkNotified', (_e, id: number, kind: 'upcoming' | 'due') => {
    markNotified(db, id, kind);
    return true;
  });
}
