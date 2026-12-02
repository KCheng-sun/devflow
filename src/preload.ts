import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('devflow', {
  tasksList: () => ipcRenderer.invoke('tasks:List'),
  tasksCreate: (input: unknown) => ipcRenderer.invoke('tasks:Create', input),
  tasksUpdate: (id: number, patch: unknown) => ipcRenderer.invoke('tasks:Update', id, patch),
  tasksDelete: (id: number) => ipcRenderer.invoke('tasks:Delete', id),
  tasksMove: (id: number, targetStatusId: number) => ipcRenderer.invoke('tasks:Move', id, targetStatusId),
  tasksSetProgress: (id: number, progress: number) => ipcRenderer.invoke('tasks:SetProgress', id, progress),
  tasksArchive: (ids: number[]) => ipcRenderer.invoke('tasks:Archive', ids),
  tasksListArchived: () => ipcRenderer.invoke('tasks:ListArchived'),
  tasksListArchivedPage: (offset: number, limit: number) =>
    ipcRenderer.invoke('tasks:ListArchivedPage', offset, limit),
  tasksPage: (statusId: number, offset: number, limit: number) =>
    ipcRenderer.invoke('tasks:Page', statusId, offset, limit),
  tasksUnarchive: (id: number, targetStatusId: number) => ipcRenderer.invoke('tasks:Unarchive', id, targetStatusId),
  reportGenerate: (kind: string, custom: { from: string; to: string } | null) =>
    ipcRenderer.invoke('report:Generate', kind, custom),
  tasksReorder: (statusId: number, orderedIds: number[]) =>
    ipcRenderer.invoke('tasks:Reorder', statusId, orderedIds),
  statusesList: () => ipcRenderer.invoke('statuses:List'),
  statusesSave: (input: unknown) => ipcRenderer.invoke('statuses:Save', input),
  settingsGet: (key: string, fallback: string) => ipcRenderer.invoke('settings:Get', key, fallback),
  settingsSet: (key: string, value: string) => ipcRenderer.invoke('settings:Set', key, value),
  settingsGetAutostart: () => ipcRenderer.invoke('settings:GetAutostart'),
  settingsSetAutostart: (enabled: boolean) => ipcRenderer.invoke('settings:SetAutostart', enabled),
  markNotified: (id: number, kind: 'upcoming' | 'due') => ipcRenderer.invoke('reminder:MarkNotified', id, kind),
  onOpenTask: (callback: (taskId: number) => void) => {
    ipcRenderer.on('open-task', (_e, taskId: number) => callback(taskId));
  },
});
