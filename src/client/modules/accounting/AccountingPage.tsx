import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Printer,
  RefreshCw,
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
import type { OperationalAccountingReport } from '../../../shared/types/finance';
import { formatIQD } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';

export function AccountingPage() {
  const { store } = useAuth();
  const sym = store?.currencySymbolAr || 'د.ع';

  const [report, setReport] = useState<OperationalAccountingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [tab, setTab] = useState<'pnl' | 'cashflow' | 'expenses' | 'balances'>('pnl');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);
      const data = await apiRequest<OperationalAccountingReport>(
        `/api/accounting/report?${qs.toString()}`
      );
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل التقرير المحاسبي التشغيلي.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const pnl = report?.profitAndLoss;
  const invSep = report?.inventoryPurchasesSeparation;
  const cf = report?.cashFlowSummary;
  const bal = report?.balancesSummary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            المحاسبة التشغيلية والأرباح والتدفقات النقدية
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            فصل واضح بين مجمل الربح والربح التشغيلي ومشتريات المخزون والتدفقات النقدية والذمم
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          <Input label="من تاريخ" type="date" value={fromDate || report?.fromDate || ''} onChange={(e) => setFromDate(e.target.value)} />
          <Input label="إلى تاريخ" type="date" value={toDate || report?.toDate || ''} onChange={(e) => setToDate(e.target.value)} />
          <Button
            variant="secondary"
            onClick={() => void loadReport()}
            loading={loading}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
          <Button
            variant="primary"
            onClick={() => window.print()}
            icon={<Printer className="h-4 w-4" aria-hidden="true" />}
          >
            طباعة الملخص
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error" title="تنبيه">{error}</Alert> : null}

      {/* Top 5-KPI Distinction Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        {loading && !report ? (
          Array.from({ length: 5 }).map((_, i) => (
            <Card key={i} className="p-4"><Skeleton className="h-20 w-full" /></Card>
          ))
        ) : (
          <>
            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">صافي المبيعات</p>
              <p className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatIQD(pnl?.netSalesIqd ?? 0, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {pnl?.completedInvoicesCount ?? 0} فاتورة · {pnl?.returnsCount ?? 0} مرتجع
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">مجمل الربح</p>
              <p className="mt-2 font-display text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                {formatIQD(pnl?.grossProfitIqd ?? 0, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                هامش مجمل: {pnl?.grossMarginPercent ?? 0}%
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">الربح التشغيلي الصافي</p>
              <p
                className={`mt-2 font-display text-xl font-bold tabular-nums ${
                  (pnl?.operatingProfitIqd ?? 0) >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {formatIQD(pnl?.operatingProfitIqd ?? 0, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                هامش تشغيلي: {pnl?.operatingMarginPercent ?? 0}%
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">صافي التدفق النقدي الفعلي</p>
              <p className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatIQD(cf?.netPhysicalCashFlowIqd ?? 0, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                البنكي/الإلكتروني: {formatIQD(cf?.netBankAndElectronicFlowIqd ?? 0, { symbol: sym })}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">مشتريات المخزون (أصول)</p>
              <p className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatIQD(invSep?.netInventoryPurchasesIqd ?? 0, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-500">منفصلة عن المصروفات التشغيلية</p>
            </Card>
          </>
        )}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 print:hidden">
        {(
          [
            ['pnl', 'الأرباح التشغيلية وقائمة الدخل'],
            ['cashflow', 'طرق الدفع والتدفقات النقدية'],
            ['expenses', 'المصروفات حسب التصنيف'],
            ['balances', 'الذمم والأرصدة والصندوق'],
          ] as const
        ).map(([id, label]) => (
          <Button key={id} variant={tab === id ? 'primary' : 'secondary'} size="sm" onClick={() => setTab(id)}>
            {label}
          </Button>
        ))}
      </div>

      {report && tab === 'pnl' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader
              title="قائمة الأرباح التشغيلية (التكلفة التاريخية المثبتة)"
              subtitle={`الفترة من ${report.fromDate} إلى ${report.toDate}`}
            />
            <CardBody>
              <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-600 dark:text-slate-400">إجمالي المبيعات قبل الخصم</dt>
                  <dd className="font-medium tabular-nums">{formatIQD(pnl!.grossSalesBeforeDiscountsIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-rose-700 dark:text-rose-400">(-) خصومات المبيعات</dt>
                  <dd className="tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pnl!.salesDiscountsIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-rose-700 dark:text-rose-400">(-) مرتجعات المبيعات</dt>
                  <dd className="tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pnl!.salesReturnsIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between bg-slate-50 px-2 py-2.5 font-semibold dark:bg-slate-800/40">
                  <dt>= صافي المبيعات</dt>
                  <dd className="tabular-nums">{formatIQD(pnl!.netSalesIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-rose-700 dark:text-rose-400">(-) صافي تكلفة البضاعة المباعة (التكلفة التاريخية)</dt>
                  <dd className="tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pnl!.netCostOfGoodsSoldIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between bg-emerald-50/60 px-2 py-2.5 font-bold text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <dt>= مجمل الربح ({pnl!.grossMarginPercent}%)</dt>
                  <dd className="tabular-nums">{formatIQD(pnl!.grossProfitIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-rose-700 dark:text-rose-400">(-) المصروفات التشغيلية المعتمدة</dt>
                  <dd className="tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pnl!.operatingExpensesIqd, { symbol: sym })}</dd>
                </div>
                <div className="flex justify-between bg-teal-50/70 px-2 py-3 text-base font-bold text-slate-900 dark:bg-teal-950/40 dark:text-slate-100">
                  <dt>= الربح التشغيلي ({pnl!.operatingMarginPercent}%)</dt>
                  <dd className="tabular-nums">{formatIQD(pnl!.operatingProfitIqd, { symbol: sym })}</dd>
                </div>
              </dl>
            </CardBody>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title="فصل مشتريات المخزون عن المصروفات"
              subtitle="مشتريات البضائع تُقيّد كأصل مخزوني وتُحتسب كتكلفة عند البيع فقط"
            />
            <CardBody className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">فواتير المشتريات المعتمدة</span>
                <span className="font-semibold tabular-nums">{formatIQD(invSep!.postedPurchasesTotalIqd, { symbol: sym })}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">مرتجعات المشتريات</span>
                <span className="tabular-nums">{formatIQD(invSep!.purchaseReturnsTotalIqd, { symbol: sym })}</span>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2.5 font-semibold dark:border-slate-800">
                <span>صافي مشتريات المخزون</span>
                <span className="tabular-nums">{formatIQD(invSep!.netInventoryPurchasesIqd, { symbol: sym })}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">الدفعات المسددة للموردين</span>
                <span className="tabular-nums">{formatIQD(invSep!.supplierPaymentsTotalIqd, { symbol: sym })}</span>
              </div>
              <div className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 font-bold dark:border-slate-800 dark:bg-slate-800/40">
                <span>قيمة المخزون الحالية بالتكلفة</span>
                <span className="tabular-nums text-[#0D9488]">
                  {formatIQD(invSep!.currentInventoryValuationIqd, { symbol: sym })}
                </span>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {report && tab === 'cashflow' ? (
        <Card>
          <CardHeader
            title="ملخص طرق الدفع والتدفقات (نقدي فعلي مقابل بنكي وإلكتروني)"
            subtitle={`الفترة من ${report.fromDate} إلى ${report.toDate}`}
          />
          <CardBody className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2.5">طريقة الدفع</th>
                  <th className="py-2.5">مبيعات واردة</th>
                  <th className="py-2.5">مقبوضات عملاء</th>
                  <th className="py-2.5">مرتجعات</th>
                  <th className="py-2.5">مصروفات</th>
                  <th className="py-2.5">دفعات موردين</th>
                  <th className="py-2.5">صافي التدفق</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.paymentMethodSummary.map((pm) => (
                  <tr key={pm.method}>
                    <td className="py-2.5 font-medium">{pm.labelAr}</td>
                    <td className="py-2.5 tabular-nums">{formatIQD(pm.salesInflowIqd, { symbol: sym })}</td>
                    <td className="py-2.5 tabular-nums">{formatIQD(pm.customerReceiptsInflowIqd, { symbol: sym })}</td>
                    <td className="py-2.5 tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pm.refundsOutflowIqd, { symbol: sym })}</td>
                    <td className="py-2.5 tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pm.expensesOutflowIqd, { symbol: sym })}</td>
                    <td className="py-2.5 tabular-nums text-rose-700 dark:text-rose-400">{formatIQD(pm.supplierPaymentsOutflowIqd, { symbol: sym })}</td>
                    <td className="py-2.5 font-bold tabular-nums">{formatIQD(pm.netFlowIqd, { symbol: sym })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
      ) : null}

      {report && tab === 'expenses' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-6">
            <CardHeader title="المصروفات حسب التصنيف" subtitle="جدول تفصيلي بالتصنيفات المعتمدة" />
            <CardBody>
              {report.expensesByCategory.length === 0 ? (
                <EmptyState
                  icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
                  title="لا توجد مصروفات في الفترة المحددة"
                  description="لم يتم تسجيل أي مصروفات تشغيلية خلال هذه الفترة."
                />
              ) : (
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2">التصنيف</th>
                      <th className="py-2">العدد</th>
                      <th className="py-2">الإجمالي</th>
                      <th className="py-2">النسبة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.expensesByCategory.map((row) => (
                      <tr key={row.categoryNameAr}>
                        <td className="py-2 font-medium">{row.categoryNameAr}</td>
                        <td className="py-2 tabular-nums">{row.count}</td>
                        <td className="py-2 font-semibold tabular-nums">{formatIQD(row.totalAmountIqd, { symbol: sym })}</td>
                        <td className="py-2 tabular-nums">{row.sharePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>
          <Card className="lg:col-span-6">
            <CardHeader title="توزيع المصروفات بيانياً" subtitle="مقارنة المصروفات التشغيلية حسب التصنيف" />
            <CardBody>
              {report.expensesByCategory.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
                  title="لا توجد بيانات رسم بياني"
                  description="ستظهر الأعمدة البيانية عند تسجيل المصروفات."
                />
              ) : (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.expensesByCategory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="categoryNameAr" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip formatter={(v) => formatIQD(Number(v ?? 0), { symbol: sym })} />
                      <Legend />
                      <Bar dataKey="totalAmountIqd" name="المبلغ" fill="#D97706" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}

      {report && tab === 'balances' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="أرصدة العملاء المستحقة"
              subtitle={`الإجمالي: ${formatIQD(bal!.totalCustomerReceivablesIqd, { symbol: sym })}`}
            />
            <CardBody>
              {report.customerBalances.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">لا توجد ذمم قائمة على العملاء.</p>
              ) : (
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2">العميل</th>
                      <th className="py-2">فواتير مستحقة</th>
                      <th className="py-2">الرصيد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.customerBalances.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 font-medium">{c.nameAr}</td>
                        <td className="py-2 tabular-nums">{c.outstandingInvoicesCount}</td>
                        <td className="py-2 font-bold tabular-nums text-rose-700 dark:text-rose-400">
                          {formatIQD(c.currentBalanceIqd, { symbol: sym })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="أرصدة الموردين المستحقة"
              subtitle={`الإجمالي: ${formatIQD(bal!.totalSupplierPayablesIqd, { symbol: sym })}`}
            />
            <CardBody>
              {report.supplierBalances.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">لا توجد أرصدة مستحقة للموردين.</p>
              ) : (
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2">المورد</th>
                      <th className="py-2">المشتريات</th>
                      <th className="py-2">المستحق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.supplierBalances.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 font-medium">{s.nameAr}</td>
                        <td className="py-2 tabular-nums">{formatIQD(s.totalPurchasesIqd, { symbol: sym })}</td>
                        <td className="py-2 font-bold tabular-nums text-rose-700 dark:text-rose-400">
                          {formatIQD(s.currentBalanceIqd, { symbol: sym })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
