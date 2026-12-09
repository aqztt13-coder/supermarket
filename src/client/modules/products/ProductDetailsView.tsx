import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownUp,
  ArrowRight,
  Barcode,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Package,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  ProductBatchRecord,
  ProductDetailRecord,
  ProductListItem,
  StockMovementRecord,
} from '../../../shared/types/catalog';
import {
  formatArabicDateTime,
  formatArabicShortDate,
  formatIQD,
  formatQuantity,
  formatTaxRateBps,
} from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { StockMovementDialog } from '../inventory/StockMovementDialog';

interface ProductDetailsViewProps {
  productId: number;
  allProducts: ProductListItem[];
  onBack: () => void;
  onEdit: (product: ProductDetailRecord) => void;
  onDataChanged?: () => void;
}

function renderExpiryLabel(batch: ProductBatchRecord) {
  if (!batch.expiryDate) {
    return <span className="text-xs text-slate-500 dark:text-slate-400">بدون صلاحية</span>;
  }
  if (batch.expiryStatus === 'expired') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>منتهية</span>
        <span className="tabular-nums" dir="ltr">({batch.expiryDate})</span>
      </span>
    );
  }
  if (batch.expiryStatus === 'expiring_soon') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>قريبة الانتهاء ({batch.daysRemaining} يوم)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
      <span>سارية</span>
      <span className="tabular-nums" dir="ltr">({batch.expiryDate})</span>
    </span>
  );
}

