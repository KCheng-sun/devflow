import type {
  Invite,
  Member,
  Project,
  Status,
  StatusInput,
  Task,
  TaskCreate,
  TaskPatch,
  User,
} from '../shared/api-types';

export interface CurrentProject {
  id: number;
  name: string;
  role: string;
}

export interface DevflowApi {
  authLogin(
    account: string,
    password: string,
    serverUrl?: string,
  ): Promise<User>;
  authRegister(
    username: string,
    email: string,
    password: string,
    inviteToken?: string,
    serverUrl?: string,
  ): Promise<User>;
  authResend(email: string, serverUrl?: string): Promise<boolean>;
  authLogout(): Promise<boolean>;
  authGetServerUrl(): Promise<string>;
  authGetMe(): Promise<User | null>;
  appQuit(): Promise<boolean>;

  projectsList(): Promise<Project[]>;
  projectsCreate(name: string): Promise<Project>;
  projectsSelect(id: number | null): Promise<CurrentProject | null>;
  projectsInfo(): Promise<CurrentProject | null>;
  projectsRename(name: string): Promise<boolean>;
  projectsDelete(): Promise<boolean>;

  membersList(): Promise<Member[]>;
  membersSetRole(uid: number, role: string): Promise<boolean>;
  membersRemove(uid: number): Promise<boolean>;
  invitesCreate(): Promise<Invite>;
  joinProject(token: string): Promise<boolean>;

  tasksList(scope: 'mine' | 'all'): Promise<Task[]>;
  tasksCreate(input: TaskCreate): Promise<Task>;
  tasksUpdate(id: number, patch: TaskPatch): Promise<Task>;
  tasksDelete(id: number): Promise<boolean>;
  tasksMove(
    id: number,
    targetStatusId: number,
    columnIds?: number[],
  ): Promise<Task>;
  tasksReorder(statusId: number, orderedIds: number[]): Promise<boolean>;
  tasksSetProgress(id: number, progress: number): Promise<Task>;
  tasksArchive(ids: number[]): Promise<boolean>;
  tasksListArchived(scope?: 'mine' | 'all'): Promise<Task[]>;
  tasksUnarchive(id: number, targetStatusId: number): Promise<Task>;
  reportGenerate(
    kind: 'day' | 'week' | 'month' | 'custom',
    custom: { from: string; to: string } | null,
  ): Promise<{ text: string; prompt: string }>;
  statusesList(): Promise<Status[]>;
  statusesSave(input: StatusInput[]): Promise<Status[]>;
  settingsGet(key: string, fallback: string): Promise<string>;
  settingsSet(key: string, value: string): Promise<boolean>;
  settingsGetAutostart(): Promise<boolean>;
  settingsSetAutostart(enabled: boolean): Promise<boolean>;
  markNotified(id: number, kind: 'upcoming' | 'due'): Promise<boolean>;
  onOpenTask(callback: (taskId: number) => void): void;
}

declare global {
  interface Window {
    devflow: DevflowApi;
  }
}

export const api = window.devflow;
