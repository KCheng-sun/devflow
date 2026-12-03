import { ipcMain } from 'electron';
import type { ApiClient } from './net/client';
import type { User } from '../shared/api-types';
import {
  clearToken,
  loadToken,
  readConfig,
  saveToken,
  writeConfig,
} from './net/config';

export interface AuthHooks {
  /** 登录成功（token 已存）：关登录窗开主窗 */
  onLogin: () => void;
  /** 登出：关主窗重开登录窗 */
  onLogout: () => void;
  /** 会话失效（任意请求 401）：等同登出 */
  onUnauthorized: () => void;
}

/** 认证 IPC：登录/注册/重发/登出 + 服务器地址。token 持久化全在主进程 */
let currentUser: User | null = null;

export function registerAuthIpc(client: ApiClient, hooks: AuthHooks): void {
  client.onUnauthorized(() => {
    currentUser = null;
    clearToken();
    client.clearToken();
    hooks.onUnauthorized();
  });

  ipcMain.handle(
    'auth:Login',
    async (_e, account: string, password: string, serverUrl?: string) => {
      if (serverUrl && serverUrl !== readConfig().serverUrl) {
        client.setBaseUrl(serverUrl);
        writeConfig({ serverUrl });
      }
      const { token, user } = await client.login(account, password);
      saveToken(token);
      client.setToken(token);
      currentUser = user;
      hooks.onLogin();
      return user;
    },
  );

  ipcMain.handle(
    'auth:Register',
    async (
      _e,
      username: string,
      email: string,
      password: string,
      inviteToken?: string,
      serverUrl?: string,
    ) => {
      if (serverUrl && serverUrl !== readConfig().serverUrl) {
        client.setBaseUrl(serverUrl);
        writeConfig({ serverUrl });
      }
      const { user } = await client.register(
        username,
        email,
        password,
        inviteToken,
      );
      return user; // 注册不发 token：提示查验证邮件
    },
  );

  ipcMain.handle(
    'auth:Resend',
    async (_e, email: string, serverUrl?: string) => {
      if (serverUrl && serverUrl !== readConfig().serverUrl) {
        client.setBaseUrl(serverUrl);
        writeConfig({ serverUrl });
      }
      await client.resend(email);
      return true;
    },
  );

  ipcMain.handle('auth:Logout', async () => {
    await performLogout(client, hooks);
    return true;
  });

  ipcMain.handle('auth:Me', () => currentUser);
  ipcMain.handle('auth:GetServerUrl', () => readConfig().serverUrl);
}

/** 启动时恢复会话：token 存在且 /api/me 验活成功 → true（并缓存用户） */
export async function restoreSession(client: ApiClient): Promise<boolean> {
  const token = loadToken();
  if (!token) return false;
  client.setToken(token);
  try {
    currentUser = await client.me();
    return true;
  } catch {
    clearToken();
    client.clearToken();
    return false;
  }
}

/** 登出/切换账号共用：吊销会话（尽力）→ 清本地 token → 回登录窗 */
export async function performLogout(
  client: ApiClient,
  hooks: Pick<AuthHooks, 'onLogout'>,
): Promise<void> {
  try {
    await client.logout(); // 服务端吊销；网络失败也照常本地登出
  } catch {
    // 离线登出：本地照清
  }
  currentUser = null;
  clearToken();
  client.clearToken();
  hooks.onLogout();
}