export function ProductDetailsView({
  productId,
  allProducts,
  onBack,
  onEdit,
  onDataChanged,
}: ProductDetailsViewProps) {
  const [product, setProduct] = useState<ProductDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [quickBarcode, setQuickBarcode] = useState('');
  const [quickBarcodeLabel, setQuickBarcodeLabel] = useState('');
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [movementOpen, setMovementOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await apiRequest<ProductDetailRecord>(`/api/products/${productId}`);
      setProduct(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل المنتج.');
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleAddQuickBarcode = async (event: FormEvent) => {
    event.preventDefault();
    if (!product) return;
    const code = quickBarcode.trim();
    if (code.length < 3) {
      setError('الباركود يجب أن يتكون من 3 أحرف أو أرقام على الأقل.');
      return;
    }
    setBarcodeBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/products/${product.id}/barcodes`, {
        method: 'POST',
        body: {
          barcode: code,
          unitId: product.baseUnitId,
          labelAr: quickBarcodeLabel.trim() || null,
          isPrimary: product.barcodes.length === 0,
        },
      });
      setQuickBarcode('');
      setQuickBarcodeLabel('');
      setNotice('تمت إضافة الباركود الجديد بنجاح.');
      await loadDetail();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الباركود.');
    } finally {
      setBarcodeBusy(false);
    }
  };

  const handleGenerateAndAttachBarcode = async () => {
    if (!product) return;
    setBarcodeBusy(true);
    setError(null);
    setNotice(null);
    try {
      const gen = await apiRequest<{ barcode: string }>('/api/products/barcodes/generate', {
        method: 'POST',
      });
      await apiRequest(`/api/products/${product.id}/barcodes`, {
        method: 'POST',
        body: {
          barcode: gen.barcode,
          unitId: product.baseUnitId,
          labelAr: 'باركود داخلي للمتجر',
          isPrimary: product.barcodes.length === 0,
          isInternal: true,
        },
      });
      setNotice(`تم توليد وربط الباركود الداخلي (${gen.barcode}) بالمنتج.`);
      await loadDetail();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر توليد باركود داخلي.');
    } finally {
      setBarcodeBusy(false);
    }
  };

  const handleDeleteBarcode = async (barcodeId: number) => {
    if (!product) return;
    setBarcodeBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/products/${product.id}/barcodes/${barcodeId}`, {
        method: 'DELETE',
      });
      setNotice('تم حذف الباركود من المنتج.');
      await loadDetail();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الباركود.');
    } finally {
      setBarcodeBusy(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!product) return;
    const shouldArchive = product.isActive && !product.archivedAt;
    setArchiving(true);
    setError(null);
    try {
      await apiRequest(`/api/products/${product.id}/archive`, {
        method: 'POST',
        body: { archived: shouldArchive },
      });
      setNotice(shouldArchive ? 'تمت أرشفة المنتج.' : 'تمت استعادة المنتج إلى القائمة النشطة.');
      await loadDetail();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة المنتج.');
    } finally {
      setArchiving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Skeleton className="h-48 lg:col-span-2" />
          <Skeleton className="h-48" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="space-y-4">
        <Button
          variant="secondary"
          size="sm"
          onClick={onBack}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          عودة للمنتجات
        </Button>
        <Alert variant="error" title="تعذر عرض المنتج">
          {error || 'لم يتم العثور على المنتج المطلوب.'}
        </Alert>
      </div>
    );
  }

  const isArchived = !product.isActive || Boolean(product.archivedAt);

  const batchColumns: TableColumn<ProductBatchRecord>[] = [
    {
      key: 'batchNumber',
      header: 'رقم الدفعة',
      render: (b) => <span className="font-mono text-xs font-semibold">{b.batchNumber}</span>,
    },
    {
      key: 'purchaseDate',
      header: 'تاريخ الشراء',
      render: (b) => <span className="tabular-nums text-xs">{b.purchaseDate}</span>,
    },
    {
      key: 'expiryDate',
      header: 'حالة الصلاحية',
      render: (b) => renderExpiryLabel(b),
    },
    {
      key: 'initialQty',
      header: 'الكمية الأولية',
      align: 'end',
      render: (b) => (
        <span className="tabular-nums text-xs">
          {formatQuantity(b.initialQty, b.baseUnitSymbolAr)}
        </span>
      ),
    },
    {
      key: 'remainingQty',
      header: 'الكمية المتبقية',
      align: 'end',
      render: (b) => (
        <span className="tabular-nums font-semibold">
          {formatQuantity(b.remainingQty, b.baseUnitSymbolAr)}
        </span>
      ),
    },
    {
      key: 'unitCost',
      header: 'تكلفة الوحدة',
      align: 'end',
      render: (b) => <span className="tabular-nums text-xs">{formatIQD(b.unitCostIqd)}</span>,
    },
  ];

  const movementColumns: TableColumn<StockMovementRecord>[] = [
    {
      key: 'createdAt',
      header: 'التاريخ والوقت',
      render: (m) => (
        <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
          {formatArabicDateTime(m.createdAt)}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'نوع الحركة',
      render: (m) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
            {m.movementLabelAr}
          </p>
          {m.adminOverride ? (
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              تجاوز مدير عام
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'delta',
      header: 'التغيير',
      align: 'end',
      render: (m) => (
        <span
          className={`tabular-nums font-semibold ${
            m.quantityDelta >= 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {m.quantityDelta >= 0 ? '+' : ''}
          {formatQuantity(m.quantityDelta, m.baseUnitSymbolAr)}
        </span>
      ),
    },
    {
      key: 'after',
      header: 'الرصيد بعد الحركة',
      align: 'end',
      render: (m) => (
        <span className="tabular-nums text-xs">
          {formatQuantity(m.quantityAfter, m.baseUnitSymbolAr)}
        </span>
      ),
    },
    {
      key: 'batch',
      header: 'الدفعة',
      render: (m) => <span className="font-mono text-xs">{m.batchNumber || '—'}</span>,
    },
    {
      key: 'actor',
      header: 'المستخدم',
      render: (m) => <span className="text-xs text-slate-600 dark:text-slate-400">{m.actorName}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onBack}
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            عودة للمنتجات
          </Button>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {product.nameAr}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              رمز الصنف: <span className="font-mono font-semibold">{product.sku}</span> • التصنيف:{' '}
              {product.categoryNameAr ?? 'غير مصنف'} • آخر تحديث:{' '}
              {formatArabicShortDate(product.updatedAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => setMovementOpen(true)}
            icon={<ArrowDownUp className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل حركة مخزنية
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onEdit(product)}
            icon={<Edit3 className="h-4 w-4" aria-hidden="true" />}
          >
            تعديل المنتج
          </Button>
          <Button
            variant="ghost"
            size="sm"
            loading={archiving}
            onClick={() => {
              void handleToggleArchive();
            }}
            icon={
              isArchived ? (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Archive className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {isArchived ? 'استعادة المنتج' : 'أرشفة'}
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Top Overview Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="ملخص التسعير والمخزون" />
          <CardBody>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">الرصيد الحالي</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatQuantity(product.currentStockQty, product.baseUnitSymbolAr)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">قيمة المخزون (بالمتوسط)</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#0D9488] dark:text-[#2DD4BF]">
                  {formatIQD(product.stockValueIqd)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">سعر البيع المفرد</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(product.salePriceIqd)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">هامش الربح</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {product.profitMarginPercent}%
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3 dark:border-slate-800">
              <div>
                <span className="text-slate-500 dark:text-slate-400">سعر الشراء الافتراضي:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(product.costPriceIqd)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">متوسط التكلفة المرجّح:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(product.weightedAvgCostIqd)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">سعر الجملة:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {product.wholesalePriceIqd != null ? formatIQD(product.wholesalePriceIqd) : '—'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">العلامة التجارية:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">{product.brand || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الشركة المصنعة:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {product.manufacturer || '—'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الضريبة:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {formatTaxRateBps(product.taxRateBps)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الحد الأدنى:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {formatQuantity(product.minStockQty, product.baseUnitSymbolAr)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الحد الأقصى:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {product.maxStockQty != null
                    ? formatQuantity(product.maxStockQty, product.baseUnitSymbolAr)
                    : '—'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الحالة:</span>{' '}
                {isArchived ? (
                  <strong className="text-slate-500">مؤرشف</strong>
                ) : (
                  <strong className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    نشط
                  </strong>
                )}
              </div>
            </div>

            {product.descriptionAr ? (
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
                {product.descriptionAr}
              </p>
            ) : null}
          </CardBody>
        </Card>

        {/* Image & Unit Conversions */}
        <Card>
          <CardHeader title="صورة المنتج والوحدات" />
          <CardBody className="space-y-4">
            <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60">
              {product.imageUrl ? (
                <img
                  src={product.imageUrl}
                  alt={product.nameAr}
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <Package className="h-12 w-12 text-slate-300 dark:text-slate-700" aria-hidden="true" />
              )}
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                الوحدة الأساسية: {product.baseUnitNameAr} ({product.baseUnitSymbolAr})
              </p>
              {product.unitConversions.length > 0 ? (
                <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                  {product.unitConversions.map((conv) => (
                    <li key={conv.id} className="flex items-center justify-between">
                      <span>
                        1 {conv.unitNameAr} = {formatQuantity(conv.factorToBase, product.baseUnitSymbolAr)}
                      </span>
                      {conv.salePriceIqd != null ? (
                        <span className="tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatIQD(conv.salePriceIqd)}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">لا توجد وحدات تحويل إضافية.</p>
              )}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Barcodes Management Card */}
      <Card>
        <CardHeader
          title="الباركودات المسجلة"
          subtitle="يمكن ربط أكثر من باركود لنفس الصنف مع منع التكرار على مستوى المتجر."
          action={
            <Button
              size="sm"
              variant="secondary"
              loading={barcodeBusy}
              onClick={() => {
                void handleGenerateAndAttachBarcode();
              }}
              icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              توليد باركود داخلي
            </Button>
          }
        />
        <CardBody className="space-y-4">
          <form onSubmit={handleAddQuickBarcode} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <Input
                label="إضافة باركود جديد"
                placeholder="امسح أو أدخل الباركود"
                value={quickBarcode}
                onChange={(e) => setQuickBarcode(e.target.value)}
                leadingIcon={<Barcode className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
            <div className="sm:col-span-5">
              <Input
                label="وصف الباركود (اختياري)"
                placeholder="مثال: باركود العبوة المفردة"
                value={quickBarcodeLabel}
                onChange={(e) => setQuickBarcodeLabel(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Button
                type="submit"
                variant="secondary"
                loading={barcodeBusy}
                className="w-full"
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                إضافة
              </Button>
            </div>
          </form>

          {product.barcodes.length > 0 ? (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {product.barcodes.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <div className="flex items-center gap-3">
                    <Barcode className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                    <span className="font-mono font-semibold tabular-nums">{b.barcode}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {b.unitNameAr ?? product.baseUnitNameAr}
                      {b.labelAr ? ` • ${b.labelAr}` : ''}
                      {b.isPrimary ? ' • أساسي' : ''}
                      {b.isInternal ? ' • داخلي' : ''}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={barcodeBusy}
                    onClick={() => {
                      void handleDeleteBarcode(b.id);
                    }}
                    icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />}
                  >
                    حذف
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد باركودات مرتبطة بهذا المنتج.</p>
          )}
        </CardBody>
      </Card>

      {/* Batches & Recent Movements */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="الدفعات المخزنية (الأقرب انتهاءً أولاً)"
            subtitle="توزيع الدفعات وتواريخ الصلاحية والكميات المتبقية."
          />
          <DataTable
            columns={batchColumns}
            rows={product.batches}
            rowKey={(b) => b.id}
            caption="دفعات المنتج"
            emptyState={
              <EmptyState
                icon={<CalendarClock className="h-5 w-5" aria-hidden="true" />}
                title="لا توجد دفعات مسجلة"
                description="تُنشأ الدفعات تلقائياً عند تسجيل رصيد افتتاحي أو حركة توريد مخزني."
              />
            }
          />
        </Card>

        <Card>
          <CardHeader
            title="آخر حركات المخزون"
            subtitle="سجل تدقيق تفصيلي لكل تغيير في رصيد هذا الصنف."
          />
          <DataTable
            columns={movementColumns}
            rows={product.recentMovements}
            rowKey={(m) => m.id}
            caption="سجل حركات المنتج"
            emptyState={
              <EmptyState
                icon={<ArrowDownUp className="h-5 w-5" aria-hidden="true" />}
                title="لا توجد حركات مخزنية بعد"
                description="استخدم زر تسجيل حركة مخزنية لإضافة رصيد أو صرف كمية."
              />
            }
          />
        </Card>
      </div>

      <StockMovementDialog
        open={movementOpen}
        onClose={() => setMovementOpen(false)}
        onSuccess={() => {
          void loadDetail();
          onDataChanged?.();
        }}
        products={allProducts.length > 0 ? allProducts : [product]}
        preselectedProductId={product.id}
      />
    </div>
  );
}
