import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  Barcode,
  ImagePlus,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CategoryRecord,
  ProductDetailRecord,
  UnitRecord,
} from '../../../shared/types/catalog';
import { formatIQD } from '../../../shared/utils/formatters';
import { calculateProfitMargin } from '../../../shared/utils/inventoryMath';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';

interface ProductFormViewProps {
  mode: 'create' | 'edit';
  initialProduct?: ProductDetailRecord | null;
  categories: CategoryRecord[];
  units: UnitRecord[];
  onCancel: () => void;
  onSaved: (saved: ProductDetailRecord) => void;
}

interface BarcodeDraft {
  key: string;
  barcode: string;
  unitId: string;
  labelAr: string;
  isPrimary: boolean;
  isInternal: boolean;
}

interface UnitConversionDraft {
  key: string;
  unitId: string;
  factorToBase: string;
  salePriceIqd: string;
  wholesalePriceIqd: string;
}

interface PendingImageUpload {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  dataBase64: string;
  previewDataUrl: string;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024;

export function ProductFormView({
  mode,
  initialProduct,
  categories,
  units,
  onCancel,
  onSaved,
}: ProductFormViewProps) {
  const defaultUnitId = useMemo(() => {
    if (initialProduct?.baseUnitId) return String(initialProduct.baseUnitId);
    const piece = units.find((u) => u.code === 'piece');
    return String(piece?.id ?? units[0]?.id ?? '');
  }, [initialProduct, units]);

  const [sku, setSku] = useState(initialProduct?.sku ?? '');
  const [nameAr, setNameAr] = useState(initialProduct?.nameAr ?? '');
  const [descriptionAr, setDescriptionAr] = useState(initialProduct?.descriptionAr ?? '');
  const [categoryId, setCategoryId] = useState(
    initialProduct?.categoryId ? String(initialProduct.categoryId) : ''
  );
  const [brand, setBrand] = useState(initialProduct?.brand ?? '');
  const [manufacturer, setManufacturer] = useState(initialProduct?.manufacturer ?? '');
  const [baseUnitId, setBaseUnitId] = useState(defaultUnitId);
  const [costPriceIqd, setCostPriceIqd] = useState(
    initialProduct ? String(initialProduct.costPriceIqd) : '0'
  );
  const [salePriceIqd, setSalePriceIqd] = useState(
    initialProduct ? String(initialProduct.salePriceIqd) : '0'
  );
  const [wholesalePriceIqd, setWholesalePriceIqd] = useState(
    initialProduct?.wholesalePriceIqd != null ? String(initialProduct.wholesalePriceIqd) : ''
  );
  const [taxRatePercent, setTaxRatePercent] = useState(
    initialProduct ? String(initialProduct.taxRateBps / 100) : '0'
  );

  const [isWeighted, setIsWeighted] = useState(initialProduct?.isWeighted ?? false);
  const [trackInventory, setTrackInventory] = useState(initialProduct?.trackInventory ?? true);
  const [trackExpiry, setTrackExpiry] = useState(initialProduct?.trackExpiry ?? false);
  const [isActive, setIsActive] = useState(initialProduct?.isActive ?? true);

  const [minStockQty, setMinStockQty] = useState(
    initialProduct ? String(initialProduct.minStockQty) : '5'
  );
  const [maxStockQty, setMaxStockQty] = useState(
    initialProduct?.maxStockQty != null ? String(initialProduct.maxStockQty) : ''
  );
  const [reorderQty, setReorderQty] = useState(
    initialProduct?.reorderQty != null ? String(initialProduct.reorderQty) : ''
  );

  // Opening stock (create mode only)
  const [openingQty, setOpeningQty] = useState('');
  const [openingBatchNumber, setOpeningBatchNumber] = useState('');
  const [openingExpiryDate, setOpeningExpiryDate] = useState('');
  const [openingNotes, setOpeningNotes] = useState('');

  // Dynamic barcodes
  const [barcodes, setBarcodes] = useState<BarcodeDraft[]>(() =>
    initialProduct?.barcodes.map((b) => ({
      key: `b-${b.id}`,
      barcode: b.barcode,
      unitId: b.unitId ? String(b.unitId) : '',
      labelAr: b.labelAr ?? '',
      isPrimary: b.isPrimary,
      isInternal: b.isInternal,
    })) ?? []
  );
  const [newBarcodeText, setNewBarcodeText] = useState('');
  const [newBarcodeLabel, setNewBarcodeLabel] = useState('');
  const [newBarcodeUnitId, setNewBarcodeUnitId] = useState('');
  const [generatingBarcode, setGeneratingBarcode] = useState(false);

  // Dynamic unit conversions
  const [conversions, setConversions] = useState<UnitConversionDraft[]>(() =>
    initialProduct?.unitConversions.map((c) => ({
      key: `c-${c.id}`,
      unitId: String(c.unitId),
      factorToBase: String(c.factorToBase),
      salePriceIqd: c.salePriceIqd != null ? String(c.salePriceIqd) : '',
      wholesalePriceIqd: c.wholesalePriceIqd != null ? String(c.wholesalePriceIqd) : '',
    })) ?? []
  );

  // Local product image
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(
    initialProduct?.imageUrl ?? null
  );
  const [pendingImage, setPendingImage] = useState<PendingImageUpload | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedBaseUnit = useMemo(
    () => units.find((u) => String(u.id) === baseUnitId) ?? null,
    [units, baseUnitId]
  );

  const liveMargin = useMemo(() => {
    const cost = Number.parseInt(costPriceIqd || '0', 10);
    const sale = Number.parseInt(salePriceIqd || '0', 10);
    return calculateProfitMargin(
      Number.isFinite(cost) ? cost : 0,
      Number.isFinite(sale) ? sale : 0
    );
  }, [costPriceIqd, salePriceIqd]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive && !c.archivedAt),
    [categories]
  );

