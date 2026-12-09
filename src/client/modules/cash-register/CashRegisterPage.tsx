import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  CheckCircle2,
  Clock,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  Unlock,
  Vault,
} from 'lucide-react';
import type {
  CashMovementRecord,
  CashRegisterOverviewResponse,
  CashSessionDetail,
  CashSessionSummary,
} from '../../../shared/types/finance';
import { calculateCashReconciliation } from '../../../shared/utils/financeMath';
import { formatArabicDateTime, formatIQD } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';

interface CashRegisterPageProps {
  onDataChanged: () => void;
}

export function CashRegisterPage({ onDataChanged }: CashRegisterPageProps) {
  const { store } = useAuth();
  const tz = store?.timezone || 'Asia/Baghdad';
  const sym = store?.currencySymbolAr || 'د.ع';

  const [overview, setOverview] = useState<CashRegisterOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Open shift modal state
  const [openModal, setOpenModal] = useState(false);
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingNotes, setOpeningNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Deposit / Withdrawal modal
  const [movementModal, setMovementModal] = useState<'in' | 'out' | null>(null);
  const [movAmount, setMovAmount] = useState('');
  const [movRef, setMovRef] = useState('');
  const [movNotes, setMovNotes] = useState('');

  // Close shift modal
  const [closeModal, setCloseModal] = useState(false);
  const [actualClosing, setActualClosing] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  // Session report / detail modal
  const [reportSession, setReportSession] = useState<CashSessionDetail | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Reopen shift modal
  const [reopenTarget, setReopenTarget] = useState<CashSessionSummary | null>(null);
  const [reopenReason, setReopenReason] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<CashRegisterOverviewResponse>('/api/cash-register/overview');
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الصندوق.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const active = overview?.activeSession ?? null;

  const handleOpenShift = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const val = Number.parseInt(openingBalance || '0', 10);
    if (!Number.isFinite(val) || val < 0) {
      setFormError('يرجى إدخال رصيد افتتاحي صحيح (صفر أو أكثر).');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/cash-register/sessions/open', {
        method: 'POST',
        body: { openingBalanceIqd: val, notes: openingNotes.trim() || null },
      });
      setOpenModal(false);
      setOpeningBalance('0');
      setOpeningNotes('');
      setSuccessMsg('تم فتح وردية الصندوق بنجاح.');
      await loadOverview();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر فتح الوردية.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMovement = async (e: FormEvent) => {
    e.preventDefault();
    if (!active || !movementModal) return;
    setFormError(null);
    const amount = Number.parseInt(movAmount || '0', 10);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    if (movNotes.trim().length < 3) {
      setFormError('يرجى كتابة سبب أو بيان واضح للحركة النقدية (3 أحرف على الأقل).');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/api/cash-register/sessions/${active.id}/movements`, {
        method: 'POST',
        body: {
          movementType: movementModal,
          amountIqd: amount,
          referenceNumber: movRef.trim() || null,
          notes: movNotes.trim(),
        },
      });
      setMovementModal(null);
      setMovAmount('');
      setMovRef('');
      setMovNotes('');
      setSuccessMsg(
        movementModal === 'in'
          ? 'تم تسجيل الإيداع النقدي في الصندوق بنجاح.'
          : 'تم تسجيل السحب النقدي من الصندوق بنجاح.'
      );
      await loadOverview();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر تسجيل الحركة النقدية.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!active) return;
    setFormError(null);
    const counted = Number.parseInt(actualClosing, 10);
    if (!Number.isFinite(counted) || counted < 0) {
      setFormError('يرجى إدخال المبلغ النقدي المعدود فعلياً.');
      return;
    }
    setSubmitting(true);
    try {
      const closed = await apiRequest<CashSessionDetail>(
        `/api/cash-register/sessions/${active.id}/close`,
        {
          method: 'POST',
          body: { actualClosingIqd: counted, closingNotes: closingNotes.trim() || null },
        }
      );
      setCloseModal(false);
      setActualClosing('');
      setClosingNotes('');
      setReportSession(closed);
      setSuccessMsg(`تم إغلاق ومطابقة الوردية ${closed.sessionNumber} بنجاح.`);
      await loadOverview();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر إغلاق الوردية.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewReport = async (sessionId: number) => {
    setReportLoading(true);
    try {
      const detail = await apiRequest<CashSessionDetail>(
        `/api/cash-register/sessions/${sessionId}`
      );
      setReportSession(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تقرير الوردية.');
    } finally {
      setReportLoading(false);
    }
  };

  const handleReopenShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!reopenTarget) return;
    setFormError(null);
    if (reopenReason.trim().length < 4) {
      setFormError('يرجى كتابة سبب واضح لإعادة فتح الوردية (4 أحرف على الأقل).');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/api/cash-register/sessions/${reopenTarget.id}/reopen`, {
        method: 'POST',
        body: { reasonAr: reopenReason.trim() },
      });
      setReopenTarget(null);
      setReopenReason('');
      setSuccessMsg('تمت إعادة فتح الوردية بنجاح وتسجيلها في سجل التدقيق.');
      await loadOverview();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر إعادة فتح الوردية.');
    } finally {
      setSubmitting(false);
    }
  };

  const liveClosePreview =
    active && actualClosing.trim() !== '' && Number.isFinite(Number.parseInt(actualClosing, 10))
      ? calculateCashReconciliation({
          openingBalanceIqd: active.breakdown.openingBalanceIqd,
          cashSalesIqd: active.breakdown.cashSalesIqd,
          cashReceiptsIqd: active.breakdown.cashReceiptsIqd,
          cashDepositsIqd: active.breakdown.cashDepositsIqd,
          cashRefundsIqd: active.breakdown.cashRefundsIqd,
          cashExpensesIqd: active.breakdown.cashExpensesIqd,
          cashWithdrawalsIqd: active.breakdown.cashWithdrawalsIqd,
          cashSupplierPaymentsIqd: active.breakdown.cashSupplierPaymentsIqd,
          actualClosingIqd: Number.parseInt(actualClosing, 10),
          status: 'closed',
        })
      : null;

  const movementColumns: TableColumn<CashMovementRecord>[] = [
    {
      key: 'type',
      header: 'نوع الحركة',
      render: (m) => (
        <span
          className={`font-medium ${
            m.direction === 'in'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {m.movementTypeLabelAr}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'المبلغ',
      render: (m) => (
        <span
          className={`font-semibold tabular-nums ${
            m.direction === 'in'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {m.direction === 'in' ? '+' : '-'} {formatIQD(m.amountIqd, { symbol: sym })}
        </span>
      ),
    },
    {
      key: 'ref',
      header: 'المرجع',
      render: (m) =>
        m.referenceNumber ? (
          <span dir="ltr" className="font-mono text-xs text-slate-600 dark:text-slate-300">
            {m.referenceNumber}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    {
      key: 'notes',
      header: 'البيان',
      render: (m) => <span className="text-slate-700 dark:text-slate-300">{m.notes || '—'}</span>,
    },
    {
      key: 'actor',
      header: 'المستخدم',
      render: (m) => <span className="text-xs text-slate-600 dark:text-slate-400">{m.actorNameAr}</span>,
    },
    {
      key: 'time',
      header: 'التوقيت',
      align: 'end',
      render: (m) => (
        <span className="whitespace-nowrap text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {formatArabicDateTime(m.createdAt, tz)}
        </span>
      ),
    },
  ];

  const sessionColumns: TableColumn<CashSessionSummary>[] = [
    {
      key: 'number',
      header: 'رقم الوردية',
      render: (s) => (
        <span dir="ltr" className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {s.sessionNumber}
        </span>
      ),
    },
    {
      key: 'cashier',
      header: 'الكاشير',
      render: (s) => <span className="font-medium text-slate-800 dark:text-slate-200">{s.openedByNameAr}</span>,
    },
    {
      key: 'openedAt',
      header: 'وقت الفتح',
      render: (s) => (
        <span className="whitespace-nowrap text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {formatArabicDateTime(s.openedAt, tz)}
        </span>
      ),
    },
    {
      key: 'expected',
      header: 'المتوقع',
      render: (s) => (
        <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
          {formatIQD(s.breakdown.expectedClosingIqd, { symbol: sym })}
        </span>
      ),
    },
    {
      key: 'actual',
      header: 'الفعلي',
      render: (s) =>
        s.breakdown.actualClosingIqd !== null ? (
          <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
            {formatIQD(s.breakdown.actualClosingIqd, { symbol: sym })}
          </span>
        ) : (
          <span className="text-xs text-slate-400">مفتوحة</span>
        ),
    },
    {
      key: 'variance',
      header: 'المطابقة',
      render: (s) => {
        const st = s.breakdown.reconciliationStatus;
        const cls =
          st === 'balanced'
            ? 'text-emerald-700 dark:text-emerald-400'
            : st === 'surplus'
              ? 'text-sky-700 dark:text-sky-400'
              : st === 'shortage'
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-amber-700 dark:text-amber-400';
        return (
          <div className="text-xs">
            <span className={`font-semibold ${cls}`}>{s.breakdown.reconciliationLabelAr}</span>
            {s.breakdown.varianceIqd !== null && s.breakdown.varianceIqd !== 0 ? (
              <span className={`mr-1.5 tabular-nums ${cls}`}>
                ({s.breakdown.varianceIqd > 0 ? '+' : ''}
                {formatIQD(s.breakdown.varianceIqd, { symbol: sym })})
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'end',
      render: (s) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleViewReport(s.id)}
            loading={reportLoading}
          >
            تقرير الإغلاق
          </Button>
          {s.status === 'closed' && overview?.canReopen && !active ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setFormError(null);
                setReopenReason('');
                setReopenTarget(s);
              }}
              icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              إعادة فتح
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة الصندوق والورديات النقدية
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            مطابقة العهدة النقدية الفعلية بالدرج بشكل مستقل عن مدفوعات البطاقات والتحويلات
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="md"
            onClick={() => void loadOverview()}
            loading={loading}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
          {!active ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setFormError(null);
                setOpenModal(true);
              }}
              icon={<Unlock className="h-4 w-4" aria-hidden="true" />}
            >
              فتح وردية صندوق
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setFormError(null);
                  setMovementModal('in');
                }}
                icon={<ArrowDownCircle className="h-4 w-4 text-emerald-600" aria-hidden="true" />}
              >
                إيداع نقدي
              </Button>
              {overview?.canWithdraw ? (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setFormError(null);
                    setMovementModal('out');
                  }}
                  icon={<ArrowUpCircle className="h-4 w-4 text-rose-600" aria-hidden="true" />}
                >
                  سحب نقدي
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setFormError(null);
                  setActualClosing(String(active.breakdown.expectedClosingIqd));
                  setClosingNotes('');
                  setCloseModal(true);
                }}
                icon={<Lock className="h-4 w-4" aria-hidden="true" />}
              >
                إغلاق ومطابقة الوردية
              </Button>
            </>
          )}
        </div>
      </div>

      {error ? <Alert variant="error" title="تنبيه">{error}</Alert> : null}
      {successMsg ? <Alert variant="success" title="تم التنفيذ">{successMsg}</Alert> : null}

      {loading && !overview ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="p-5"><Skeleton className="h-20 w-full" /></Card>
          ))}
        </div>
      ) : !active ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={<Vault className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد وردية صندوق مفتوحة حالياً"
              description="ابدأ يوم العمل بفتح وردية صندوق جديدة وتحديد الرصيد النقدي الافتتاحي بالدرج لتوثيق المبيعات النقدية والمقبوضات والمصروفات."
              action={
                <Button
                  variant="primary"
                  onClick={() => {
                    setFormError(null);
                    setOpenModal(true);
                  }}
                  icon={<Unlock className="h-4 w-4" aria-hidden="true" />}
                >
                  فتح وردية جديدة
                </Button>
              }
            />
          </CardBody>
        </Card>
      ) : (
        <>
          {/* Active Shift KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>الوردية المفتوحة</span>
                <Clock className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
              </div>
              <p dir="ltr" className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                {active.sessionNumber}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                الكاشير: {active.openedByNameAr}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">الرصيد الافتتاحي</p>
              <p className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatIQD(active.breakdown.openingBalanceIqd, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                بدء الوردية: {formatArabicDateTime(active.openedAt, tz)}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المقبوض / المصروف النقدي</p>
              <p className="mt-2 font-display text-lg font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                + {formatIQD(active.breakdown.totalInflowsIqd, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs font-medium text-rose-700 tabular-nums dark:text-rose-400">
                - {formatIQD(active.breakdown.totalOutflowsIqd, { symbol: sym })}
              </p>
            </Card>

            <Card className="p-4 border-[#0D9488]/40 bg-teal-50/40 dark:bg-teal-950/20">
              <div className="flex items-center justify-between text-xs font-medium text-teal-800 dark:text-teal-300">
                <span>الرصيد النقدي المتوقع بالدرج</span>
                <Calculator className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatIQD(active.breakdown.expectedClosingIqd, { symbol: sym })}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                نقدي فعلي فقط (باستثناء البطاقات والتحويلات)
              </p>
            </Card>
          </div>

          {/* Reconciliation Formula & Non-Cash Excluded Panel */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <CardHeader
                title="معادلة مطابقة الصندوق الفعلي"
                subtitle="الرصيد المتوقع = الافتتاحي + المبيعات النقدية + مقبوضات العملاء + الإيداعات - المرتجعات النقدية - المصروفات النقدية - السحوبات"
              />
              <CardBody>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">الرصيد الافتتاحي</p>
                    <p className="mt-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatIQD(active.breakdown.openingBalanceIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">+ المبيعات النقدية</p>
                    <p className="mt-1 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIQD(active.breakdown.cashSalesIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">+ مقبوضات العملاء</p>
                    <p className="mt-1 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIQD(active.breakdown.cashReceiptsIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">+ الإيداعات النقدية</p>
                    <p className="mt-1 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIQD(active.breakdown.cashDepositsIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-rose-700 dark:text-rose-400">- المرتجعات النقدية</p>
                    <p className="mt-1 font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatIQD(active.breakdown.cashRefundsIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-rose-700 dark:text-rose-400">- المصروفات النقدية</p>
                    <p className="mt-1 font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatIQD(active.breakdown.cashExpensesIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-xs text-rose-700 dark:text-rose-400">- السحوبات النقدية</p>
                    <p className="mt-1 font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatIQD(active.breakdown.cashWithdrawalsIqd, { symbol: sym })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#0D9488] bg-teal-50/50 p-3 dark:bg-teal-950/30">
                    <p className="text-xs font-medium text-teal-800 dark:text-teal-300">= المتوقع بالدرج</p>
                    <p className="mt-1 font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatIQD(active.breakdown.expectedClosingIqd, { symbol: sym })}
                    </p>
                  </div>
                </div>
              </CardBody>
            </Card>

            <Card className="lg:col-span-4">
              <CardHeader
                title="مدفوعات غير نقدية (خارج الدرج)"
                subtitle="لا تُضاف إلى الرصيد النقدي الفعلي للصندوق"
              />
              <CardBody className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">البطاقة المصرفية</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatIQD(active.nonCashSalesSummary.cardIqd, { symbol: sym })}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">الدفع الإلكتروني / المحفظة</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatIQD(active.nonCashSalesSummary.walletIqd, { symbol: sym })}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">التحويل المصرفي</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatIQD(active.nonCashSalesSummary.transferIqd, { symbol: sym })}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">الآجل (حسابات العملاء)</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatIQD(active.nonCashSalesSummary.creditIqd, { symbol: sym })}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 font-bold dark:border-slate-800">
                  <span className="text-slate-800 dark:text-slate-200">إجمالي غير النقدي</span>
                  <span className="tabular-nums text-slate-900 dark:text-slate-100">
                    {formatIQD(active.nonCashSalesSummary.totalNonCashIqd, { symbol: sym })}
                  </span>
                </div>
              </CardBody>
            </Card>
          </div>

          {/* Active Session Movements Table */}
          <Card>
            <CardHeader
              title="حركات الصندوق للوردية الحالية"
              subtitle={`إجمالي الحركات المسجلة: ${active.movements.length}`}
            />
            <DataTable
              caption="حركات الصندوق للوردية المفتوحة"
              columns={movementColumns}
              rows={active.movements}
              rowKey={(m) => m.id}
              emptyState={
                <EmptyState
                  icon={<Vault className="h-5 w-5" aria-hidden="true" />}
                  title="لا توجد حركات نقدية بعد في هذه الوردية"
                  description="ستظهر المبيعات النقدية والمقبوضات والمصروفات والإيداعات هنا فور تسجيلها."
                />
              }
            />
          </Card>
        </>
      )}

      {/* Session History */}
      <Card>
        <CardHeader
          title="سجل ورديات الصندوق السابقة"
          subtitle="جميع الورديات المفتوحة والمغلقة مع حالة المطابقة وإمكانية طباعة تقرير الإغلاق"
        />
        <DataTable
          caption="سجل ورديات الصندوق"
          columns={sessionColumns}
          rows={overview?.recentSessions ?? []}
          rowKey={(s) => s.id}
          loading={loading && !overview}
          emptyState={
            <EmptyState
              icon={<Clock className="h-5 w-5" aria-hidden="true" />}
              title="لا يوجد سجل ورديات بعد"
              description="سيتم حفظ تاريخ جميع الورديات وتقارير إغلاقها هنا."
            />
          }
        />
      </Card>

      {/* Open Shift Modal */}
      <Dialog
        open={openModal}
        onClose={() => setOpenModal(false)}
        title="فتح وردية صندوق جديدة"
        subtitle="أدخل الرصيد النقدي الافتتاحي الموجود في الدرج عند بدء الوردية"
      >
        <form onSubmit={handleOpenShift} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <Input
            label={`الرصيد الافتتاحي (${sym})`}
            type="number"
            min={0}
            step="1"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            required
          />
          <Input
            label="ملاحظات الافتتاح (اختياري)"
            value={openingNotes}
            onChange={(e) => setOpeningNotes(e.target.value)}
            placeholder="مثال: وردية الصباح — عهدة فئات صغيرة"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpenModal(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              تأكيد فتح الوردية
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Deposit / Withdrawal Modal */}
      <Dialog
        open={Boolean(movementModal)}
        onClose={() => setMovementModal(null)}
        title={movementModal === 'in' ? 'تسجيل إيداع نقدي إضافي' : 'تسجيل سحب نقدي من الصندوق'}
        subtitle={
          movementModal === 'in'
            ? 'إضافة نقد إلى درج الصندوق المفتوح'
            : 'عملية مقيدة بالصلاحية — يتم توثيقها في سجل التدقيق'
        }
      >
        <form onSubmit={handleMovement} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <Input
            label={`المبلغ (${sym})`}
            type="number"
            min={1}
            step="1"
            value={movAmount}
            onChange={(e) => setMovAmount(e.target.value)}
            required
          />
          <Input
            label="رقم المرجع / الإيصال (اختياري)"
            value={movRef}
            onChange={(e) => setMovRef(e.target.value)}
          />
          <Input
            label="السبب / البيان"
            value={movNotes}
            onChange={(e) => setMovNotes(e.target.value)}
            placeholder={
              movementModal === 'in'
                ? 'مثال: تعزيز فكة الصندوق من الخزنة الرئيسية'
                : 'مثال: توريد نقد فائض إلى الخزنة الرئيسية'
            }
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMovementModal(null)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant={movementModal === 'out' ? 'danger' : 'primary'}
              loading={submitting}
            >
              {movementModal === 'in' ? 'تأكيد الإيداع' : 'تأكيد السحب'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Close & Reconcile Shift Modal */}
      <Dialog
        open={closeModal && Boolean(active)}
        onClose={() => setCloseModal(false)}
        title="إغلاق ومطابقة وردية الصندوق"
        subtitle={active ? `الوردية ${active.sessionNumber}` : undefined}
        size="lg"
      >
        {active ? (
          <form onSubmit={handleCloseShift} noValidate className="space-y-4">
            {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-400">الرصيد المتوقع بالدرج</span>
                <span className="font-display text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(active.breakdown.expectedClosingIqd, { symbol: sym })}
                </span>
              </div>
            </div>

            <Input
              label={`المبلغ النقدي الفعلي المعدود (${sym})`}
              type="number"
              min={0}
              step="1"
              value={actualClosing}
              onChange={(e) => setActualClosing(e.target.value)}
              required
            />

            {liveClosePreview ? (
              <div
                className={`rounded-lg border p-3.5 text-sm ${
                  liveClosePreview.reconciliationStatus === 'balanced'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : liveClosePreview.reconciliationStatus === 'surplus'
                      ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300'
                      : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    نتيجة المطابقة: {liveClosePreview.reconciliationLabelAr}
                  </span>
                  <span className="tabular-nums">
                    الفارق: {(liveClosePreview.varianceIqd ?? 0) > 0 ? '+' : ''}
                    {formatIQD(liveClosePreview.varianceIqd ?? 0, { symbol: sym })}
                  </span>
                </div>
              </div>
            ) : null}

            <Input
              label="ملاحظات الإغلاق (اختياري)"
              value={closingNotes}
              onChange={(e) => setClosingNotes(e.target.value)}
              placeholder="ملاحظات جرد النقد أو تسليم الوردية"
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setCloseModal(false)}>
                إلغاء
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                اعتماد وإغلاق الوردية
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>

      {/* Reopen Closed Session Modal */}
      <Dialog
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        title="إعادة فتح وردية صندوق مغلقة"
        subtitle={
          reopenTarget
            ? `الوردية ${reopenTarget.sessionNumber} — إجراء مخوّل مسجل في التدقيق`
            : undefined
        }
      >
        <form onSubmit={handleReopenShift} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <Input
            label="سبب إعادة الفتح (إلزامي)"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="مثال: تصحيح عدّ النقد بعد مراجعة الفواتير"
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setReopenTarget(null)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              تأكيد إعادة الفتح
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Printable Closing Report Modal */}
      <Dialog
        open={Boolean(reportSession)}
        onClose={() => setReportSession(null)}
        title={`تقرير إغلاق وردية الصندوق ${reportSession?.sessionNumber ?? ''}`}
        subtitle={store?.storeName}
        size="xl"
        footer={
          <div className="flex items-center gap-2 print:hidden">
            <Button variant="secondary" onClick={() => setReportSession(null)}>
              إغلاق
            </Button>
            <Button
              variant="primary"
              onClick={() => window.print()}
              icon={<Printer className="h-4 w-4" aria-hidden="true" />}
            >
              طباعة التقرير
            </Button>
          </div>
        }
      >
        {reportSession ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div>
                <span className="text-xs text-slate-500">رقم الوردية:</span>{' '}
                <strong dir="ltr" className="font-mono">{reportSession.sessionNumber}</strong>
              </div>
              <div>
                <span className="text-xs text-slate-500">الكاشير:</span>{' '}
                <strong>{reportSession.openedByNameAr}</strong>
              </div>
              <div>
                <span className="text-xs text-slate-500">وقت الفتح:</span>{' '}
                <span className="tabular-nums">{formatArabicDateTime(reportSession.openedAt, tz)}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500">وقت الإغلاق:</span>{' '}
                <span className="tabular-nums">
                  {reportSession.closedAt ? formatArabicDateTime(reportSession.closedAt, tz) : 'مفتوحة'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-xs text-slate-500">الافتتاحي</p>
                <p className="font-bold tabular-nums">{formatIQD(reportSession.breakdown.openingBalanceIqd, { symbol: sym })}</p>
              </div>
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-xs text-slate-500">مبيعات نقدية</p>
                <p className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatIQD(reportSession.breakdown.cashSalesIqd, { symbol: sym })}</p>
              </div>
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-xs text-slate-500">مقبوضات وإيداعات</p>
                <p className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatIQD(reportSession.breakdown.cashReceiptsIqd + reportSession.breakdown.cashDepositsIqd, { symbol: sym })}
                </p>
              </div>
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-xs text-slate-500">مصروفات ومرتجعات وسحوبات</p>
                <p className="font-bold tabular-nums text-rose-700 dark:text-rose-400">
                  {formatIQD(reportSession.breakdown.totalOutflowsIqd, { symbol: sym })}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <p className="text-xs text-slate-500">الرصيد المتوقع</p>
                <p className="font-display text-base font-bold tabular-nums">
                  {formatIQD(reportSession.breakdown.expectedClosingIqd, { symbol: sym })}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">الرصيد الفعلي المعدود</p>
                <p className="font-display text-base font-bold tabular-nums">
                  {reportSession.breakdown.actualClosingIqd !== null
                    ? formatIQD(reportSession.breakdown.actualClosingIqd, { symbol: sym })
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">الفارق ({reportSession.breakdown.reconciliationLabelAr})</p>
                <p className="font-display text-base font-bold tabular-nums">
                  {reportSession.breakdown.varianceIqd !== null
                    ? formatIQD(reportSession.breakdown.varianceIqd, { symbol: sym })
                    : '—'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <p className="mb-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                مدفوعات غير نقدية مسجلة خلال الوردية (لا تدخل ضمن النقد الفعلي)
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                بطاقة: {formatIQD(reportSession.nonCashSalesSummary.cardIqd, { symbol: sym })} · محفظة:{' '}
                {formatIQD(reportSession.nonCashSalesSummary.walletIqd, { symbol: sym })} · تحويل:{' '}
                {formatIQD(reportSession.nonCashSalesSummary.transferIqd, { symbol: sym })} · آجل:{' '}
                {formatIQD(reportSession.nonCashSalesSummary.creditIqd, { symbol: sym })}
              </p>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
