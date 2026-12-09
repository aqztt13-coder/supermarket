import { useEffect, useRef, useState } from 'react';
import { Banknote, Copy, Printer, RotateCcw } from 'lucide-react';
import type { ReceiptPaperWidth } from '../../../shared/types/domain';
import type { PrintingSettingsRecord } from '../../../shared/types/printing';
import type { SaleInvoiceDetail, SalesReturnRecord } from '../../../shared/types/sales';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { ThermalReceiptView } from '../../components/printing/ThermalReceiptView';
import { useAuth } from '../../context/AuthContext';
import {
  executeSafeDocumentPrint,
  triggerCashDrawerKick,
} from '../../services/hardwarePrintClient';

interface ReceiptPrintDialogProps {
  open: boolean;
  onClose: () => void;
  invoice?: SaleInvoiceDetail | null;
  salesReturn?: SalesReturnRecord | null;
  isReprintContext?: boolean;
  autoPrintOnOpen?: boolean;
}

export function ReceiptPrintDialog({
  open,
  onClose,
  invoice,
  salesReturn,
  isReprintContext = false,
  autoPrintOnOpen = false,
}: ReceiptPrintDialogProps) {
  const { store } = useAuth();
  const receiptContainerRef = useRef<HTMLDivElement | null>(null);
  const autoPrintedKeyRef = useRef<string | null>(null);

  const [printingSettings, setPrintingSettings] = useState<PrintingSettingsRecord | null>(null);
  const [paperWidth, setPaperWidth] = useState<ReceiptPaperWidth>(
    store?.receiptPaperWidth ?? '80mm'
  );
  const [priorPrintCount, setPriorPrintCount] = useState(0);
  const [forceDuplicate, setForceDuplicate] = useState(isReprintContext);
  const [printing, setPrinting] = useState(false);
  const [openingDrawer, setOpeningDrawer] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    variant: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const isReturn = Boolean(salesReturn);
  const docId = isReturn ? salesReturn?.id ?? null : invoice?.id ?? null;
  const docNumber = isReturn ? salesReturn?.returnNumber ?? '' : invoice?.invoiceNumber ?? '';
  const refType = isReturn ? 'sales_return' : 'sales_invoice';

  useEffect(() => {
    if (!open || !docId) return;
    setStatusMessage(null);
    setForceDuplicate(isReprintContext);

    let cancelled = false;
    void (async () => {
      try {
        const [cfg, status] = await Promise.all([
          apiRequest<PrintingSettingsRecord>('/api/printing/settings').catch(() => null),
          apiRequest<{ count: number; nextIsDuplicate: boolean }>(
            `/api/printing/status/${refType}/${docId}`
          ).catch(() => ({ count: isReprintContext ? 1 : 0, nextIsDuplicate: isReprintContext })),
        ]);
        if (cancelled) return;
        if (cfg) {
          setPrintingSettings(cfg);
          setPaperWidth(cfg.paperWidth);
        }
        setPriorPrintCount(status.count);
        if (status.nextIsDuplicate || isReprintContext) {
          setForceDuplicate(true);
        }
      } catch {
        // Fallback to store defaults seamlessly
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, docId, refType, isReprintContext]);

  const effectiveIsDuplicate = forceDuplicate || priorPrintCount > 0;

  const runPrint = async (asDuplicate: boolean) => {
    if (!docId) return;
    setPrinting(true);
    setStatusMessage(null);

    const widthMm = paperWidth === '58mm' ? 58 : paperWidth === 'a4' ? 210 : 80;
    const outcome = await executeSafeDocumentPrint({
      element: receiptContainerRef.current,
      title: isReturn ? `إشعار مرتجع ${docNumber}` : `إيصال مبيعات ${docNumber}`,
      jobType: isReturn ? 'return_receipt' : 'receipt',
      referenceType: refType,
      referenceId: docId,
      referenceNumber: docNumber,
      printerName: printingSettings?.receiptPrinterName ?? null,
      paperWidthLabel: paperWidth,
      paperWidthMm: widthMm,
      marginTopMm: printingSettings?.marginTopMm ?? 2,
      marginBottomMm: printingSettings?.marginBottomMm ?? 4,
      marginLeftMm: printingSettings?.marginLeftMm ?? 2,
      marginRightMm: printingSettings?.marginRightMm ?? 2,
      copies: asDuplicate ? 1 : printingSettings?.copiesCount ?? 1,
      forceDuplicate: asDuplicate,
    });

    setPrinting(false);

    if (outcome.ok) {
      setPriorPrintCount((c) => c + 1);
      setStatusMessage({
        variant: 'success',
        text: asDuplicate
          ? 'تم إرسال النسخة المكررة للطباعة بنجاح دون إنشاء أي فاتورة جديدة.'
          : 'تم إرسال الإيصال للطباعة بنجاح.',
      });
    } else {
      setStatusMessage({
        variant: 'error',
        text:
          outcome.errorMessageAr ||
          'تعذر الطباعة حالياً — الفاتورة محفوظة بالكامل ويمكنك إعادة المحاولة أو المعاينة.',
      });
    }
  };

  // Optional auto-print immediately after a completed POS sale
  useEffect(() => {
    if (!open || !autoPrintOnOpen || !docId || !printingSettings?.autoPrintAfterSale) {
      return;
    }
    const key = `${refType}:${docId}`;
    if (autoPrintedKeyRef.current === key) return;
    autoPrintedKeyRef.current = key;

    const timer = setTimeout(() => {
      void runPrint(false);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoPrintOnOpen, docId, printingSettings?.autoPrintAfterSale]);

  const handleOpenCashDrawer = async () => {
    if (!printingSettings) return;
    setOpeningDrawer(true);
    const res = await triggerCashDrawerKick(printingSettings, docNumber);
    setOpeningDrawer(false);
    setStatusMessage({
      variant: res.ok ? 'success' : 'warning',
      text: res.ok
        ? 'تم إرسال أمر فتح درج النقد بنجاح.'
        : res.errorMessageAr || 'تعذر فتح درج النقد.',
    });
  };

  if (!invoice && !salesReturn) {
    return null;
  }

  const title = isReturn ? 'طباعة إشعار مرتجع مبيعات' : 'طباعة ومعاينة إيصال المبيعات';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle="معاينة حرارية عربية (58 ملم / 80 ملم / A4) — إعادة الطباعة لا تُنشئ فاتورة جديدة، وفشل الطباعة لا يُلغي البيع."
      size="lg"
      footer={
        <div className="no-print flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              إغلاق
            </Button>
            {printingSettings?.cashDrawerEnabled ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={openingDrawer}
                onClick={() => void handleOpenCashDrawer()}
                icon={<Banknote className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                فتح درج النقد
              </Button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              loading={printing}
              onClick={() => {
                setForceDuplicate(true);
                void runPrint(true);
              }}
              icon={<Copy className="h-4 w-4" aria-hidden="true" />}
            >
              طباعة نسخة مكررة
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={printing}
              onClick={() => void runPrint(effectiveIsDuplicate)}
              icon={
                statusMessage?.variant === 'error' ? (
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Printer className="h-4 w-4" aria-hidden="true" />
                )
              }
            >
              {statusMessage?.variant === 'error'
                ? 'إعادة محاولة الطباعة'
                : effectiveIsDuplicate
                  ? 'إعادة طباعة الإيصال'
                  : 'طباعة الإيصال'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Width & Duplicate Mode Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center gap-1.5">
            {(['58mm', '80mm', 'a4'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setPaperWidth(w)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  paperWidth === w
                    ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                    : 'bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {w === '58mm' ? '58 ملم' : w === '80mm' ? '80 ملم' : 'A4'}
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={effectiveIsDuplicate}
              onChange={(e) => setForceDuplicate(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
            />
            <span>إظهار إشارة «نسخة مكررة»</span>
          </label>
        </div>

        {statusMessage ? (
          <Alert variant={statusMessage.variant}>{statusMessage.text}</Alert>
        ) : null}

        {/* Thermal Receipt Preview Surface */}
        <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200 bg-slate-100/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
          <div ref={receiptContainerRef}>
            <ThermalReceiptView
              invoice={invoice}
              salesReturn={salesReturn}
              store={store}
              printing={printingSettings}
              paperWidthOverride={paperWidth}
              isDuplicate={effectiveIsDuplicate}
              copyNumber={effectiveIsDuplicate ? Math.max(2, priorPrintCount + 1) : 1}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
