import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import type {
  ProductBatchRecord,
  ProductDetailRecord,
  ProductListItem,
} from '../../../shared/types/catalog';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { convertToBaseQuantity } from '../../../shared/utils/inventoryMath';
import { apiRequest } from '../../api/httpClient';
import { useAuth } from '../../context/AuthContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';

export type AllowedManualMovementType =
  | 'opening'
  | 'inflow'
  | 'outflow'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'damaged'
  | 'expired';

interface StockMovementDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  products: ProductListItem[];
  preselectedProductId?: number | null;
  preselectedBatchId?: number | null;
  preselectedType?: AllowedManualMovementType;
}

const MOVEMENT_TYPE_OPTIONS: Array<{ value: AllowedManualMovementType; label: string }> = [
  { value: 'inflow', label: 'توريد / إدخال مخزني' },
  { value: 'outflow', label: 'صرف / إخراج مخزني' },
  { value: 'opening', label: 'رصيد افتتاحي' },
  { value: 'adjustment_in', label: 'تعديل مخزني (زيادة)' },
  { value: 'adjustment_out', label: 'تعديل مخزني (نقص)' },
  { value: 'damaged', label: 'بضاعة تالفة' },
  { value: 'expired', label: 'بضاعة منتهية الصلاحية' },
];

const INFLOW_TYPES = new Set<AllowedManualMovementType>(['opening', 'inflow', 'adjustment_in']);

