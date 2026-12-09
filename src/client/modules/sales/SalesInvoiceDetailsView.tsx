import { useState } from 'react';
import { Ban, Play, Printer, RotateCcw } from 'lucide-react';
import type { SaleInvoiceDetail } from '../../../shared/types/sales';
import {
  formatArabicDateTime,
  formatIQD,
  formatQuantity,
  formatTaxRateBps,
} from '../../../shared/utils/formatters';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';

interface SalesInvoiceDetailsViewProps {
  invoice: SaleInvoiceDetail | null;
  open: boolean;
  onClose: () => void;
  onPrint: (invoice: SaleInvoiceDetail) => void;
  onResumeDraft?: (invoiceId: number) => void;
  onOpenReturn: (invoiceId: number) => void;
  onCancelled: (updated: SaleInvoiceDetail) => void;
}

export function SalesInvoiceDetailsView({
  invoice,
  open,
  onClose,
  onPrint,
  onResumeDraft,
  onOpenReturn,
  onCancelled,
}: SalesInvoiceDetailsViewProps) {
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!invoice) return null;

  const handleCancelInvoice = async () => {
    if (cancelReason.trim().length < 3) {
      setError('يرجى كتابة سبب إلغاء الفاتورة (3 أحرف على الأقل).');
      return;
    }
    setCancelling(true);
    setError(null);
    try {
      const updated = await apiRequest<SaleInvoiceDetail>(
        `/api/sales/invoices/${invoice.id}/cancel`,
        {
          method: 'POST',
          body: { reasonAr: cancelReason.trim() },
        }
      );
      setShowCancelForm(false);
      setCancelReason('');
      onCancelled(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر إلغاء وعكس الفاتورة.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        setShowCancelForm(false);
        setError(null);
        onClose();
      }}
      title={`تفاصيل فاتورة المبيعات ${invoice.invoiceNumber}`}
      subtitle={`التاريخ: ${formatArabicDateTime(invoice.completedAt || invoice.createdAt)} · أمين الصندوق: ${invoice.cashierNameAr}`}
      size="xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {invoice.status === 'draft' && onResumeDraft ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onResumeDraft(invoice.id)}
                icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                استئناف في نقطة البيع
              </Button>
            ) : null}
            {invoice.canReturn ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenReturn(invoice.id)}
                icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                إنشاء مرتجع مبيعات
              </Button>
            ) : null}
            {invoice.canCancel && !showCancelForm ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setShowCancelForm(true)}
                icon={<Ban className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                إلغاء وعكس الفاتورة
              </Button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {invoice.status !== 'draft' ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onPrint(invoice)}
                icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                إعادة طباعة الإيصال
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={onClose}>
              إغلاق
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {invoice.status === 'void' && invoice.cancellationReasonAr ? (
          <Alert variant="warning" title="تم إلغاء وعكس هذه الفاتورة">
            سبب الإلغاء: {invoice.cancellationReasonAr}
          </Alert>
        ) : null}

        {/* Controlled Cancellation Box */}
        {showCancelForm ? (
          <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-900/60 dark:bg-rose-950/30">
            <div className="text-xs font-bold text-rose-800 dark:text-rose-300">
              تأكيد الإلغاء والعكس المحاسبي والمخزني
            </div>
            <p className="text-xs text-rose-700 dark:text-rose-300/90">
              سيتم إعادة جميع الكميات المباعة إلى المخزون ودفعاتها الأصلية، وعكس المدفوعات ورصيد العميل الآجل داخل معاملة واحدة.
            </p>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="اكتب سبب الإلغاء الإلزامي (مثل: خطأ في التسعير أو تكرار الطلب)..."
              className="h-9 w-full rounded-lg border border-rose-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-rose-800 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setShowCancelForm(false);
                  setCancelReason('');
                }}
              >
                تراجع
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                loading={cancelling}
                onClick={() => {
                  void handleCancelInvoice();
                }}
              >
                تنفيذ الإلغاء والعكس
              </Button>
            </div>
          </div>
        ) : null}

        {/* Meta Summary */}
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div>
            <div className="text-slate-500 dark:text-slate-400">العميل</div>
            <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
              {invoice.customerNameAr}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">حالة الفاتورة</div>
            <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
              {invoice.statusLabelAr}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">حالة الدفع</div>
            <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
              {invoice.paymentStatusLabelAr}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">تكلفة البضاعة (FEFO)</div>
            <div className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatIQD(invoice.totalCostIqd)}
            </div>
          </div>
        </div>

        {/* Historical Snapshot Line Items */}
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="p-2.5 text-right font-semibold">الصنف (نسخة تاريخية)</th>
                <th className="p-2.5 text-center font-semibold">الكمية</th>
                <th className="p-2.5 text-left font-semibold">سعر الوحدة</th>
                <th className="p-2.5 text-left font-semibold">الخصم</th>
                <th className="p-2.5 text-left font-semibold">التكلفة الفعلية</th>
                <th className="p-2.5 text-left font-semibold">الإجمالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoice.items.map((item) => (
                <tr key={item.id}>
                  <td className="p-2.5">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.productNameAr}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="inline-block font-mono" dir="ltr">
                        {item.productSku}
                      </span>
                      {item.barcodeSnapshot ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-block font-mono" dir="ltr">
                            {item.barcodeSnapshot}
                          </span>
                        </>
                      ) : null}
                      {item.returnedBaseQty > 0 ? (
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          · مُرتجع: {formatQuantity(item.returnedBaseQty / item.conversionFactor, item.unitSymbolAr)}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="p-2.5 text-center tabular-nums">
                    {formatQuantity(item.quantity, item.unitSymbolAr)}
                  </td>
                  <td className="p-2.5 text-left tabular-nums">{formatIQD(item.unitPriceIqd)}</td>
                  <td className="p-2.5 text-left tabular-nums text-amber-700 dark:text-amber-400">
                    {item.discountIqd > 0 ? formatIQD(item.discountIqd) : '—'}
                  </td>
                  <td className="p-2.5 text-left tabular-nums text-slate-600 dark:text-slate-400">
                    {formatIQD(item.totalCostIqd)}
                  </td>
                  <td className="p-2.5 text-left font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatIQD(item.lineTotalIqd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Payments & Totals */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
            <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              تفاصيل المدفوعات المسجلة
            </h3>
            {invoice.payments.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد مدفوعات مسجلة بعد.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {invoice.payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between border-b border-slate-100 pb-1.5 last:border-b-0 last:pb-0 dark:border-slate-800"
                  >
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {p.paymentMethodLabelAr}
                      </span>
                      {p.status === 'reversed' ? (
                        <span className="mr-1.5 text-[11px] font-semibold text-rose-600">
                          (معكوس)
                        </span>
                      ) : null}
                      {p.referenceNumber ? (
                        <span className="mr-1.5 inline-block font-mono text-[11px] text-slate-500" dir="ltr">
                          {p.referenceNumber}
                        </span>
                      ) : null}
                    </div>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatIQD(p.amountIqd)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5 rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>المجموع الفرعي</span>
              <span className="tabular-nums">{formatIQD(invoice.subtotalIqd)}</span>
            </div>
            {invoice.lineDiscountTotalIqd + invoice.discountIqd > 0 ? (
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>إجمالي الخصومات</span>
                <span className="tabular-nums">
                  - {formatIQD(invoice.lineDiscountTotalIqd + invoice.discountIqd)}
                </span>
              </div>
            ) : null}
            {invoice.taxIqd > 0 ? (
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>الضريبة ({formatTaxRateBps(invoice.taxRateBps)})</span>
                <span className="tabular-nums">{formatIQD(invoice.taxIqd)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-white">
              <span>الإجمالي النهائي</span>
              <span className="tabular-nums">{formatIQD(invoice.totalIqd)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>المدفوع فعلياً</span>
              <span className="tabular-nums">{formatIQD(invoice.paidIqd)}</span>
            </div>
            {invoice.changeIqd > 0 ? (
              <div className="flex justify-between text-teal-700 dark:text-teal-400">
                <span>الباقي للعميل</span>
                <span className="tabular-nums">{formatIQD(invoice.changeIqd)}</span>
              </div>
            ) : null}
            {invoice.balanceDueIqd > 0 ? (
              <div className="flex justify-between font-bold text-rose-700 dark:text-rose-400">
                <span>المتبقي (آجل)</span>
                <span className="tabular-nums">{formatIQD(invoice.balanceDueIqd)}</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Linked Returns if any */}
        {invoice.returns.length > 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/20">
            <h3 className="mb-2 text-xs font-bold text-amber-900 dark:text-amber-300">
              المرتجعات المرتبطة بهذه الفاتورة ({invoice.returns.length})
            </h3>
            <div className="space-y-1.5 text-xs">
              {invoice.returns.map((ret) => (
                <div key={ret.id} className="flex items-center justify-between">
                  <div>
                    <span className="inline-block font-mono font-semibold" dir="ltr">
                      {ret.returnNumber}
                    </span>{' '}
                    · {ret.refundMethodLabelAr} · {ret.reason}
                  </div>
                  <span className="font-bold tabular-nums text-rose-700 dark:text-rose-400">
                    {formatIQD(ret.refundTotalIqd)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
