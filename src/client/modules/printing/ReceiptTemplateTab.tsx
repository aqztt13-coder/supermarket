import { useMemo, useRef, useState } from 'react';
import { Copy, FileText, Printer, Save } from 'lucide-react';
import type { ReceiptPaperWidth, StoreSettings } from '../../../shared/types/domain';
import type { PrintingSettingsRecord } from '../../../shared/types/printing';
import type { SaleInvoiceDetail } from '../../../shared/types/sales';
import { buildEscPosReceiptPayload } from '../../../shared/utils/escposBuilder';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { ThermalReceiptView } from '../../components/printing/ThermalReceiptView';
import { executeSafeDocumentPrint } from '../../services/hardwarePrintClient';

interface ReceiptTemplateTabProps {
  settings: PrintingSettingsRecord;
  store: StoreSettings | null;
  saving: boolean;
  onChange: (next: PrintingSettingsRecord) => void;
  onSave: () => Promise<void>;
  onPrintRecorded: () => void;
}

function buildSampleInvoice(largeInvoice: boolean): SaleInvoiceDetail {
  const baseItems = [
    { name: 'رز عنبر عراقي فاخر 5 كغم', qty: 1, unit: 'كيس', price: 14500, discount: 500 },
    { name: 'زيت طبخ نباتي 1 لتر', qty: 2, unit: 'عبوة', price: 3250, discount: 0 },
    { name: 'حليب كامل الدسم طويل الأمد', qty: 3, unit: 'علبة', price: 1750, discount: 250 },
    { name: 'جبن أبيض طازج (بالوزن)', qty: 0.75, unit: 'كغم', price: 8000, discount: 0 },
  ];

  const itemsList = largeInvoice
    ? Array.from({ length: 24 }, (_, idx) => {
        const src = baseItems[idx % baseItems.length];
        return {
          id: idx + 1,
          productId: idx + 1,
          productNameAr: `${src.name} — دفعة ${idx + 1}`,
          productSku: `PRD-${String(idx + 1).padStart(4, '0')}`,
          barcodeSnapshot: `62810000${String(idx + 1).padStart(5, '0')}`,
          unitId: 1,
          unitSymbolAr: src.unit,
          conversionFactor: 1,
          quantity: src.qty,
          baseQuantity: src.qty,
          returnedBaseQty: 0,
          returnableBaseQty: src.qty,
          unitPriceIqd: src.price,
          unitCostIqd: Math.round(src.price * 0.78),
          discountIqd: idx % 4 === 0 ? 250 : 0,
          taxIqd: 0,
          lineTotalIqd: Math.round(src.qty * src.price) - (idx % 4 === 0 ? 250 : 0),
          totalCostIqd: Math.round(src.qty * src.price * 0.78),
          isWeighted: src.unit === 'كغم',
          allowsDecimal: src.unit === 'كغم',
          allocations: [],
        };
      })
    : baseItems.map((src, idx) => ({
        id: idx + 1,
        productId: idx + 1,
        productNameAr: src.name,
        productSku: `PRD-${String(idx + 1).padStart(4, '0')}`,
        barcodeSnapshot: `62810000${String(idx + 1).padStart(5, '0')}`,
        unitId: 1,
        unitSymbolAr: src.unit,
        conversionFactor: 1,
        quantity: src.qty,
        baseQuantity: src.qty,
        returnedBaseQty: 0,
        returnableBaseQty: src.qty,
        unitPriceIqd: src.price,
        unitCostIqd: Math.round(src.price * 0.78),
        discountIqd: src.discount,
        taxIqd: 0,
        lineTotalIqd: Math.round(src.qty * src.price) - src.discount,
        totalCostIqd: Math.round(src.qty * src.price * 0.78),
        isWeighted: src.unit === 'كغم',
        allowsDecimal: src.unit === 'كغم',
        allocations: [],
      }));

  const subtotalIqd = itemsList.reduce((acc, i) => acc + Math.round(i.quantity * i.unitPriceIqd), 0);
  const lineDiscountTotalIqd = itemsList.reduce((acc, i) => acc + i.discountIqd, 0);
  const invoiceDiscountIqd = 500;
  const totalIqd = Math.max(0, subtotalIqd - lineDiscountTotalIqd - invoiceDiscountIqd);
  const totalCostIqd = itemsList.reduce((acc, i) => acc + i.totalCostIqd, 0);
  const tenderedIqd = Math.ceil(totalIqd / 5000) * 5000 + 5000;
  const changeIqd = tenderedIqd - totalIqd;

  return {
    id: 99999,
    invoiceNumber: largeInvoice ? 'SAL-000842' : 'SAL-000125',
    invoiceDate: new Date().toISOString().slice(0, 10),
    customerId: null,
    customerNameAr: 'عميل نقدي',
    cashierId: 1,
    cashierNameAr: 'أحمد العراقي',
    status: 'completed',
    statusLabelAr: 'مكتملة',
    isHeld: false,
    holdLabel: null,
    paymentStatus: 'paid',
    paymentStatusLabelAr: 'مدفوعة بالكامل',
    subtotalIqd,
    lineDiscountTotalIqd,
    discountIqd: invoiceDiscountIqd,
    taxRateBps: 0,
    taxIqd: 0,
    totalIqd,
    paidIqd: totalIqd,
    tenderedIqd,
    changeIqd,
    balanceDueIqd: 0,
    totalCostIqd,
    grossProfitIqd: totalIqd - totalCostIqd,
    itemsCount: itemsList.length,
    paymentMethodsSummaryAr: 'نقدي',
    notes: null,
    completedAt: new Date().toISOString(),
    cancelledAt: null,
    cancellationReasonAr: null,
    createdAt: new Date().toISOString(),
    items: itemsList,
    payments: [
      {
        id: 1,
        paymentMethod: 'cash',
        paymentMethodLabelAr: 'نقدي',
        amountIqd: totalIqd,
        referenceNumber: null,
        status: 'posted',
        notes: null,
        paidAt: new Date().toISOString(),
      },
    ],
    returns: [],
    hasReturns: false,
    canCancel: false,
    canReturn: false,
  };
}

