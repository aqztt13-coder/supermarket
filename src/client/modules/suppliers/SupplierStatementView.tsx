import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import type { SupplierStatementResponse } from '../../../shared/types/purchasing';
import { formatIQD } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { useAuth } from '../../context/AuthContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';

interface SupplierStatementViewProps {
  supplierId: number;
  onBack: () => void;
}

export function SupplierStatementView({ supplierId, onBack }: SupplierStatementViewProps) {
  const { store } = useAuth();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statement, setStatement] = useState<SupplierStatementResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatement = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest<SupplierStatementResponse>(
        `/api/suppliers/${supplierId}/statement${qs}`
      );
      setStatement(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل كشف حساب المورد.');
    } finally {
      setLoading(false);
    }
  }, [supplierId, fromDate, toDate]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  return (
    <div className="space-y-5">
      {/* Toolbar (hidden on print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onBack}
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            العودة إلى ملف المورد
          </Button>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              كشف حساب المورد
            </h1>
            {statement ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {statement.supplier.nameAr} —{' '}
                <span className="font-mono" dir="ltr">
                  {statement.supplier.code}
                </span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadStatement()}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.print()}
            icon={<Printer className="h-4 w-4" aria-hidden="true" />}
          >
            طباعة كشف الحساب
          </Button>
        </div>
      </div>

      {/* Date Filter Bar */}
      <Card className="no-print">
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-end">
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
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
            >
              عرض كامل الفترة
            </Button>
          </div>
        </CardBody>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {loading ? (
        <Card>
          <CardBody className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
          </CardBody>
        </Card>
      ) : statement ? (
        <Card className="print-surface">
          {/* Print & Screen Document Header */}
          <CardHeader
            title={`كشف حساب المورد: ${statement.supplier.nameAr}`}
            subtitle={`${store?.storeName || 'ماركت برو'} — الفترة: ${
              statement.fromDate || 'بداية التعامل'
            } إلى ${statement.toDate || 'حتى اليوم'}`}
          />
          <CardBody className="space-y-5">
            {/* Summary Metrics Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">رصيد بداية الفترة</p>
                <p className="mt-1 font-display text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(statement.openingBalancePeriodIqd)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  إجمالي الدائن (مشتريات / استحقاق)
                </p>
                <p className="mt-1 font-display text-base font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatIQD(statement.totalCreditIqd)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  إجمالي المدين (مدفوعات / مرتجعات)
                </p>
                <p className="mt-1 font-display text-base font-bold tabular-nums text-teal-700 dark:text-teal-400">
                  {formatIQD(statement.totalDebitIqd)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">الرصيد الختامي</p>
                <p
                  className={`mt-1 font-display text-base font-bold tabular-nums ${
                    statement.closingBalanceIqd > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : statement.closingBalanceIqd < 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatIQD(Math.abs(statement.closingBalanceIqd))}{' '}
                  <span className="text-xs font-medium">
                    {statement.closingBalanceIqd > 0
                      ? '(مستحق للمورد)'
                      : statement.closingBalanceIqd < 0
                        ? '(دائن للمتجر)'
                        : '(مسوّى)'}
                  </span>
                </p>
              </div>
            </div>

            {statement.entries.length === 0 ? (
              <EmptyState
                icon={<FileSpreadsheet className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد حركات مالية ضمن الفترة المحددة"
                description="جرّب توسيع نطاق التواريخ أو عرض كامل الفترة."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="whitespace-nowrap px-3.5 py-2.5 text-right">التاريخ</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5 text-right">المرجع</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5 text-right">نوع الحركة</th>
                      <th className="px-3.5 py-2.5 text-right">البيان</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5 text-left">دائن (له)</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5 text-left">مدين (مسدد)</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5 text-left">الرصيد بعد الحركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {statement.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-xs">
                          <span className="inline-block tabular-nums" dir="ltr">
                            {entry.entryDate}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-xs">
                          {entry.referenceNumber ? (
                            <span className="font-mono font-medium" dir="ltr">
                              {entry.referenceNumber}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {entry.entryTypeLabelAr}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                          {entry.descriptionAr}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-left tabular-nums text-xs font-medium text-amber-700 dark:text-amber-400">
                          {entry.creditIqd > 0 ? formatIQD(entry.creditIqd) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-left tabular-nums text-xs font-medium text-teal-700 dark:text-teal-400">
                          {entry.debitIqd > 0 ? formatIQD(entry.debitIqd) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-left tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {formatIQD(entry.balanceAfterIqd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
