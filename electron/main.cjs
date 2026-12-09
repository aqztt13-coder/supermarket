/**
 * Market Pro — Electron Main Process (Windows Desktop Packaging Target)
 *
 * Security boundary:
 * - nodeIntegration: false
 * - contextIsolation: true
 * - sandbox: true
 * - webSecurity: true
 * - IPC handlers validate sender origin (local loopback only) and delegate strictly
 *   to isolated printingBridge.cjs without exposing raw filesystem or shell access.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, ipcMain } = require('electron');
const printingBridge = require('./services/printingBridge.cjs');

const APP_PORT = process.env.PORT || '3000';
const APP_URL = `http://127.0.0.1:${APP_PORT}`;

let mainWindow = null;
let serverProcess = null;

function resolveWindowsDataDir() {
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
    return path.join(localAppData, 'MarketPro', 'data');
  }
  return path.join(app.getPath('userData'), 'data');
}

function isTrustedSender(event) {
  const senderUrl = event && event.senderFrame && event.senderFrame.url ? event.senderFrame.url : '';
  return senderUrl.startsWith(APP_URL) || senderUrl.startsWith(`http://localhost:${APP_PORT}`);
}

function assertTrustedIpc(event) {
  if (!isTrustedSender(event)) {
    throw new Error('Unauthorized IPC sender origin.');
  }
}

function startLocalBackend() {
  const dataDir = resolveWindowsDataDir();
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });

  const serverEntry = path.join(__dirname, '..', 'server.ts');
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: APP_PORT,
      MARKET_PRO_DATA_DIR: dataDir,
      MARKET_PRO_DB_DRIVER: process.env.MARKET_PRO_DB_DRIVER || 'better-sqlite3',
    },
    stdio: 'pipe',
  });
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

  // Restrict external navigation & popups inside the desktop shell
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.loadURL(APP_URL);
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

app.whenReady().then(() => {
  startLocalBackend();
  setTimeout(createMainWindow, 800);
});

app.on('window-all-closed', () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
