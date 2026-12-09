/**
 * Market Pro — Isolated Electron Main-Process Printing & ESC/POS Hardware Service
 *
 * Security & Isolation Guarantees:
 * - Lives strictly inside the Electron main process (never imported by React renderer).
 * - Never grants arbitrary filesystem access or shell execution to renderer payloads.
 * - Validates printer names against OS-installed printers before attempting any print job.
 * - Renders print jobs inside a sandboxed hidden BrowserWindow with JavaScript disabled.
 * - Returns structured Arabic error messages on printer disconnect/failure so sales are never interrupted.
 */
const { BrowserWindow } = require('electron');

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_ESCPOS_BYTES = 512 * 1024; // 512 KB

function sanitizePrinterName(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/[\r\n\0]/g, '').trim().slice(0, 160);
}

function buildCashDrawerPulse(pin, pulseMs) {
  const m = pin === 5 ? 1 : 0;
  const clampedMs = Math.max(20, Math.min(500, Math.round(Number(pulseMs) || 100)));
  const t1 = Math.max(10, Math.min(255, Math.round(clampedMs / 2)));
  const t2 = Math.min(255, Math.round(t1 * 2));
  return Buffer.from([0x1b, 0x70, m, t1, t2]);
}

async function listSystemPrinters(ownerWindow) {
  if (!ownerWindow || ownerWindow.isDestroyed()) {
    return {
      ok: false,
      mode: 'electron_silent',
      errorCode: 'WINDOW_UNAVAILABLE',
      errorMessageAr: 'نافذة التطبيق غير متاحة لقراءة قائمة الطابعات المحلية.',
    };
  }

  try {
    const rawPrinters = await ownerWindow.webContents.getPrintersAsync();
    const printers = rawPrinters.map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      description: p.description || '',
      status: Number(p.status ?? 0),
      isDefault: Boolean(p.isDefault),
    }));

    return {
      ok: true,
      mode: 'electron_silent',
      data: printers,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'electron_silent',
      errorCode: 'PRINTER_ENUM_FAILED',
      errorMessageAr: `تعذر قراءة الطابعات المثبتة على النظام: ${err && err.message ? err.message : 'خطأ غير معروف'}`,
    };
  }
}

async function resolveInstalledPrinter(ownerWindow, requestedName) {
  const res = await listSystemPrinters(ownerWindow);
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, errorCode: res.errorCode, errorMessageAr: res.errorMessageAr };
  }
  const cleanName = sanitizePrinterName(requestedName);
  if (!cleanName) {
    const def = res.data.find((p) => p.isDefault) || res.data[0] || null;
    if (!def) {
      return {
        ok: false,
        errorCode: 'NO_PRINTER_INSTALLED',
        errorMessageAr: 'لا توجد أي طابعة مثبتة على جهاز ويندوز حالياً. يمكنك استخدام وضع المعاينة.',
      };
    }
    return { ok: true, printer: def };
  }

  const matched = res.data.find((p) => p.name === cleanName || p.displayName === cleanName);
  if (!matched) {
    return {
      ok: false,
      errorCode: 'PRINTER_NOT_FOUND',
      errorMessageAr: `الطابعة المحددة "${cleanName}" غير متصلة أو غير مثبتة على النظام. تم الحفاظ على بيانات الفاتورة بأمان.`,
    };
  }
  return { ok: true, printer: matched };
}

/**
 * Prints sanitized receipt or barcode label HTML to a thermal/label/A4 printer
 * using an isolated hidden BrowserWindow with JavaScript execution completely disabled.
 */
async function printFormattedHtml(ownerWindow, payload) {
  if (!payload || typeof payload.html !== 'string' || payload.html.length === 0) {
    return {
      ok: false,
      mode: 'electron_silent',
      errorCode: 'INVALID_PRINT_HTML',
      errorMessageAr: 'محتوى الطباعة غير صالح أو فارغ.',
    };
  }

  if (Buffer.byteLength(payload.html, 'utf8') > MAX_HTML_BYTES) {
    return {
      ok: false,
      mode: 'electron_silent',
      errorCode: 'PAYLOAD_TOO_LARGE',
      errorMessageAr: 'حجم مستند الطباعة يتجاوز الحد المسموح به.',
    };
  }

  const target = await resolveInstalledPrinter(ownerWindow, payload.printerName);
  if (!target.ok) {
    return {
      ok: false,
      mode: 'electron_silent',
      errorCode: target.errorCode,
      errorMessageAr: target.errorMessageAr,
    };
  }

  const paperWidthMm = Math.max(20, Math.min(220, Number(payload.paperWidthMm) || 80));
  const paperHeightMm = Math.max(15, Math.min(3000, Number(payload.paperHeightMm) || 297));
  const copies = Math.max(1, Math.min(50, Math.trunc(Number(payload.copies) || 1)));
  const silent = payload.silent !== false;

  const printWin = new BrowserWindow({
    show: false,
    width: Math.round(paperWidthMm * 4),
    height: 600,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      javascript: false, // Zero script execution inside print template window
      webSecurity: true,
    },
  });

  try {
    const encodedHtml = `data:text/html;charset=utf-8,${encodeURIComponent(payload.html)}`;
    await printWin.loadURL(encodedHtml);

    return await new Promise((resolve) => {
      printWin.webContents.print(
        {
          silent,
          printBackground: true,
          deviceName: target.printer.name,
          copies,
          margins: { marginType: 'none' },
          pageSize: {
            width: Math.round(paperWidthMm * 1000), // microns
            height: Math.round(paperHeightMm * 1000),
          },
        },
        (success, failureReason) => {
          if (!success) {
            resolve({
              ok: false,
              mode: 'electron_silent',
              errorCode: 'PRINTER_SPOOL_FAILED',
              errorMessageAr: `تعذر إرسال الطباعة إلى "${target.printer.displayName}" (${failureReason || 'الطابعة غير متصلة أو نفد الورق'}). بيانات الفاتورة محفوظة بأمان.`,
            });
            return;
          }
          resolve({
            ok: true,
            mode: 'electron_silent',
          });
        }
      );
    });
  } catch (err) {
    return {
      ok: false,
      mode: 'electron_silent',
      errorCode: 'PRINT_WINDOW_ERROR',
      errorMessageAr: `حدث خطأ أثناء تجهيز الطباعة الحرارية: ${err && err.message ? err.message : 'خطأ غير متوقع'}`,
    };
  } finally {
    if (!printWin.isDestroyed()) {
      printWin.destroy();
    }
  }
}

