import { BrowserWindow, screen } from 'electron';
import { makeAppIcon } from '../tray';

let popup: BrowserWindow | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * 右下角置顶小弹窗（无边框、不抢焦点，10 秒自动关闭）。
 * 点击经 will-navigate 拦截 devflow://open/<id> 转发，无需 preload。
 * shortcut: 同一时刻只保留最新一条（新弹窗顶掉旧的），通知密集时旧消息会被顶替
 */
export function showReminderPopup(
  body: string,
  taskId: number,
  onOpen: (taskId: number) => void,
): void {
  popup?.destroy();
  if (closeTimer) clearTimeout(closeTimer);

  const html = `<!doctype html><html><head><style>
    @keyframes slide-in { from { transform: translateX(100%); opacity: 0; } }
    @keyframes slide-out { to { transform: translateX(100%); opacity: 0; } }
    body { margin: 0; cursor: pointer; background: transparent; overflow: hidden; }
    .card {
      background: #f9fafb; color: #1f2937; padding: 12px 16px; border-radius: 8px;
      border: 1px solid #e5e7eb;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18); height: 100vh;
      animation: slide-in .28s cubic-bezier(0.2, 0.8, 0.3, 1),
                 slide-out .3s ease-in 9.6s forwards; /* 9.6s+0.3s ≈ 10s 自动关闭 */
    }
  </style></head><body onclick="location.href='devflow://open/${taskId}'">
  <div class="card" style="font-family:'Segoe UI','Microsoft YaHei',sans-serif">
    <div style="font-size:12px;color:#6b7280;margin-bottom:4px">DevFlow 提醒</div>
    <div style="font-size:14px;font-weight:600">${esc(body)}</div>
  </div>
</body></html>`;

  const wa = screen.getPrimaryDisplay().workArea;
  const W = 360;
  const H = 84;
  popup = new BrowserWindow({
    width: W,
    height: H,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    show: false,
    alwaysOnTop: true,
    transparent: true, // 圆角 + 阴影 + 滑入动画需要透明窗口
    icon: makeAppIcon(), // 应用图标（Alt-Tab/预览等处显示）
  });
  popup.setAlwaysOnTop(true, 'normal');
  popup.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (url.startsWith('devflow://open/'))
      onOpen(Number(url.slice('devflow://open/'.length)));
    popup?.destroy();
    popup = null;
  });
  popup.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  popup.setPosition(wa.x + wa.width - W - 16, wa.y + wa.height - H - 16);
  popup.showInactive();

  closeTimer = setTimeout(() => {
    popup?.destroy();
    popup = null;
  }, 10_000);
}
