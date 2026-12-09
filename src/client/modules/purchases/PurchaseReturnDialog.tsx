import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  PURCHASE_RETURN_SETTLEMENT_LABELS_AR,
  type PurchaseInvoiceDetailRecord,
  type PurchaseReturnRecord,
  type PurchaseReturnSettlementType,
} from '../../../shared/types/purchasing';
import { DEFAULT_TIMEZONE, formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { roundQty } from '../../../shared/utils/inventoryMath';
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

interface PurchaseReturnDialogProps {
  open: boolean;
  invoice: PurchaseInvoiceDetailRecord | null;
  onClose: () => void;
  onCreated: (created: PurchaseReturnRecord) => void;
}

export function PurchaseReturnDialog({
  open,
  invoice,
  onClose,
  onCreated,
}: PurchaseReturnDialogProps) {
  const [returnDate, setReturnDate] = useState(todayIso());
  const [settlementType, setSettlementType] =
    useState<PurchaseReturnSettlementType>('credit_balance');
  const [reasonAr, setReasonAr] = useState('');
  const [notes, setNotes] = useState('');
  const [qtyMap, setQtyMap] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !invoice) return;
    setReturnDate(todayIso());
    setSettlementType('credit_balance');
    setReasonAr('');
    setNotes('');
    setError(null);
    const initial: Record<number, string> = {};
    for (const item of invoice.items) {
      initial[item.id] = '0';
    }
    setQtyMap(initial);
  }, [open, invoice]);

  const returnableItems = useMemo(
    () => (invoice ? invoice.items.filter((i) => i.returnableBaseQty > 0) : []),
    [invoice]
  );

  const previewSummary = useMemo(() => {
    let selectedLines = 0;
    let totalIqd = 0;
    for (const item of returnableItems) {
      const qty = Number(qtyMap[item.id] ?? '0');
      if (Number.isFinite(qty) && qty > 0) {
        selectedLines += 1;
        const baseQty = roundQty(qty * item.conversionFactor);
        totalIqd += Math.round(baseQty * item.effectiveUnitCostIqd);
      }
    }
    return { selectedLines, totalIqd };
  }, [returnableItems, qtyMap]);

  if (!invoice) {
    return null;
  }

  const handleReturnAll = () => {
    const next: Record<number, string> = {};
    for (const item of returnableItems) {
      const maxInLineUnit = roundQty(item.returnableBaseQty / (item.conversionFactor || 1));
      next[item.id] = String(maxInLineUnit);
    }
    setQtyMap(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (reasonAr.trim().length < 3) {
      setError('يرجى كتابة سبب المرتجع (3 أحرف على الأقل).');
      return;
    }

    const itemsPayload: Array<{ purchaseItemId: number; quantity: number }> = [];
    for (const item of returnableItems) {
      const qty = Number(qtyMap[item.id] ?? '0');
      if (!Number.isFinite(qty) || qty < 0) {
        setError(`الكمية المدخلة للصنف "${item.productNameAr}" غير صالحة.`);
        return;
      }
      if (qty > 0) {
        const maxInUnit = roundQty(item.returnableBaseQty / (item.conversionFactor || 1));
        if (qty > maxInUnit + 1e-6) {
          setError(
            `الكمية المرتجعة للصنف "${item.productNameAr}" تتجاوز المتاح للإرجاع (${formatQuantity(maxInUnit, item.unitSymbolAr)}).`
          );
          return;
        }
        itemsPayload.push({ purchaseItemId: item.id, quantity: qty });
      }
    }

    if (itemsPayload.length === 0) {
      setError('يرجى إدخال كمية مرتجعة لصنف واحد على الأقل.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<PurchaseReturnRecord>('/api/purchases/returns', {
        method: 'POST',
        body: JSON.stringify({
          purchaseInvoiceId: invoice.id,
          returnDate,
          settlementType,
          reasonAr: reasonAr.trim(),
          notes: notes.trim() || null,
          items: itemsPayload,
        }),
      });
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ مرتجع المشتريات.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="إنشاء مرتجع مشتريات"
      subtitle={`مرتبط بالفاتورة (${invoice.invoiceNumber}) — المورد: ${invoice.supplierNameAr}`}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button
            variant="danger"
            type="submit"
            form="purchase-return-form"
            loading={submitting}
            disabled={returnableItems.length === 0}
            icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
          >
            اعتماد المرتجع ({formatIQD(previewSummary.totalIqd)})
          </Button>
        </>
      }
    >
      <form id="purchase-return-form" onSubmit={handleSubmit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {returnableItems.length === 0 ? (
          <Alert variant="warning">
            تم إرجاع جميع الكميات القابلة للإرجاع في هذه الفاتورة مسبقاً.
          </Alert>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="تاريخ المرتجع"
                type="date"
                required
                dir="ltr"
                className="text-right"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
              />
              <Select
                label="طريقة التسوية المالية"
                value={settlementType}
                onChange={(e) =>
                  setSettlementType(e.target.value as PurchaseReturnSettlementType)
                }
                options={(
                  Object.entries(PURCHASE_RETURN_SETTLEMENT_LABELS_AR) as Array<
                    [PurchaseReturnSettlementType, string]
                  >
                ).map(([value, label]) => ({ value, label }))}
              />
            </div>

            <Input
              label="سبب المرتجع"
              required
              value={reasonAr}
              onChange={(e) => setReasonAr(e.target.value)}
              placeholder="مثال: بضاعة تالفة عند الاستلام / قرب انتهاء الصلاحية / عدم مطابقة المواصفات"
            />

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  الأصناف القابلة للإرجاع
                </p>
                <Button variant="ghost" size="sm" onClick={handleReturnAll}>
                  تحديد كامل الكمية القابلة للإرجاع
                </Button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-3 py-2 text-right">المنتج</th>
                      <th className="px-3 py-2 text-center">المشترى</th>
                      <th className="px-3 py-2 text-center">المتاح للإرجاع</th>
                      <th className="px-3 py-2 text-center">الكمية المرتجعة</th>
                      <th className="px-3 py-2 text-left">قيمة المرتجع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {returnableItems.map((item) => {
                      const maxInUnit = roundQty(
                        item.returnableBaseQty / (item.conversionFactor || 1)
                      );
                      const enteredQty = Number(qtyMap[item.id] ?? '0');
                      const safeEntered = Number.isFinite(enteredQty) && enteredQty > 0 ? enteredQty : 0;
                      const estValue = Math.round(
                        safeEntered * item.conversionFactor * item.effectiveUnitCostIqd
                      );

                      return (
                        <tr key={item.id}>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {item.productNameAr}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-mono" dir="ltr">
                                {item.productSku}
                              </span>
                              {item.batchNumber ? ` • الدفعة: ${item.batchNumber}` : ''}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums">
                            {formatQuantity(item.quantity, item.unitSymbolAr)}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums font-medium text-teal-700 dark:text-teal-400">
                            {formatQuantity(maxInUnit, item.unitSymbolAr)}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="number"
                              min={0}
                              max={maxInUnit}
                              step="any"
                              dir="ltr"
                              aria-label={`الكمية المرتجعة لـ ${item.productNameAr}`}
                              value={qtyMap[item.id] ?? '0'}
                              onChange={(e) =>
                                setQtyMap((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-center tabular-nums text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-left tabular-nums font-semibold text-rose-700 dark:text-rose-400">
                            {estValue > 0 ? formatIQD(estValue) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                ملاحظات إضافية (اختياري)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات توثيقية حول تسليم البضاعة المرتجعة..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
              <span>
                سيتم خصم الكميات المرتجعة من المخزون والدفعات المرتبطة وعكس القيمة من حساب المورد
                داخل معاملة واحدة.
              </span>
              <span className="font-display text-sm font-bold tabular-nums shrink-0 mr-3">
                {formatIQD(previewSummary.totalIqd)}
              </span>
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}
