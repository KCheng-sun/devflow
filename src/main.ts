import { app, BrowserWindow, Menu } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { openDb } from './main/db';
import { registerIpc } from './main/ipc';
import { startTicker } from './main/reminder/ticker';
import { createTray, enableHideOnClose, updateTrayTooltip } from './main/tray';

let mainWindow: BrowserWindow | null = null;

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
} else {
  // Windows toast 通知必需：无 AUMID 时系统会静默丢弃 dev 模式通知
  app.setAppUserModelId('com.devflow.app');
  const db = openDb(path.join(app.getPath('userData'), 'devflow.db'));
  registerIpc(db);

  const createWindow = () => {
    mainWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      title: 'devflow',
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
