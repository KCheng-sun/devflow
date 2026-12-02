export interface Status {
  id: number;
  name: string;
  position: number;
  color: string | null;
  is_done: boolean;
  allowed_next: number[];
}

export interface StatusInput {
  key: string;
  id?: number;
  name: string;
  color: string | null;
  is_done: boolean;
  allowed_next: string[]; // 引用同批次 key
}

export interface Task {
  id: number;
  title: string;
  description: string;
  status_id: number;
  position: number; // 同状态内的序号（1 起，新进入排在末尾）
  start_at: string | null;
  due_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  notified_upcoming: boolean;
  notified_due: boolean;
}

export interface TaskCreate {
  title: string;
  description?: string;
  status_id: number;
  start_at?: string | null;
  due_at?: string | null;
}

export interface TaskPatch {
  title?: string;
  description?: string;
  start_at?: string | null;
  due_at?: string | null; // 不含 status_id
}

export interface DueNotif {
  task_id: number;
  kind: 'upcoming' | 'due';
  title: string;
  due_at: string;
}
