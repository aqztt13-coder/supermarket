import { Printer } from 'lucide-react';
import type { SupplierPaymentRecord } from '../../../shared/types/purchasing';
import { formatIQD } from '../../../shared/utils/formatters';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';

interface PaymentVoucherDialogProps {
  payment: SupplierPaymentRecord | null;
  onClose: () => void;
}

export function PaymentVoucherDialog({ payment, onClose }: PaymentVoucherDialogProps) {
  const { store } = useAuth();

  if (!payment) {
    return null;
  }

  return (
    <Dialog
      open={Boolean(payment)}
      onClose={onClose}
      title="سند دفع لمورد"
      subtitle="نسخة رسمية قابلة للطباعة والتوثيق المحاسبي"
      size="lg"
      footer={
        <div className="no-print flex items-center gap-2">
          <Button variant="secondary" onClick={onClose}>
            إغلاق
          </Button>
          <Button
            variant="primary"
            icon={<Printer className="h-4 w-4" aria-hidden="true" />}
            onClick={() => window.print()}
          >
            طباعة السند
          </Button>
        </div>
      }
    >
      <div className="print-surface rounded-xl border border-slate-200 bg-white p-6 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
        {/* Store & Document Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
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
              <p className="text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                {store.phone}
              </p>
            ) : null}
          </div>

          <div className="text-left">
            <p className="font-display text-base font-bold text-[#0D9488]">سند صرف / دفع لمورد</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              رقم السند:{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100" dir="ltr">
                {payment.paymentNumber}
              </span>
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              التاريخ:{' '}
              <span className="inline-block tabular-nums font-medium" dir="ltr">
                {payment.paymentDate}
              </span>
            </p>
          </div>
        </div>

        {/* Highlighted Amount Box */}
        <div className="my-5 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">المبلغ المدفوع</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0B1F3A] dark:text-white">
              {formatIQD(payment.amountIqd)}
            </p>
          </div>
          <div className="text-left">
            <p className="text-xs text-slate-500 dark:text-slate-400">الحالة</p>
            <p
              className={`mt-1 text-sm font-semibold ${
                payment.status === 'posted'
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {payment.status === 'posted' ? 'سند معتمد' : 'سند معكوس / ملغى'}
            </p>
          </div>
        </div>

        {/* Details Grid */}
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg border border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
            <dt className="text-xs text-slate-500 dark:text-slate-400">يصرف إلى المورد</dt>
            <dd className="mt-0.5 font-semibold">
              {payment.supplierNameAr}{' '}
              <span className="font-mono text-xs font-normal text-slate-500" dir="ltr">
                ({payment.supplierCode})
              </span>
            </dd>
          </div>

          <div className="rounded-lg border border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
            <dt className="text-xs text-slate-500 dark:text-slate-400">طريقة الدفع</dt>
            <dd className="mt-0.5 font-semibold">{payment.paymentMethodLabelAr}</dd>
          </div>

          <div className="rounded-lg border border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
            <dt className="text-xs text-slate-500 dark:text-slate-400">فاتورة المشتريات المرتبطة</dt>
            <dd className="mt-0.5 font-medium">
              {payment.purchaseInvoiceNumber ? (
                <span className="font-mono" dir="ltr">
                  {payment.purchaseInvoiceNumber}
                </span>
              ) : (
                'دفعة على الحساب العام للمورد'
              )}
            </dd>
          </div>

          <div className="rounded-lg border border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
            <dt className="text-xs text-slate-500 dark:text-slate-400">رقم المرجع / الحوالة</dt>
            <dd className="mt-0.5 font-medium">
              {payment.referenceNumber ? (
                <span className="font-mono" dir="ltr">
                  {payment.referenceNumber}
                </span>
              ) : (
                '—'
              )}
            </dd>
          </div>

          <div className="rounded-lg border border-slate-100 px-3.5 py-2.5 dark:border-slate-800 sm:col-span-2">
            <dt className="text-xs text-slate-500 dark:text-slate-400">البيان والملاحظات</dt>
            <dd className="mt-0.5 text-sm">{payment.notes || 'تسديد دفعة من مستحقات المورد'}</dd>
          </div>
        </dl>

        {/* Signatures Footer */}
        <div className="mt-8 grid grid-cols-3 gap-6 border-t border-slate-200 pt-5 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">أعدّ السند</p>
            <p className="mt-1">{payment.actorName}</p>
            <div className="mx-auto mt-6 w-28 border-b border-dashed border-slate-400" />
          </div>
          <div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">اعتماد الإدارة</p>
            <p className="mt-1">&nbsp;</p>
            <div className="mx-auto mt-6 w-28 border-b border-dashed border-slate-400" />
          </div>
          <div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">توقيع المستلم (المورد)</p>
            <p className="mt-1">&nbsp;</p>
            <div className="mx-auto mt-6 w-28 border-b border-dashed border-slate-400" />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
