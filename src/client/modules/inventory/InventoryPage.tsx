import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  BarChart3,
  BellRing,
  CalendarClock,
  ClipboardCheck,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  MOVEMENT_TYPE_LABELS_AR,
  type CategoryRecord,
  type CategoryValuationItem,
  type InventoryAlertsResponse,
  type InventoryOverviewResponse,
  type ProductBatchRecord,
  type ProductListItem,
  type StockMovementRecord,
  type StockMovementType,
} from '../../../shared/types/catalog';
import {
  formatArabicDateTime,
  formatIQD,
  formatQuantity,
} from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { StockCountPanel } from './StockCountPanel';
import {
  StockMovementDialog,
  type AllowedManualMovementType,
} from './StockMovementDialog';

interface InventoryPageProps {
  onDataChanged?: () => void;
}

type InventoryTab = 'overview' | 'batches' | 'counts' | 'movements' | 'alerts';

export function InventoryPage({ onDataChanged }: InventoryPageProps) {
  const [activeTab, setActiveTab] = useState<InventoryTab>('overview');

  const [overview, setOverview] = useState<InventoryOverviewResponse | null>(null);
  const [alerts, setAlerts] = useState<InventoryAlertsResponse | null>(null);
  const [batches, setBatches] = useState<ProductBatchRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Batch filters
  const [batchFilter, setBatchFilter] = useState<
    'all' | 'active' | 'expiring_soon' | 'expired' | 'depleted'
  >('all');
  const [batchSearch, setBatchSearch] = useState('');

  // Movement filters
  const [movementTypeFilter, setMovementTypeFilter] = useState<StockMovementType | 'all'>('all');
  const [movementSearch, setMovementSearch] = useState('');

  // Movement Dialog state
  const [movementDialog, setMovementDialog] = useState<{
    open: boolean;
    productId: number | null;
    batchId: number | null;
    type: AllowedManualMovementType;
  }>({ open: false, productId: null, batchId: null, type: 'inflow' });

  const loadCoreData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, alertsRes, productsRes, categoriesRes] = await Promise.all([
        apiRequest<InventoryOverviewResponse>('/api/inventory/overview'),
        apiRequest<InventoryAlertsResponse>('/api/inventory/alerts'),
        apiRequest<{ items: ProductListItem[] }>('/api/products?status=active'),
        apiRequest<{ items: CategoryRecord[] }>('/api/categories?status=all'),
      ]);
      setOverview(overviewRes);
      setAlerts(alertsRes);
      setProducts(productsRes.items);
      setCategories(categoriesRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المخزون.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBatches = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('filter', batchFilter);
      if (batchSearch.trim()) params.set('search', batchSearch.trim());
      const res = await apiRequest<{ items: ProductBatchRecord[] }>(
        `/api/inventory/batches?${params.toString()}`
      );
      setBatches(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الدفعات.');
    }
  }, [batchFilter, batchSearch]);

  const loadMovements = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('movementType', movementTypeFilter);
      params.set('limit', '120');
      if (movementSearch.trim()) params.set('search', movementSearch.trim());
      const res = await apiRequest<{ items: StockMovementRecord[] }>(
        `/api/inventory/movements?${params.toString()}`
      );
      setMovements(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل الحركات المخزنية.');
    }
  }, [movementTypeFilter, movementSearch]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadCoreData(), loadBatches(), loadMovements()]);
    onDataChanged?.();
  }, [loadCoreData, loadBatches, loadMovements, onDataChanged]);

  useEffect(() => {
    void loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBatches();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadBatches]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMovements();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadMovements]);

  const openMovementDialog = (opts?: {
    productId?: number | null;
    batchId?: number | null;
    type?: AllowedManualMovementType;
  }) => {
    setMovementDialog({
      open: true,
      productId: opts?.productId ?? null,
      batchId: opts?.batchId ?? null,
      type: opts?.type ?? 'inflow',
    });
  };

  const totalAlertCount = alerts
    ? alerts.expiredBatches.length +
      alerts.expiringSoonBatches.length +
      alerts.lowStockProducts.length +
      alerts.overstockProducts.length
    : 0;

  const tabs: Array<{ id: InventoryTab; label: string; icon: typeof BarChart3; count?: number }> = [
    { id: 'overview', label: 'نظرة عامة والتقييم', icon: BarChart3 },
    { id: 'batches', label: 'الدفعات وتواريخ الصلاحية', icon: CalendarClock },
    { id: 'counts', label: 'الجرد المخزني', icon: ClipboardCheck },
    { id: 'movements', label: 'سجل حركات المخزون', icon: ArrowDownUp },
    { id: 'alerts', label: 'تنبيهات الصلاحية والمخزون', icon: BellRing, count: totalAlertCount },
  ];

  const valuationColumns: TableColumn<CategoryValuationItem>[] = [
    {
      key: 'category',
      header: 'التصنيف',
      render: (c) => <span className="font-medium">{c.categoryNameAr}</span>,
    },
    {
      key: 'productsCount',
      header: 'عدد الأصناف',
      align: 'center',
      render: (c) => <span className="tabular-nums">{c.productsCount}</span>,
    },
    {
      key: 'totalUnits',
      header: 'إجمالي الوحدات',
      align: 'end',
      render: (c) => <span className="tabular-nums">{formatQuantity(c.totalUnits)}</span>,
    },
    {
      key: 'cost',
      header: 'قيمة المخزون (بمتوسط التكلفة)',
      align: 'end',
      render: (c) => (
        <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
          {formatIQD(c.costValuationIqd)}
        </span>
      ),
    },
    {
      key: 'retail',
      header: 'القيمة بسعر البيع',
      align: 'end',
      render: (c) => (
        <span className="tabular-nums font-semibold text-[#0D9488] dark:text-[#2DD4BF]">
          {formatIQD(c.retailValuationIqd)}
        </span>
      ),
    },
  ];

  const batchColumns: TableColumn<ProductBatchRecord>[] = [
    {
      key: 'product',
      header: 'المنتج والدفعة',
      render: (b) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{b.productNameAr}</p>
          <p className="text-[11px] text-slate-500">
            دفعة: <span className="font-mono" dir="ltr">{b.batchNumber}</span> •{' '}
            <span className="font-mono" dir="ltr">{b.productSku}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'purchaseDate',
      header: 'تاريخ التوريد',
      render: (b) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {b.purchaseDate}
        </span>
      ),
    },
    {
      key: 'expiry',
      header: 'تاريخ الصلاحية',
      render: (b) => {
        if (!b.expiryDate) {
          return <span className="text-xs text-slate-500">غير محدد</span>;
        }
        if (b.expiryStatus === 'expired') {
          return (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>منتهية</span>
              <span className="tabular-nums" dir="ltr">({b.expiryDate})</span>
            </span>
          );
        }
        if (b.expiryStatus === 'expiring_soon') {
          return (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>تنتهي خلال {b.daysRemaining} يوم</span>
              <span className="tabular-nums" dir="ltr">({b.expiryDate})</span>
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
            <span>سارية</span>
            <span className="tabular-nums" dir="ltr">({b.expiryDate})</span>
          </span>
        );
      },
    },
    {
      key: 'qty',
      header: 'المتبقي / الأولي',
      align: 'end',
      render: (b) => (
        <div className="tabular-nums">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {formatQuantity(b.remainingQty, b.baseUnitSymbolAr)}
          </p>
          <p className="text-[11px] text-slate-500">
            من أصل {formatQuantity(b.initialQty, b.baseUnitSymbolAr)}
          </p>
        </div>
      ),
    },
    {
      key: 'cost',
      header: 'التكلفة والقيمة',
      align: 'end',
      render: (b) => (
        <div className="tabular-nums">
          <p className="text-xs font-semibold">{formatIQD(b.remainingValueIqd)}</p>
          <p className="text-[11px] text-slate-500">
            الوحدة: {formatIQD(b.unitCostIqd, { showSymbol: false })}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (b) =>
        b.remainingQty > 0 ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              openMovementDialog({
                productId: b.productId,
                batchId: b.id,
                type: b.expiryStatus === 'expired' ? 'expired' : 'damaged',
              })
            }
            icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />}
          >
            إتلاف / شطب
          </Button>
        ) : (
          <span className="text-xs text-slate-400">مستنفدة</span>
        ),
    },
  ];

  const movementColumns: TableColumn<StockMovementRecord>[] = [
    {
      key: 'date',
      header: 'التاريخ والوقت',
      render: (m) => (
        <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
          {formatArabicDateTime(m.createdAt)}
        </span>
      ),
    },
    {
      key: 'product',
      header: 'المنتج',
      render: (m) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{m.productNameAr}</p>
          <p className="text-[11px] text-slate-500">
            <span className="font-mono" dir="ltr">{m.productSku}</span>
            {m.batchNumber ? (
              <>
                {' '}• دفعة: <span className="font-mono" dir="ltr">{m.batchNumber}</span>
              </>
            ) : null}
          </p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'نوع الحركة',
      render: (m) => (
        <div>
          <p className="text-xs font-medium">{m.movementLabelAr}</p>
          {m.reasonAr ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{m.reasonAr}</p>
          ) : null}
          {m.adminOverride ? (
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              تجاوز مدير عام للرصيد السالب
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'entered',
      header: 'الكمية المدخلة',
      align: 'end',
      render: (m) => (
        <span className="tabular-nums text-xs text-slate-600 dark:text-slate-300">
          {formatQuantity(m.enteredQuantity, m.unitSymbolAr ?? m.baseUnitSymbolAr)}
        </span>
      ),
    },
    {
      key: 'delta',
      header: 'التأثير بالوحدة الأساسية',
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
        <span className="tabular-nums font-medium">
          {formatQuantity(m.quantityAfter, m.baseUnitSymbolAr)}
        </span>
      ),
    },
    {
      key: 'cost',
      header: 'التكلفة',
      align: 'end',
      render: (m) => <span className="tabular-nums text-xs">{formatIQD(m.totalCostIqd)}</span>,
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
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المخزون والدفعات والصلاحية
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            متابعة الأرصدة والتقييم بمتوسط التكلفة المرجّح وتوزيع الدفعات (الأقرب انتهاءً أولاً) والجرد الدوري.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void refreshAll();
            }}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث البيانات
          </Button>
          <Button
            variant="primary"
            onClick={() => openMovementDialog({ type: 'inflow' })}
            icon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل حركة مخزنية
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Tabs Navigation */}
      <div
        role="tablist"
        aria-label="أقسام إدارة المخزون"
        className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'border-[#0D9488] text-[#0D9488] dark:border-[#2DD4BF] dark:text-[#2DD4BF]'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 ? (
                <span className="tabular-nums text-xs font-bold text-amber-700 dark:text-amber-400">
                  ({tab.count})
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview & Valuation */}
      {activeTab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardBody className="py-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  تقييم المخزون (بمتوسط التكلفة)
                </p>
                <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(overview?.totalCostValuationIqd ?? 0)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {overview?.trackedProductsCount ?? 0} صنف متتبَّع
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="py-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  القيمة التقديرية بسعر البيع
                </p>
                <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#0D9488] dark:text-[#2DD4BF]">
                  {formatIQD(overview?.totalRetailValuationIqd ?? 0)}
                </p>
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                  الربح المتوقع: {formatIQD(overview?.estimatedProfitPotentialIqd ?? 0)}
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="py-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  نقص ونفاد المخزون
                </p>
                <p className="mt-2 font-display text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {(overview?.lowStockCount ?? 0) + (overview?.outOfStockCount ?? 0)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  نافد: {overview?.outOfStockCount ?? 0} • منخفض: {overview?.lowStockCount ?? 0} •
                  فائض: {overview?.overstockCount ?? 0}
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="py-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  تنبيهات صلاحية الدفعات
                </p>
                <p className="mt-2 font-display text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
                  {(overview?.expiredBatchesCount ?? 0) + (overview?.expiringSoonBatchesCount ?? 0)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  منتهية: {overview?.expiredBatchesCount ?? 0} • قريبة خلال{' '}
                  {overview?.expiryAlertDays ?? 30} يوم: {overview?.expiringSoonBatchesCount ?? 0}
                </p>
              </CardBody>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
            <Card className="xl:col-span-3">
              <CardHeader
                title="تقييم المخزون حسب التصنيف"
                subtitle="مقارنة بين قيمة التكلفة المرجّحة والقيمة التقديرية بسعر البيع."
              />
              <CardBody>
                {overview && overview.valuationByCategory.length > 0 ? (
                  <div className="h-72 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={overview.valuationByCategory.slice(0, 8)}
                        margin={{ top: 10, right: 16, left: 10, bottom: 10 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="categoryNameAr" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          formatter={(value: unknown) => formatIQD(Number(value) || 0)}
                          labelStyle={{ textAlign: 'right' }}
                        />
                        <Bar
                          dataKey="costValuationIqd"
                          name="قيمة التكلفة"
                          fill="#0B1F3A"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="retailValuationIqd"
                          name="قيمة البيع"
                          fill="#0D9488"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState
                    icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
                    title="لا توجد بيانات تقييم بعد"
                    description="أضف منتجات وسجّل أرصدة افتتاحية أو حركات توريد لعرض تقييم المخزون حسب الأقسام."
                  />
                )}
              </CardBody>
            </Card>

            <Card className="xl:col-span-2">
              <CardHeader
                title="أصناف تحتاج لإعادة طلب"
                subtitle="الأصناف التي وصل رصيدها إلى الحد الأدنى أو أقل."
              />
              {overview && overview.lowStockProducts.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overview.lowStockProducts.slice(0, 7).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                          {item.nameAr}
                        </p>
                        <p className="mt-0.5 tabular-nums text-slate-500">
                          الرصيد: {formatQuantity(item.currentStockQty, item.baseUnitSymbolAr)} /
                          الحد الأدنى: {formatQuantity(item.minStockQty, item.baseUnitSymbolAr)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openMovementDialog({ productId: item.id, type: 'inflow' })}
                      >
                        توريد
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<PackageCheck className="h-6 w-6" aria-hidden="true" />}
                  title="مستويات المخزون متوازنة"
                  description="لا توجد أصناف منخفضة أو نافدة حالياً."
                />
              )}
            </Card>
          </div>

          <Card>
            <CardHeader
              title="تقرير التقييم التفصيلي حسب التصنيف"
              subtitle="يعرض القيمة المحاسبية لكل قسم وفق متوسط التكلفة المرجّح."
            />
            <DataTable
              columns={valuationColumns}
              rows={overview?.valuationByCategory ?? []}
              rowKey={(c) => c.categoryId ?? 'uncategorized'}
              loading={loading}
              caption="جدول تقييم المخزون حسب التصنيف"
              emptyState={
                <EmptyState
                  icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
                  title="لا توجد أرصدة للتقييم"
                  description="ستظهر بيانات التقييم فور إضافة منتجات بأرصدة مخزنية."
                />
              }
            />
          </Card>
        </div>
      ) : null}

      {/* TAB 2: Batches & Expiry */}
      {activeTab === 'batches' ? (
        <Card>
          <CardHeader
            title="إدارة الدفعات وتواريخ الصلاحية"
            subtitle="تُرتَّب الدفعات تلقائياً حسب الأقرب لانتهاء الصلاحية لتطبيق قاعدة الصرف الآمن."
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => openMovementDialog({ type: 'inflow' })}
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                إضافة دفعة وتوريد
              </Button>
            }
          />
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 px-5 py-4 sm:grid-cols-3 dark:border-slate-800">
            <div className="sm:col-span-2">
              <Input
                label="بحث في الدفعات"
                placeholder="اسم المنتج، رقم الدفعة، رمز الصنف..."
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
            <Select
              label="تصفية حسب الحالة"
              value={batchFilter}
              onChange={(e) =>
                setBatchFilter(
                  e.target.value as 'all' | 'active' | 'expiring_soon' | 'expired' | 'depleted'
                )
              }
              options={[
                { value: 'all', label: 'جميع الدفعات' },
                { value: 'active', label: 'الدفعات النشطة (بها رصيد)' },
                { value: 'expiring_soon', label: 'قريبة الانتهاء' },
                { value: 'expired', label: 'منتهية الصلاحية' },
                { value: 'depleted', label: 'مستنفدة بالكامل' },
              ]}
            />
          </div>

          <DataTable
            columns={batchColumns}
            rows={batches}
            rowKey={(b) => b.id}
            loading={loading}
            caption="جدول الدفعات وتواريخ الصلاحية"
            emptyState={
              <EmptyState
                icon={<CalendarClock className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد دفعات مطابقة"
                description="سجّل حركة توريد أو رصيداً افتتاحياً للمنتجات لإدارة الدفعات وتواريخ الصلاحية."
              />
            }
          />
        </Card>
      ) : null}

      {/* TAB 3: Stock Counts */}
      {activeTab === 'counts' ? (
        <StockCountPanel
          categories={categories}
          onInventoryUpdated={() => {
            void refreshAll();
          }}
        />
      ) : null}

      {/* TAB 4: Stock Movements History */}
      {activeTab === 'movements' ? (
        <Card>
          <CardHeader
            title="سجل حركات المخزون والتدقيق"
            subtitle="لا يُعدَّل أي رصيد مخزني بصمت؛ كل تغيير موثّق هنا بالمستخدم والتاريخ والدفعة."
          />
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 px-5 py-4 sm:grid-cols-3 dark:border-slate-800">
            <div className="sm:col-span-2">
              <Input
                label="بحث في الحركات"
                placeholder="اسم المنتج، رقم الدفعة، السبب..."
                value={movementSearch}
                onChange={(e) => setMovementSearch(e.target.value)}
                leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
            <Select
              label="نوع الحركة"
              value={movementTypeFilter}
              onChange={(e) => setMovementTypeFilter(e.target.value as StockMovementType | 'all')}
              options={[
                { value: 'all', label: 'جميع الحركات' },
                ...Object.entries(MOVEMENT_TYPE_LABELS_AR).map(([key, label]) => ({
                  value: key,
                  label,
                })),
              ]}
            />
          </div>

          <DataTable
            columns={movementColumns}
            rows={movements}
            rowKey={(m) => m.id}
            loading={loading}
            caption="سجل حركات المخزون"
            emptyState={
              <EmptyState
                icon={<ArrowDownUp className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد حركات مخزنية مطابقة"
                description="سجّل حركة توريد أو صرف أو جرد مخزني ليظهر السجل الكامل هنا."
              />
            }
          />
        </Card>
      ) : null}

      {/* TAB 5: Expiry & Stock Alerts */}
      {activeTab === 'alerts' ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* Expired Batches */}
          <Card>
            <CardHeader
              title={`دفعات منتهية الصلاحية (${alerts?.expiredBatches.length ?? 0})`}
              subtitle="يجب عزل هذه الكميات فوراً وشطبها كـ بضاعة منتهية الصلاحية."
            />
            {alerts && alerts.expiredBatches.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.expiredBatches.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-rose-700 dark:text-rose-400">
                        {b.productNameAr}
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                        دفعة <span className="font-mono" dir="ltr">{b.batchNumber}</span> • انتهت في{' '}
                        <span className="inline-block tabular-nums" dir="ltr">{b.expiryDate}</span> • المتبقي:{' '}
                        <strong className="tabular-nums">
                          {formatQuantity(b.remainingQty, b.baseUnitSymbolAr)}
                        </strong>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        openMovementDialog({
                          productId: b.productId,
                          batchId: b.id,
                          type: 'expired',
                        })
                      }
                    >
                      شطب المنتهي
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<PackageCheck className="h-5 w-5" aria-hidden="true" />}
                title="لا توجد دفعات منتهية الصلاحية"
                description="جميع الدفعات النشطة ضمن فترة الصلاحية الآمنة."
              />
            )}
          </Card>

          {/* Expiring Soon Batches */}
          <Card>
            <CardHeader
              title={`دفعات قريبة الانتهاء (${alerts?.expiringSoonBatches.length ?? 0})`}
              subtitle={`الدفعات التي تنتهي صلاحيتها خلال ${alerts?.expiryAlertDays ?? 30} يوماً القادمة.`}
            />
            {alerts && alerts.expiringSoonBatches.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.expiringSoonBatches.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-amber-700 dark:text-amber-400">
                        {b.productNameAr}
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                        دفعة <span className="font-mono" dir="ltr">{b.batchNumber}</span> • يتبقى {b.daysRemaining} يوم{' '}
                        <span className="inline-block tabular-nums" dir="ltr">({b.expiryDate})</span> • المتبقي:{' '}
                        <strong className="tabular-nums">
                          {formatQuantity(b.remainingQty, b.baseUnitSymbolAr)}
                        </strong>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        openMovementDialog({
                          productId: b.productId,
                          batchId: b.id,
                          type: 'outflow',
                        })
                      }
                    >
                      صرف
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<CalendarClock className="h-5 w-5" aria-hidden="true" />}
                title="لا توجد دفعات قريبة الانتهاء"
                description="لا توجد أصناف تقترب صلاحيتها من الانتهاء ضمن نافذة التنبيه الحالية."
              />
            )}
          </Card>

          {/* Low & Out of Stock */}
          <Card>
            <CardHeader
              title={`أصناف منخفضة المخزون أو نافدة (${alerts?.lowStockProducts.length ?? 0})`}
              subtitle="الأصناف التي وصلت إلى حد إعادة الطلب أو نفدت."
            />
            {alerts && alerts.lowStockProducts.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.lowStockProducts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{p.nameAr}</p>
                      <p className="mt-0.5 tabular-nums text-slate-600 dark:text-slate-400">
                        الرصيد الحالي: {formatQuantity(p.currentStockQty, p.baseUnitSymbolAr)} •
                        الحد الأدنى: {formatQuantity(p.minStockQty, p.baseUnitSymbolAr)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => openMovementDialog({ productId: p.id, type: 'inflow' })}
                    >
                      توريد سريع
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<PackageCheck className="h-5 w-5" aria-hidden="true" />}
                title="لا توجد نواقص مخزنية"
                description="جميع الأصناف المتتبَّعة فوق الحد الأدنى المحدد."
              />
            )}
          </Card>

          {/* Overstock Products */}
          <Card>
            <CardHeader
              title={`أصناف بها فائض مخزني (${alerts?.overstockProducts.length ?? 0})`}
              subtitle="الأصناف التي تجاوز رصيدها الحالي الحد الأقصى المعتمد."
            />
            {alerts && alerts.overstockProducts.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.overstockProducts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-sky-700 dark:text-sky-400">{p.nameAr}</p>
                      <p className="mt-0.5 tabular-nums text-slate-600 dark:text-slate-400">
                        الرصيد الحالي: {formatQuantity(p.currentStockQty, p.baseUnitSymbolAr)} •
                        الحد الأقصى: {formatQuantity(p.maxStockQty ?? 0, p.baseUnitSymbolAr)}
                      </p>
                    </div>
                    <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                      {formatIQD(p.stockValueIqd)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<PackageCheck className="h-5 w-5" aria-hidden="true" />}
                title="لا يوجد فائض مخزني"
                description="لم يتجاوز أي صنف الحد الأقصى المحدد في بطاقة المنتج."
              />
            )}
          </Card>
        </div>
      ) : null}

      {/* Stock Movement Modal */}
      <StockMovementDialog
        open={movementDialog.open}
        onClose={() => setMovementDialog((prev) => ({ ...prev, open: false }))}
        onSuccess={() => {
          setNotice('تم تسجيل الحركة المخزنية وتحديث الأرصدة والدفعات بنجاح.');
          void refreshAll();
        }}
        products={products}
        preselectedProductId={movementDialog.productId}
        preselectedBatchId={movementDialog.batchId}
        preselectedType={movementDialog.type}
      />
    </div>
  );
}
