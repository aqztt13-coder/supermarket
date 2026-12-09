import { useEffect, useState, type FormEvent } from 'react';
import { Wallet } from 'lucide-react';
import {
  SUPPLIER_PAYMENT_METHOD_LABELS_AR,
  type PurchaseInvoiceListItem,
  type SupplierListItem,
  type SupplierPaymentMethod,
  type SupplierPaymentRecord,
} from '../../../shared/types/purchasing';
import { DEFAULT_TIMEZONE, formatIQD, parseIQDToInteger } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';

function todayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

interface SupplierPaymentDialogProps {
  open: boolean;
  onClose: () => void;
  suppliers: SupplierListItem[];
  lockedSupplierId?: number;
  lockedInvoice?: PurchaseInvoiceListItem | null;
  availableInvoices?: PurchaseInvoiceListItem[];
  onRecorded: (payment: SupplierPaymentRecord) => void;
}

export function SupplierPaymentDialog({
  open,
  onClose,
  suppliers,
  lockedSupplierId,
  lockedInvoice,
  availableInvoices,
  onRecorded,
}: SupplierPaymentDialogProps) {
  const [supplierId, setSupplierId] = useState<string>('');
  const [purchaseInvoiceId, setPurchaseInvoiceId] = useState<string>('');
  const [amountRaw, setAmountRaw] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(todayIso());
  const [paymentMethod, setPaymentMethod] = useState<SupplierPaymentMethod>('cash');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [supplierInvoices, setSupplierInvoices] = useState<PurchaseInvoiceListItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPaymentDate(todayIso());
    setPaymentMethod('cash');
    setReferenceNumber('');
    setNotes('');
    setIdempotencyKey(`pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

    const initialSupplierId = lockedInvoice
      ? String(lockedInvoice.supplierId)
      : lockedSupplierId
        ? String(lockedSupplierId)
        : suppliers[0]
          ? String(suppliers[0].id)
          : '';
    setSupplierId(initialSupplierId);

    if (lockedInvoice) {
      setPurchaseInvoiceId(String(lockedInvoice.id));
      setAmountRaw(String(Math.max(0, lockedInvoice.balanceDueIqd)));
    } else {
      setPurchaseInvoiceId('');
      const sup = suppliers.find((s) => String(s.id) === initialSupplierId);
      setAmountRaw(sup && sup.currentBalanceIqd > 0 ? String(sup.currentBalanceIqd) : '');
    }
  }, [open, lockedSupplierId, lockedInvoice, suppliers]);

  useEffect(() => {
    if (!open || lockedInvoice) return;
    if (availableInvoices) {
      setSupplierInvoices(
        availableInvoices.filter(
          (inv) =>
            String(inv.supplierId) === supplierId &&
            inv.lifecycleStatus === 'posted' &&
            inv.balanceDueIqd > 0
        )
      );
      return;
    }
    if (!supplierId) {
      setSupplierInvoices([]);
      return;
    }
    let cancelled = false;
    apiRequest<{ items: PurchaseInvoiceListItem[] }>(
      `/api/purchases/invoices?supplierId=${encodeURIComponent(supplierId)}`
    )
      .then((res) => {
        if (!cancelled) {
          setSupplierInvoices(
            res.items.filter((inv) => inv.lifecycleStatus === 'posted' && inv.balanceDueIqd > 0)
          );
        }
      })
      .catch(() => {
        if (!cancelled) setSupplierInvoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, supplierId, lockedInvoice, availableInvoices]);

  const selectedSupplier = suppliers.find((s) => String(s.id) === supplierId) ?? null;
  const selectedInvoice =
    lockedInvoice ??
    supplierInvoices.find((inv) => String(inv.id) === purchaseInvoiceId) ??
    null;

  const handleInvoiceChange = (nextInvoiceId: string) => {
    setPurchaseInvoiceId(nextInvoiceId);
    const inv = supplierInvoices.find((i) => String(i.id) === nextInvoiceId);
    if (inv && inv.balanceDueIqd > 0) {
      setAmountRaw(String(inv.balanceDueIqd));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedSupplierId = Number(supplierId);
    if (!Number.isInteger(parsedSupplierId) || parsedSupplierId <= 0) {
      setError('يرجى اختيار المورد أولاً.');
      return;
    }

    const amountIqd = parseIQDToInteger(amountRaw);
    if (amountIqd === null || amountIqd <= 0) {
      setError('يرجى إدخال مبلغ دفع صحيح أكبر من صفر بالدينار العراقي.');
      return;
    }

    if (selectedInvoice && amountIqd > selectedInvoice.balanceDueIqd) {
      setError(
        `مبلغ الدفعة يتجاوز المتبقي على الفاتورة (${formatIQD(selectedInvoice.balanceDueIqd)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<SupplierPaymentRecord>('/api/supplier-payments', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: parsedSupplierId,
          purchaseInvoiceId: purchaseInvoiceId ? Number(purchaseInvoiceId) : null,
          amountIqd,
          paymentDate,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || null,
          notes: notes.trim() || null,
          idempotencyKey,
        }),
      });
      onRecorded(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدفعة للمورد.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="تسجيل دفعة لمورد"
      subtitle="سداد كلي أو جزئي لرصيد مورد أو لفاتورة مشتريات مؤكدة"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="supplier-payment-form"
            loading={submitting}
            icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
          >
            اعتماد سند الدفع
          </Button>
        </>
      }
    >
      <form id="supplier-payment-form" onSubmit={handleSubmit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="المورد"
            value={supplierId}
            disabled={Boolean(lockedSupplierId || lockedInvoice)}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setPurchaseInvoiceId('');
            }}
            options={[
              { value: '', label: '— اختر المورد —' },
              ...suppliers.map((s) => ({
                value: String(s.id),
                label: `${s.nameAr} (${s.code})`,
              })),
            ]}
          />

          <Input
            label="تاريخ الدفع"
            type="date"
            required
            dir="ltr"
            className="text-right"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
          />
        </div>

        {selectedSupplier ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <span className="text-slate-500 dark:text-slate-400">الرصيد الحالي للمورد: </span>
              <span
                className={`font-semibold tabular-nums ${
                  selectedSupplier.currentBalanceIqd > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : selectedSupplier.currentBalanceIqd < 0
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatIQD(Math.abs(selectedSupplier.currentBalanceIqd))}{' '}
                {selectedSupplier.currentBalanceIqd > 0
                  ? '(مستحق للمورد)'
                  : selectedSupplier.currentBalanceIqd < 0
                    ? '(رصيد دائن للمتجر)'
                    : '(مسوّى)'}
              </span>
            </div>
            {selectedInvoice ? (
              <div>
                <span className="text-slate-500 dark:text-slate-400">المتبقي على الفاتورة: </span>
                <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatIQD(selectedInvoice.balanceDueIqd)}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {lockedInvoice ? (
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200">
            مرتبطة بفاتورة المشتريات رقم{' '}
            <span className="font-mono font-semibold" dir="ltr">
              {lockedInvoice.invoiceNumber}
            </span>{' '}
            — إجمالي الفاتورة:{' '}
            <span className="font-semibold tabular-nums">{formatIQD(lockedInvoice.totalIqd)}</span>{' '}
            | المتبقي:{' '}
            <span className="font-semibold tabular-nums">
              {formatIQD(lockedInvoice.balanceDueIqd)}
            </span>
          </div>
        ) : (
          <Select
            label="ربط بفاتورة مشتريات (اختياري)"
            value={purchaseInvoiceId}
            onChange={(e) => handleInvoiceChange(e.target.value)}
            options={[
              { value: '', label: 'دفعة على الحساب العام للمورد (بدون فاتورة محددة)' },
              ...supplierInvoices.map((inv) => ({
                value: String(inv.id),
                label: `${inv.invoiceNumber} — المتبقي ${formatIQD(inv.balanceDueIqd)} (${inv.invoiceDate})`,
              })),
            ]}
            helperText="اختر فاتورة لتسديدها مباشرة، أو اتركه فارغاً لتسجيل دفعة عامة على حساب المورد."
          />
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="مبلغ الدفعة (د.ع)"
            type="number"
            min={1}
            step={1}
            required
            dir="ltr"
            className="text-right tabular-nums"
            value={amountRaw}
            onChange={(e) => setAmountRaw(e.target.value)}
            placeholder="مثال: 250000"
          />

          <Select
            label="طريقة الدفع"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as SupplierPaymentMethod)}
            options={(
              Object.entries(SUPPLIER_PAYMENT_METHOD_LABELS_AR) as Array<
                [SupplierPaymentMethod, string]
              >
            ).map(([value, label]) => ({ value, label }))}
          />
        </div>

        <Input
          label="رقم المرجع / الحوالة / الوصل (اختياري)"
          value={referenceNumber}
          onChange={(e) => setReferenceNumber(e.target.value)}
          placeholder="مثال: رقم وصل التحويل أو رقم الشيك"
        />

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
            ملاحظات (اختياري)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="أي تفاصيل إضافية حول هذه الدفعة..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </form>
    </Dialog>
  );
}
