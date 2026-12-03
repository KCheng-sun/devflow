import type { User } from '../shared/api-types';

/** 邀请输入容错：整条链接或裸 token 都接受 */
export function parseInviteToken(raw: string): string {
  const trimmed = raw.trim();
  const idx = trimmed.lastIndexOf('/join/');
  return idx >= 0 ? trimmed.slice(idx + '/join/'.length) : trimmed;
}

export interface LoginViewApi {
  login(account: string, password: string, serverUrl?: string): Promise<User>;
  register(
    username: string,
    email: string,
    password: string,
    inviteToken: string,
    serverUrl?: string,
  ): Promise<User>;
  resend(email: string, serverUrl?: string): Promise<void>;
  getServerUrl(): Promise<string>;
}

export function mountLoginView(api: LoginViewApi): void {
  const $ = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const input = (id: string) => $<HTMLInputElement>(id);
  const errorEl = $('error');
  const loginForm = $('login-form');
  const registerForm = $('register-form');
  const donePanel = $('register-done');
  const serverInput = $<HTMLInputElement>('server-url');
  let registeredEmail = '';

  const showError = (e: unknown) => {
    // 剥掉 Electron IPC 的包装前缀（Error invoking remote method '…': Error: ）
    const raw = e instanceof Error ? e.message : String(e);
    errorEl.textContent = raw.replace(
      /^Error invoking remote method '[^']+': (?:Error: )?/,
      '',
    );
    errorEl.hidden = false;
  };
  const clearError = () => {
    errorEl.hidden = true;
  };

  const switchTab = (login: boolean) => {
    $('tab-login').classList.toggle('active', login);
    $('tab-register').classList.toggle('active', !login);
    loginForm.hidden = !login;
    registerForm.hidden = login;
    donePanel.hidden = true;
    clearError();
  };
  $('tab-login').addEventListener('click', () => switchTab(true));
  $('tab-register').addEventListener('click', () => switchTab(false));

  void api.getServerUrl().then((url) => {
    serverInput.value = url;
  });
  const serverUrl = () =>
    serverInput.value.trim() === '' ? undefined : serverInput.value.trim();

  // 服务器地址：右上角 ⚙ 弹出，点外部关闭，确认收起
  const serverPop = $('server-pop');
  $('server-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    serverPop.hidden = !serverPop.hidden;
  });
  $('server-ok').addEventListener('click', () => {
    serverPop.hidden = true;
    clearError();
  });
  serverPop.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => {
    serverPop.hidden = true;
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();
    try {
      await api.login(
        input('login-account').value,
        input('login-password').value,
        serverUrl(),
      );
      // 成功后主进程接管：关登录窗开主窗（本页不跳转）
    } catch (err) {
      showError(err);
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();
    registeredEmail = input('reg-email').value;
    try {
      await api.register(
        input('reg-username').value,
        registeredEmail,
        input('reg-password').value,
        parseInviteToken(input('reg-invite').value),
        serverUrl(),
      );
      registerForm.hidden = true;
      donePanel.hidden = false;
    } catch (err) {
      showError(err);
    }
  });

  $('resend').addEventListener('click', async () => {
    clearError();
    try {
      await api.resend(registeredEmail, serverUrl());
      $('resend').textContent = '已重发，请稍候查收';
    } catch (err) {
      showError(err);
    }
  });

  $('back-login').addEventListener('click', () => switchTab(true));
}
