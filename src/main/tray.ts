import { app, BrowserWindow, Menu, Tray, nativeImage, type NativeImage } from 'electron';
import { deflateSync } from 'node:zlib';

/** 16x16 纯色 PNG（中心白点），运行时生成，避免资源文件 */
function makeTrayIcon(): NativeImage {
  const W = 16;
  const H = 16;
  const [r, g, b] = [37, 99, 235];
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    const row = y * (1 + W * 4);
    for (let x = 0; x < W; x++) {
      const inDot = x >= 6 && x <= 9 && y >= 6 && y <= 9;
      const o = row + 1 + x * 4;
      raw[o] = inDot ? 255 : r;
      raw[o + 1] = inDot ? 255 : g;
      raw[o + 2] = inDot ? 255 : b;
      raw[o + 3] = 255;
    }
  }
  const crcTable = [...Array(256)].map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const t = Buffer.from(type);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return nativeImage.createFromBuffer(png);
}

let tray: Tray | null = null;

export function createTray(getWin: () => BrowserWindow | null): Tray {
  tray = new Tray(makeTrayIcon());
  tray.setToolTip('devflow');
  const menu = Menu.buildFromTemplate([
    { label: '显示主窗口', click: () => showMain(getWin()) },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]);
  // 左键点托盘图标直接开主窗口；右键才弹菜单（Windows 下 setContextMenu 会把左键也占掉，故手动弹）
  tray.on('click', () => showMain(getWin()));
  tray.on('right-click', () => tray?.popUpContextMenu(menu));
  return tray;
}

function showMain(win: BrowserWindow | null): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

export function updateTrayTooltip(overdue: number): void {
  tray?.setToolTip(overdue > 0 ? `devflow 逾期 ${overdue}` : 'devflow');
}

/** 关窗=隐藏；托盘退出时才真正退出 */
export function enableHideOnClose(win: BrowserWindow): void {
  let quitting = false;
  app.on('before-quit', () => {
    quitting = true;
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
}
