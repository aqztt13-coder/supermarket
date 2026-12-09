import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, History, Search, Truck } from 'lucide-react';
import type {
  ProductPurchasePriceHistoryItem,
  PurchaseSummaryReport,
  SupplierListItem,
} from '../../../shared/types/purchasing';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { DataTable, type TableColumn } from '../../components/ui/Table';

interface PurchaseReportsTabProps {
  suppliers: SupplierListItem[];
}

export function PurchaseReportsTab({ suppliers }: PurchaseReportsTabProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [priceSearch, setPriceSearch] = useState('');

  const [report, setReport] = useState<PurchaseSummaryReport | null>(null);
  const [priceHistory, setPriceHistory] = useState<ProductPurchasePriceHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const summaryParams = new URLSearchParams();
      if (fromDate) summaryParams.set('fromDate', fromDate);
      if (toDate) summaryParams.set('toDate', toDate);
      if (supplierId) summaryParams.set('supplierId', supplierId);

      const historyParams = new URLSearchParams();
      if (supplierId) historyParams.set('supplierId', supplierId);
      if (priceSearch.trim()) historyParams.set('search', priceSearch.trim());
      historyParams.set('limit', '100');

      const [summaryRes, historyRes] = await Promise.all([
        apiRequest<PurchaseSummaryReport>(
          `/api/purchases/reports/summary?${summaryParams.toString()}`
        ),
        apiRequest<{ items: ProductPurchasePriceHistoryItem[] }>(
          `/api/purchases/reports/price-history?${historyParams.toString()}`
        ),
      ]);

      setReport(summaryRes);
      setPriceHistory(historyRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تقارير المشتريات.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, supplierId, priceSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReports();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadReports]);

  const supplierSummaryCols: TableColumn<PurchaseSummaryReport['bySupplier'][number]>[] = [
    {
      key: 'supplier',
      header: 'المورد',
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.supplierNameAr}</p>
          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
            {r.supplierCode}
          </span>
        </div>
      ),
    },
    {
      key: 'count',
      header: 'الفواتير المؤكدة',
      align: 'center',
      render: (r) => <span className="tabular-nums font-medium">{r.invoicesCount}</span>,
    },
    {
      key: 'purchases',
      header: 'إجمالي المشتريات',
      align: 'end',
      render: (r) => <span className="tabular-nums font-medium">{formatIQD(r.totalPurchasesIqd)}</span>,
    },
    {
      key: 'returns',
      header: 'المرتجعات',
      align: 'end',
      render: (r) => (
        <span className="tabular-nums text-rose-700 dark:text-rose-400">
          {formatIQD(r.totalReturnsIqd)}
        </span>
      ),
    },
    {
      key: 'payments',
      header: 'المدفوعات',
      align: 'end',
      render: (r) => (
        <span className="tabular-nums text-teal-700 dark:text-teal-400">
          {formatIQD(r.totalPaymentsIqd)}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'الرصيد القائم حالياً',
      align: 'end',
      render: (r) => (
        <span
          className={`tabular-nums font-semibold ${
            r.currentBalanceIqd > 0
              ? 'text-amber-700 dark:text-amber-400'
              : r.currentBalanceIqd < 0
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          {formatIQD(r.currentBalanceIqd)}
        </span>
      ),
    },
  ];

  const priceHistoryCols: TableColumn<ProductPurchasePriceHistoryItem>[] = [
    {
      key: 'date',
      header: 'التاريخ',
      render: (r) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {r.invoiceDate}
        </span>
      ),
    },
    {
      key: 'product',
      header: 'المنتج',
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.productNameAr}</p>
          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
            {r.productSku}
          </span>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'المورد والفاتورة',
      render: (r) => (
        <div className="text-xs">
          <p>{r.supplierNameAr}</p>
          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
            {r.invoiceNumber}
          </span>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'الكمية',
      align: 'center',
      render: (r) => (
        <span className="tabular-nums text-xs">{formatQuantity(r.quantity, r.unitSymbolAr)}</span>
      ),
    },
    {
      key: 'unitCost',
      header: 'سعر الشراء للوحدة',
      align: 'end',
      render: (r) => <span className="tabular-nums font-medium">{formatIQD(r.unitCostIqd)}</span>,
    },
    {
      key: 'effective',
      header: 'التكلفة الفعلية للوحدة الأساسية',
      align: 'end',
      render: (r) => (
        <span className="tabular-nums font-semibold text-teal-700 dark:text-teal-400">
          {formatIQD(r.effectiveUnitCostIqd)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'صافي السطر',
      align: 'end',
      render: (r) => <span className="tabular-nums">{formatIQD(r.lineTotalIqd)}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <Card>
        <CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <Input
            label="من تاريخ"
            type="date"
            dir="ltr"
            className="text-right"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <Input
            label="إلى تاريخ"
            type="date"
            dir="ltr"
            className="text-right"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <Select
            label="المورد"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            options={[
              { value: '', label: 'جميع الموردين' },
              ...suppliers.map((s) => ({
                value: String(s.id),
                label: `${s.nameAr} (${s.code})`,
              })),
            ]}
          />
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setSupplierId('');
                setPriceSearch('');
              }}
            >
              إعادة ضبط الفلاتر
            </Button>
          </div>
        </CardBody>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {loading && !report ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : report ? (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Card>
              <CardBody className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المشتريات المؤكدة</p>
                <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(report.totalPurchasedIqd)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {report.confirmedInvoicesCount} مؤكدة • {report.draftInvoicesCount} مسودة
                </p>
              </CardBody>
            </Card>
            <Card>
              <CardBody className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">المدفوعات المسجلة</p>
                <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">
                  {formatIQD(report.totalPaymentsRecordedIqd)}
                </p>
              </CardBody>
            </Card>
            <Card>
              <CardBody className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">المتبقي على الفواتير</p>
                <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatIQD(report.totalOutstandingInvoicesIqd)}
                </p>
              </CardBody>
            </Card>
            <Card>
              <CardBody className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">صافي أرصدة الموردين</p>
                <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(report.totalSupplierBalanceIqd)}
                </p>
              </CardBody>
            </Card>
            <Card>
              <CardBody className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المرتجعات</p>
                <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
                  {formatIQD(report.totalReturnsIqd)}
                </p>
              </CardBody>
            </Card>
          </div>

          {/* Purchases by Date Chart */}
          <Card>
            <CardHeader
              title="المشتريات اليومية حسب التاريخ"
              subtitle="مقارنة قيمة الفواتير المؤكدة والمبالغ المسددة لكل يوم"
            />
            <CardBody>
              {report.byDate.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
                  title="لا توجد بيانات مشتريات مؤكدة لعرض الرسم البياني"
                  description="ستظهر المشتريات اليومية هنا تلقائياً بعد تأكيد فواتير المشتريات."
                />
              ) : (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.byDate} margin={{ top: 10, right: 16, left: 16, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                      <XAxis dataKey="dateIso" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(value, name) => [
                          formatIQD(Number(value ?? 0)),
                          name === 'totalIqd' ? 'إجمالي المشتريات' : 'المدفوع',
                        ]}
                      />
                      <Bar
                        dataKey="totalIqd"
                        fill="#0B1F3A"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={48}
                        name="totalIqd"
                      />
                      <Bar
                        dataKey="paidIqd"
                        fill="#0D9488"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={48}
                        name="paidIqd"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardBody>
          </Card>

          {/* Purchases & Balances by Supplier */}
          <Card>
            <CardHeader
              title="المشتريات والأرصدة القائمة حسب المورد"
              subtitle="ملخص الفواتير المؤكدة، المرتجعات، المدفوعات، والرصيد القائم لكل مورد"
            />
            <DataTable
              columns={supplierSummaryCols}
              rows={report.bySupplier}
              rowKey={(r) => r.supplierId}
              emptyState={
                <EmptyState
                  icon={<Truck className="h-6 w-6" aria-hidden="true" />}
                  title="لا توجد بيانات موردين ضمن الفلتر الحالي"
                  description="أضف موردين وأكّد فواتير مشتريات لعرض الملخص."
                />
              }
            />
          </Card>

          {/* Immutable Product Purchase Price History */}
          <Card>
            <CardHeader
              title="سجل تاريخ أسعار شراء المنتجات"
              subtitle="توثيق تاريخي ثابت لأسعار الشراء والتكلفة الفعلية لكل منتج من الفواتير المؤكدة"
              action={
                <div className="w-64">
                  <Input
                    label="تصفية سجل الأسعار"
                    value={priceSearch}
                    onChange={(e) => setPriceSearch(e.target.value)}
                    placeholder="اسم المنتج، الرمز، أو الفاتورة..."
                    leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                  />
                </div>
              }
            />
            <DataTable
              columns={priceHistoryCols}
              rows={priceHistory}
              rowKey={(r) => r.purchaseItemId}
              emptyState={
                <EmptyState
                  icon={<History className="h-6 w-6" aria-hidden="true" />}
                  title="لا يوجد سجل أسعار شراء بعد"
                  description="يُحفظ سعر الشراء التاريخي تلقائياً عند تأكيد أي فاتورة مشتريات."
                />
              }
            />
          </Card>
        </>
      ) : null}
    </div>
  );
}
