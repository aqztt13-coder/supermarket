import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import {
  SALE_REFUND_METHOD_LABELS_AR,
  type SaleInvoiceDetail,
  type SaleInvoiceSummary,
  type SaleRefundMethod,
  type SaleReturnCondition,
  type SalesReturnRecord,
} from '../../../shared/types/sales';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { roundQty } from '../../../shared/utils/inventoryMath';
import { calculateSaleReturnLineRefund } from '../../../shared/utils/salesMath';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';

interface CreateSalesReturnDialogProps {
  open: boolean;
  onClose: () => void;
  initialInvoiceId?: number | null;
  onCreated: (record: SalesReturnRecord) => void;
}

interface ReturnLineDraft {
  salesItemId: number;
  selected: boolean;
  quantity: number;
  maxReturnableEnteredQty: number;
  itemCondition: SaleReturnCondition;
}

export function CreateSalesReturnDialog({
  open,
  onClose,
  initialInvoiceId,
  onCreated,
}: CreateSalesReturnDialogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [recentInvoices, setRecentInvoices] = useState<SaleInvoiceSummary[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<SaleInvoiceDetail | null>(null);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [lineDrafts, setLineDrafts] = useState<Record<number, ReturnLineDraft>>({});
  const [refundMethod, setRefundMethod] = useState<SaleRefundMethod>('cash');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInvoiceDetail = async (invoiceId: number) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await apiRequest<SaleInvoiceDetail>(`/api/sales/invoices/${invoiceId}`);
      setSelectedInvoice(detail);
      const drafts: Record<number, ReturnLineDraft> = {};
      for (const item of detail.items) {
        const maxEntered = roundQty(item.returnableBaseQty / Math.max(0.000001, item.conversionFactor));
        drafts[item.id] = {
          salesItemId: item.id,
          selected: false,
          quantity: maxEntered > 0 ? Math.min(1, maxEntered) : 0,
          maxReturnableEnteredQty: maxEntered,
          itemCondition: 'resalable',
        };
      }
      setLineDrafts(drafts);
      setRefundMethod(detail.customerId && detail.balanceDueIqd > 0 ? 'customer_credit' : 'cash');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تحميل تفاصيل الفاتورة الأصلية.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const loadCompletedInvoices = async (query = '') => {
    setLoadingInvoices(true);
    try {
      const params = new URLSearchParams({ status: 'completed', limit: '30' });
      if (query.trim()) params.set('search', query.trim());
      const res = await apiRequest<{ items: SaleInvoiceSummary[] }>(
        `/api/sales/invoices?${params.toString()}`
      );
      setRecentInvoices(res.items);
    } catch {
      // ignore transient search errors
    } finally {
      setLoadingInvoices(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReason('');
    setNotes('');
    if (initialInvoiceId) {
      void loadInvoiceDetail(initialInvoiceId);
    } else {
      setSelectedInvoice(null);
      setLineDrafts({});
      void loadCompletedInvoices('');
    }
  }, [open, initialInvoiceId]);

  const selectedItemsSummary = useMemo(() => {
    if (!selectedInvoice) return { items: [], totalRefundIqd: 0 };
    const chosen: Array<{
      salesItemId: number;
      quantity: number;
      itemCondition: SaleReturnCondition;
      refundIqd: number;
    }> = [];

    let totalRefundIqd = 0;
    for (const orig of selectedInvoice.items) {
      const draft = lineDrafts[orig.id];
      if (!draft || !draft.selected || draft.quantity <= 0) continue;
      const refundIqd = calculateSaleReturnLineRefund({
        returnQty: draft.quantity,
        originalQty: orig.quantity,
        originalLineNetTotalIqd: orig.lineTotalIqd,
      });
      totalRefundIqd += refundIqd;
      chosen.push({
        salesItemId: orig.id,
        quantity: draft.quantity,
        itemCondition: draft.itemCondition,
        refundIqd,
      });
    }
    return { items: chosen, totalRefundIqd };
  }, [selectedInvoice, lineDrafts]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) {
      setError('يرجى اختيار فاتورة المبيعات الأصلية أولاً.');
      return;
    }
    if (selectedItemsSummary.items.length === 0) {
      setError('يرجى تحديد صنف واحد على الأقل لإرجاعه.');
      return;
    }
    if (reason.trim().length < 3) {
      setError('يرجى كتابة سبب المرتجع (3 أحرف على الأقل).');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await apiRequest<SalesReturnRecord>('/api/sales/returns', {
        method: 'POST',
        body: {
          salesInvoiceId: selectedInvoice.id,
          refundMethod,
          reason: reason.trim(),
          notes: notes.trim() || null,
          items: selectedItemsSummary.items.map((i) => ({
            salesItemId: i.salesItemId,
            quantity: i.quantity,
            itemCondition: i.itemCondition,
          })),
        },
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تنفيذ مرتجع المبيعات.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="إنشاء مرتجع مبيعات"
      subtitle="حدد الأصناف المرتجعة وحالة كل صنف (قابل لإعادة البيع أو تالف) وطريقة استرداد المبلغ."
      size="xl"
    >
      <div className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {/* Step 1: Select original invoice if none selected */}
        {!selectedInvoice ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  void loadCompletedInvoices(e.target.value);
                }}
                placeholder="ابحث برقم الفاتورة (مثل SAL-000001) أو اسم العميل..."
                className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void loadCompletedInvoices(searchQuery);
                }}
                icon={<Search className="h-4 w-4" aria-hidden="true" />}
              >
                بحث
              </Button>
            </div>

            {loadingInvoices ? (
              <p className="py-6 text-center text-sm text-slate-500">جارٍ البحث عن الفواتير...</p>
            ) : recentInvoices.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                لا توجد فواتير مبيعات مكتملة مطابقة.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {recentInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => {
                      void loadInvoiceDetail(inv.id);
                    }}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block font-mono text-xs font-bold text-[#0B1F3A] tabular-nums dark:text-teal-400"
                          dir="ltr"
                        >
                          {inv.invoiceNumber}
                        </span>
                        <span className="text-xs text-slate-500">· {inv.customerNameAr}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        التاريخ: <span className="font-mono" dir="ltr">{inv.invoiceDate}</span> · {inv.itemsCount} أصناف
                      </div>
                    </div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {formatIQD(inv.totalIqd)}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : loadingDetail ? (
          <p className="py-8 text-center text-sm text-slate-500">جارٍ تحميل بنود الفاتورة...</p>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* Selected Invoice Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-xs text-slate-700 dark:text-slate-300">
                الفاتورة الأصلية:{' '}
                <span className="inline-block font-mono font-bold text-[#0B1F3A] dark:text-teal-400" dir="ltr">
                  {selectedInvoice.invoiceNumber}
                </span>{' '}
                · العميل: <span className="font-semibold">{selectedInvoice.customerNameAr}</span> · الإجمالي:{' '}
                <span className="font-semibold tabular-nums">{formatIQD(selectedInvoice.totalIqd)}</span>
              </div>
              {!initialInvoiceId ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedInvoice(null)}
                >
                  تغيير الفاتورة
                </Button>
              ) : null}
            </div>

            {/* Returnable Items Table */}
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="p-2.5 text-right font-semibold">اختيار</th>
                    <th className="p-2.5 text-right font-semibold">الصنف</th>
                    <th className="p-2.5 text-center font-semibold">المباع / المتاح للإرجاع</th>
                    <th className="p-2.5 text-center font-semibold">الكمية المرتجعة</th>
                    <th className="p-2.5 text-right font-semibold">حالة الصنف</th>
                    <th className="p-2.5 text-left font-semibold">المبلغ المسترد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedInvoice.items.map((item) => {
                    const draft = lineDrafts[item.id];
                    if (!draft) return null;
                    const disabled = draft.maxReturnableEnteredQty <= 0;
                    const lineRefund = draft.selected
                      ? calculateSaleReturnLineRefund({
                          returnQty: draft.quantity,
                          originalQty: item.quantity,
                          originalLineNetTotalIqd: item.lineTotalIqd,
                        })
                      : 0;

                    return (
                      <tr key={item.id} className={disabled ? 'opacity-50' : ''}>
                        <td className="p-2.5">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={draft.selected}
                            onChange={(e) =>
                              setLineDrafts((prev) => ({
                                ...prev,
                                [item.id]: { ...draft, selected: e.target.checked },
                              }))
                            }
                            aria-label={`اختيار ${item.productNameAr}`}
                            className="h-4 w-4 accent-[#0D9488]"
                          />
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {item.productNameAr}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            سعر البيع الأصلي: {formatIQD(item.unitPriceIqd)}
                          </div>
                        </td>
                        <td className="p-2.5 text-center tabular-nums text-slate-600 dark:text-slate-300">
                          {formatQuantity(item.quantity, item.unitSymbolAr)} /{' '}
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {formatQuantity(draft.maxReturnableEnteredQty, item.unitSymbolAr)}
                          </span>
                        </td>
                        <td className="p-2.5 text-center">
                          <input
                            type="number"
                            disabled={disabled || !draft.selected}
                            min={item.allowsDecimal ? 0.001 : 1}
                            max={draft.maxReturnableEnteredQty}
                            step={item.allowsDecimal ? 'any' : 1}
                            value={draft.quantity}
                            onChange={(e) => {
                              const val = Number.parseFloat(e.target.value);
                              if (!Number.isFinite(val)) return;
                              const clamped = Math.min(
                                draft.maxReturnableEnteredQty,
                                Math.max(0, roundQty(val))
                              );
                              setLineDrafts((prev) => ({
                                ...prev,
                                [item.id]: { ...draft, quantity: clamped },
                              }));
                            }}
                            className="h-8 w-20 rounded border border-slate-300 bg-white px-2 text-center font-semibold tabular-nums text-slate-900 outline-none focus:border-[#0D9488] disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-2.5">
                          <select
                            disabled={disabled || !draft.selected}
                            aria-label={`حالة ${item.productNameAr}`}
                            value={draft.itemCondition}
                            onChange={(e) =>
                              setLineDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...draft,
                                  itemCondition: e.target.value as SaleReturnCondition,
                                },
                              }))
                            }
                            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 outline-none focus:border-[#0D9488] disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="resalable">قابل لإعادة البيع (يُعاد للمخزون)</option>
                            <option value="damaged">تالف (يُسجّل كتالف منفصل)</option>
                          </select>
                        </td>
                        <td className="p-2.5 text-left font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatIQD(lineRefund)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Refund Method & Reason */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="return-refund-method"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  طريقة الاسترداد / التسوية المالية
                </label>
                <select
                  id="return-refund-method"
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as SaleRefundMethod)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {(Object.keys(SALE_REFUND_METHOD_LABELS_AR) as SaleRefundMethod[]).map((method) => (
                    <option
                      key={method}
                      value={method}
                      disabled={method === 'customer_credit' && !selectedInvoice.customerId}
                    >
                      {SALE_REFUND_METHOD_LABELS_AR[method]}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                label="سبب المرتجع *"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثال: رغبة العميل بالاسترجاع أو تلف العبوة"
                required
              />
            </div>

            <Input
              label="ملاحظات إضافية"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أي ملاحظات توثيقية إضافية (اختياري)"
            />

            {/* Footer Summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  إجمالي المبلغ المسترد ({selectedItemsSummary.items.length} أصناف)
                </div>
                <div className="font-display text-lg font-bold text-[#0B1F3A] tabular-nums dark:text-teal-400">
                  {formatIQD(selectedItemsSummary.totalRefundIqd)}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" onClick={onClose}>
                  إلغاء
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={saving}
                  disabled={selectedItemsSummary.items.length === 0 || saving}
                  icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                >
                  تأكيد المرتجع وإصدار الإشعار
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
