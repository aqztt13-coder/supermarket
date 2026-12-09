import type {
  DesktopBridgeResult,
  HardwareDeviceType,
  PrintExecutionMode,
  PrintingSettingsRecord,
  PrintJobType,
  SystemPrinterInfo,
} from '../../shared/types/printing';
import { apiRequest } from '../api/httpClient';

export interface PrintExecutionOutcome {
  ok: boolean;
  mode: PrintExecutionMode;
  errorCode?: string;
  errorMessageAr?: string;
}

export function isElectronDesktopBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.marketProDesktop?.getRuntimeInfo);
}

export async function fetchAvailablePrinters(): Promise<{
  isDesktop: boolean;
  printers: SystemPrinterInfo[];
  escPosReady: boolean;
  noteAr: string;
}> {
  if (!isElectronDesktopBridgeAvailable() || !window.marketProDesktop?.getHardwareStatus) {
    return {
      isDesktop: false,
      printers: [],
      escPosReady: false,
      noteAr:
        'يعمل التطبيق حالياً في وضع المتصفح المحلي؛ تتوفر المعاينة والطباعة عبر حوار طباعة النظام، بينما تتفعل الطباعة الحرارية المباشرة ودرج النقد وقائمة طابعات ويندوز عند التشغيل داخل حزمة Electron المكتبية.',
    };
  }

  try {
    const res = await window.marketProDesktop.getHardwareStatus();
    if (!res.ok || !res.data) {
      return {
        isDesktop: true,
        printers: [],
        escPosReady: false,
        noteAr: res.errorMessageAr || 'تعذر قراءة حالة الطابعات من جسر سطح المكتب.',
      };
    }

    return {
      isDesktop: true,
      printers: res.data.printers,
      escPosReady: res.data.escPosServiceReady,
      noteAr:
        res.data.printersCount > 0
          ? `تم اكتشاف ${res.data.printersCount} طابعة محلية عبر نظام التشغيل.`
          : 'لم يتم العثور على طابعات مثبتة على نظام التشغيل حالياً.',
    };
  } catch {
    return {
      isDesktop: true,
      printers: [],
      escPosReady: false,
      noteAr: 'تعذر التواصل مع جسر الطابعات المحلي في التطبيق المكتبي.',
    };
  }
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Wraps a rendered React printable DOM container (already sanitized by React)
 * into a self-contained Arabic RTL HTML document for either Electron silent print
 * or isolated iframe browser printing (never uses window.open).
 */
export function buildStandalonePrintDocument(
  printableElement: HTMLElement,
  options: {
    title: string;
    paperWidthMm: number;
    paperHeightMm?: number;
    marginTopMm?: number;
    marginBottomMm?: number;
    marginLeftMm?: number;
    marginRightMm?: number;
  }
): string {
  const safeTitle = escapeHtmlText(options.title);
  const wMm = Math.max(20, Math.min(220, options.paperWidthMm));
  const hRule = options.paperHeightMm
    ? `${wMm}mm ${Math.max(12, Math.min(3000, options.paperHeightMm))}mm`
    : `${wMm}mm auto`;
  const mTop = options.marginTopMm ?? 2;
  const mRight = options.marginRightMm ?? 2;
  const mBottom = options.marginBottomMm ?? 4;
  const mLeft = options.marginLeftMm ?? 2;

  const cloned = printableElement.cloneNode(true) as HTMLElement;
  // Strip any interactive/no-print elements defensively
  cloned.querySelectorAll('.no-print, script, iframe').forEach((node) => node.remove());

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @page {
      size: ${hRule};
      margin: ${mTop}mm ${mRight}mm ${mBottom}mm ${mLeft}mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      direction: rtl;
      font-family: "IBM Plex Sans Arabic", "Cairo", "Segoe UI", Tahoma, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .mp-print-root {
      width: 100%;
      margin: 0 auto;
    }
    table { width: 100%; border-collapse: collapse; }
    svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
    img { max-width: 100%; height: auto; }
  </style>
</head>
<body>
  <div class="mp-print-root">${cloned.outerHTML}</div>
</body>
</html>`;
}

async function printViaHiddenIframe(htmlDoc: string): Promise<PrintExecutionOutcome> {
  return new Promise((resolve) => {
    try {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.left = '-9999px';
      iframe.style.top = '-9999px';
      iframe.srcdoc = htmlDoc;

      const cleanup = () => {
        setTimeout(() => {
          iframe.remove();
        }, 1200);
      };

      iframe.onload = () => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            cleanup();
            resolve({
              ok: false,
              mode: 'browser_print',
              errorCode: 'PRINT_IFRAME_UNAVAILABLE',
              errorMessageAr: 'تعذر تهيئة إطار الطباعة في المتصفح. يمكنك إعادة المحاولة.',
            });
            return;
          }
          win.focus();
          win.print();
          cleanup();
          resolve({ ok: true, mode: 'browser_print' });
        } catch (err) {
          cleanup();
          resolve({
            ok: false,
            mode: 'browser_print',
            errorCode: 'BROWSER_PRINT_ERROR',
            errorMessageAr:
              err instanceof Error
                ? `تعذر فتح حوار الطباعة: ${err.message}`
                : 'تعذر إرسال المستند إلى الطابعة. تم حفظ بيانات الفاتورة بأمان.',
          });
        }
      };

      iframe.onerror = () => {
        cleanup();
        resolve({
          ok: false,
          mode: 'browser_print',
          errorCode: 'PRINT_IFRAME_LOAD_ERROR',
          errorMessageAr: 'فشل تحميل مستند الطباعة في الإطار المعزول.',
        });
      };

      document.body.appendChild(iframe);
    } catch (err) {
      resolve({
        ok: false,
        mode: 'browser_print',
        errorCode: 'PRINT_INIT_ERROR',
        errorMessageAr:
          err instanceof Error ? err.message : 'تعذر بدء عملية الطباعة حالياً.',
      });
    }
  });
}

export async function executeSafeDocumentPrint(params: {
  element: HTMLElement | null;
  title: string;
  jobType: PrintJobType;
  referenceType?: string | null;
  referenceId?: number | null;
  referenceNumber?: string | null;
  printerName?: string | null;
  paperWidthLabel: string;
  paperWidthMm: number;
  paperHeightMm?: number;
  marginTopMm?: number;
  marginBottomMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
  copies?: number;
  forceDuplicate?: boolean;
  simulateDisconnectFailure?: boolean;
}): Promise<PrintExecutionOutcome> {
  const copies = Math.max(1, Math.min(500, Math.trunc(params.copies ?? 1)));

  let outcome: PrintExecutionOutcome;

  if (params.simulateDisconnectFailure) {
    outcome = {
      ok: false,
      mode: isElectronDesktopBridgeAvailable() ? 'electron_silent' : 'browser_print',
      errorCode: 'PRINTER_DISCONNECTED',
      errorMessageAr: `الطابعة "${params.printerName || 'الطابعة الحرارية الافتراضية'}" غير متصلة أو نفد الورق. لم يتم إلغاء الفاتورة وتم حفظ جميع البيانات بأمان.`,
    };
  } else if (!params.element) {
    outcome = {
      ok: false,
      mode: 'browser_preview',
      errorCode: 'PRINT_SURFACE_MISSING',
      errorMessageAr: 'تعذر العثور على قالب الطباعة الجاهز. يرجى المحاولة مرة أخرى.',
    };
  } else {
    const htmlDoc = buildStandalonePrintDocument(params.element, {
      title: params.title,
      paperWidthMm: params.paperWidthMm,
      paperHeightMm: params.paperHeightMm,
      marginTopMm: params.marginTopMm,
      marginBottomMm: params.marginBottomMm,
      marginLeftMm: params.marginLeftMm,
      marginRightMm: params.marginRightMm,
    });

    if (isElectronDesktopBridgeAvailable() && window.marketProDesktop?.printHtml) {
      try {
        const res: DesktopBridgeResult = await window.marketProDesktop.printHtml({
          html: htmlDoc,
          printerName: params.printerName ?? null,
          paperWidthMm: params.paperWidthMm,
          paperHeightMm: params.paperHeightMm,
          silent: true,
          copies,
        });
        outcome = {
          ok: res.ok,
          mode: res.mode || 'electron_silent',
          errorCode: res.errorCode,
          errorMessageAr: res.errorMessageAr,
        };
      } catch (err) {
        outcome = {
          ok: false,
          mode: 'electron_silent',
          errorCode: 'ELECTRON_IPC_ERROR',
          errorMessageAr:
            err instanceof Error
              ? `تعذر الاتصال بجسر الطباعة المكتبي: ${err.message}`
              : 'تعذر الاتصال بجسر الطباعة المكتبي.',
        };
      }
    } else {
      outcome = await printViaHiddenIframe(htmlDoc);
    }
  }

  // Persist audit record & hardware error log non-blockingly so sales/UI never crash
  try {
    await apiRequest('/api/printing/jobs', {
      method: 'POST',
      body: {
        jobType: params.jobType,
        referenceType: params.referenceType ?? null,
        referenceId: params.referenceId ?? null,
        referenceNumber: params.referenceNumber ?? null,
        printerName: params.printerName ?? null,
        paperWidth: params.paperWidthLabel,
        copies,
        forceDuplicate: params.forceDuplicate,
        mode: outcome.mode,
        status: outcome.ok ? 'completed' : 'failed',
        errorCode: outcome.errorCode ?? null,
        errorMessageAr: outcome.errorMessageAr ?? null,
      },
    });
  } catch {
    // Logging failure never blocks cashier workflow
  }

  return outcome;
}

export async function triggerCashDrawerKick(
  settings: PrintingSettingsRecord,
  relatedInvoiceNumber?: string | null
): Promise<PrintExecutionOutcome> {
  if (!settings.cashDrawerEnabled || settings.cashDrawerTrigger === 'disabled') {
    return {
      ok: false,
      mode: 'browser_preview',
      errorCode: 'DRAWER_DISABLED',
      errorMessageAr: 'درج النقد غير مفعّل في إعدادات الأجهزة والطابعات.',
    };
  }

  let outcome: PrintExecutionOutcome;

  if (isElectronDesktopBridgeAvailable() && window.marketProDesktop?.openCashDrawer) {
    try {
      const res = await window.marketProDesktop.openCashDrawer({
        printerName: settings.receiptPrinterName || '',
        pin: settings.cashDrawerPin,
        pulseMs: settings.cashDrawerPulseMs,
      });
      outcome = {
        ok: res.ok,
        mode: res.mode || 'electron_escpos',
        errorCode: res.errorCode,
        errorMessageAr: res.errorMessageAr,
      };
    } catch (err) {
      outcome = {
        ok: false,
        mode: 'electron_escpos',
        errorCode: 'DRAWER_IPC_ERROR',
        errorMessageAr:
          err instanceof Error
            ? `تعذر إرسال نبضة فتح درج النقد: ${err.message}`
            : 'تعذر فتح درج النقد.',
      };
    }
  } else {
    outcome = {
      ok: false,
      mode: 'browser_preview',
      errorCode: 'DESKTOP_BRIDGE_REQUIRED',
      errorMessageAr:
        'إرسال نبضة ESC/POS لفتح درج النقد يتطلب تشغيل تطبيق سطح المكتب (Electron) المتصل بالطابعة الحرارية.',
    };
  }

  try {
    await apiRequest('/api/printing/hardware-logs', {
      method: 'POST',
      body: {
        deviceType: 'cash_drawer',
        deviceName: settings.receiptPrinterName || 'طابعة الإيصالات',
        severity: outcome.ok ? 'info' : 'warning',
        eventCode: outcome.ok ? 'CASH_DRAWER_OPENED' : outcome.errorCode || 'DRAWER_FAILED',
        messageAr: outcome.ok
          ? `تم إرسال نبضة فتح درج النقد (المنفذ ${settings.cashDrawerPin} · ${settings.cashDrawerPulseMs} مللي ثانية)`
          : outcome.errorMessageAr || 'تعذر فتح درج النقد.',
        relatedInvoiceNumber: relatedInvoiceNumber ?? null,
      },
    });
  } catch {
    // Non-blocking audit
  }

  return outcome;
}

export async function logHardwareDiagnosticEvent(payload: {
  deviceType: HardwareDeviceType;
  deviceName?: string | null;
  severity: 'info' | 'warning' | 'error';
  eventCode: string;
  messageAr: string;
  relatedInvoiceNumber?: string | null;
  details?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    await apiRequest('/api/printing/hardware-logs', {
      method: 'POST',
      body: payload,
    });
  } catch {
    // Non-blocking
  }
}
