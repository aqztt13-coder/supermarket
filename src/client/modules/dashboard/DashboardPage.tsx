import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardList,
  FileText,
  PieChart,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AuditLogEntry,
  DashboardSummaryResponse,
  ModuleId,
} from '../../../shared/types/domain';
import {
  formatArabicDateTime,
  formatIQD,
  formatTaxRateBps,
} from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Skeleton } from '../../components/ui/Skeleton';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';

interface DashboardPageProps {
  onSelectModule: (id: ModuleId) => void;
  summary: DashboardSummaryResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function DashboardPage({
  onSelectModule,
  summary,
  loading,
  error,
  onRefresh,
}: DashboardPageProps) {
  const { store, user } = useAuth();
  const timezone = store?.timezone || 'Asia/Baghdad';
  const currencySymbol = store?.currencySymbolAr || 'د.ع';
  const m = summary?.metrics;

  const hasWeeklyChartData = Boolean(
    summary?.weeklyFlow.some(
      (pt) => pt.salesTotal !== 0 || pt.purchasesTotal > 0 || pt.expensesTotal > 0
    )
  );

  const auditColumns: TableColumn<AuditLogEntry>[] = [
    {
      key: 'action',
      header: 'العملية',
      render: (row) => (
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {row.actionLabelAr}
        </span>
      ),
    },
    {
      key: 'summary',
      header: 'التفاصيل',
      render: (row) => (
        <span className="text-slate-600 dark:text-slate-300">{row.summaryAr}</span>
      ),
    },
    {
      key: 'actor',
      header: 'المستخدم',
      render: (row) => (
        <span className="whitespace-nowrap text-slate-700 dark:text-slate-300">
          {row.actorName}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'التاريخ والوقت',
      align: 'end',
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {formatArabicDateTime(row.createdAt, timezone)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            مرحباً، {user?.fullName}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            لوحة الأداء التنفيذي المباشر لمتجر {store?.storeName} من قاعدة البيانات المحلية
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            onClick={onRefresh}
            loading={loading}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث البيانات
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => onSelectModule('reports')}
            icon={<PieChart className="h-4 w-4" aria-hidden="true" />}
          >
            التقارير والتحليلات
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="error" title="تعذر تحميل بيانات لوحة التحكم">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button variant="secondary" size="sm" onClick={onRefresh}>
              إعادة المحاولة
            </Button>
          </div>
        </Alert>
      ) : null}

      {/* Row 1: Sales & Profitability Executive KPIs (5 cards) */}
      <section aria-label="مؤشرات المبيعات والأرباح" className="space-y-2.5">
        <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
          المبيعات والأرباح (الشهر الحالي واليوم)
        </h3>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          {loading && !summary ? (
            Array.from({ length: 5 }).map((_, i) => (
              <Card key={i} className="p-4">
                <Skeleton className="h-20 w-full" />
              </Card>
            ))
          ) : (
            <>
              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    مبيعات اليوم
                  </p>
                  <Receipt className="h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.todaySalesTotal ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {m?.todaySalesCount
                    ? `${m.todaySalesCount} فاتورة اليوم`
                    : 'لا توجد مبيعات اليوم'}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    مبيعات الشهر
                  </p>
                  <TrendingUp className="h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.monthlySalesTotal ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  صافي المبيعات بعد المرتجعات
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    عدد فواتير المبيعات
                  </p>
                  <FileText className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {m?.monthlySalesCount ?? 0}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  فواتير مكتملة خلال الشهر ({m?.todaySalesCount ?? 0} اليوم)
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    مجمل الربح
                  </p>
                  <BarChart3 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                </div>
                <p
                  className={`mt-2.5 font-display text-xl font-bold tabular-nums ${
                    (m?.monthlyGrossProfit ?? 0) >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatIQD(m?.monthlyGrossProfit ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  وفق التكلفة التاريخية للمبيعات
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    الربح التشغيلي
                  </p>
                  <PieChart className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                </div>
                <p
                  className={`mt-2.5 font-display text-xl font-bold tabular-nums ${
                    (m?.monthlyOperatingProfit ?? 0) >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatIQD(m?.monthlyOperatingProfit ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  بعد طرح المصروفات التشغيلية
                </p>
              </Card>
            </>
          )}
        </div>
      </section>

      {/* Row 2: Purchases, Expenses, Receivables, Payables & Inventory Value (5 cards) */}
      <section aria-label="المشتريات والمصروفات والذمم والمخزون" className="space-y-2.5">
        <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
          المشتريات والمصروفات والذمم وقيمة المخزون
        </h3>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          {loading && !summary ? (
            Array.from({ length: 5 }).map((_, i) => (
              <Card key={i} className="p-4">
                <Skeleton className="h-20 w-full" />
              </Card>
            ))
          ) : (
            <>
              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    إجمالي المشتريات
                  </p>
                  <ShoppingBag className="h-4 w-4 shrink-0 text-[#0B1F3A] dark:text-slate-300" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.monthlyPurchasesTotal ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  مشتريات اليوم: {formatIQD(m?.todayPurchasesTotal ?? 0, { symbol: currencySymbol })}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    إجمالي المصروفات
                  </p>
                  <Wallet className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.monthlyExpensesTotal ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  مصروفات اليوم: {formatIQD(m?.todayExpensesTotal ?? 0, { symbol: currencySymbol })}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    ذمم العملاء المستحقة
                  </p>
                  <Users className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.outstandingCustomerBalances ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  إجمالي العملاء النشطين: {m?.customersCount ?? 0}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    أرصدة الموردين المستحقة
                  </p>
                  <Truck className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.outstandingSupplierBalances ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  إجمالي الموردين النشطين: {m?.suppliersCount ?? 0}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    قيمة المخزون الحالية
                  </p>
                  <Boxes className="h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(m?.currentInventoryValue ?? 0, { symbol: currencySymbol })}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {m?.activeProductsCount ?? 0} منتج نشط · منخفض: {m?.lowStockCount ?? 0}
                </p>
              </Card>
            </>
          )}
        </div>
      </section>

      {/* Main 2-Column Analytical & System Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Weekly Sales vs Purchases vs Expenses Chart */}
        <Card className="xl:col-span-8">
          <CardHeader
            title="حركة المبيعات والمشتريات والمصروفات الأسبوعية"
            subtitle="عرض مباشر لآخر 7 أيام من قاعدة البيانات المحلية بالدينار العراقي"
          />
          <CardBody>
            {loading && !summary ? (
              <Skeleton className="h-72 w-full" />
            ) : !hasWeeklyChartData ? (
              <EmptyState
                className="min-h-[280px]"
                icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد عمليات بيع أو شراء مسجلة خلال الأيام السبعة الماضية"
                description="تعرض هذه اللوحة البيانات الحقيقية فقط دون أي أرقام افتراضية. بمجرد بدء تشغيل نقطة البيع أو تسجيل فواتير المشتريات والمصروفات ستظهر الرسوم البيانية اليومية هنا تلقائياً."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onSelectModule('pos')}
                  >
                    الانتقال إلى وحدة نقطة البيع
                  </Button>
                }
              />
            ) : (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary?.weeklyFlow ?? []}
                    margin={{ top: 10, right: 16, left: 16, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="labelAr" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(value) =>
                        formatIQD(Number(value ?? 0), { symbol: currencySymbol })
                      }
                    />
                    <Legend />
                    <Bar dataKey="salesTotal" name="صافي المبيعات" fill="#0D9488" radius={[4, 4, 0, 0]} />
                    <Bar
                      dataKey="purchasesTotal"
                      name="المشتريات"
                      fill="#0B1F3A"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="expensesTotal"
                      name="المصروفات"
                      fill="#D97706"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Cash Register & System Status Summary */}
        <Card className="xl:col-span-4">
          <CardHeader
            title="ملخص الصندوق والنظام المحلي"
            subtitle="حالة الوردية المفتوحة وسلامة قاعدة البيانات"
          />
          <CardBody className="space-y-4">
            {loading && !summary ? (
              <div className="space-y-3">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : (
              <>
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>رصيد الصندوق المفتوح حالياً</span>
                    <span>
                      {m?.openCashSessionsCount
                        ? `${m.openCashSessionsCount} وردية مفتوحة`
                        : 'لا توجد وردية مفتوحة'}
                    </span>
                  </div>
                  <p className="mt-1.5 font-display text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatIQD(m?.activeCashBalance ?? 0, { symbol: currencySymbol })}
                  </p>
                </div>

                <div className="flex items-center justify-between border-b border-slate-100 pb-3 text-sm dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">سلامة قاعدة البيانات</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {summary?.systemHealth.integrityStatus === 'ok' ? 'سليمة وموثقة' : 'تتطلب فحصاً'}
                    </span>
                  </span>
                </div>

                <dl className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">العملة الافتراضية</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      دينار عراقي ({currencySymbol})
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">نسبة الضريبة الافتراضية</dt>
                    <dd className="font-medium text-slate-900 tabular-nums dark:text-slate-100">
                      {formatTaxRateBps(store?.defaultTaxRateBps ?? 0)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">إصدار مخطط البيانات</dt>
                    <dd className="font-medium text-slate-900 tabular-nums dark:text-slate-100">
                      الإصدار {summary?.systemHealth.schemaVersion ?? 5} ({summary?.systemHealth.totalTablesCount ?? 33} جدولاً)
                    </dd>
                  </div>
                </dl>

                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onSelectModule('cash_register')}
                  >
                    إدارة الصندوق
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onSelectModule('settings')}
                    icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                  >
                    إعدادات المتجر
                  </Button>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Recent Real Audit Logs */}
      <Card>
        <CardHeader
          title="آخر سجل التدقيق التشغيلي"
          subtitle="توثيق فوري ومباشر لجميع العمليات الإدارية والمالية المسجلة في قاعدة البيانات"
        />
        <DataTable
          caption="سجل التدقيق التشغيلي الأخير"
          columns={auditColumns}
          rows={summary?.recentAuditLogs ?? []}
          rowKey={(row) => row.id}
          loading={loading && !summary}
          emptyState={
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد سجلات تدقيق بعد"
              description="سيتم تسجيل عمليات تسجيل الدخول وتحديث الإعدادات وحركات الفواتير هنا تلقائياً."
            />
          }
        />
      </Card>
    </div>
  );
}

export function useDashboardData() {
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<DashboardSummaryResponse>('/api/dashboard/summary');
      setSummary(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر قراءة بيانات لوحة التحكم من قاعدة البيانات.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { summary, loading, error, reload: load };
}
