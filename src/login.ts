import './renderer/style.css';
import './login/login.css';
import { mountLoginView } from './login/login-view';

mountLoginView({
  login: (account, password, serverUrl) =>
    window.devflow.authLogin(account, password, serverUrl),
  register: (username, email, password, inviteToken, serverUrl) =>
    window.devflow.authRegister(
      username,
      email,
      password,
      inviteToken,
      serverUrl,
    ),
  resend: async (email, serverUrl) => {
    await window.devflow.authResend(email, serverUrl);
  },
  getServerUrl: () => window.devflow.authGetServerUrl(),
});
