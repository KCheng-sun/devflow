import type { Status, StatusInput, Task, TaskCreate, TaskPatch } from '../shared/types';

export interface DevflowApi {
  tasksList(): Promise<Task[]>;
  tasksCreate(input: TaskCreate): Promise<Task>;
  tasksUpdate(id: number, patch: TaskPatch): Promise<Task>;
  tasksDelete(id: number): Promise<boolean>;
  tasksMove(id: number, targetStatusId: number): Promise<Task>;
  tasksReorder(statusId: number, orderedIds: number[]): Promise<boolean>;
  tasksSetProgress(id: number, progress: number): Promise<Task>;
  tasksArchive(ids: number[]): Promise<boolean>;
  tasksListArchived(): Promise<Task[]>;
  tasksListArchivedPage(offset: number, limit: number): Promise<{ tasks: Task[]; total: number }>;
  tasksPage(statusId: number, offset: number, limit: number): Promise<{ tasks: Task[]; total: number }>;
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
