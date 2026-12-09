/**
 * Market Pro — Isolated Electron Preload Bridge
 *
 * Exposes ONLY strictly typed, allowlisted desktop & printing operations on window.marketProDesktop.
 * Never exposes fs, path, child_process, SQLite, or raw ipcRenderer channels to React.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'marketProDesktop',
  Object.freeze({
    getRuntimeInfo: () => ipcRenderer.invoke('marketpro:get-runtime-info'),
    listPrinters: () => ipcRenderer.invoke('marketpro:list-printers'),
    printHtml: (payload) =>
      ipcRenderer.invoke('marketpro:print-html', {
        html: typeof payload?.html === 'string' ? payload.html : '',
        printerName: typeof payload?.printerName === 'string' ? payload.printerName : null,
        paperWidthMm: Number(payload?.paperWidthMm) || 80,
        paperHeightMm: payload?.paperHeightMm ? Number(payload.paperHeightMm) : undefined,
        silent: payload?.silent !== false,
        copies: Math.max(1, Math.min(50, Math.trunc(Number(payload?.copies) || 1))),
      }),
    printRawEscPos: (payload) =>
      ipcRenderer.invoke('marketpro:print-raw-escpos', {
        printerName: typeof payload?.printerName === 'string' ? payload.printerName : '',
        payloadBase64: typeof payload?.payloadBase64 === 'string' ? payload.payloadBase64 : '',
        jobTitle: typeof payload?.jobTitle === 'string' ? payload.jobTitle : 'MarketPro Receipt',
      }),
    openCashDrawer: (payload) =>
      ipcRenderer.invoke('marketpro:open-cash-drawer', {
        printerName: typeof payload?.printerName === 'string' ? payload.printerName : '',
        pin: Number(payload?.pin) === 5 ? 5 : 2,
        pulseMs: Math.max(20, Math.min(500, Math.trunc(Number(payload?.pulseMs) || 100))),
      }),
    getHardwareStatus: () => ipcRenderer.invoke('marketpro:get-hardware-status'),
  })
);
