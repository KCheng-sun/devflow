import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('devflow', {
  authLogin: (account: string, password: string, serverUrl?: string) =>
    ipcRenderer.invoke('auth:Login', account, password, serverUrl),
  authRegister: (
    username: string,
    email: string,
    password: string,
    inviteToken?: string,
    serverUrl?: string,
  ) =>
    ipcRenderer.invoke(
      'auth:Register',
      username,
      email,
      password,
      inviteToken,
      serverUrl,
    ),
  authResend: (email: string, serverUrl?: string) =>
    ipcRenderer.invoke('auth:Resend', email, serverUrl),
  authLogout: () => ipcRenderer.invoke('auth:Logout'),
  authGetServerUrl: () => ipcRenderer.invoke('auth:GetServerUrl'),
  authGetMe: () => ipcRenderer.invoke('auth:Me'),
  appQuit: () => ipcRenderer.invoke('app:Quit'),

  projectsList: () => ipcRenderer.invoke('projects:List'),
  projectsCreate: (name: string) => ipcRenderer.invoke('projects:Create', name),
  projectsSelect: (id: number | null) =>
    ipcRenderer.invoke('projects:Select', id),
  projectsInfo: () => ipcRenderer.invoke('projects:Info'),
  projectsRename: (name: string) => ipcRenderer.invoke('projects:Rename', name),
  projectsDelete: () => ipcRenderer.invoke('projects:Delete'),

  membersList: () => ipcRenderer.invoke('members:List'),
  membersSetRole: (uid: number, role: string) =>
    ipcRenderer.invoke('members:SetRole', uid, role),
  membersRemove: (uid: number) => ipcRenderer.invoke('members:Remove', uid),
  invitesCreate: () => ipcRenderer.invoke('invites:Create'),
  joinProject: (token: string) => ipcRenderer.invoke('join:Project', token),

  tasksList: (scope: 'mine' | 'all') => ipcRenderer.invoke('tasks:List', scope),
  tasksCreate: (input: unknown) => ipcRenderer.invoke('tasks:Create', input),
  tasksUpdate: (id: number, patch: unknown) =>
    ipcRenderer.invoke('tasks:Update', id, patch),
  tasksDelete: (id: number) => ipcRenderer.invoke('tasks:Delete', id),
  tasksMove: (id: number, targetStatusId: number, columnIds?: number[]) =>
    ipcRenderer.invoke('tasks:Move', id, targetStatusId, columnIds),
  tasksSetProgress: (id: number, progress: number) =>
    ipcRenderer.invoke('tasks:SetProgress', id, progress),
  tasksArchive: (ids: number[]) => ipcRenderer.invoke('tasks:Archive', ids),
  tasksListArchived: (scope?: 'mine' | 'all') =>
    ipcRenderer.invoke('tasks:ListArchived', scope),
  tasksUnarchive: (id: number, targetStatusId: number) =>
    ipcRenderer.invoke('tasks:Unarchive', id, targetStatusId),
  tasksReorder: (statusId: number, orderedIds: number[]) =>
    ipcRenderer.invoke('tasks:Reorder', statusId, orderedIds),
  reportGenerate: (kind: string, custom: { from: string; to: string } | null) =>
    ipcRenderer.invoke('report:Generate', kind, custom),
  statusesList: () => ipcRenderer.invoke('statuses:List'),
  statusesSave: (input: unknown) => ipcRenderer.invoke('statuses:Save', input),
  settingsGet: (key: string, fallback: string) =>
    ipcRenderer.invoke('settings:Get', key, fallback),
  settingsSet: (key: string, value: string) =>
    ipcRenderer.invoke('settings:Set', key, value),
  settingsGetAutostart: () => ipcRenderer.invoke('settings:GetAutostart'),
  settingsSetAutostart: (enabled: boolean) =>
    ipcRenderer.invoke('settings:SetAutostart', enabled),
  markNotified: (id: number, kind: 'upcoming' | 'due') =>
    ipcRenderer.invoke('reminder:MarkNotified', id, kind),
  onOpenTask: (callback: (taskId: number) => void) => {
    ipcRenderer.on('open-task', (_e, taskId: number) => callback(taskId));
  },
});
