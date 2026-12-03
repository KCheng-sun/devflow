import { app, BrowserWindow, Menu } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { openDb } from './main/db';
import { registerIpc } from './main/ipc';
import { startTicker } from './main/reminder/ticker';
import { createTray, enableHideOnClose, makeAppIcon, updateTrayTooltip } from './main/tray';

let mainWindow: BrowserWindow | null = null;

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
} else {
  // Windows toast 通知必需；开发实例用独立 AUMID，避免被开始菜单里旧安装版快捷方式的图标占据任务栏
  app.setAppUserModelId(app.isPackaged ? 'com.devflow.app' : 'com.devflow.app.dev');

  // 看板是静态 UI，用不上 GPU 合成；关闭后 GPU 进程从 ~85MB 降到 20MB 量级（需在 ready 前调用）
  app.disableHardwareAcceleration();

  // 单实例锁：二次启动不再起新实例，而是唤起已有窗口
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });

    const db = openDb(path.join(app.getPath('userData'), 'devflow.db'));
  registerIpc(db);

  const createWindow = () => {
    mainWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      title: 'DevFlow',
      icon: makeAppIcon(), // 任务栏/Alt-Tab 图标（开发模式；安装版用 exe 内嵌图标）
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
      },
    });

    if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
      mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    } else {
      mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
    }

    enableHideOnClose(mainWindow);
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
  };

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // 隐藏默认 File/Edit/View 菜单栏
    createWindow();
    createTray(() => mainWindow);
    startTicker(db, () => mainWindow, updateTrayTooltip);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  }
}
