import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Pencil,
  Printer,
  RotateCcw,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  PURCHASE_PAYMENT_METHOD_LABELS_AR,
  type PurchaseInvoiceDetailRecord,
  type PurchasePaymentMethod,
  type SupplierListItem,
  type SupplierPaymentRecord,
} from '../../../shared/types/purchasing';
import { formatIQD, formatQuantity, formatTaxRateBps, parseIQDToInteger } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { useAuth } from '../../context/AuthContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { PaymentVoucherDialog } from '../suppliers/PaymentVoucherDialog';
import { SupplierPaymentDialog } from '../suppliers/SupplierPaymentDialog';
import { PurchaseReturnDialog } from './PurchaseReturnDialog';

interface PurchaseInvoiceDetailsViewProps {
  invoiceId: number;
  suppliers: SupplierListItem[];
  onBack: () => void;
  onEditDraft: (invoice: PurchaseInvoiceDetailRecord) => void;
  onDeletedDraft: () => void;
  onDataChanged: () => void;
}

export function PurchaseInvoiceDetailsView({
  invoiceId,
  suppliers,
  onBack,
  onEditDraft,
  onDeletedDraft,
  onDataChanged,
}: PurchaseInvoiceDetailsViewProps) {
  const { store } = useAuth();
  const [invoice, setInvoice] = useState<PurchaseInvoiceDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Confirm Dialog
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmPaidRaw, setConfirmPaidRaw] = useState('0');
  const [confirmMethod, setConfirmMethod] = useState<PurchasePaymentMethod>('credit');
  const [confirmRef, setConfirmRef] = useState('');
  const [confirming, setConfirming] = useState(false);

  // Cancel / Reverse Dialog
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Delete Draft Dialog
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Payment, Voucher & Return Dialogs
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [voucherPayment, setVoucherPayment] = useState<SupplierPaymentRecord | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<PurchaseInvoiceDetailRecord>(
        `/api/purchases/invoices/${invoiceId}`
      );
      setInvoice(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل فاتورة المشتريات.');
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleConfirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setError(null);

    const paid = parseIQDToInteger(confirmPaidRaw || '0');
    if (paid === null || paid < 0 || paid > invoice.totalIqd) {
      setError('المبلغ المدفوع يجب أن يكون بين 0 وإجمالي الفاتورة.');
      return;
    }

    setConfirming(true);
    try {
      const updated = await apiRequest<PurchaseInvoiceDetailRecord>(
        `/api/purchases/invoices/${invoice.id}/confirm`,
        {
          method: 'POST',
          body: JSON.stringify({
            initialPaidIqd: paid,
            paymentMethod: confirmMethod,
            paymentReferenceNumber: confirmRef.trim() || null,
          }),
        }
      );
      setInvoice(updated);
      setConfirmOpen(false);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تأكيد الفاتورة.');
    } finally {
      setConfirming(false);
    }
  };

  const handleCancelInvoice = async (e: FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    if (cancelReason.trim().length < 3) {
      setError('يرجى كتابة سبب إلغاء وعكس الفاتورة (3 أحرف على الأقل).');
      return;
    }

    setCancelling(true);
    setError(null);
    try {
      const updated = await apiRequest<PurchaseInvoiceDetailRecord>(
        `/api/purchases/invoices/${invoice.id}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ reasonAr: cancelReason.trim() }),
        }
      );
      setInvoice(updated);
      setCancelOpen(false);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إلغاء وعكس الفاتورة.');
    } finally {
      setCancelling(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!invoice) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/purchases/invoices/${invoice.id}`, { method: 'DELETE' });
      setDeleteOpen(false);
      onDataChanged();
      onDeletedDraft();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف المسودة.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="space-y-4">
        <Button
          variant="secondary"
          size="sm"
          onClick={onBack}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          العودة إلى فواتير المشتريات
        </Button>
        <Alert variant="error">{error || 'فاتورة المشتريات غير موجودة.'}</Alert>
      </div>
    );
  }

  const hasReturnableQty = invoice.items.some((i) => i.returnableBaseQty > 0);

  return (
    <div className="space-y-5">
      {/* Action Toolbar (Hidden when printing) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onBack}
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            فواتير المشتريات
          </Button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                فاتورة مشتريات{' '}
                <span className="font-mono" dir="ltr">
                  {invoice.invoiceNumber}
                </span>
              </h1>
              <span
                className={`text-xs font-semibold ${
                  invoice.displayStatus === 'paid'
                    ? 'text-teal-700 dark:text-teal-400'
                    : invoice.displayStatus === 'cancelled'
                      ? 'text-rose-700 dark:text-rose-400'
                      : invoice.displayStatus === 'draft'
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                • {invoice.displayStatusLabelAr}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.print()}
            icon={<Printer className="h-4 w-4" aria-hidden="true" />}
          >
            طباعة الفاتورة
          </Button>

          {invoice.lifecycleStatus === 'draft' ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onEditDraft(invoice)}
                icon={<Pencil className="h-4 w-4" aria-hidden="true" />}
              >
                تعديل المسودة
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setConfirmPaidRaw('0');
                  setConfirmMethod(invoice.paymentMethod);
                  setConfirmRef('');
                  setConfirmOpen(true);
                }}
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              >
                تأكيد وترحيل الفاتورة
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setDeleteOpen(true)}
                icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              >
                حذف المسودة
              </Button>
            </>
          ) : null}

          {invoice.lifecycleStatus === 'posted' ? (
            <>
              {invoice.balanceDueIqd > 0 ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setPaymentOpen(true)}
                  icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
                >
                  تسجيل دفعة
                </Button>
              ) : null}
              {hasReturnableQty ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReturnOpen(true)}
                  icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                >
                  إنشاء مرتجع مشتريات
                </Button>
              ) : null}
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setCancelReason('');
                  setCancelOpen(true);
                }}
                icon={<Ban className="h-4 w-4" aria-hidden="true" />}
              >
                إلغاء وعكس الفاتورة
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {invoice.lifecycleStatus === 'void' ? (
        <Alert variant="warning" title="فاتورة ملغاة ومعكوسة محاسبياً">
          {invoice.cancellationReasonAr || 'تم عكس أثر هذه الفاتورة على المخزون وحساب المورد.'}
        </Alert>
      ) : null}

      {/* Printable Invoice Document */}
      <Card className="print-surface">
        <CardBody className="space-y-6 p-6">
          {/* Top Document Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
            <div>
              <p className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                {store?.storeName || 'ماركت برو'}
              </p>
              {store?.address ? (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {store.address}
                </p>
              ) : null}
              {store?.phone ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-block tabular-nums" dir="ltr">
                    {store.phone}
                  </span>
                </p>
              ) : null}
            </div>

            <div className="text-left">
              <p className="font-display text-base font-bold text-[#0D9488]">فاتورة مشتريات</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                الرقم:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100" dir="ltr">
                  {invoice.invoiceNumber}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                التاريخ:{' '}
                <span className="inline-block tabular-nums font-medium" dir="ltr">
                  {invoice.invoiceDate}
                </span>
              </p>
              {invoice.supplierInvoiceNumber ? (
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  مرجع المورد:{' '}
                  <span className="font-mono font-medium" dir="ltr">
                    {invoice.supplierInvoiceNumber}
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          {/* Supplier & Payment Info Strip */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60 sm:grid-cols-3">
            <div>
              <p className="text-slate-500 dark:text-slate-400">المورد</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {invoice.supplierNameAr}{' '}
                <span className="font-mono font-normal text-slate-500" dir="ltr">
                  ({invoice.supplierCode})
                </span>
              </p>
              {invoice.supplierPhone ? (
                <p className="mt-0.5 text-slate-500">
                  <span className="inline-block tabular-nums" dir="ltr">
                    {invoice.supplierPhone}
                  </span>
                </p>
              ) : null}
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">طريقة الدفع والحالة</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {invoice.paymentMethodLabelAr} — {invoice.displayStatusLabelAr}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">المسؤول عن الإدخال</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {invoice.actorName}
              </p>
              {invoice.notes ? (
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">{invoice.notes}</p>
              ) : null}
            </div>
          </div>

          {/* Line Items Table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <th className="px-3 py-2.5 text-right">#</th>
                  <th className="px-3 py-2.5 text-right">المنتج</th>
                  <th className="px-3 py-2.5 text-center">الكمية</th>
                  <th className="px-3 py-2.5 text-left">سعر الوحدة</th>
                  <th className="px-3 py-2.5 text-left">الخصم</th>
                  <th className="px-3 py-2.5 text-left">الكلفة الفعلية للوحدة الأساسية</th>
                  <th className="px-3 py-2.5 text-center">الدفعة والصلاحية</th>
                  <th className="px-3 py-2.5 text-left">صافي السطر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {invoice.items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2.5 tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.productNameAr}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono" dir="ltr">
                          {item.productSku}
                        </span>
                        {item.returnedBaseQty > 0 ? (
                          <span className="mr-2 font-medium text-rose-700 dark:text-rose-400">
                            (مرتجع: {formatQuantity(item.returnedBaseQty, item.baseUnitSymbolAr)})
                          </span>
                        ) : null}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums">
                      <p className="font-medium">{formatQuantity(item.quantity, item.unitSymbolAr)}</p>
                      {item.conversionFactor !== 1 ? (
                        <p className="text-[11px] text-slate-500">
                          = {formatQuantity(item.baseQuantity, item.baseUnitSymbolAr)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-left tabular-nums">
                      {formatIQD(item.unitCostIqd)}
                    </td>
                    <td className="px-3 py-2.5 text-left tabular-nums text-rose-700 dark:text-rose-400">
                      {item.discountIqd > 0 ? formatIQD(item.discountIqd) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-left tabular-nums font-medium">
                      {formatIQD(item.effectiveUnitCostIqd)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-[11px]">
                      {item.batchNumber ? (
                        <p className="font-mono" dir="ltr">
                          {item.batchNumber}
                        </p>
                      ) : (
                        <p className="text-slate-400">—</p>
                      )}
                      {item.expiryDate ? (
                        <p className="inline-block tabular-nums text-slate-500" dir="ltr">
                          {item.expiryDate}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-left tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatIQD(item.lineTotalIqd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals Box */}
          <div className="flex justify-end">
            <div className="w-full max-w-sm space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">المجموع الفرعي</span>
                <span className="tabular-nums font-medium">{formatIQD(invoice.subtotalIqd)}</span>
              </div>
              {invoice.lineDiscountTotalIqd > 0 ? (
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">خصومات السطور</span>
                  <span className="tabular-nums text-rose-700 dark:text-rose-400">
                    - {formatIQD(invoice.lineDiscountTotalIqd)}
                  </span>
                </div>
              ) : null}
              {invoice.discountIqd > 0 ? (
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">خصم الفاتورة</span>
                  <span className="tabular-nums text-rose-700 dark:text-rose-400">
                    - {formatIQD(invoice.discountIqd)}
                  </span>
                </div>
              ) : null}
              {invoice.taxIqd > 0 ? (
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">
                    الضريبة ({formatTaxRateBps(invoice.taxRateBps)})
                  </span>
                  <span className="tabular-nums">{formatIQD(invoice.taxIqd)}</span>
                </div>
              ) : null}
              {invoice.additionalCostsIqd > 0 ? (
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">التكاليف الإضافية</span>
                  <span className="tabular-nums">{formatIQD(invoice.additionalCostsIqd)}</span>
                </div>
              ) : null}

              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold dark:border-slate-700">
                <span>الإجمالي النهائي</span>
                <span className="tabular-nums">{formatIQD(invoice.totalIqd)}</span>
              </div>
              {invoice.returnedTotalIqd > 0 ? (
                <div className="flex justify-between text-rose-700 dark:text-rose-400">
                  <span>إجمالي المرتجعات على الفاتورة</span>
                  <span className="tabular-nums">- {formatIQD(invoice.returnedTotalIqd)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-teal-700 dark:text-teal-400">
                <span>المبلغ المدفوع</span>
                <span className="tabular-nums font-semibold">{formatIQD(invoice.paidIqd)}</span>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>الرصيد المتبقي</span>
                <span className="tabular-nums font-bold">{formatIQD(invoice.balanceDueIqd)}</span>
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Linked Payments & Returns (Screen-only operational tables) */}
      <div className="no-print grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={`المدفوعات المرتبطة بالفاتورة (${invoice.payments.length})`}
            action={
              invoice.lifecycleStatus === 'posted' && invoice.balanceDueIqd > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPaymentOpen(true)}
                  icon={<Wallet className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  إضافة دفعة
                </Button>
              ) : null
            }
          />
          <CardBody className="p-0">
            {invoice.payments.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                لم تُسجّل مدفوعات مباشرة على هذه الفاتورة بعد.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoice.payments.map((pay) => (
                  <div
                    key={pay.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono" dir="ltr">
                          {pay.paymentNumber}
                        </span>{' '}
                        • {pay.paymentMethodLabelAr}
                      </p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        <span className="inline-block tabular-nums" dir="ltr">
                          {pay.paymentDate}
                        </span>
                        {pay.status === 'reversed' ? ' — (معكوسة)' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums font-semibold text-teal-700 dark:text-teal-400">
                        {formatIQD(pay.amountIqd)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setVoucherPayment(pay)}
                        icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        السند
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={`المرتجعات المرتبطة بالفاتورة (${invoice.returns.length})`}
            action={
              invoice.lifecycleStatus === 'posted' && hasReturnableQty ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReturnOpen(true)}
                  icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  إنشاء مرتجع
                </Button>
              ) : null
            }
          />
          <CardBody className="p-0">
            {invoice.returns.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                لا توجد مرتجعات مشتريات مسجلة على هذه الفاتورة.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoice.returns.map((ret) => (
                  <div
                    key={ret.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono" dir="ltr">
                          {ret.returnNumber}
                        </span>{' '}
                        • {ret.settlementLabelAr}
                      </p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        <span className="inline-block tabular-nums" dir="ltr">
                          {ret.returnDate}
                        </span>{' '}
                        — {ret.reasonAr}
                      </p>
                    </div>
                    <span className="tabular-nums font-semibold text-rose-700 dark:text-rose-400">
                      {formatIQD(ret.totalIqd)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Confirm Draft Dialog */}
      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="تأكيد وترحيل فاتورة المشتريات"
        subtitle="سيؤدي التأكيد إلى إضافة الكميات للمخزون وإنشاء الدفعات وتحديث المتوسط المرجح ورصيد المورد داخل معاملة واحدة"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={confirming}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="confirm-purchase-form"
              loading={confirming}
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            >
              تأكيد نهائي
            </Button>
          </>
        }
      >
        <form id="confirm-purchase-form" onSubmit={handleConfirm} className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex justify-between">
              <span className="text-slate-500">إجمالي الفاتورة</span>
              <span className="font-semibold tabular-nums">{formatIQD(invoice.totalIqd)}</span>
            </div>
          </div>

          <Input
            label="المبلغ المدفوع عند التأكيد (د.ع)"
            type="number"
            min={0}
            max={invoice.totalIqd}
            step={1}
            dir="ltr"
            className="text-right tabular-nums"
            value={confirmPaidRaw}
            onChange={(e) => setConfirmPaidRaw(e.target.value)}
            helperText="أدخل 0 للفاتورة الآجلة، أو جزءاً للسداد الجزئي، أو الإجمالي للسداد الكامل"
          />

          <Select
            label="طريقة الدفع"
            value={confirmMethod}
            onChange={(e) => setConfirmMethod(e.target.value as PurchasePaymentMethod)}
            options={(
              Object.entries(PURCHASE_PAYMENT_METHOD_LABELS_AR) as Array<
                [PurchasePaymentMethod, string]
              >
            ).map(([value, label]) => ({ value, label }))}
          />

          <Input
            label="مرجع الدفعة (اختياري)"
            value={confirmRef}
            onChange={(e) => setConfirmRef(e.target.value)}
            placeholder="رقم الوصل أو الحوالة إن وُجد"
          />
        </form>
      </Dialog>

      {/* Cancel / Reverse Invoice Dialog */}
      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="إلغاء وعكس فاتورة مشتريات مؤكدة"
        subtitle="لا تُحذف الفواتير المؤكدة نهائياً؛ بل يتم عكس أثرها المخزني والمالي بالكامل مع حفظ السجل المحاسبي"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)} disabled={cancelling}>
              تراجع
            </Button>
            <Button
              variant="danger"
              type="submit"
              form="cancel-purchase-form"
              loading={cancelling}
              icon={<Ban className="h-4 w-4" aria-hidden="true" />}
            >
              تنفيذ الإلغاء والعكس
            </Button>
          </>
        }
      >
        <form id="cancel-purchase-form" onSubmit={handleCancelInvoice} className="space-y-4">
          <Alert variant="warning">
            سيتم خصم الكميات المستلمة في هذه الفاتورة من المخزون، وعكس أي مدفوعات مرتبطة بها،
            وتعديل رصيد المورد تلقائياً. في حال تم استهلاك جزء من البضاعة سيتراجع النظام عن العملية
            بالكامل للحفاظ على سلامة المخزون.
          </Alert>
          <Input
            label="سبب إلغاء وعكس الفاتورة"
            required
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="مثال: إدخال خاطئ لمورد أو أسعار فاتورة مكررة"
          />
        </form>
      </Dialog>

      {/* Delete Draft Confirmation Dialog */}
      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="حذف مسودة فاتورة المشتريات"
        subtitle="يمكن حذف المسودات غير المؤكدة فقط لأنها لم تؤثر على المخزون أو الحسابات"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              إلغاء
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={() => void handleDeleteDraft()}
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            >
              تأكيد الحذف
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700 dark:text-slate-300">
          هل أنت متأكد من حذف مسودة الفاتورة رقم{' '}
          <span className="font-mono font-semibold" dir="ltr">
            {invoice.invoiceNumber}
          </span>
          ؟
        </p>
      </Dialog>

      <SupplierPaymentDialog
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        suppliers={suppliers}
        lockedInvoice={invoice}
        onRecorded={(createdPayment) => {
          void loadDetail();
          onDataChanged();
          setVoucherPayment(createdPayment);
        }}
      />

      <PurchaseReturnDialog
        open={returnOpen}
        invoice={invoice}
        onClose={() => setReturnOpen(false)}
        onCreated={() => {
          void loadDetail();
          onDataChanged();
        }}
      />

      <PaymentVoucherDialog payment={voucherPayment} onClose={() => setVoucherPayment(null)} />
    </div>
  );
}