  const handleAddBarcode = () => {
    const code = newBarcodeText.trim();
    if (code.length < 3 || /\s/.test(code)) {
      setError('يرجى إدخال باركود صحيح (3 أحرف أو أرقام على الأقل وبدون مسافات).');
      return;
    }
    if (barcodes.some((b) => b.barcode === code)) {
      setError('هذا الباركود مضاف بالفعل لهذا المنتج.');
      return;
    }
    setError(null);
    setBarcodes((prev) => [
      ...prev,
      {
        key: `draft-${Date.now()}-${Math.random()}`,
        barcode: code,
        unitId: newBarcodeUnitId,
        labelAr: newBarcodeLabel.trim(),
        isPrimary: prev.length === 0,
        isInternal: false,
      },
    ]);
    setNewBarcodeText('');
    setNewBarcodeLabel('');
    setNewBarcodeUnitId('');
  };

  const handleGenerateInternalBarcode = async () => {
    setGeneratingBarcode(true);
    setError(null);
    try {
      const res = await apiRequest<{ barcode: string }>('/api/products/barcodes/generate', {
        method: 'POST',
      });
      setBarcodes((prev) => [
        ...prev,
        {
          key: `int-${Date.now()}`,
          barcode: res.barcode,
          unitId: baseUnitId,
          labelAr: 'باركود داخلي للمتجر',
          isPrimary: prev.length === 0,
          isInternal: true,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر توليد باركود داخلي.');
    } finally {
      setGeneratingBarcode(false);
    }
  };

  const handleSetPrimaryBarcode = (key: string) => {
    setBarcodes((prev) => prev.map((b) => ({ ...b, isPrimary: b.key === key })));
  };

  const handleRemoveBarcode = (key: string) => {
    setBarcodes((prev) => {
      const next = prev.filter((b) => b.key !== key);
      if (next.length > 0 && !next.some((b) => b.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      return next;
    });
  };

  const handleAddConversion = () => {
    const preferredOrder = ['carton', 'box', 'pack', 'kg', 'liter'];
    const unusedUnits = units.filter(
      (u) => String(u.id) !== baseUnitId && !conversions.some((c) => c.unitId === String(u.id))
    );
    const availableUnit =
      preferredOrder
        .map((code) => unusedUnits.find((u) => u.code === code))
        .find((u): u is UnitRecord => Boolean(u)) ?? unusedUnits[0];
    setConversions((prev) => [
      ...prev,
      {
        key: `conv-${Date.now()}-${Math.random()}`,
        unitId: availableUnit ? String(availableUnit.id) : '',
        factorToBase: '12',
        salePriceIqd: '',
        wholesalePriceIqd: '',
      },
    ]);
  };

  const handleImageFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
      setError('صيغة الصورة غير مدعومة. يرجى اختيار صورة محلية بصيغة مدعومة.');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setError('حجم الصورة يتجاوز الحد الأقصى المسموح (2 ميغابايت).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) return;
      const base64 = result.slice(commaIdx + 1);
      setPendingImage({
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
        dataBase64: base64,
        previewDataUrl: result,
      });
      setRemoveExistingImage(false);
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (nameAr.trim().length < 2) {
      setError('اسم المنتج مطلوب ويجب أن يتكون من حرفين على الأقل.');
      return;
    }

    const parsedCost = Number.parseInt(costPriceIqd || '0', 10);
    const parsedSale = Number.parseInt(salePriceIqd || '0', 10);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setError('سعر الشراء غير صالح.');
      return;
    }
    if (!Number.isFinite(parsedSale) || parsedSale < 0) {
      setError('سعر البيع المفرد غير صالح.');
      return;
    }

    const parsedWholesale = wholesalePriceIqd.trim()
      ? Number.parseInt(wholesalePriceIqd, 10)
      : null;
    if (parsedWholesale !== null && (!Number.isFinite(parsedWholesale) || parsedWholesale < 0)) {
      setError('سعر الجملة غير صالح.');
      return;
    }

    const parsedTaxPercent = Number.parseFloat(taxRatePercent || '0');
    const taxRateBps =
      Number.isFinite(parsedTaxPercent) && parsedTaxPercent >= 0
        ? Math.round(parsedTaxPercent * 100)
        : 0;

    const preparedConversions: Array<{
      unitId: number;
      factorToBase: number;
      salePriceIqd: number | null;
      wholesalePriceIqd: number | null;
    }> = [];
    for (const conv of conversions) {
      if (!conv.unitId) continue;
      const factor = Number.parseFloat(conv.factorToBase);
      if (!Number.isFinite(factor) || factor <= 0) {
        setError('يرجى إدخال معامل تحويل أكبر من صفر لجميع الوحدات الإضافية.');
        return;
      }
      preparedConversions.push({
        unitId: Number(conv.unitId),
        factorToBase: factor,
        salePriceIqd: conv.salePriceIqd.trim() ? Number.parseInt(conv.salePriceIqd, 10) : null,
        wholesalePriceIqd: conv.wholesalePriceIqd.trim()
          ? Number.parseInt(conv.wholesalePriceIqd, 10)
          : null,
      });
    }

    const preparedBarcodes = barcodes.map((b) => {
      const matchedConv = preparedConversions.find((c) => String(c.unitId) === b.unitId);
      return {
        barcode: b.barcode,
        unitId: b.unitId ? Number(b.unitId) : Number(baseUnitId),
        conversionFactor: matchedConv ? matchedConv.factorToBase : 1,
        labelAr: b.labelAr || null,
        isPrimary: b.isPrimary,
        isInternal: b.isInternal,
      };
    });

    const parsedOpeningQty = openingQty.trim() ? Number.parseFloat(openingQty) : 0;
    const openingStockPayload =
      mode === 'create' && trackInventory && Number.isFinite(parsedOpeningQty) && parsedOpeningQty > 0
        ? {
            quantity: parsedOpeningQty,
            unitCostIqd: parsedCost,
            batchNumber: openingBatchNumber.trim() || null,
            expiryDate: openingExpiryDate || null,
            notes: openingNotes.trim() || null,
          }
        : null;

    const basePayload = {
      sku: sku.trim() || null,
      nameAr: nameAr.trim(),
      descriptionAr: descriptionAr.trim() || null,
      categoryId: categoryId ? Number(categoryId) : null,
      brand: brand.trim() || null,
      manufacturer: manufacturer.trim() || null,
      baseUnitId: Number(baseUnitId),
      costPriceIqd: parsedCost,
      salePriceIqd: parsedSale,
      wholesalePriceIqd: parsedWholesale,
      taxRateBps,
      isWeighted,
      trackInventory,
      trackExpiry,
      minStockQty: Number.parseFloat(minStockQty || '0') || 0,
      maxStockQty: maxStockQty.trim() ? Number.parseFloat(maxStockQty) : null,
      reorderQty: reorderQty.trim() ? Number.parseFloat(reorderQty) : null,
      isActive,
      barcodes: preparedBarcodes,
      unitConversions: preparedConversions,
    };

    setSaving(true);
    try {
      let saved: ProductDetailRecord;
      if (mode === 'create') {
        saved = await apiRequest<ProductDetailRecord>('/api/products', {
          method: 'POST',
          body: {
            ...basePayload,
            openingStock: openingStockPayload,
          },
        });
      } else {
        saved = await apiRequest<ProductDetailRecord>(`/api/products/${initialProduct!.id}`, {
          method: 'PUT',
          body: basePayload,
        });
      }

      if (pendingImage) {
        saved = await apiRequest<ProductDetailRecord>(`/api/products/${saved.id}/image`, {
          method: 'POST',
          body: {
            mimeType: pendingImage.mimeType,
            dataBase64: pendingImage.dataBase64,
          },
        });
      } else if (removeExistingImage && initialProduct?.imageUrl) {
        saved = await apiRequest<ProductDetailRecord>(`/api/products/${saved.id}/image`, {
          method: 'DELETE',
        });
      }

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات المنتج.');
    } finally {
      setSaving(false);
    }
  };

  const previewImageSrc = pendingImage?.previewDataUrl ?? (removeExistingImage ? null : existingImageUrl);

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onCancel}
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            عودة للمنتجات
          </Button>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {mode === 'create' ? 'إضافة منتج جديد' : `تعديل المنتج: ${initialProduct?.nameAr}`}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تُحفظ جميع البيانات والصور محلياً في قاعدة بيانات المتجر بدون اتصال بالإنترنت.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onCancel}>
            إلغاء
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {mode === 'create' ? 'حفظ وإضافة المنتج' : 'حفظ التعديلات'}
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error" title="تعذر الحفظ">{error}</Alert> : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Main Column (2/3) */}
        <div className="space-y-6 xl:col-span-2">
          {/* Basic Details */}
          <Card>
            <CardHeader
              title="البيانات الأساسية للمنتج"
              subtitle="المعلومات التعريفية والتصنيف والعلامة التجارية."
            />
            <CardBody className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Input
                    label="اسم المنتج"
                    required
                    placeholder="مثال: حليب كامل الدسم 1 لتر"
                    value={nameAr}
                    onChange={(e) => setNameAr(e.target.value)}
                  />
                </div>
                <Input
                  label="رمز الصنف الفريد"
                  placeholder="يُولَّد تلقائياً إذا تُرك فارغاً"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Select
                  label="التصنيف"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  options={[
                    { value: '', label: 'بدون تصنيف' },
                    ...activeCategories.map((c) => ({
                      value: String(c.id),
                      label: c.parentNameAr ? `${c.parentNameAr} ← ${c.nameAr}` : c.nameAr,
                    })),
                  ]}
                />
                <Input
                  label="العلامة التجارية"
                  placeholder="مثال: المراعي"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                />
                <Input
                  label="الشركة المصنعة"
                  placeholder="مثال: شركة الأغذية المتحدة"
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="product-description"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                >
                  وصف المنتج (اختياري)
                </label>
                <textarea
                  id="product-description"
                  rows={2}
                  placeholder="مواصفات إضافية أو ملاحظات حول الصنف..."
                  value={descriptionAr}
                  onChange={(e) => setDescriptionAr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </CardBody>
          </Card>

          {/* Pricing & Profit Margin */}
          <Card>
            <CardHeader
              title="التسعير وهامش الربح"
              subtitle="تُحفظ الأسعار بالدينار العراقي ولا يؤثر تعديل سعر الشراء على تكلفة المبيعات التاريخية."
            />
            <CardBody className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                  label="سعر الشراء (د.ع)"
                  required
                  type="number"
                  min={0}
                  step={1}
                  value={costPriceIqd}
                  onChange={(e) => setCostPriceIqd(e.target.value)}
                />
                <Input
                  label="سعر البيع المفرد (د.ع)"
                  required
                  type="number"
                  min={0}
                  step={1}
                  value={salePriceIqd}
                  onChange={(e) => setSalePriceIqd(e.target.value)}
                />
                <Input
                  label="سعر الجملة (اختياري)"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="اختياري"
                  value={wholesalePriceIqd}
                  onChange={(e) => setWholesalePriceIqd(e.target.value)}
                />
                <Input
                  label="نسبة الضريبة (%)"
                  type="number"
                  min={0}
                  max={50}
                  step="0.25"
                  value={taxRatePercent}
                  onChange={(e) => setTaxRatePercent(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-3 gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">صافي الربح للوحدة</span>
                  <p
                    className={`mt-1 text-sm font-bold tabular-nums ${
                      liveMargin.profitIqd >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {formatIQD(liveMargin.profitIqd)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">هامش الربح من البيع</span>
                  <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {liveMargin.marginPercent}%
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">نسبة الإضافة على التكلفة</span>
                  <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {liveMargin.markupPercent}%
                  </p>
                </div>
              </div>
            </CardBody>
          </Card>

          {/* Units & Conversions */}
          <Card>
            <CardHeader
              title="وحدات القياس ومعاملات التحويل"
              subtitle="حدّد الوحدة الأساسية وأضف وحدات بيع أو شراء إضافية مثل الكرتون أو العلبة."
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleAddConversion}
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  إضافة وحدة تحويل
                </Button>
              }
            />
            <CardBody className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label="وحدة القياس الأساسية"
                  value={baseUnitId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBaseUnitId(nextId);
                    const unit = units.find((u) => String(u.id) === nextId);
                    if (unit && (unit.code === 'kg' || unit.code === 'gram')) {
                      setIsWeighted(true);
                    }
                  }}
                  options={units.map((u) => ({
                    value: String(u.id),
                    label: `${u.nameAr} (${u.symbolAr})`,
                  }))}
                />

                <div className="flex flex-wrap items-center gap-5 pt-6">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={isWeighted}
                      onChange={(e) => setIsWeighted(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                    />
                    <span>منتج يُباع بالوزن (يدعم الكسور العشرية)</span>
                  </label>
                </div>
              </div>

              {conversions.length > 0 ? (
                <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                  {conversions.map((conv) => {
                    const unitObj = units.find((u) => String(u.id) === conv.unitId);
                    return (
                      <div
                        key={conv.key}
                        className="grid grid-cols-1 items-end gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-12 dark:border-slate-800"
                      >
                        <div className="sm:col-span-3">
                          <Select
                            label="الوحدة الإضافية"
                            value={conv.unitId}
                            onChange={(e) =>
                              setConversions((prev) =>
                                prev.map((row) =>
                                  row.key === conv.key ? { ...row, unitId: e.target.value } : row
                                )
                              )
                            }
                            options={[
                              { value: '', label: 'اختر وحدة' },
                              ...units
                                .filter((u) => String(u.id) !== baseUnitId)
                                .map((u) => ({
                                  value: String(u.id),
                                  label: `${u.nameAr} (${u.symbolAr})`,
                                })),
                            ]}
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            label={`تساوي كم ${selectedBaseUnit?.symbolAr ?? 'وحدة'}؟`}
                            type="number"
                            step="0.001"
                            min="0.001"
                            value={conv.factorToBase}
                            onChange={(e) =>
                              setConversions((prev) =>
                                prev.map((row) =>
                                  row.key === conv.key
                                    ? { ...row, factorToBase: e.target.value }
                                    : row
                                )
                              )
                            }
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Input
                            label="سعر البيع"
                            type="number"
                            min={0}
                            placeholder="اختياري"
                            value={conv.salePriceIqd}
                            onChange={(e) =>
                              setConversions((prev) =>
                                prev.map((row) =>
                                  row.key === conv.key
                                    ? { ...row, salePriceIqd: e.target.value }
                                    : row
                                )
                              )
                            }
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            label="سعر الجملة"
                            type="number"
                            min={0}
                            placeholder="اختياري"
                            value={conv.wholesalePriceIqd}
                            onChange={(e) =>
                              setConversions((prev) =>
                                prev.map((row) =>
                                  row.key === conv.key
                                    ? { ...row, wholesalePriceIqd: e.target.value }
                                    : row
                                )
                              )
                            }
                          />
                        </div>
                        <div className="flex justify-end sm:col-span-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="حذف وحدة التحويل"
                            onClick={() =>
                              setConversions((prev) => prev.filter((row) => row.key !== conv.key))
                            }
                            icon={<Trash2 className="h-4 w-4 text-rose-600" aria-hidden="true" />}
                          >
                            حذف
                          </Button>
                        </div>
                        {unitObj && Number(conv.factorToBase) > 0 ? (
                          <p className="text-xs text-slate-500 sm:col-span-12 dark:text-slate-400">
                            قاعدة التحويل: كل 1 {unitObj.nameAr} = {conv.factorToBase}{' '}
                            {selectedBaseUnit?.nameAr ?? 'وحدة أساسية'}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لم تتم إضافة وحدات تحويل إضافية بعد. يمكنك إضافة الكرتون أو العلبة أو العبوة إذا كان الصنف يُشترى أو يُباع بأكثر من وحدة.
                </p>
              )}
            </CardBody>
          </Card>

          {/* Barcodes */}
          <Card>
            <CardHeader
              title="الباركودات المرتبطة بالمنتج"
              subtitle="يدعم المنتج عدة باركودات بأي صيغة مع منع التكرار التلقائي على مستوى قاعدة البيانات."
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  loading={generatingBarcode}
                  onClick={() => {
                    void handleGenerateInternalBarcode();
                  }}
                  icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  توليد باركود داخلي
                </Button>
              }
            />
            <CardBody className="space-y-4">
              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <Input
                    label="رقم الباركود"
                    placeholder="امسح الباركود أو اكتبه هنا"
                    value={newBarcodeText}
                    onChange={(e) => setNewBarcodeText(e.target.value)}
                    leadingIcon={<Barcode className="h-4 w-4" aria-hidden="true" />}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Select
                    label="الوحدة المرتبطة"
                    value={newBarcodeUnitId}
                    onChange={(e) => setNewBarcodeUnitId(e.target.value)}
                    options={[
                      { value: '', label: selectedBaseUnit?.nameAr ?? 'الوحدة الأساسية' },
                      ...conversions
                        .filter((c) => c.unitId)
                        .map((c) => {
                          const u = units.find((unit) => String(unit.id) === c.unitId);
                          return { value: c.unitId, label: u?.nameAr ?? 'وحدة إضافية' };
                        }),
                    ]}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="وصف مختصر"
                    placeholder="مثال: كرتون"
                    value={newBarcodeLabel}
                    onChange={(e) => setNewBarcodeLabel(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={handleAddBarcode}
                    icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  >
                    إضافة
                  </Button>
                </div>
              </div>

              {barcodes.length > 0 ? (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {barcodes.map((b) => {
                    const unitObj = units.find((u) => String(u.id) === b.unitId);
                    return (
                      <div
                        key={b.key}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-3">
                          <Barcode className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {b.barcode}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {unitObj?.nameAr ?? selectedBaseUnit?.nameAr ?? 'أساسي'}
                            {b.labelAr ? ` • ${b.labelAr}` : ''}
                            {b.isInternal ? ' • داخلي' : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {b.isPrimary ? (
                            <span className="text-xs font-semibold text-[#0D9488] dark:text-[#2DD4BF]">
                              الباركود الأساسي
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleSetPrimaryBarcode(b.key)}
                            >
                              تعيين كأساسي
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRemoveBarcode(b.key)}
                            icon={<X className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />}
                          >
                            حذف
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لم يُسجَّل أي باركود بعد. يمكنك مسح باركود المصنع أو توليد باركود داخلي بضغطة واحدة.
                </p>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Side Column (1/3) */}
        <div className="space-y-6">
          {/* Local Product Image */}
          <Card>
            <CardHeader
              title="صورة المنتج المحلية"
              subtitle="تُحفظ الصورة داخل مجلد بيانات المتجر على القرص المحلي."
            />
            <CardBody className="space-y-3">
              <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950/60">
                {previewImageSrc ? (
                  <img
                    src={previewImageSrc}
                    alt={nameAr || 'معاينة صورة المنتج'}
                    className="h-full w-full object-contain p-2"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 p-4 text-center text-slate-400">
                    <ImagePlus className="h-8 w-8" aria-hidden="true" />
                    <span className="text-xs">لا توجد صورة محددة للمنتج</span>
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImageFileChange}
                className="hidden"
              />

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => fileInputRef.current?.click()}
                  icon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
                >
                  {previewImageSrc ? 'تغيير الصورة' : 'اختيار صورة محلية'}
                </Button>
                {previewImageSrc ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPendingImage(null);
                      setRemoveExistingImage(true);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    icon={<Trash2 className="h-4 w-4 text-rose-600" aria-hidden="true" />}
                  >
                    إزالة
                  </Button>
                ) : null}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                الحد الأقصى لحجم الصورة 2 ميغابايت.
              </p>
            </CardBody>
          </Card>

          {/* Inventory Rules & Stock Levels */}
          <Card>
            <CardHeader
              title="إعدادات المخزون والتنبيهات"
              subtitle="حدود إعادة الطلب وتتبّع تواريخ الصلاحية."
            />
            <CardBody className="space-y-4">
              <div className="space-y-2.5">
                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={trackInventory}
                    onChange={(e) => setTrackInventory(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                  />
                  <span>تفعيل تتبّع الرصيد المخزني</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={trackExpiry}
                    onChange={(e) => setTrackExpiry(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                  />
                  <span>تفعيل تتبّع الدفعات وتواريخ الصلاحية</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                  />
                  <span>منتج نشط ومتاح للبيع</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-1">
                <Input
                  label="الحد الأدنى للتنبيه"
                  type="number"
                  min={0}
                  step={isWeighted ? '0.001' : '1'}
                  value={minStockQty}
                  onChange={(e) => setMinStockQty(e.target.value)}
                />
                <Input
                  label="الحد الأقصى للمخزون (اختياري)"
                  type="number"
                  min={0}
                  step={isWeighted ? '0.001' : '1'}
                  placeholder="لتنبيه الفائض المخزني"
                  value={maxStockQty}
                  onChange={(e) => setMaxStockQty(e.target.value)}
                />
                <Input
                  label="كمية إعادة الطلب المقترحة"
                  type="number"
                  min={0}
                  step={isWeighted ? '0.001' : '1'}
                  placeholder="اختياري"
                  value={reorderQty}
                  onChange={(e) => setReorderQty(e.target.value)}
                />
              </div>
            </CardBody>
          </Card>

          {/* Opening Stock (Create mode only) */}
          {mode === 'create' && trackInventory ? (
            <Card>
              <CardHeader
                title="الرصيد الافتتاحي (اختياري)"
                subtitle="يُسجَّل كحركة رصيد افتتاحي ودفعة مخزنية فورية عند الإنشاء."
              />
              <CardBody className="space-y-3">
                <Input
                  label={`الكمية الافتتاحية (${selectedBaseUnit?.symbolAr ?? 'وحدة'})`}
                  type="number"
                  min="0"
                  step={isWeighted ? '0.001' : 'any'}
                  placeholder={isWeighted ? 'مثال: 15.500' : 'مثال: 50'}
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                />
                <Input
                  label="رقم الدفعة الافتتاحية"
                  placeholder="تلقائي عند الترك فارغاً"
                  value={openingBatchNumber}
                  onChange={(e) => setOpeningBatchNumber(e.target.value)}
                />
                <Input
                  label="تاريخ انتهاء الصلاحية"
                  type="date"
                  value={openingExpiryDate}
                  onChange={(e) => setOpeningExpiryDate(e.target.value)}
                />
                <Input
                  label="ملاحظة الرصيد الافتتاحي"
                  placeholder="اختياري"
                  value={openingNotes}
                  onChange={(e) => setOpeningNotes(e.target.value)}
                />
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </form>
  );
}
