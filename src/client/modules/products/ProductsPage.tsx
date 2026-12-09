import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  Barcode,
  CheckCircle2,
  Edit3,
  Eye,
  Package,
  Plus,
  RotateCcw,
  Scale,
  Search,
} from 'lucide-react';
import type {
  CategoryRecord,
  ProductDetailRecord,
  ProductListItem,
  StockHealthStatus,
  UnitRecord,
} from '../../../shared/types/catalog';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { hasAnyPermission } from '../../../shared/utils/securityPolicy';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { ProductDetailsView } from './ProductDetailsView';
import { ProductFormView } from './ProductFormView';

interface ProductsPageProps {
  onDataChanged?: () => void;
}

type ProductsSubView =
  | { kind: 'list' }
  | { kind: 'create' }
  | { kind: 'edit'; product: ProductDetailRecord }
  | { kind: 'details'; productId: number };

function renderStockHealth(status: StockHealthStatus) {
  switch (status) {
    case 'out':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          نافد
        </span>
      );
    case 'low':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          منخفض
        </span>
      );
    case 'overstock':
      return (
        <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">فائض مخزني</span>
      );
    case 'untracked':
      return <span className="text-xs text-slate-500 dark:text-slate-400">غير متتبَّع</span>;
    default:
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          متوفر
        </span>
      );
  }
}

