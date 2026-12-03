import type {
  ErrorBody,
  Invite,
  Member,
  MyTask,
  Project,
  Status,
  StatusInput,
  Task,
  TaskCreate,
  TaskEvent,
  TaskPatch,
  User,
} from '../../shared/api-types';

/** 服务端错误 → 中文 message 直显给用户 */
export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  template: string;
}

/**
 * 主进程 HTTP 客户端：唯一对接 devflow-server 的地方。
 * 不 import electron（可单测）；token/401 回调由装配层注入。
 */
export class ApiClient {
  private baseUrl: string;
  private token: string | null = null;
  private unauthorizedCb: (() => void) | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  setToken(token: string): void {
    this.token = token;
  }

  clearToken(): void {
    this.token = null;
  }

  /** 会话失效（401）统一回调：装配层负责清 token + 重开登录窗 */
  onUnauthorized(cb: () => void): void {
    this.unauthorizedCb = cb;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    let res: Response;
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(
        0,
        'network',
        '无法连接服务器，请检查网络或服务器地址',
      );
    }
    if (res.status === 204) return undefined as T;
    let data: unknown = null;
    const text = await res.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        // 非 JSON（反代错误页等）
      }
    }
    if (!res.ok) {
      const e = (data ?? {}) as ErrorBody;
      if (res.status === 401) {
        this.unauthorizedCb?.();
        throw new ApiError(
          401,
          e.code || 'unauthorized',
          e.message || '登录已失效，请重新登录',
        );
      }
      throw new ApiError(
        res.status,
        e.code || `http_${res.status}`,
        e.message || `请求失败（${res.status}）`,
      );
    }
    return data as T;
  }

  // ---- auth ----
  async login(
    account: string,
    password: string,
  ): Promise<{ token: string; user: User }> {
    return this.request('POST', '/api/auth/login', { account, password });
  }

  async register(
    username: string,
    email: string,
    password: string,
    inviteToken?: string,
  ): Promise<{ user: User }> {
    const body: Record<string, string> = { username, email, password };
    if (inviteToken) body.invite_token = inviteToken;
    return this.request('POST', '/api/auth/register', body);
  }

  async resend(email: string): Promise<void> {
    await this.request('POST', '/api/auth/resend', { email });
  }

  async logout(): Promise<void> {
    await this.request('POST', '/api/auth/logout');
  }

  async me(): Promise<User> {
    return this.request('GET', '/api/me');
  }

  // ---- settings ----
  async getSettings(): Promise<Record<string, string>> {
    return this.request('GET', '/api/me/settings');
  }

  async putSettings(m: Record<string, string>): Promise<void> {
    await this.request('PUT', '/api/me/settings', m);
  }

  // ---- projects / members / invites ----
  async listProjects(): Promise<Project[]> {
    return this.request('GET', '/api/projects');
  }

  async createProject(name: string): Promise<Project> {
    return this.request('POST', '/api/projects', { name });
  }

  async renameProject(pid: number, name: string): Promise<void> {
    await this.request('PATCH', `/api/projects/${pid}`, { name });
  }

  async deleteProject(pid: number): Promise<void> {
    await this.request('DELETE', `/api/projects/${pid}`);
  }

  async listMembers(pid: number): Promise<Member[]> {
    return this.request('GET', `/api/projects/${pid}/members`);
  }

  async setMemberRole(pid: number, uid: number, role: string): Promise<void> {
    await this.request('PUT', `/api/projects/${pid}/members/${uid}`, { role });
  }

  async removeMember(pid: number, uid: number): Promise<void> {
    await this.request('DELETE', `/api/projects/${pid}/members/${uid}`);
  }

  async createInvite(pid: number): Promise<Invite> {
    return this.request('POST', `/api/projects/${pid}/invites`);
  }

  async joinProject(token: string): Promise<void> {
    await this.request('POST', `/api/join/${token}`);
  }

  // ---- statuses ----
  async listStatuses(pid: number): Promise<Status[]> {
    return this.request('GET', `/api/projects/${pid}/statuses`);
  }

  async saveStatuses(pid: number, input: StatusInput[]): Promise<Status[]> {
    return this.request('PUT', `/api/projects/${pid}/statuses`, input);
  }

  // ---- tasks ----
  async listTasks(
    pid: number,
    scope: 'mine' | 'all',
    archived = false,
  ): Promise<Task[]> {
    const q = new URLSearchParams({ scope });
    if (archived) q.set('archived', '1');
    return this.request('GET', `/api/projects/${pid}/tasks?${q}`);
  }

  async createTask(pid: number, input: TaskCreate): Promise<Task> {
    return this.request('POST', `/api/projects/${pid}/tasks`, input);
  }

  async patchTask(id: number, patch: TaskPatch): Promise<Task> {
    return this.request('PATCH', `/api/tasks/${id}`, patch);
  }

  /** column_ids = 目标列完整新顺序（含被移任务）；缺省 = 追加列尾 */
  async moveTask(
    id: number,
    statusId: number,
    columnIds?: number[],
  ): Promise<Task> {
    return this.request('POST', `/api/tasks/${id}/move`, {
      status_id: statusId,
      column_ids: columnIds ?? [],
    });
  }

  async setProgress(id: number, progress: number): Promise<Task> {
    return this.request('POST', `/api/tasks/${id}/progress`, { progress });
  }

  async archiveBatch(pid: number, ids: number[]): Promise<void> {
    await this.request('POST', `/api/projects/${pid}/tasks/archive`, { ids });
  }

  async unarchiveTask(id: number, statusId: number): Promise<Task> {
    return this.request('POST', `/api/tasks/${id}/unarchive`, {
      status_id: statusId,
    });
  }

  async deleteTask(id: number): Promise<void> {
    await this.request('DELETE', `/api/tasks/${id}`);
  }

  // ---- events / my tasks / reminders ----
  async listEvents(
    pid: number,
    from: string,
    to: string,
  ): Promise<TaskEvent[]> {
    return this.request(
      'GET',
      `/api/projects/${pid}/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
  }

  async myTasks(): Promise<MyTask[]> {
    return this.request('GET', '/api/me/tasks');
  }

  async ackReminder(taskId: number, kind: 'upcoming' | 'due'): Promise<void> {
    await this.request('POST', `/api/tasks/${taskId}/remind/${kind}`);
  }
}
