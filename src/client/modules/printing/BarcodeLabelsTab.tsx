import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  Plus,
  Printer,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ProductListItem } from '../../../shared/types/catalog';
import type {
  GeneratedInternalBarcodeResponse,
  LabelPrintQueueItem,
  PrintingSettingsRecord,
  RetailBarcodeFormat,
} from '../../../shared/types/printing';
import { detectBestBarcodeFormat } from '../../../shared/utils/barcodeEngine';
import { formatIQD } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { BarcodeLabelSheet } from '../../components/printing/BarcodeLabelSheet';
import { BarcodeSvg } from '../../components/printing/BarcodeSvg';
import { executeSafeDocumentPrint } from '../../services/hardwarePrintClient';

interface BarcodeLabelsTabProps {
  settings: PrintingSettingsRecord;
  storeName: string;
  saving: boolean;
  onChange: (next: PrintingSettingsRecord) => void;
  onSave: () => Promise<void>;
  onPrintRecorded: () => void;
}

const LABEL_PRESETS = [
  { label: '40 × 25 ملم (صغير)', w: 40, h: 25, cols: 2 },
  { label: '50 × 25 ملم (قياسي)', w: 50, h: 25, cols: 2 },
  { label: '50 × 30 ملم (سوبرماركت)', w: 50, h: 30, cols: 2 },
  { label: '60 × 40 ملم (رفوف)', w: 60, h: 40, cols: 2 },
];