export function ReceiptTemplateTab({
  settings,
  store,
  saving,
  onChange,
  onSave,
  onPrintRecorded,
}: ReceiptTemplateTabProps) {
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const [previewDuplicate, setPreviewDuplicate] = useState(false);
  const [previewLargeInvoice, setPreviewLargeInvoice] = useState(false);
  const [showEscPosText, setShowEscPosText] = useState(false);
  const [printingTest, setPrintingTest] = useState(false);
  const [printMessage, setPrintMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const sampleInvoice = useMemo(
    () => buildSampleInvoice(previewLargeInvoice),
    [previewLargeInvoice]
  );

  const escposPreview = useMemo(() => {
    const thermalWidth: '58mm' | '80mm' = settings.paperWidth === '58mm' ? '58mm' : '80mm';
    return buildEscPosReceiptPayload(
      sampleInvoice,
      {
        storeName: store?.storeName || 'ماركت برو',
        address: store?.address || 'بغداد — الكرادة الشرقية',
        phone: store?.phone || '07700000000',
        receiptHeader: store?.receiptHeader || 'أهلاً بكم في متجرنا',
        receiptFooter: store?.receiptFooter || 'شكراً لتسوقكم معنا — البضاعة المباعة لا ترد بدون إيصال',
      },
      settings,
      {
        paperWidth: thermalWidth,
        isDuplicate: previewDuplicate,
        includeDrawerKick: settings.cashDrawerEnabled,
      }
    );
  }, [sampleInvoice, store, settings, previewDuplicate]);

  const handlePrintTestReceipt = async () => {
    setPrintingTest(true);
    setPrintMessage(null);
    const widthMm =
      settings.paperWidth === '58mm' ? 58 : settings.paperWidth === 'a4' ? 210 : 80;

    const outcome = await executeSafeDocumentPrint({
      element: receiptRef.current,
      title: `إيصال تجريبي (${settings.paperWidth})`,
      jobType: 'test_page',
      referenceType: 'test_receipt',
      referenceNumber: sampleInvoice.invoiceNumber,
      printerName: settings.receiptPrinterName,
      paperWidthLabel: settings.paperWidth,
      paperWidthMm: widthMm,
      marginTopMm: settings.marginTopMm,
      marginBottomMm: settings.marginBottomMm,
      marginLeftMm: settings.marginLeftMm,
      marginRightMm: settings.marginRightMm,
      copies: 1,
      forceDuplicate: previewDuplicate,
    });

    setPrintingTest(false);
    if (outcome.ok) {
      setPrintMessage({
        type: 'success',
        text:
          outcome.mode === 'electron_silent'
            ? 'تم إرسال الإيصال التجريبي بنجاح إلى الطابعة الحرارية.'
            : 'تم فتح معاينة الطباعة النظامية للإيصال التجريبي بنجاح.',
      });
    } else {
      setPrintMessage({
        type: 'error',
        text: outcome.errorMessageAr || 'تعذر طباعة الإيصال التجريبي.',
      });
    }
    onPrintRecorded();
  };

  const widthOptions: Array<{ value: ReceiptPaperWidth; label: string; cols: string }> = [
    { value: '58mm', label: 'حراري 58 ملم', cols: '32 عمود' },
    { value: '80mm', label: 'حراري 80 ملم', cols: '48 عمود (قياسي)' },
    { value: 'a4', label: 'ورقي A4', cols: 'فاتورة كاملة' },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Configuration Form (7 columns) */}
      <div className="space-y-6 xl:col-span-7">
        <Card>
          <CardHeader
            title="قالب الإيصال الحراري وإعدادات الورق"
            subtitle="تخصيص عرض الورق، الهوامش، حجم الخط، القص التلقائي، وعناصر الإيصال العربي"
            action={
              <Button
                type="button"
                loading={saving}
                onClick={() => void onSave()}
                icon={<Save className="h-4 w-4" aria-hidden="true" />}
              >
                حفظ إعدادات الإيصال
              </Button>
            }
          />
          <CardBody className="space-y-5">
            {/* Paper width selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                عرض ورق الإيصال الافتراضي
              </label>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {widthOptions.map((opt) => {
                  const active = settings.paperWidth === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChange({ ...settings, paperWidth: opt.value })}
                      className={`rounded-lg border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                        active
                          ? 'border-[#0D9488] bg-teal-50/70 text-[#0B1F3A] dark:border-teal-500 dark:bg-teal-950/40 dark:text-teal-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      <div className="text-sm font-bold">{opt.label}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {opt.cols}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Font size, copies & cut mode */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  حجم خط الإيصال
                </label>
                <select
                  value={settings.fontSize}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      fontSize: e.target.value as PrintingSettingsRecord['fontSize'],
                    })
                  }
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="small">صغير (مكثف للأصناف الكثيرة)</option>
                  <option value="normal">متوسط (قياسي وموصى به)</option>
                  <option value="large">كبير (وضوح عالٍ)</option>
                </select>
              </div>

              <Input
                label="عدد النسخ التلقائية"
                type="number"
                min="1"
                max="5"
                dir="ltr"
                className="text-left tabular-nums"
                value={String(settings.copiesCount)}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    copiesCount: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                  })
                }
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  نمط القص التلقائي (ESC/POS)
                </label>
                <select
                  value={settings.cutMode}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      cutMode: e.target.value as PrintingSettingsRecord['cutMode'],
                    })
                  }
                  disabled={!settings.autoCutPaper}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="partial">قص جزئي (موصى به)</option>
                  <option value="full">قص كامل</option>
                </select>
              </div>
            </div>

            {/* Margins in mm */}
            <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                الهوامش بالمليمتر (ملم)
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Input
                  label="أعلى (ملم)"
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.marginTopMm)}
                  onChange={(e) =>
                    onChange({ ...settings, marginTopMm: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
                <Input
                  label="أسفل (ملم)"
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.marginBottomMm)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      marginBottomMm: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
                <Input
                  label="يمين (ملم)"
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.marginRightMm)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      marginRightMm: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
                <Input
                  label="يسار (ملم)"
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.marginLeftMm)}
                  onChange={(e) =>
                    onChange({ ...settings, marginLeftMm: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </div>
            </div>

            {/* Behavior & Template Visibility Checkboxes */}
            <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                خيارات الطباعة وعناصر الإيصال
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(
                  [
                    ['autoPrintAfterSale', 'طباعة الإيصال تلقائياً فور إتمام البيع'],
                    ['autoCutPaper', 'تفعيل القص التلقائي للورق عند دعم الطابعة'],
                    ['showLogo', 'إظهار شعار المتجر المحلي في الترويسة'],
                    ['showStoreAddress', 'إظهار عنوان المتجر والمدينة'],
                    ['showStorePhone', 'إظهار رقم هاتف المتجر'],
                    ['showCashier', 'إظهار اسم أمين الصندوق (الكاشير)'],
                    ['showCustomer', 'إظهار اسم العميل'],
                    ['showItemDiscounts', 'إظهار خصم كل صنف بشكل منفصل'],
                    ['showTaxBreakdown', 'إظهار تفصيل الضريبة (عند تطبيقها)'],
                    ['showInvoiceBarcode', 'إظهار باركود رقم الفاتورة أسفل الإيصال'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/40"
                  >
                    <input
                      type="checkbox"
                      checked={settings[key]}
                      onChange={(e) => onChange({ ...settings, [key]: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <Input
                label="عبارة تمييز النسخة المكررة (عند إعادة طباعة فاتورة سابقة)"
                value={settings.duplicateBadgeTextAr}
                onChange={(e) => onChange({ ...settings, duplicateBadgeTextAr: e.target.value })}
                placeholder="نسخة مكررة — إعادة طباعة"
                helperText="تظهر تلقائياً أعلى وأسفل الإيصال عند إعادة طباعة أي فاتورة لمنع التكرار والالتباس"
              />
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Live Thermal Preview (5 columns) */}
      <div className="space-y-4 xl:col-span-5">
        <Card>
          <CardHeader
            title="معاينة حية للإيصال الحراري"
            subtitle={`العرض الحالي: ${settings.paperWidth === '58mm' ? '58 ملم' : settings.paperWidth === 'a4' ? 'A4' : '80 ملم'} · اتجاه عربي RTL`}
          />
          <CardBody className="space-y-4">
            {/* Preview Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={previewDuplicate ? 'primary' : 'secondary'}
                onClick={() => setPreviewDuplicate((v) => !v)}
                icon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {previewDuplicate ? 'إخفاء شارة التكرار' : 'معاينة نسخة مكررة'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={previewLargeInvoice ? 'primary' : 'secondary'}
                onClick={() => setPreviewLargeInvoice((v) => !v)}
                icon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {previewLargeInvoice ? 'فاتورة اعتيادية (4 أصناف)' : 'اختبار فاتورة كبيرة (24 صنفاً)'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowEscPosText((v) => !v)}
              >
                {showEscPosText ? 'عرض المعاينة الرسومية' : 'معاينة نص ESC/POS'}
              </Button>
            </div>

            {printMessage ? (
              <Alert variant={printMessage.type === 'success' ? 'success' : 'error'}>
                {printMessage.text}
              </Alert>
            ) : null}

            {/* Live Preview Stage */}
            <div className="max-h-[540px] overflow-auto rounded-lg border border-slate-200 bg-slate-100/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
              {showEscPosText ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      حزمة أوامر ESC/POS ({escposPreview.columnsPerLine} عمود ·{' '}
                      {escposPreview.bytes.length} بايت)
                    </span>
                    <span>
                      قص الورق: {escposPreview.includesCutCommand ? 'مُدرج' : 'غير مُدرج'} · درج النقد:{' '}
                      {escposPreview.includesDrawerKick ? 'مُدرج' : 'غير مُدرج'}
                    </span>
                  </div>
                  <pre
                    dir="rtl"
                    className="overflow-x-auto rounded-md border border-slate-300 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-900"
                  >
                    {escposPreview.previewText}
                  </pre>
                </div>
              ) : (
                <div ref={receiptRef}>
                  <ThermalReceiptView
                    invoice={sampleInvoice}
                    store={store}
                    printing={settings}
                    isDuplicate={previewDuplicate}
                    copyNumber={previewDuplicate ? 2 : 1}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                تستخدم المعاينة الطابعة المحددة أو الطباعة النظامية عند عدم توفر طابعة فعلية.
              </span>
              <Button
                type="button"
                variant="primary"
                loading={printingTest}
                onClick={() => void handlePrintTestReceipt()}
                icon={<Printer className="h-4 w-4" aria-hidden="true" />}
              >
                طباعة تجريبية
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
