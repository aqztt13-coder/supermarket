import { useEffect, useState } from 'react';
import { Clock, Play, Trash2 } from 'lucide-react';
import type { SaleInvoiceSummary } from '../../../shared/types/sales';
import { formatArabicDateTime, formatIQD } from '../../../shared/utils/formatters';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';

interface HeldInvoicesDialogProps {
  open: boolean;
  onClose: () => void;
  onResume: (invoiceId: number) => void;
  onChanged: () => void;
}

export function HeldInvoicesDialog({
  open,
  onClose,
  onResume,
  onChanged,
}: HeldInvoicesDialogProps) {
  const [items, setItems] = useState<SaleInvoiceSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadHeld = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ items: SaleInvoiceSummary[] }>('/api/sales/held');
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تحميل الفواتير المعلقة.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadHeld();
    }
  }, [open]);

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    setError(null);
    try {
      await apiRequest(`/api/sales/invoices/${id}/draft`, { method: 'DELETE' });
      setItems((prev) => prev.filter((item) => item.id !== id));
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر حذف الفاتورة المعلقة.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="الفواتير المعلقة والمسودات"
      subtitle="استئناف أي فاتورة معلقة أو مسودة محفوظة لإتمام البيع أو تعديل الأصناف."
      size="lg"
    >
      <div className="space-y-3">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            جارٍ تحميل الفواتير المعلقة...
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-6 w-6" aria-hidden="true" />}
            title="لا توجد فواتير معلقة أو مسودات"
            description="يمكنك تعليق الفاتورة الحالية في أي وقت بالضغط على زر تعليق أو مفتاح F4."
          />
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {items.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-block font-mono text-xs font-semibold text-[#0B1F3A] tabular-nums dark:text-teal-400"
                      dir="ltr"
                    >
                      {inv.invoiceNumber}
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        inv.isHeld
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      · {inv.isHeld ? 'فاتورة معلقة' : 'مسودة محفوظة'}
                    </span>
                    {inv.holdLabel ? (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        ({inv.holdLabel})
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span>العميل: {inv.customerNameAr}</span>
                    <span>الأصناف: {inv.itemsCount}</span>
                    <span>الوقت: {formatArabicDateTime(inv.createdAt)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="ml-2 text-left">
                    <div className="text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {formatIQD(inv.totalIqd)}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onResume(inv.id)}
                    icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    استئناف
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={deletingId === inv.id}
                    onClick={() => {
                      void handleDelete(inv.id);
                    }}
                    aria-label="حذف الفاتورة"
                    icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
