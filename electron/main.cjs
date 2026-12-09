/**
 * MARKET PRO — Electron Main Process.
 *
 * The Express API and SQLite database run inside this main process.
 * This avoids spawning the TypeScript source file in packaged builds and gives
 * Electron one controlled lifecycle for startup and shutdown.
 *
 * Security:
 * - nodeIntegration: false
 * - contextIsolation: true
 * - sandbox: true
 * - webSecurity: true
 * - Loopback-only local API
 * - Strict origin validation for IPC
 * - No renderer access to Node.js, filesystem, or SQLite
 */
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const printingBridge = require('./services/printingBridge.cjs');

const APP_PORT = String(process.env.PORT || '3000');

let mainWindow = null;
let backendRuntime = null;
let appOrigin = null;
let quitRequested = false;
let backendStopped = false;

function resolveWindowsDataDir() {
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
    return path.join(localAppData, 'MarketPro', 'data');
  }
  return path.join(app.getPath('userData'), 'data');
}

function resolveBackendBundle(appPath) {
  const unpackedPath = path.join(
    process.resourcesPath,
    'app.asar.unpacked',
    'dist-server',
    'server.mjs'
  );
  const packagedPath = path.join(appPath, 'dist-server', 'server.mjs');

  if (fs.existsSync(unpackedPath)) return unpackedPath;
  if (fs.existsSync(packagedPath)) return packagedPath;
  return null;
}

function isTrustedUrl(value) {
  if (!appOrigin || typeof value !== 'string') return false;
  try {
    return new URL(value).origin === appOrigin;
  } catch {
    return false;
  }
}

function isTrustedSender(event) {
  const senderUrl =
    event && event.senderFrame && event.senderFrame.url
      ? event.senderFrame.url
      : '';
  return isTrustedUrl(senderUrl);
}

function assertTrustedIpc(event) {
  if (!isTrustedSender(event)) {
    throw new Error('Unauthorized IPC sender origin.');
  }
}

async function startLocalBackend() {
  const appPath = app.getAppPath();
  const dataDir = resolveWindowsDataDir();
  const distDir = path.join(appPath, 'dist');
  const serverBundlePath = resolveBackendBundle(appPath);

  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });

  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(
      'ملفات واجهة MARKET PRO غير موجودة. أعد بناء الواجهة قبل إنشاء المثبّت.'
    );
  }

  if (!serverBundlePath) {
    throw new Error(
      'ملف الخادم المجمّع غير موجود: dist-server/server.mjs. نفّذ npm run build:server.'
    );
  }

  // Set desktop environment before importing the bundled server.
  process.env.NODE_ENV = 'production';
  process.env.MARKET_PRO_DESKTOP = '1';
  process.env.MARKET_PRO_BIND_HOST = '127.0.0.1';
  process.env.PORT = APP_PORT;
  process.env.MARKET_PRO_DATA_DIR = dataDir;
  process.env.MARKET_PRO_DIST_DIR = distDir;

  // Electron's bundled Node runtime provides node:sqlite. The production desktop
  // build deliberately avoids a native SQLite addon and its rebuild requirements.
  process.env.MARKET_PRO_DB_DRIVER = 'node-sqlite';

  const serverModule = await import(pathToFileURL(serverBundlePath).href);
  if (typeof serverModule.startServer !== 'function') {
    throw new Error(
      'ملف الخادم لا يصدّر startServer. أعد بناء dist-server/server.mjs.'
    );
  }

  backendRuntime = await serverModule.startServer({
    installProcessSignalHandlers: false,
  });
  appOrigin = backendRuntime.url;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1200,
    minHeight: 700,
    title: 'ماركت برو — نظام إدارة السوبرماركت',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Block navigation outside the trusted local application origin.
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedUrl(targetUrl)) event.preventDefault();
  });
  mainWindow.webContents.on('will-redirect', (event, targetUrl) => {
    if (!isTrustedUrl(targetUrl)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.loadURL(appOrigin).catch((error) => {
    dialog.showErrorBox(
      'تعذر فتح MARKET PRO',
      error instanceof Error ? error.message : 'حدث خطأ غير معروف أثناء فتح الواجهة.'
    );
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function stopLocalBackend() {
  if (!backendRuntime || backendStopped) return;

  const runtime = backendRuntime;
  backendRuntime = null;

  try {
    await runtime.close();
  } finally {
    backendStopped = true;
  }
}

ipcMain.handle('marketpro:get-runtime-info', (event) => {
  assertTrustedIpc(event);
  return {
    isDesktop: true,
    platform: process.platform,
    appVersion: app.getVersion(),
    dataDirectory: resolveWindowsDataDir(),
    bridgeVersion: '1.0.0',
    capabilities: {
      silentPrint: true,
      rawEscPos: true,
      cashDrawer: true,
      printerEnumeration: true,
    },
  };
});

ipcMain.handle('marketpro:list-printers', async (event) => {
  assertTrustedIpc(event);
  return printingBridge.listSystemPrinters(mainWindow);
});

ipcMain.handle('marketpro:print-html', async (event, payload) => {
  assertTrustedIpc(event);
  return printingBridge.printFormattedHtml(mainWindow, payload);
});

ipcMain.handle('marketpro:print-raw-escpos', async (event, payload) => {
  assertTrustedIpc(event);
  return printingBridge.sendRawEscPos(mainWindow, payload);
});

ipcMain.handle('marketpro:open-cash-drawer', async (event, payload) => {
  assertTrustedIpc(event);
  return printingBridge.openCashDrawer(mainWindow, payload);
});

ipcMain.handle('marketpro:get-hardware-status', async (event) => {
  assertTrustedIpc(event);
  return printingBridge.getHardwareStatus(mainWindow);
});

app.whenReady().then(async () => {
  try {
    // Wait until the local server is listening before loading the application UI.
    await startLocalBackend();
    createMainWindow();
  } catch (error) {
    console.error(
      '[MarketPro] Desktop startup failed:',
      error instanceof Error ? error.stack || error.message : error
    );
    dialog.showErrorBox(
      'تعذر تشغيل MARKET PRO',
      error instanceof Error ? error.message : 'حدث خطأ غير معروف أثناء تشغيل الخادم المحلي.'
    );
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (!backendRuntime || backendStopped) return;

  event.preventDefault();
  if (quitRequested) return;
  quitRequested = true;

  void stopLocalBackend()
    .catch((error) => {
      console.error(
        '[MarketPro] Local backend shutdown failed:',
        error instanceof Error ? error.message : error
      );
    })
    .finally(() => {
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && backendRuntime) {
    createMainWindow();
  }
});
