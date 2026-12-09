import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { SalesAnalyticsReport } from '../../../shared/types/sales';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';

export function SalesReportsTab() {
  const [report, setReport] = useState<SalesAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [cashierId, setCashierId] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (cashierId) params.set('cashierId', cashierId);
      const data = await apiRequest<SalesAnalyticsReport>(
        `/api/sales/reports/summary?${params.toString()}`
      );
      setReport(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تحميل تقارير المبيعات.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, cashierId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <div className="space-y-4">
      {/* Report Filters */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="rep-from" className="mb-1 block text-xs font-medium text-slate-500">
              من تاريخ
            </label>
            <input
              id="rep-from"
              type="date"
              value={fromDate || report?.fromDate || ''}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rep-to" className="mb-1 block text-xs font-medium text-slate-500">
              إلى تاريخ
            </label>
            <input
              id="rep-to"
              type="date"
              value={toDate || report?.toDate || ''}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rep-cashier" className="mb-1 block text-xs font-medium text-slate-500">
              أمين الصندوق
            </label>
            <select
              id="rep-cashier"
              value={cashierId}
              onChange={(e) => setCashierId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">جميع أمناء الصندوق</option>
              {(report?.cashiers ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              الفترة المعروضة:{' '}
              <span className="inline-block font-mono font-semibold text-slate-700 dark:text-slate-200" dir="ltr">
                {report ? `${report.fromDate} → ${report.toDate}` : '—'}
              </span>
            </div>
          </div>
        </div>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {loading || !report ? (
        <Card className="p-10 text-center text-sm text-slate-500">
          جارٍ احتساب تقارير المبيعات والأرباح...
        </Card>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">صافي المبيعات</div>
              <div className="mt-1 font-display text-lg font-bold tabular-nums text-[#0B1F3A] dark:text-teal-400">
                {formatIQD(report.summary.netSalesIqd)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {report.summary.completedInvoicesCount} فاتورة · متوسط السلة {formatIQD(report.summary.averageBasketIqd)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">مجمل الربح (بعد التكلفة)</div>
              <div className="mt-1 font-display text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">
                {formatIQD(report.summary.grossProfitIqd)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                التكلفة الفعلية: {formatIQD(report.summary.netCogsIqd)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي الخصومات</div>
              <div className="mt-1 font-display text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {formatIQD(report.summary.totalDiscountsIqd)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                بنود: {formatIQD(report.summary.lineDiscountsIqd)} · فواتير: {formatIQD(report.summary.invoiceDiscountsIqd)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي المرتجعات</div>
              <div className="mt-1 font-display text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
                {formatIQD(report.summary.returnsTotalIqd)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {report.summary.returnsCount} سند · تالف: {formatIQD(report.summary.damagedReturnValueIqd)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">الضرائب والفواتير الملغاة</div>
              <div className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatIQD(report.summary.totalTaxIqd)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                فواتير ملغاة: {report.summary.voidInvoicesCount}
              </div>
            </Card>
          </div>

          {/* Daily Sales Chart */}
          <Card className="p-4">
            <h3 className="mb-3 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              المبيعات اليومية ومجمل الربح حسب التاريخ
            </h3>
            {report.byDate.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد بيانات مبيعات خلال الفترة المحددة"
                description="ستظهر الرسوم البيانية والجداول التحليلية تلقائياً فور إتمام أول عملية بيع."
              />
            ) : (
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byDate} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value: unknown, name: unknown) => [
                        formatIQD(Number(value ?? 0)),
                        name === 'netSalesIqd' ? 'صافي المبيعات' : 'مجمل الربح',
                      ]}
                    />
                    <Bar
                      dataKey="netSalesIqd"
                      name="netSalesIqd"
                      fill="#0B1F3A"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="grossProfitIqd"
                      name="grossProfitIqd"
                      fill="#0D9488"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Breakdown Grid: Payment Methods, Cashiers & Categories */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* By Payment Method */}
            <Card className="p-4">
              <h3 className="mb-3 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                المبيعات حسب طريقة الدفع
              </h3>
              {report.byPaymentMethod.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد مدفوعات مسجلة.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.byPaymentMethod.map((row) => (
                    <div
                      key={row.paymentMethod}
                      className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.paymentMethodLabelAr}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.transactionsCount} عملية دفع
                        </div>
                      </div>
                      <div className="font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatIQD(row.totalAmountIqd)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* By Cashier */}
            <Card className="p-4">
              <h3 className="mb-3 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                الأداء حسب أمين الصندوق
              </h3>
              {report.byCashier.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد مبيعات مسجلة.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.byCashier.map((row) => (
                    <div
                      key={row.cashierId ?? 'system'}
                      className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.cashierNameAr}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.invoicesCount} فاتورة · خصم {formatIQD(row.discountsIqd)}
                        </div>
                      </div>
                      <div className="text-left">
                        <div className="font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatIQD(row.netSalesIqd)}
                        </div>
                        <div className="text-[11px] text-teal-700 tabular-nums dark:text-teal-400">
                          ربح: {formatIQD(row.grossProfitIqd)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* By Category */}
            <Card className="p-4">
              <h3 className="mb-3 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                المبيعات حسب التصنيف
              </h3>
              {report.byCategory.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد تصنيفات مباعة.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.byCategory.map((row) => (
                    <div
                      key={row.categoryId ?? 'uncat'}
                      className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.categoryNameAr}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.itemsSoldCount} بند مبيع
                        </div>
                      </div>
                      <div className="text-left">
                        <div className="font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatIQD(row.netRevenueIqd)}
                        </div>
                        <div className="text-[11px] text-teal-700 tabular-nums dark:text-teal-400">
                          ربح: {formatIQD(row.grossProfitIqd)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* By Product Table */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                المبيعات والأرباح حسب المنتج
              </h3>
            </div>
            {report.byProduct.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                لا توجد أصناف مباعة خلال هذه الفترة.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 text-right font-semibold">المنتج</th>
                      <th className="px-4 py-2.5 text-right font-semibold">التصنيف</th>
                      <th className="px-4 py-2.5 text-center font-semibold">الكمية الصافية</th>
                      <th className="px-4 py-2.5 text-left font-semibold">الخصومات</th>
                      <th className="px-4 py-2.5 text-left font-semibold">صافي الإيراد</th>
                      <th className="px-4 py-2.5 text-left font-semibold">التكلفة</th>
                      <th className="px-4 py-2.5 text-left font-semibold">مجمل الربح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.byProduct.map((row) => (
                      <tr key={row.productId}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {row.productNameAr}
                          </div>
                          <div className="inline-block font-mono text-[11px] text-slate-400" dir="ltr">
                            {row.productSku}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                          {row.categoryNameAr}
                        </td>
                        <td className="px-4 py-2.5 text-center tabular-nums">
                          {formatQuantity(row.netBaseQty, row.unitSymbolAr)}
                        </td>
                        <td className="px-4 py-2.5 text-left tabular-nums text-amber-700 dark:text-amber-400">
                          {row.discountsIqd > 0 ? formatIQD(row.discountsIqd) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-left font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatIQD(row.netRevenueIqd)}
                        </td>
                        <td className="px-4 py-2.5 text-left tabular-nums text-slate-600 dark:text-slate-400">
                          {formatIQD(row.cogsIqd)}
                        </td>
                        <td className="px-4 py-2.5 text-left font-bold tabular-nums text-teal-700 dark:text-teal-400">
                          {formatIQD(row.grossProfitIqd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
