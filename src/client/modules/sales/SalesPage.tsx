import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Eye, Play, Printer, Receipt, Search, ShoppingCart } from 'lucide-react';
import type {
  SaleInvoiceDetail,
  SaleInvoiceSummary,
  SalePaymentStatus,
  SalesReturnRecord,
} from '../../../shared/types/sales';
import { formatArabicShortDate, formatIQD } from '../../../shared/utils/formatters';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ReceiptPrintDialog } from '../pos/ReceiptPrintDialog';
import { CreateSalesReturnDialog } from '../returns/CreateSalesReturnDialog';
import { SalesInvoiceDetailsView } from './SalesInvoiceDetailsView';
import { SalesReportsTab } from './SalesReportsTab';

interface SalesPageProps {
  onOpenPos: () => void;
  onResumeDraftInPos: (invoiceId: number) => void;
  onDataChanged?: () => void;
}

export function SalesPage({
  onOpenPos,
  onResumeDraftInPos,
  onDataChanged,
}: SalesPageProps) {
  const [activeTab, setActiveTab] = useState<'invoices' | 'reports'>('invoices');
  const [invoices, setInvoices] = useState<SaleInvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'completed' | 'draft' | 'held' | 'returned' | 'void'
  >('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | SalePaymentStatus>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Dialog states
  const [selectedDetail, setSelectedDetail] = useState<SaleInvoiceDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [printInvoice, setPrintInvoice] = useState<SaleInvoiceDetail | null>(null);
  const [printReturn, setPrintReturn] = useState<SalesReturnRecord | null>(null);
  const [returnInvoiceId, setReturnInvoiceId] = useState<number | null>(null);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (paymentFilter !== 'all') params.set('paymentStatus', paymentFilter);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const res = await apiRequest<{ items: SaleInvoiceSummary[] }>(
        `/api/sales/invoices?${params.toString()}`
      );
      setInvoices(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تحميل فواتير المبيعات.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, paymentFilter, fromDate, toDate]);

  useEffect(() => {
    if (activeTab !== 'invoices') return;
    const timer = window.setTimeout(() => {
      void loadInvoices();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadInvoices]);

  const openInvoiceDetail = async (id: number, forPrint = false) => {
    setError(null);
    try {
      const detail = await apiRequest<SaleInvoiceDetail>(`/api/sales/invoices/${id}`);
      if (forPrint) {
        setPrintInvoice(detail);
      } else {
        setSelectedDetail(detail);
        setDetailOpen(true);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر فتح تفاصيل الفاتورة.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المبيعات والفواتير
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            أرشيف فواتير البيع، المسودات والمعلقات، إعادة طباعة الإيصالات، الإلغاء المحكوم، وتقارير الأرباح.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={onOpenPos}
          icon={<ShoppingCart className="h-4 w-4" aria-hidden="true" />}
        >
          فتح نقطة البيع
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('invoices')}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'invoices'
              ? 'border-[#0D9488] text-[#0B1F3A] dark:text-teal-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Receipt className="h-4 w-4" aria-hidden="true" />
          فواتير المبيعات
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reports')}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'reports'
              ? 'border-[#0D9488] text-[#0B1F3A] dark:text-teal-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          تقارير المبيعات التحليلية
        </button>
      </div>

      {activeTab === 'reports' ? (
        <SalesReportsTab />
      ) : (
        <>
          {/* Filter Bar */}
          <Card className="p-3.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative lg:col-span-2">
                <Search
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم الفاتورة، العميل، أو الكاشير..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-9 pl-3 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <select
                aria-label="تصفية حسب حالة الفاتورة"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'all' | 'completed' | 'draft' | 'held' | 'returned' | 'void'
                  )
                }
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الحالات</option>
                <option value="completed">مكتملة</option>
                <option value="held">معلقة</option>
                <option value="draft">مسودة</option>
                <option value="returned">مرتجعة بالكامل</option>
                <option value="void">ملغاة / معكوسة</option>
              </select>

              <select
                aria-label="تصفية حسب حالة الدفع"
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value as 'all' | SalePaymentStatus)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل حالات الدفع</option>
                <option value="paid">مدفوعة بالكامل</option>
                <option value="partially_paid">مدفوعة جزئياً</option>
                <option value="unpaid">غير مدفوعة</option>
              </select>

              <input
                type="date"
                aria-label="من تاريخ"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />

              <input
                type="date"
                aria-label="إلى تاريخ"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </Card>

          {error ? <Alert variant="error">{error}</Alert> : null}

          <Card>
            {loading ? (
              <div className="p-10 text-center text-sm text-slate-500">
                جارٍ تحميل فواتير المبيعات...
              </div>
            ) : invoices.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Receipt className="h-6 w-6" aria-hidden="true" />}
                  title="لا توجد فواتير مبيعات مطابقة"
                  description="ابدأ أول عملية بيع من شاشة نقطة البيع لتظهر الفواتير والإيصالات هنا."
                  action={
                    <Button variant="primary" size="sm" onClick={onOpenPos}>
                      الانتقال إلى نقطة البيع
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                      <th className="px-4 py-3 text-right font-semibold">رقم الفاتورة</th>
                      <th className="px-4 py-3 text-right font-semibold">التاريخ</th>
                      <th className="px-4 py-3 text-right font-semibold">العميل</th>
                      <th className="px-4 py-3 text-right font-semibold">الكاشير</th>
                      <th className="px-4 py-3 text-right font-semibold">الدفع</th>
                      <th className="px-4 py-3 text-right font-semibold">الحالة</th>
                      <th className="px-4 py-3 text-left font-semibold">الإجمالي</th>
                      <th className="px-4 py-3 text-left font-semibold">المتبقي</th>
                      <th className="px-4 py-3 text-center font-semibold">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoices.map((inv) => (
                      <tr
                        key={inv.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3">
                          <span
                            className="inline-block font-mono text-xs font-bold text-[#0B1F3A] tabular-nums dark:text-teal-400"
                            dir="ltr"
                          >
                            {inv.invoiceNumber}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {formatArabicShortDate(inv.invoiceDate)}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                          {inv.customerNameAr}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {inv.cashierNameAr}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {inv.paymentMethodsSummaryAr}
                          </div>
                          <div
                            className={`text-[11px] font-semibold ${
                              inv.paymentStatus === 'paid'
                                ? 'text-teal-700 dark:text-teal-400'
                                : inv.paymentStatus === 'partially_paid'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {inv.paymentStatusLabelAr}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span
                            className={
                              inv.status === 'completed'
                                ? 'text-teal-700 dark:text-teal-400'
                                : inv.status === 'void'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : inv.status === 'returned'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {inv.statusLabelAr}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-left font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatIQD(inv.totalIqd)}
                        </td>
                        <td className="px-4 py-3 text-left text-xs font-semibold tabular-nums">
                          <span
                            className={
                              inv.balanceDueIqd > 0
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-slate-500'
                            }
                          >
                            {inv.balanceDueIqd > 0 ? formatIQD(inv.balanceDueIqd) : '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                void openInvoiceDetail(inv.id, false);
                              }}
                              icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              تفاصيل
                            </Button>
                            {inv.status === 'draft' ? (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => onResumeDraftInPos(inv.id)}
                                icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                              >
                                استئناف
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="إعادة طباعة الإيصال"
                                title="إعادة طباعة الإيصال"
                                onClick={() => {
                                  void openInvoiceDetail(inv.id, true);
                                }}
                                icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Invoice Details Dialog */}
      <SalesInvoiceDetailsView
        invoice={selectedDetail}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        onPrint={(inv) => {
          setDetailOpen(false);
          setPrintInvoice(inv);
        }}
        onResumeDraft={(id) => {
          setDetailOpen(false);
          onResumeDraftInPos(id);
        }}
        onOpenReturn={(id) => {
          setDetailOpen(false);
          setReturnInvoiceId(id);
        }}
        onCancelled={(updated) => {
          setSelectedDetail(updated);
          void loadInvoices();
          onDataChanged?.();
        }}
      />

      {/* Return Dialog Triggered from Invoice Details */}
      <CreateSalesReturnDialog
        open={returnInvoiceId !== null}
        onClose={() => setReturnInvoiceId(null)}
        initialInvoiceId={returnInvoiceId}
        onCreated={(record) => {
          setReturnInvoiceId(null);
          setPrintReturn(record);
          void loadInvoices();
          onDataChanged?.();
        }}
      />

      {/* Receipt Printer (Invoice or Return) */}
      <ReceiptPrintDialog
        open={Boolean(printInvoice || printReturn)}
        onClose={() => {
          setPrintInvoice(null);
          setPrintReturn(null);
        }}
        invoice={printInvoice}
        salesReturn={printReturn}
        isReprintContext={Boolean(printInvoice)}
      />
    </div>
  );
}
