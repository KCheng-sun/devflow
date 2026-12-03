import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  type NativeImage,
} from 'electron';

import { ICON_PNG_B64 } from './icon-data';

const appIcon = nativeImage.createFromBuffer(
  Buffer.from(ICON_PNG_B64, 'base64'),
);

/** 应用图标（256 logo），弹窗/窗口与托盘（缩至 16）共用 */
export function makeAppIcon(): NativeImage {
  return appIcon;
}

let tray: Tray | null = null;

export function createTray(
  getWin: () => BrowserWindow | null,
  onSwitchAccount?: () => void,
): Tray {
  tray = new Tray(appIcon.resize({ width: 16, height: 16 }));
  tray.setToolTip('DevFlow');
  const menu = Menu.buildFromTemplate([
    { label: '显示主窗口', click: () => showMain(getWin()) },
    { label: '切换账号', click: () => onSwitchAccount?.() },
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
  tray?.setToolTip(overdue > 0 ? `DevFlow 逾期 ${overdue}` : 'DevFlow');
}

/** 登出/会话失效时移除托盘（重新登录时重建） */
export function destroyTray(): void {
  tray?.destroy();
  tray = null;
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
