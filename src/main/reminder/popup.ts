import { BrowserWindow, screen } from 'electron';

let popup: BrowserWindow | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * 右下角置顶小弹窗（无边框、不抢焦点，10 秒自动关闭）。
 * 点击经 will-navigate 拦截 devflow://open/<id> 转发，无需 preload。
 * shortcut: 同一时刻只保留最新一条（新弹窗顶掉旧的），通知密集时旧消息会被顶替
 */
export function showReminderPopup(body: string, taskId: number, onOpen: (taskId: number) => void): void {
  popup?.destroy();
  if (closeTimer) clearTimeout(closeTimer);

  const html = `<!doctype html><html><body style="margin:0;cursor:pointer;font-family:'Segoe UI','Microsoft YaHei',sans-serif;background:#1f2937;color:#fff;padding:12px 16px;border-radius:8px;overflow:hidden" onclick="location.href='devflow://open/${taskId}'">
  <div style="font-size:12px;color:#9ca3af;margin-bottom:4px">⏰ devflow 提醒</div>
  <div style="font-size:14px;font-weight:600">${esc(body)}</div>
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
  });
  popup.setAlwaysOnTop(true, 'normal');
  popup.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (url.startsWith('devflow://open/')) onOpen(Number(url.slice('devflow://open/'.length)));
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