/**
 * Isolated ESC/POS raw transport boundary.
 * Validates the target printer & raw ESC/POS byte payload, and delegates to an optional
 * locally installed native Windows RAW spooler module if bundled in desktop builds.
 * Never spawns arbitrary shell commands with untrusted input.
 */
async function sendRawEscPos(ownerWindow, payload) {
  const printerName = sanitizePrinterName(payload && payload.printerName);
  if (!printerName) {
    return {
      ok: false,
      mode: 'electron_escpos',
      errorCode: 'PRINTER_REQUIRED',
      errorMessageAr: 'يرجى تحديد اسم طابعة الإيصالات الحرارية قبل إرسال أوامر ESC/POS.',
    };
  }

  if (!payload || typeof payload.payloadBase64 !== 'string' || payload.payloadBase64.length === 0) {
    return {
      ok: false,
      mode: 'electron_escpos',
      errorCode: 'EMPTY_ESCPOS_BUFFER',
      errorMessageAr: 'حزمة أوامر ESC/POS فارغة.',
    };
  }

  const rawBuffer = Buffer.from(payload.payloadBase64, 'base64');
  if (rawBuffer.length === 0 || rawBuffer.length > MAX_ESCPOS_BYTES) {
    return {
      ok: false,
      mode: 'electron_escpos',
      errorCode: 'INVALID_ESCPOS_SIZE',
      errorMessageAr: 'حجم حزمة ESC/POS خارج النطاق المسموح به.',
    };
  }

  const target = await resolveInstalledPrinter(ownerWindow, printerName);
  if (!target.ok) {
    return {
      ok: false,
      mode: 'electron_escpos',
      errorCode: target.errorCode,
      errorMessageAr: target.errorMessageAr,
    };
  }

  // Optional native raw spooler hook (e.g. bundled Windows winspool native addon)
  let nativeSpooler = null;
  try {
    nativeSpooler = require('./nativeEscPosSpooler.cjs');
  } catch {
    nativeSpooler = null;
  }

  if (!nativeSpooler || typeof nativeSpooler.writeRaw !== 'function') {
    return {
      ok: false,
      mode: 'electron_escpos',
      errorCode: 'RAW_SPOOLER_UNAVAILABLE',
      errorMessageAr:
        'تعريف الإرسال المباشر لأوامر ESC/POS الخام غير مفعّل على هذا الجهاز. سيستخدم النظام الطباعة الحرارية النظامية عبر ويندوز.',
    };
  }

  try {
    await nativeSpooler.writeRaw(target.printer.name, rawBuffer, sanitizePrinterName(payload.jobTitle) || 'MarketPro Receipt');
    return { ok: true, mode: 'electron_escpos' };
  } catch (err) {
    return {
      ok: false,
      mode: 'electron_escpos',
      errorCode: 'RAW_SPOOL_FAILED',
      errorMessageAr: `تعذر الإرسال المباشر للطابعة "${target.printer.displayName}": ${err && err.message ? err.message : 'انقطاع الاتصال'}`,
    };
  }
}

async function openCashDrawer(ownerWindow, payload) {
  const printerName = sanitizePrinterName(payload && payload.printerName);
  const pin = payload && Number(payload.pin) === 5 ? 5 : 2;
  const pulseMs = Math.max(20, Math.min(500, Number(payload && payload.pulseMs) || 100));
  const kickBytes = buildCashDrawerPulse(pin, pulseMs);

  return sendRawEscPos(ownerWindow, {
    printerName,
    payloadBase64: kickBytes.toString('base64'),
    jobTitle: 'MarketPro Cash Drawer Pulse',
  });
}

async function getHardwareStatus(ownerWindow) {
  const printersRes = await listSystemPrinters(ownerWindow);
  let hasNativeRaw = false;
  try {
    require.resolve('./nativeEscPosSpooler.cjs');
    hasNativeRaw = true;
  } catch {
    hasNativeRaw = false;
  }

  return {
    ok: true,
    mode: 'electron_silent',
    data: {
      isDesktop: true,
      platform: process.platform,
      printersCount: printersRes.ok && Array.isArray(printersRes.data) ? printersRes.data.length : 0,
      printers: printersRes.ok && Array.isArray(printersRes.data) ? printersRes.data : [],
      escPosServiceReady: hasNativeRaw,
    },
  };
}

module.exports = {
  listSystemPrinters,
  printFormattedHtml,
  sendRawEscPos,
  openCashDrawer,
  getHardwareStatus,
};