export function BarcodeLabelsTab({
  settings,
  storeName,
  saving,
  onChange,
  onSave,
  onPrintRecorded,
}: BarcodeLabelsTabProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [queue, setQueue] = useState<LabelPrintQueueItem[]>([]);
  const [printingLabels, setPrintingLabels] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Internal barcode generator state
  const [genFormat, setGenFormat] = useState<RetailBarcodeFormat>(settings.defaultBarcodeFormat);
  const [genPrefix, setGenPrefix] = useState(settings.internalBarcodePrefix || '200');
  const [genTargetProductId, setGenTargetProductId] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [generatedResult, setGeneratedResult] = useState<GeneratedInternalBarcodeResponse | null>(
    null
  );

  // Manual barcode validator state
  const [validateCode, setValidateCode] = useState('');
  const [validationRes, setValidationRes] = useState<{
    validFormat: boolean;
    isUnique: boolean;
    duplicateProductNameAr: string | null;
    errorAr: string | null;
  } | null>(null);

  const loadProducts = async () => {
    setLoadingProducts(true);
    try {
      const res = await apiRequest<{ items: ProductListItem[] }>('/api/products?status=active');
      setProducts(res.items);
      // Pre-populate 1 sample item in preview queue if empty and products exist
      if (res.items.length > 0) {
        setQueue((prev) => {
          if (prev.length > 0) return prev;
          const first = res.items[0];
          const code = first.primaryBarcode || first.sku;
          return [
            {
              id: `p-${first.id}-${code}`,
              productId: first.id,
              productNameAr: first.nameAr,
              sku: first.sku,
              barcode: code,
              format: detectBestBarcodeFormat(code),
              salePriceIqd: first.salePriceIqd,
              unitSymbolAr: first.baseUnitSymbolAr,
              quantity: 4,
            },
          ];
        });
      }
    } catch {
      setProducts([]);
    } finally {
      setLoadingProducts(false);
    }
  };

  useEffect(() => {
    void loadProducts();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.nameAr.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.primaryBarcode || '').toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [products, searchQuery]);

  const totalLabelsCount = useMemo(
    () => queue.reduce((acc, item) => acc + Math.max(1, item.quantity), 0),
    [queue]
  );

  const addProductToQueue = (product: ProductListItem, customBarcode?: string, qty = 1) => {
    const code = (customBarcode || product.primaryBarcode || product.sku).trim();
    const id = `p-${product.id}-${code}`;
    setQueue((prev) => {
      const existing = prev.find((i) => i.id === id);
      if (existing) {
        return prev.map((i) => (i.id === id ? { ...i, quantity: i.quantity + qty } : i));
      }
      return [
        ...prev,
        {
          id,
          productId: product.id,
          productNameAr: product.nameAr,
          sku: product.sku,
          barcode: code,
          format: detectBestBarcodeFormat(code),
          salePriceIqd: product.salePriceIqd,
          unitSymbolAr: product.baseUnitSymbolAr,
          quantity: qty,
        },
      ];
    });
  };

  const handleGenerateInternalBarcode = async () => {
    setGenerating(true);
    setFeedback(null);
    try {
      const targetId = genTargetProductId ? Number(genTargetProductId) : null;
      const result = await apiRequest<GeneratedInternalBarcodeResponse>(
        '/api/printing/barcodes/generate',
        {
          method: 'POST',
          body: {
            format: genFormat,
            prefix: genPrefix.trim() || '200',
            attachToProductId: targetId,
          },
        }
      );
      setGeneratedResult(result);
      setFeedback({
        type: 'success',
        text: result.attachedProductNameAr
          ? `تم توليد الباركود الداخلي الفريد ${result.barcode} وربطه بالمنتج "${result.attachedProductNameAr}" مع الحفاظ التام على باركودات المصنع (${result.preservedManufacturerBarcodesCount}).`
          : `تم توليد الباركود الداخلي الفريد ${result.barcode} (${result.format}) بنجاح.`,
      });
      if (targetId) {
        const prod = products.find((p) => p.id === targetId);
        if (prod) {
          addProductToQueue(prod, result.barcode, 4);
        }
        void loadProducts();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر توليد الباركود الداخلي.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleValidateManualBarcode = async () => {
    if (!validateCode.trim()) return;
    try {
      const res = await apiRequest<{
        validFormat: boolean;
        isUnique: boolean;
        duplicateProductNameAr: string | null;
        errorAr: string | null;
      }>('/api/printing/barcodes/validate', {
        method: 'POST',
        body: { barcode: validateCode.trim() },
      });
      setValidationRes(res);
    } catch (err) {
      setValidationRes({
        validFormat: false,
        isUnique: false,
        duplicateProductNameAr: null,
        errorAr: err instanceof Error ? err.message : 'تعذر فحص الباركود.',
      });
    }
  };

  const handlePrintLabels = async () => {
    if (queue.length === 0) {
      setFeedback({ type: 'error', text: 'أضف منتجاً واحداً على الأقل إلى قائمة الطباعة أولاً.' });
      return;
    }

    setPrintingLabels(true);
    setFeedback(null);
    const sheetWidthMm =
      settings.labelColumns * settings.labelWidthMm +
      Math.max(0, settings.labelColumns - 1) * settings.labelGapMm +
      6;

    const outcome = await executeSafeDocumentPrint({
      element: sheetRef.current,
      title: `ملصقات الباركود (${totalLabelsCount} ملصق)`,
      jobType: 'barcode_label',
      referenceType: 'barcode_batch',
      referenceNumber: `LBL-${totalLabelsCount}`,
      printerName: settings.labelPrinterName,
      paperWidthLabel: `${settings.labelWidthMm}x${settings.labelHeightMm}mm`,
      paperWidthMm: sheetWidthMm,
      marginTopMm: 2,
      marginBottomMm: 2,
      marginLeftMm: 2,
      marginRightMm: 2,
      copies: totalLabelsCount,
    });

    setPrintingLabels(false);
    if (outcome.ok) {
      setFeedback({
        type: 'success',
        text: `تم إرسال دفعة ملصقات الباركود (${totalLabelsCount} ملصق) بنجاح.`,
      });
    } else {
      setFeedback({
        type: 'error',
        text: outcome.errorMessageAr || 'تعذر طباعة ملصقات الباركود.',
      });
    }
    onPrintRecorded();
  };

  const demoFallbackQueue: LabelPrintQueueItem[] =
    queue.length > 0
      ? queue
      : [
          {
            id: 'demo-label',
            productId: 0,
            productNameAr: 'رز عنبر عراقي فاخر 5 كغم',
            sku: 'PRD-0001',
            barcode: generatedResult?.barcode || '2000000000015',
            format: generatedResult?.format || 'EAN13',
            salePriceIqd: 14500,
            unitSymbolAr: 'كيس',
            quantity: 4,
          },
        ];

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert variant={feedback.type === 'success' ? 'success' : 'error'}>{feedback.text}</Alert>
      ) : null}

      {/* Top Row: Internal Barcode Generator & Duplicate Validator */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            title="مولّد الباركود الداخلي الفريد"
            subtitle="توليد باركودات داخلية للمنتجات غير المرقّمة أو الموزونة دون استبدال باركودات المصنع الأصلية أبداً"
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  معيار الباركود
                </label>
                <select
                  value={genFormat}
                  onChange={(e) => setGenFormat(e.target.value as RetailBarcodeFormat)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="EAN13">EAN-13 داخلي (موصى به)</option>
                  <option value="EAN8">EAN-8 مختصر (ملصقات صغيرة)</option>
                  <option value="CODE128">Code 128 (رقمي وحرفي)</option>
                </select>
              </div>

              <Input
                label="بادئة المتجر (200–299)"
                dir="ltr"
                maxLength={3}
                className="text-left font-mono tabular-nums"
                value={genPrefix}
                onChange={(e) => setGenPrefix(e.target.value.replace(/\D/g, '').slice(0, 3))}
                placeholder="200"
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  ربط بمنتج (اختياري)
                </label>
                <select
                  value={genTargetProductId}
                  onChange={(e) => setGenTargetProductId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">توليد رمز فقط دون ربط</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameAr} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                عند ربط الباركود بمنتج، يُضاف كباركود داخلي مستقل ويبقى باركود المصنع محفوظاً كما هو.
              </p>
              <Button
                type="button"
                variant="primary"
                loading={generating}
                onClick={() => void handleGenerateInternalBarcode()}
                icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
              >
                توليد باركود داخلي فريد
              </Button>
            </div>

            {generatedResult ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-teal-200 bg-teal-50/50 p-3.5 dark:border-teal-900/60 dark:bg-teal-950/30">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800 dark:text-teal-300">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    باركود فريد جاهز للاستخدام ({generatedResult.format})
                  </div>
                  <div className="font-mono text-base font-bold text-slate-900 dark:text-white" dir="ltr">
                    {generatedResult.barcode}
                  </div>
                  {generatedResult.attachedProductNameAr ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      مرتبط بالمنتج: {generatedResult.attachedProductNameAr}
                    </div>
                  ) : null}
                </div>
                <div className="rounded bg-white p-2 shadow-xs">
                  <BarcodeSvg
                    value={generatedResult.barcode}
                    format={generatedResult.format}
                    height={36}
                    showValue={true}
                    className="w-[170px]"
                  />
                </div>
              </div>
            ) : null}
          </CardBody>
        </Card>

        {/* Duplicate & Checksum Validator */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="فحص التكرار وصلاحية الباركود"
            subtitle="التأكد من عدم وجود تكرار مع منتجات أخرى وصحة رقم التحقق"
          />
          <CardBody className="space-y-3">
            <div className="flex gap-2">
              <div className="flex-1">
                <Input
                  label="أدخل أو امسح الباركود للفحص"
                  dir="ltr"
                  className="text-left font-mono"
                  value={validateCode}
                  onChange={(e) => {
                    setValidateCode(e.target.value);
                    setValidationRes(null);
                  }}
                  placeholder="6281000000018"
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="secondary"
                  className="h-10"
                  onClick={() => void handleValidateManualBarcode()}
                  icon={<Barcode className="h-4 w-4" aria-hidden="true" />}
                >
                  فحص
                </Button>
              </div>
            </div>

            {validationRes ? (
              <Alert
                variant={validationRes.validFormat && validationRes.isUnique ? 'success' : 'error'}
              >
                {validationRes.validFormat && validationRes.isUnique
                  ? 'الباركود صالح وفريد غير مستخدم لأي منتج آخر في قاعدة البيانات.'
                  : validationRes.errorAr || 'الباركود غير صالح أو مكرر.'}
              </Alert>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يدعم الفحص معايير EAN-13 و EAN-8 و Code 128 ويتحقق مباشرةً من جدول باركودات المنتجات.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Bottom Row: Label Designer + Product Queue + Live Label Sheet */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Dimensions & Product Batch Queue (6 cols) */}
        <div className="space-y-6 xl:col-span-6">
          <Card>
            <CardHeader
              title="أبعاد ومحتوى ملصق الباركود"
              subtitle="ضبط المقاس بالمليمتر وعدد الأعمدة في الصف للطباعة الحرارية أو الورقية"
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={saving}
                  onClick={() => void onSave()}
                  icon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  حفظ المقاسات
                </Button>
              }
            />
            <CardBody className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {LABEL_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...settings,
                        labelWidthMm: preset.w,
                        labelHeightMm: preset.h,
                        labelColumns: preset.cols,
                      })
                    }
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      settings.labelWidthMm === preset.w && settings.labelHeightMm === preset.h
                        ? 'border-[#0D9488] bg-teal-50 text-[#0B1F3A] dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Input
                  label="العرض (ملم)"
                  type="number"
                  min="20"
                  max="120"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.labelWidthMm)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      labelWidthMm: Math.max(20, Math.min(120, Number(e.target.value) || 50)),
                    })
                  }
                />
                <Input
                  label="الارتفاع (ملم)"
                  type="number"
                  min="12"
                  max="100"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.labelHeightMm)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      labelHeightMm: Math.max(12, Math.min(100, Number(e.target.value) || 25)),
                    })
                  }
                />
                <Input
                  label="الأعمدة"
                  type="number"
                  min="1"
                  max="6"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.labelColumns)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      labelColumns: Math.max(1, Math.min(6, Number(e.target.value) || 2)),
                    })
                  }
                />
                <Input
                  label="الفراغ (ملم)"
                  type="number"
                  min="0"
                  max="15"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={String(settings.labelGapMm)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      labelGapMm: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['labelShowStoreName', 'إظهار اسم المتجر'],
                    ['labelShowProductName', 'إظهار اسم المنتج'],
                    ['labelShowPrice', 'إظهار سعر البيع (د.ع)'],
                    ['labelShowBarcodeNumber', 'إظهار رقم الباركود'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-800 dark:text-slate-200"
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
            </CardBody>
          </Card>

          {/* Product Selector & Batch Queue */}
          <Card>
            <CardHeader
              title="قائمة الطباعة المفردة والدفعية"
              subtitle="اختر المنتجات وحدد عدد الملصقات المطلوب لكل صنف"
            />
            <CardBody className="space-y-4">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 right-3 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث باسم المنتج أو SKU أو الباركود لإضافته إلى الدفعة..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-9 pl-3 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {loadingProducts ? (
                <p className="text-xs text-slate-500">جارٍ تحميل قائمة المنتجات...</p>
              ) : filteredProducts.length === 0 ? (
                <p className="text-xs text-slate-500">
                  لا توجد منتجات نشطة مطابقة للبحث حالياً. يمكنك إضافة منتجات من وحدة المنتجات.
                </p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                  {filteredProducts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                          {p.nameAr}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          <span className="font-mono" dir="ltr">
                            {p.primaryBarcode || p.sku}
                          </span>{' '}
                          · {formatIQD(p.salePriceIqd)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => addProductToQueue(p, undefined, 2)}
                        icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        إضافة
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* Active Queue */}
              {queue.length > 0 ? (
                <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                    <span>الأصناف المحددة للطباعة ({queue.length})</span>
                    <span className="tabular-nums text-[#0D9488]">
                      إجمالي الملصقات: {totalLabelsCount}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {queue.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950/60"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {item.productNameAr}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500" dir="ltr">
                            {item.barcode} ({item.format})
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={200}
                            aria-label={`عدد ملصقات ${item.productNameAr}`}
                            value={item.quantity}
                            onChange={(e) => {
                              const nextQty = Math.max(
                                1,
                                Math.min(200, Math.trunc(Number(e.target.value) || 1))
                              );
                              setQueue((prev) =>
                                prev.map((q) => (q.id === item.id ? { ...q, quantity: nextQty } : q))
                              );
                            }}
                            className="h-8 w-16 rounded border border-slate-300 bg-white px-2 text-center font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                            aria-label={`حذف ${item.productNameAr} من قائمة الطباعة`}
                            className="rounded p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardBody>
          </Card>
        </div>

        {/* Right: Live Printable Barcode Sheet (6 cols) */}
        <Card className="xl:col-span-6">
          <CardHeader
            title="معاينة ورقة ملصقات الباركود"
            subtitle={`المقاس: ${settings.labelWidthMm} × ${settings.labelHeightMm} ملم · ${settings.labelColumns} أعمدة · ${queue.length > 0 ? `${totalLabelsCount} ملصق` : 'نموذج معاينة'}`}
            action={
              <Button
                type="button"
                variant="primary"
                loading={printingLabels}
                disabled={queue.length === 0}
                onClick={() => void handlePrintLabels()}
                icon={<Printer className="h-4 w-4" aria-hidden="true" />}
              >
                طباعة الملصقات ({totalLabelsCount})
              </Button>
            }
          />
          <CardBody>
            <div className="max-h-[600px] overflow-auto rounded-lg border border-slate-200 bg-slate-100/80 p-4 text-center dark:border-slate-800 dark:bg-slate-950/70">
              <div ref={sheetRef} className="inline-block">
                <BarcodeLabelSheet
                  items={demoFallbackQueue}
                  storeName={storeName}
                  labelWidthMm={settings.labelWidthMm}
                  labelHeightMm={settings.labelHeightMm}
                  columns={settings.labelColumns}
                  gapMm={settings.labelGapMm}
                  showStoreName={settings.labelShowStoreName}
                  showProductName={settings.labelShowProductName}
                  showPrice={settings.labelShowPrice}
                  showBarcodeNumber={settings.labelShowBarcodeNumber}
                  maxPreviewLabels={60}
                />
              </div>
              {totalLabelsCount > 60 ? (
                <p className="mt-2 text-xs text-slate-500">
                  تظهر أول 60 ملصقاً في المعاينة السريعة، وتُطبع كامل الدفعة عند الإرسال.
                </p>
              ) : null}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
