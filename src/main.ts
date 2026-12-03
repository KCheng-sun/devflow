import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { registerIpc } from './main/ipc';
import {
  performLogout,
  registerAuthIpc,
  restoreSession,
} from './main/auth-ipc';
import { startTicker } from './main/reminder/ticker';
import {
  createTray,
  destroyTray,
  enableHideOnClose,
  makeAppIcon,
  updateTrayTooltip,
} from './main/tray';
import { ApiClient } from './main/net/client';
import { initPersistence, loadToken, readConfig } from './main/net/config';
import { migrateV1Data } from './main/migration';

let mainWindow: BrowserWindow | null = null;
let loginWindow: BrowserWindow | null = null;
let stopTicker: (() => void) | null = null;

// 未捕获异常兜底：forge 吞掉部分输出，这里保证可见
process.on('unhandledRejection', (e) =>
  console.error('[unhandledRejection]', e),
);
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

// 未捕获异常兑底：forge 会吞掉部分输出，这里保证可见
process.on('unhandledRejection', (e) =>
  console.error('[unhandledRejection]', e),
);
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
} else {
  // Windows toast 通知必需；开发实例用独立 AUMID，避免被开始菜单里旧安装版快捷方式的图标占据任务栏
  app.setAppUserModelId(
    app.isPackaged ? 'com.devflow.app' : 'com.devflow.app.dev',
  );

  // 看板是静态 UI，用不上 GPU 合成；关闭后 GPU 进程从 ~85MB 降到 20MB 量级（需在 ready 前调用）
  app.disableHardwareAcceleration();

  // 单实例锁：二次启动不再起新实例，而是唤起已有窗口
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      const win = mainWindow ?? loginWindow;
      if (win) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });

    // v2：业务数据在服务端；本地无业务库（旧 devflow.db 只作为迁移源，见 main/migration）
    const client = new ApiClient(readConfig().serverUrl);
    const projectCtx = registerIpc(client);

    const createMainWindow = () => {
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
        mainWindow.loadFile(
          path.join(
            __dirname,
            `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`,
          ),
        );
      }

      enableHideOnClose(mainWindow);
      mainWindow.on('closed', () => {
        mainWindow = null;
      });
    };

    const createLoginWindow = () => {
      loginWindow = new BrowserWindow({
        width: 420,
        height: 640,
        title: 'DevFlow 登录',
        icon: makeAppIcon(),
        resizable: false,
        maximizable: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
        },
      });
      loginWindow.on('closed', () => {
        loginWindow = null;
      });
      if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
        loginWindow.loadURL(`${MAIN_WINDOW_VITE_DEV_SERVER_URL}/login.html`);
      } else {
        loginWindow.loadFile(
          path.join(
            __dirname,
            `../renderer/${MAIN_WINDOW_VITE_NAME}/login.html`,
          ),
        );
      }
    };

    /** 已登录态：v1 迁移（如有）→ 恢复项目 → 主窗 + 托盘 + 提醒 */
    /** 已登录态：v1 迁移（如有）→ 恢复项目 → 主窗 + 托盘 + 提醒 → 最后关登录窗。
     * 登录窗必须最后关：异步迁移期间若 0 窗口，window-all-closed 会直接退出应用 */
    const enterApp = async () => {
      if (!mainWindow) {
        // v1 本地库一次性迁移（失败不阻塞进应用，下次登录重试）
        await migrateV1Data(client, app.getPath('userData')).catch((e) =>
          console.error('migration failed', e),
        );
        // 恢复上次项目；无记录/已失效则默认选第一个；离线/被移出则渲染层落到选择空态
        let target = readConfig().lastProjectId ?? null;
        try {
          const list = await client.listProjects();
          if (target == null || !list.some((p) => p.id === target)) {
            target = list[0]?.id ?? null;
          }
        } catch {
          // 离线：保持 last 或 null，渲染层显示断网横幅
        }
        await projectCtx.select(target).catch(() => {});
        createMainWindow();
        createTray(
          () => mainWindow,
          () => void performLogout(client, { onLogout: exitApp }),
        );
        stopTicker?.();
        stopTicker = startTicker(client, () => mainWindow, updateTrayTooltip);
      } else {
        mainWindow.show();
      }
      if (loginWindow) {
        loginWindow.destroy();
        loginWindow = null;
      }
    };

    /** 登出/会话失效：拆主窗与托盘，回登录窗。
     * 登录窗先建：destroy 掉最后一个窗口会同步触发 window-all-closed → quit */
    const exitApp = () => {
      stopTicker?.();
      stopTicker = null;
      destroyTray();
      if (!loginWindow) createLoginWindow();
      if (mainWindow) {
        mainWindow.destroy(); // 绕过 hide-on-close
        mainWindow = null;
      }
    };

    app.whenReady().then(async () => {
      Menu.setApplicationMenu(null); // 隐藏默认 File/Edit/View 菜单栏
      initPersistence(app.getPath('userData'));
      registerAuthIpc(client, {
        onLogin: enterApp,
        onLogout: exitApp,
        onUnauthorized: exitApp,
      });
      // 退出登录（项目下拉里）：吊销会话 + 清 token 后直接退出程序，不回登录窗
      ipcMain.handle('app:Quit', async () => {
        await performLogout(client, { onLogout: () => {} });
        app.quit();
        return true;
      });
      if (await restoreSession(client)) {
        await enterApp();
      } else {
        createLoginWindow();
      }

      app.on('activate', () => {
        // macOS 点 dock：无窗口时按 token 存在与否回到对应态（失效会话首请求 401 → 自动回登录）
        if (BrowserWindow.getAllWindows().length === 0) {
          if (loadToken() !== null) enterApp();
          else createLoginWindow();
        }
      });
    });

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });
  }
}