export function ProductsPage({ onDataChanged }: ProductsPageProps) {
  const { user } = useAuth();
  const canViewCost = hasAnyPermission(user, 'products.view_cost');
  const canCreateProduct = hasAnyPermission(user, 'products.create');
  const canEditProduct = hasAnyPermission(user, 'products.edit');
  const canArchiveProduct = hasAnyPermission(user, 'products.archive');

  const [subView, setSubView] = useState<ProductsSubView>({ kind: 'list' });
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out' | 'overstock'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'unit' | 'weighted'>('all');

  // Quick barcode scan lookup
  const [barcodeScan, setBarcodeScan] = useState('');
  const [barcodeLookupBusy, setBarcodeLookupBusy] = useState(false);

  const [archivingId, setArchivingId] = useState<number | null>(null);

  const loadMetadata = useCallback(async () => {
    try {
      const [catRes, unitRes] = await Promise.all([
        apiRequest<{ items: CategoryRecord[] }>('/api/categories?status=all'),
        apiRequest<{ items: UnitRecord[] }>('/api/units'),
      ]);
      setCategories(catRes.items);
      setUnits(unitRes.items);
    } catch {
      // Errors handled on main product load
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('status', statusFilter);
      params.set('stockStatus', stockFilter);
      params.set('productType', typeFilter);
      if (search.trim()) params.set('search', search.trim());
      if (categoryId) params.set('categoryId', categoryId);

      const res = await apiRequest<{ items: ProductListItem[] }>(
        `/api/products?${params.toString()}`
      );
      setProducts(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة المنتجات.');
    } finally {
      setLoading(false);
    }
  }, [search, categoryId, statusFilter, stockFilter, typeFilter]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProducts();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadProducts]);

  const handleBarcodeLookup = async (event: FormEvent) => {
    event.preventDefault();
    const code = barcodeScan.trim();
    if (!code) return;
    setBarcodeLookupBusy(true);
    setError(null);
    try {
      const found = await apiRequest<ProductDetailRecord>(
        `/api/products/barcode/${encodeURIComponent(code)}`
      );
      setBarcodeScan('');
      setSubView({ kind: 'details', productId: found.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'لم يتم العثور على منتج بهذا الباركود.');
    } finally {
      setBarcodeLookupBusy(false);
    }
  };

  const handleOpenEdit = async (productId: number) => {
    setError(null);
    try {
      const detail = await apiRequest<ProductDetailRecord>(`/api/products/${productId}`);
      setSubView({ kind: 'edit', product: detail });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المنتج للتعديل.');
    }
  };

  const handleToggleArchive = async (product: ProductListItem) => {
    const shouldArchive = product.isActive && !product.archivedAt;
    setArchivingId(product.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/products/${product.id}/archive`, {
        method: 'POST',
        body: { archived: shouldArchive },
      });
      setNotice(
        shouldArchive
          ? `تمت أرشفة المنتج "${product.nameAr}".`
          : `تمت استعادة المنتج "${product.nameAr}" إلى القائمة النشطة.`
      );
      await loadProducts();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة المنتج.');
    } finally {
      setArchivingId(null);
    }
  };

  const summary = useMemo(() => {
    const total = products.length;
    const weighted = products.filter((p) => p.isWeighted).length;
    const lowOrOut = products.filter((p) => p.stockStatus === 'low' || p.stockStatus === 'out').length;
    const totalValue = products.reduce((sum, p) => sum + p.stockValueIqd, 0);
    return { total, weighted, lowOrOut, totalValue };
  }, [products]);

  if (subView.kind === 'create') {
    return (
      <ProductFormView
        mode="create"
        categories={categories}
        units={units}
        onCancel={() => setSubView({ kind: 'list' })}
        onSaved={(saved) => {
          setNotice(`تمت إضافة المنتج "${saved.nameAr}" بنجاح.`);
          setSubView({ kind: 'details', productId: saved.id });
          void loadProducts();
          onDataChanged?.();
        }}
      />
    );
  }

  if (subView.kind === 'edit') {
    return (
      <ProductFormView
        mode="edit"
        initialProduct={subView.product}
        categories={categories}
        units={units}
        onCancel={() => setSubView({ kind: 'details', productId: subView.product.id })}
        onSaved={(saved) => {
          setNotice(`تم تحديث بيانات المنتج "${saved.nameAr}" بنجاح.`);
          setSubView({ kind: 'details', productId: saved.id });
          void loadProducts();
          onDataChanged?.();
        }}
      />
    );
  }

  if (subView.kind === 'details') {
    return (
      <ProductDetailsView
        productId={subView.productId}
        allProducts={products}
        onBack={() => {
          setSubView({ kind: 'list' });
          void loadProducts();
        }}
        onEdit={(detail) => setSubView({ kind: 'edit', product: detail })}
        onDataChanged={() => {
          void loadProducts();
          onDataChanged?.();
        }}
      />
    );
  }

  const columns: TableColumn<ProductListItem>[] = [
    {
      key: 'product',
      header: 'المنتج',
      render: (p) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
            {p.imageUrl ? (
              <img src={p.imageUrl} alt={p.nameAr} className="h-full w-full object-cover" />
            ) : (
              <Package className="h-4 w-4 text-slate-400" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => setSubView({ kind: 'details', productId: p.id })}
              className="block truncate text-right font-semibold text-slate-900 hover:text-[#0D9488] dark:text-slate-100 dark:hover:text-[#2DD4BF] cursor-pointer"
            >
              {p.nameAr}
            </button>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-mono">{p.sku}</span>
              {p.primaryBarcode ? (
                <span className="font-mono">• {p.primaryBarcode}</span>
              ) : null}
              {p.barcodesCount > 1 ? <span>(+{p.barcodesCount - 1})</span> : null}
              {p.brand ? <span>• {p.brand}</span> : null}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'التصنيف',
      render: (p) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {p.categoryNameAr ?? 'غير مصنف'}
        </span>
      ),
    },
    {
      key: 'unit',
      header: 'الوحدة والنوع',
      render: (p) => (
        <div className="text-xs">
          <span className="font-medium text-slate-800 dark:text-slate-200">{p.baseUnitNameAr}</span>
          {p.isWeighted ? (
            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <Scale className="h-3 w-3" aria-hidden="true" />
              موزون
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'pricing',
      header: canViewCost ? 'الشراء / البيع' : 'سعر البيع',
      align: 'end',
      render: (p) => (
        <div className="tabular-nums">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {formatIQD(p.salePriceIqd)}
          </p>
          {canViewCost ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              تكلفة: {formatIQD(p.costPriceIqd, { showSymbol: false })} • هامش {p.profitMarginPercent}%
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'الرصيد المخزني',
      align: 'end',
      render: (p) => (
        <div className="tabular-nums">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {formatQuantity(p.currentStockQty, p.baseUnitSymbolAr)}
          </p>
          <div className="mt-0.5 flex justify-end">{renderStockHealth(p.stockStatus)}</div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'end',
      render: (p) => {
        const isArchived = !p.isActive || Boolean(p.archivedAt);
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSubView({ kind: 'details', productId: p.id })}
              icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              عرض
            </Button>
            {canEditProduct ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void handleOpenEdit(p.id);
                }}
                icon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                تعديل
              </Button>
            ) : null}
            {canArchiveProduct ? (
              <Button
                size="sm"
                variant="ghost"
                loading={archivingId === p.id}
                onClick={() => {
                  void handleToggleArchive(p);
                }}
                icon={
                  isArchived ? (
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  )
                }
              >
                {isArchived ? 'استعادة' : 'أرشفة'}
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المنتجات والأصناف
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            إدارة بطاقات الأصناف والأسعار والباركودات المتعددة ووحدات القياس والتصنيفات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form onSubmit={handleBarcodeLookup} className="flex items-center gap-2">
            <input
              type="text"
              aria-label="بحث سريع بالباركود"
              placeholder="امسح الباركود لفتح البطاقة..."
              value={barcodeScan}
              onChange={(e) => setBarcodeScan(e.target.value)}
              className="h-10 w-56 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <Button
              type="submit"
              variant="secondary"
              loading={barcodeLookupBusy}
              icon={<Barcode className="h-4 w-4" aria-hidden="true" />}
            >
              فحص باركود
            </Button>
          </form>

          {canCreateProduct ? (
            <Button
              variant="primary"
              onClick={() => setSubView({ kind: 'create' })}
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              إضافة منتج جديد
            </Button>
          ) : null}
        </div>
      </div>

      {/* KPI Strip */}
      <div className={`grid grid-cols-2 gap-4 ${canViewCost ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">الأصناف المعروضة</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.total}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">أصناف موزونة (بالوزن)</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.weighted}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">أصناف منخفضة أو نافدة</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {summary.lowOrOut}
            </p>
          </CardBody>
        </Card>
        {canViewCost ? (
          <Card>
            <CardBody className="py-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">قيمة المخزون (بالتكلفة)</p>
              <p className="mt-2 font-display text-xl font-bold tabular-nums text-[#0D9488] dark:text-[#2DD4BF]">
                {formatIQD(summary.totalValue)}
              </p>
            </CardBody>
          </Card>
        ) : null}
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Filters & Products Table */}
      <Card>
        <CardHeader
          title="قائمة المنتجات"
          subtitle="يمكنك التصفية حسب التصنيف أو حالة المخزون أو نوع البيع (بالقطعة أو بالوزن)."
        />
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 px-5 py-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800">
          <Input
            label="بحث"
            placeholder="الاسم، الرمز، الباركود، العلامة..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
          />
          <Select
            label="التصنيف"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={[
              { value: '', label: 'جميع التصنيفات' },
              ...categories
                .filter((c) => c.isActive && !c.archivedAt)
                .map((c) => ({
                  value: String(c.id),
                  label: c.parentNameAr ? `${c.parentNameAr} ← ${c.nameAr}` : c.nameAr,
                })),
            ]}
          />
          <Select
            label="حالة المخزون"
            value={stockFilter}
            onChange={(e) =>
              setStockFilter(e.target.value as 'all' | 'low' | 'out' | 'overstock')
            }
            options={[
              { value: 'all', label: 'جميع الحالات' },
              { value: 'low', label: 'منخفض المخزون' },
              { value: 'out', label: 'نافد من المخزون' },
              { value: 'overstock', label: 'فائض مخزني' },
            ]}
          />
          <Select
            label="طريقة البيع"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'unit' | 'weighted')}
            options={[
              { value: 'all', label: 'الكل (قطعة ووزن)' },
              { value: 'unit', label: 'بالقطعة والعبوة' },
              { value: 'weighted', label: 'بالوزن (موزون)' },
            ]}
          />
          <Select
            label="حالة الصنف"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'archived' | 'all')}
            options={[
              { value: 'active', label: 'النشطة فقط' },
              { value: 'archived', label: 'المؤرشفة فقط' },
              { value: 'all', label: 'الكل' },
            ]}
          />
        </div>

        <DataTable
          columns={columns}
          rows={products}
          rowKey={(p) => p.id}
          loading={loading}
          caption="جدول المنتجات والأصناف"
          emptyState={
            <EmptyState
              icon={<Package className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد منتجات مطابقة"
              description="ابدأ بإضافة منتجات المتجر مع الباركود والوحدات والأسعار لتفعيل المخزون ونقطة البيع."
              action={
                <Button
                  variant="primary"
                  onClick={() => setSubView({ kind: 'create' })}
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                >
                  إضافة أول منتج
                </Button>
              }
            />
          }
        />
      </Card>
    </div>
  );
}
