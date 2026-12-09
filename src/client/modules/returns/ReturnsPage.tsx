import { useCallback, useEffect, useState } from 'react';
import { Plus, Printer, RotateCcw, Search } from 'lucide-react';
import {
  SALE_REFUND_METHOD_LABELS_AR,
  type SaleRefundMethod,
  type SalesReturnRecord,
} from '../../../shared/types/sales';
import { formatArabicShortDate, formatIQD } from '../../../shared/utils/formatters';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ReceiptPrintDialog } from '../pos/ReceiptPrintDialog';
import { CreateSalesReturnDialog } from './CreateSalesReturnDialog';

interface ReturnsPageProps {
  onDataChanged?: () => void;
}

export function ReturnsPage({ onDataChanged }: ReturnsPageProps) {
  const [returns, setReturns] = useState<SalesReturnRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [refundMethod, setRefundMethod] = useState<'all' | SaleRefundMethod>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [printRecord, setPrintRecord] = useState<SalesReturnRecord | null>(null);

  const loadReturns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (refundMethod !== 'all') params.set('refundMethod', refundMethod);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const res = await apiRequest<{ items: SalesReturnRecord[] }>(
        `/api/sales/returns?${params.toString()}`
      );
      setReturns(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تحميل سجل مرتجعات المبيعات.');
    } finally {
      setLoading(false);
    }
  }, [search, refundMethod, fromDate, toDate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReturns();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadReturns]);

  const totalRefunded = returns.reduce((sum, r) => sum + r.refundTotalIqd, 0);
  const totalResalableItems = returns.reduce((sum, r) => sum + r.resalableItemsCount, 0);
  const totalDamagedItems = returns.reduce((sum, r) => sum + r.damagedItemsCount, 0);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            مرتجعات المبيعات
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            معالجة مرتجعات العملاء مع فصل البضاعة القابلة لإعادة البيع عن البضاعة التالفة وتحديث الحسابات والمخزون.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={() => setCreateOpen(true)}
          icon={<Plus className="h-4 w-4" aria-hidden="true" />}
        >
          إنشاء مرتجع مبيعات
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">عدد سندات المرتجع</div>
          <div className="mt-1 font-display text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {returns.length}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي المبالغ المستردة</div>
          <div className="mt-1 font-display text-xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
            {formatIQD(totalRefunded)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">بنود أُعيدت للمخزون</div>
          <div className="mt-1 font-display text-xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
            {totalResalableItems}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">بنود مسجّلة كتالفة</div>
          <div className="mt-1 font-display text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {totalDamagedItems}
          </div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم المرتجع، رقم الفاتورة، العميل، أو السبب..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-9 pl-3 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <select
            aria-label="تصفية حسب طريقة الاسترداد"
            value={refundMethod}
            onChange={(e) => setRefundMethod(e.target.value as 'all' | SaleRefundMethod)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">كل طرق الاسترداد</option>
            {(Object.keys(SALE_REFUND_METHOD_LABELS_AR) as SaleRefundMethod[]).map((method) => (
              <option key={method} value={method}>
                {SALE_REFUND_METHOD_LABELS_AR[method]}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="من تاريخ"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <input
            type="date"
            aria-label="إلى تاريخ"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* Returns Archive Table */}
      <Card>
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">جارٍ تحميل المرتجعات...</div>
        ) : returns.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<RotateCcw className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد مرتجعات مبيعات مسجلة"
              description="عند إرجاع أي صنف من فاتورة مبيعات مكتملة سيظهر سجل المرتجع وتأثيره المخزني هنا."
              action={
                <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                  إنشاء مرتجع مبيعات
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <th className="px-4 py-3 text-right font-semibold">رقم المرتجع</th>
                  <th className="px-4 py-3 text-right font-semibold">الفاتورة الأصلية</th>
                  <th className="px-4 py-3 text-right font-semibold">العميل</th>
                  <th className="px-4 py-3 text-right font-semibold">التاريخ</th>
                  <th className="px-4 py-3 text-right font-semibold">التصنيف المخزني</th>
                  <th className="px-4 py-3 text-right font-semibold">طريقة الاسترداد</th>
                  <th className="px-4 py-3 text-left font-semibold">قيمة المرتجع</th>
                  <th className="px-4 py-3 text-center font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {returns.map((ret) => (
                  <tr
                    key={ret.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3">
                      <span
                        className="inline-block font-mono text-xs font-bold text-[#0B1F3A] tabular-nums dark:text-teal-400"
                        dir="ltr"
                      >
                        {ret.returnNumber}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className="inline-block font-mono text-xs font-medium text-slate-700 tabular-nums dark:text-slate-300"
                        dir="ltr"
                      >
                        {ret.salesInvoiceNumber}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <div>{ret.customerNameAr}</div>
                      {ret.reason ? (
                        <div className="max-w-[200px] truncate text-xs text-slate-500">
                          {ret.reason}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {formatArabicShortDate(ret.returnDate)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="space-y-0.5">
                        {ret.resalableItemsCount > 0 ? (
                          <div className="font-medium text-teal-700 dark:text-teal-400">
                            قابل للبيع: {ret.resalableItemsCount}
                          </div>
                        ) : null}
                        {ret.damagedItemsCount > 0 ? (
                          <div className="font-medium text-amber-700 dark:text-amber-400">
                            تالف: {ret.damagedItemsCount}
                          </div>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {ret.refundMethodLabelAr}
                    </td>
                    <td className="px-4 py-3 text-left font-bold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatIQD(ret.refundTotalIqd)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setPrintRecord(ret)}
                        icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        طباعة الإشعار
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CreateSalesReturnDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(record) => {
          setCreateOpen(false);
          setPrintRecord(record);
          void loadReturns();
          onDataChanged?.();
        }}
      />

      <ReceiptPrintDialog
        open={Boolean(printRecord)}
        onClose={() => setPrintRecord(null)}
        salesReturn={printRecord}
      />
    </div>
  );
}