export function StockMovementDialog({
  open,
  onClose,
  onSuccess,
  products,
  preselectedProductId = null,
  preselectedBatchId = null,
  preselectedType = 'inflow',
}: StockMovementDialogProps) {
  const { user } = useAuth();
  const isAdmin = user?.roleCode === 'admin';

  const [productId, setProductId] = useState<string>('');
  const [productDetail, setProductDetail] = useState<ProductDetailRecord | null>(null);
  const [movementType, setMovementType] = useState<AllowedManualMovementType>(preselectedType);
  const [unitId, setUnitId] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('');
  const [unitCostIqd, setUnitCostIqd] = useState<string>('');
  const [batchId, setBatchId] = useState<string>('');
  const [batchNumber, setBatchNumber] = useState<string>('');
  const [purchaseDate, setPurchaseDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [reasonAr, setReasonAr] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [allowNegativeOverride, setAllowNegativeOverride] = useState<boolean>(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset form when dialog opens
  useEffect(() => {
    if (!open) return;
    const defaultProduct = preselectedProductId
      ? String(preselectedProductId)
      : products[0]
        ? String(products[0].id)
        : '';
    setProductId(defaultProduct);
    setMovementType(preselectedType);
    setQuantity('');
    setBatchId(preselectedBatchId ? String(preselectedBatchId) : '');
    setBatchNumber('');
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setExpiryDate('');
    setReasonAr('');
    setNotes('');
    setAllowNegativeOverride(false);
    setError(null);
  }, [open, preselectedProductId, preselectedBatchId, preselectedType, products]);

  // Fetch selected product details (unit conversions & active batches)
  useEffect(() => {
    if (!open || !productId) {
      setProductDetail(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const detail = await apiRequest<ProductDetailRecord>(`/api/products/${productId}`);
        if (cancelled) return;
        setProductDetail(detail);
        setUnitId(String(detail.baseUnitId));
        setUnitCostIqd(String(detail.costPriceIqd));
      } catch {
        if (!cancelled) {
          setProductDetail(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, productId]);

  const isInflow = INFLOW_TYPES.has(movementType);

  const unitOptions = useMemo(() => {
    if (!productDetail) return [];
    const list: Array<{ value: string; label: string; factor: number }> = [
      {
        value: String(productDetail.baseUnitId),
        label: `${productDetail.baseUnitNameAr} (${productDetail.baseUnitSymbolAr}) — الوحدة الأساسية`,
        factor: 1,
      },
    ];
    for (const conv of productDetail.unitConversions) {
      list.push({
        value: String(conv.unitId),
        label: `${conv.unitNameAr} (${conv.unitSymbolAr}) = ${formatQuantity(conv.factorToBase, productDetail.baseUnitSymbolAr)}`,
        factor: conv.factorToBase,
      });
    }
    return list;
  }, [productDetail]);

  const activeBatches = useMemo<ProductBatchRecord[]>(() => {
    if (!productDetail) return [];
    return productDetail.batches.filter((b) => b.remainingQty > 0);
  }, [productDetail]);

  const selectedFactor = useMemo(() => {
    const found = unitOptions.find((u) => u.value === unitId);
    return found?.factor ?? 1;
  }, [unitOptions, unitId]);

  const numericQty = Number.parseFloat(quantity);
  const convertedBaseQty =
    Number.isFinite(numericQty) && numericQty > 0
      ? convertToBaseQuantity(numericQty, selectedFactor)
      : 0;

  const projectedBalance = useMemo(() => {
    if (!productDetail || convertedBaseQty <= 0) return null;
    return isInflow
      ? productDetail.currentStockQty + convertedBaseQty
      : productDetail.currentStockQty - convertedBaseQty;
  }, [productDetail, convertedBaseQty, isInflow]);

  const willBeNegative = projectedBalance !== null && projectedBalance < 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!productId) {
      setError('يرجى اختيار المنتج أولاً.');
      return;
    }
    if (!Number.isFinite(numericQty) || numericQty <= 0) {
      setError('يرجى إدخال كمية صحيحة أكبر من صفر.');
      return;
    }

    const parsedCost = unitCostIqd.trim() ? Number.parseInt(unitCostIqd, 10) : undefined;
    if (isInflow && (parsedCost === undefined || !Number.isFinite(parsedCost) || parsedCost < 0)) {
      setError('يرجى إدخال تكلفة شراء صحيحة بالدينار العراقي.');
      return;
    }

    if (willBeNegative && !allowNegativeOverride) {
      setError(
        'الكمية المطلوبة تتجاوز الرصيد المتوفر في المخزون. يمنع النظام الرصيد السالب افتراضياً.'
      );
      return;
    }

    if (allowNegativeOverride && !reasonAr.trim()) {
      setError('يجب كتابة سبب واضح عند تفعيل تجاوز الرصيد السالب لتسجيله في سجل التدقيق.');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/inventory/movements', {
        method: 'POST',
        body: {
          productId: Number(productId),
          movementType,
          quantity: numericQty,
          unitId: unitId ? Number(unitId) : null,
          unitCostIqd: isInflow ? parsedCost : undefined,
          batchId: !isInflow && batchId ? Number(batchId) : null,
          batchNumber: isInflow && batchNumber.trim() ? batchNumber.trim() : null,
          purchaseDate: isInflow && purchaseDate ? purchaseDate : null,
          expiryDate: isInflow && expiryDate ? expiryDate : null,
          reasonAr: reasonAr.trim() || null,
          notes: notes.trim() || null,
          allowNegativeOverride: !isInflow && isAdmin ? allowNegativeOverride : false,
        },
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الحركة المخزنية.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="تسجيل حركة مخزنية"
      subtitle="تُنفَّذ جميع التعديلات المخزنية ضمن معاملة قاعدة بيانات وتُوثَّق في سجل الحركات تلقائياً."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={() => {
              const formEl = document.getElementById('stock-movement-form') as HTMLFormElement | null;
              formEl?.requestSubmit();
            }}
          >
            اعتماد الحركة المخزنية
          </Button>
        </>
      }
    >
      <form id="stock-movement-form" onSubmit={handleSubmit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="المنتج"
            value={productId}
            disabled={Boolean(preselectedProductId)}
            onChange={(e) => {
              setProductId(e.target.value);
              setBatchId('');
            }}
            options={
              products.length > 0
                ? products.map((p) => ({
                    value: String(p.id),
                    label: `${p.nameAr} (${p.sku})`,
                  }))
                : [{ value: '', label: 'لا توجد منتجات مسجلة' }]
            }
          />

          <Select
            label="نوع الحركة المخزنية"
            value={movementType}
            onChange={(e) => setMovementType(e.target.value as AllowedManualMovementType)}
            options={MOVEMENT_TYPE_OPTIONS}
          />
        </div>

        {/* Current Stock Strip */}
        {productDetail ? (
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <p className="text-slate-500 dark:text-slate-400">الرصيد الحالي</p>
              <p className="mt-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatQuantity(productDetail.currentStockQty, productDetail.baseUnitSymbolAr)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">متوسط التكلفة المرجّح</p>
              <p className="mt-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatIQD(productDetail.weightedAvgCostIqd)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">الرصيد المتوقع بعد الحركة</p>
              <p
                className={`mt-1 font-semibold tabular-nums ${
                  willBeNegative
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-[#0D9488] dark:text-[#2DD4BF]'
                }`}
              >
                {projectedBalance !== null
                  ? formatQuantity(projectedBalance, productDetail.baseUnitSymbolAr)
                  : '—'}
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="وحدة الإدخال"
            value={unitId}
            onChange={(e) => {
              const nextUnitId = e.target.value;
              setUnitId(nextUnitId);
              if (productDetail) {
                const nextOpt = unitOptions.find((u) => u.value === nextUnitId);
                const nextFactor = nextOpt?.factor ?? 1;
                setUnitCostIqd(String(Math.round(productDetail.costPriceIqd * nextFactor)));
              }
            }}
            options={
              unitOptions.length > 0
                ? unitOptions.map((u) => ({ value: u.value, label: u.label }))
                : [{ value: '', label: 'الوحدة الأساسية' }]
            }
          />

          <Input
            label="الكمية"
            required
            type="number"
            step={
              productDetail && (productDetail.isWeighted || productDetail.baseUnitAllowsDecimal)
                ? '0.001'
                : 'any'
            }
            min="0.001"
            placeholder={productDetail?.isWeighted ? 'مثال: 1.250' : 'مثال: 10'}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            helperText={
              productDetail && convertedBaseQty > 0 && selectedFactor !== 1
                ? `تعادل ${formatQuantity(convertedBaseQty, productDetail.baseUnitSymbolAr)} بالوحدة الأساسية`
                : undefined
            }
          />
        </div>

        {/* Inflow fields: cost & batch */}
        {isInflow ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label={selectedFactor !== 1 ? 'تكلفة وحدة الإدخال (د.ع)' : 'تكلفة الوحدة الأساسية (د.ع)'}
              required
              type="number"
              min={0}
              step={1}
              value={unitCostIqd}
              onChange={(e) => setUnitCostIqd(e.target.value)}
              helperText={
                selectedFactor !== 1 && Number(unitCostIqd) > 0 && productDetail
                  ? `تكلفة ${productDetail.baseUnitNameAr}: ${formatIQD(Math.round(Number(unitCostIqd) / selectedFactor))}`
                  : undefined
              }
            />
            <Input
              label="رقم الدفعة (اختياري)"
              placeholder="يُولَّد تلقائياً عند الترك فارغاً"
              value={batchNumber}
              onChange={(e) => setBatchNumber(e.target.value)}
            />
            <Input
              label="تاريخ انتهاء الصلاحية"
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
            />
          </div>
        ) : (
          <div className="space-y-3">
            <Select
              label="الدفعة المستهدفة"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              helperText="في الوضع التلقائي يخصم النظام من الدفعات الأقرب لانتهاء الصلاحية أولاً."
              options={[
                { value: '', label: 'توزيع تلقائي (الأقرب انتهاءً أولاً)' },
                ...activeBatches.map((b) => ({
                  value: String(b.id),
                  label: `${b.batchNumber} — المتبقي: ${formatQuantity(b.remainingQty, b.baseUnitSymbolAr)}${
                    b.expiryDate ? ` — الصلاحية: ${b.expiryDate}` : ''
                  }`,
                })),
              ]}
            />

            {willBeNegative ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                  <div className="space-y-2">
                    <p className="font-semibold">
                      تنبيه: هذه الحركة ستؤدي إلى رصيد مخزني سالب.
                    </p>
                    {isAdmin ? (
                      <label className="flex cursor-pointer items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={allowNegativeOverride}
                          onChange={(e) => setAllowNegativeOverride(e.target.checked)}
                          className="h-4 w-4 rounded border-amber-400 text-[#0D9488] focus:ring-[#0D9488]"
                        />
                        <span className="inline-flex items-center gap-1">
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          تفعيل تجاوز المدير العام والسماح بالرصيد السالب (يُسجَّل في سجل التدقيق)
                        </span>
                      </label>
                    ) : (
                      <p>
                        لا يمكن تنفيذ هذه العملية لأن صلاحية تجاوز الرصيد السالب محصورة بالمدير العام فقط.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={allowNegativeOverride ? 'سبب الحركة (إلزامي للتدقيق)' : 'سبب الحركة'}
            required={allowNegativeOverride}
            placeholder="مثال: استلام بضاعة جديدة أو إتلاف عبوات متضررة"
            value={reasonAr}
            onChange={(e) => setReasonAr(e.target.value)}
          />
          {isInflow ? (
            <Input
              label="تاريخ الشراء / التوريد"
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          ) : (
            <Input
              label="ملاحظات إضافية"
              placeholder="تفاصيل إضافية (اختياري)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          )}
        </div>
      </form>
    </Dialog>
  );
}
