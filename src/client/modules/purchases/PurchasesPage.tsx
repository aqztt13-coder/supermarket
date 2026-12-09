import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Eye,
  FileText,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Wallet,
} from 'lucide-react';
import type { ProductListItem } from '../../../shared/types/catalog';
import {
  PURCHASE_DISPLAY_STATUS_LABELS_AR,
  type PurchaseDisplayStatus,
  type PurchaseInvoiceDetailRecord,
  type PurchaseInvoiceListItem,
  type PurchaseReturnRecord,
  type SupplierListItem,
  type SupplierPaymentRecord,
} from '../../../shared/types/purchasing';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { PaymentVoucherDialog } from '../suppliers/PaymentVoucherDialog';
import { SupplierPaymentDialog } from '../suppliers/SupplierPaymentDialog';
import { PurchaseInvoiceDetailsView } from './PurchaseInvoiceDetailsView';
import { PurchaseInvoiceFormView } from './PurchaseInvoiceFormView';
import { PurchaseReportsTab } from './PurchaseReportsTab';

interface PurchasesPageProps {
  onDataChanged?: () => void;
}

type ActiveTab = 'invoices' | 'returns' | 'payments' | 'reports';

type SubView =
  | { kind: 'workspace' }
  | { kind: 'create' }
  | { kind: 'edit'; invoice: PurchaseInvoiceDetailRecord }
  | { kind: 'details'; invoiceId: number };

export function PurchasesPage({ onDataChanged }: PurchasesPageProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('invoices');
  const [subView, setSubView] = useState<SubView>({ kind: 'workspace' });

  // Reference master lists
  const [suppliers, setSuppliers] = useState<SupplierListItem[]>([]);
  const [products, setProducts] = useState<ProductListItem[]>([]);

  // Invoices state
  const [invoices, setInvoices] = useState<PurchaseInvoiceListItem[]>([]);
  const [invSearch, setInvSearch] = useState('');
  const [invSupplierId, setInvSupplierId] = useState('');
  const [invStatus, setInvStatus] = useState<PurchaseDisplayStatus | 'all'>('all');
  const [invFromDate, setInvFromDate] = useState('');
  const [invToDate, setInvToDate] = useState('');
  const [invLoading, setInvLoading] = useState(true);

  // Returns state
  const [returns, setReturns] = useState<PurchaseReturnRecord[]>([]);
  const [retSearch, setRetSearch] = useState('');
  const [retLoading, setRetLoading] = useState(false);

  // Payments state
  const [payments, setPayments] = useState<SupplierPaymentRecord[]>([]);
  const [paySearch, setPaySearch] = useState('');
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payLoading, setPayLoading] = useState(false);

  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [voucherPayment, setVoucherPayment] = useState<SupplierPaymentRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMasterLists = useCallback(async () => {
    try {
      const [supRes, prodRes] = await Promise.all([
        apiRequest<{ items: SupplierListItem[] }>('/api/suppliers?status=active'),
        apiRequest<{ items: ProductListItem[] }>('/api/products?status=active'),
      ]);
      setSuppliers(supRes.items);
      setProducts(prodRes.items);
    } catch {
      // Master lists will retry when workspace reloads
    }
  }, []);

  useEffect(() => {
    void loadMasterLists();
  }, [loadMasterLists]);

  const loadInvoices = useCallback(async () => {
    setInvLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (invSearch.trim()) params.set('search', invSearch.trim());
      if (invSupplierId) params.set('supplierId', invSupplierId);
      params.set('status', invStatus);
      if (invFromDate) params.set('fromDate', invFromDate);
      if (invToDate) params.set('toDate', invToDate);
      const res = await apiRequest<{ items: PurchaseInvoiceListItem[] }>(
        `/api/purchases/invoices?${params.toString()}`
      );
      setInvoices(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل فواتير المشتريات.');
    } finally {
      setInvLoading(false);
    }
  }, [invSearch, invSupplierId, invStatus, invFromDate, invToDate]);

  const loadReturns = useCallback(async () => {
    setRetLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (retSearch.trim()) params.set('search', retSearch.trim());
      const res = await apiRequest<{ items: PurchaseReturnRecord[] }>(
        `/api/purchases/returns?${params.toString()}`
      );
      setReturns(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل مرتجعات المشتريات.');
    } finally {
      setRetLoading(false);
    }
  }, [retSearch]);

  const loadPayments = useCallback(async () => {
    setPayLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (paySearch.trim()) params.set('search', paySearch.trim());
      if (paySupplierId) params.set('supplierId', paySupplierId);
      const res = await apiRequest<{ items: SupplierPaymentRecord[] }>(
        `/api/supplier-payments?${params.toString()}`
      );
      setPayments(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل مدفوعات الموردين.');
    } finally {
      setPayLoading(false);
    }
  }, [paySearch, paySupplierId]);

  useEffect(() => {
    if (subView.kind !== 'workspace') return;
    const timer = window.setTimeout(() => {
      if (activeTab === 'invoices') void loadInvoices();
      else if (activeTab === 'returns') void loadReturns();
      else if (activeTab === 'payments') void loadPayments();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeTab, subView.kind, loadInvoices, loadReturns, loadPayments]);

  const notifyAllChanged = () => {
    void loadMasterLists();
    void loadInvoices();
    void loadReturns();
    void loadPayments();
    onDataChanged?.();
  };

  if (subView.kind === 'create' || subView.kind === 'edit') {
    return (
      <PurchaseInvoiceFormView
        suppliers={suppliers}
        products={products}
        editingInvoice={subView.kind === 'edit' ? subView.invoice : null}
        onCancel={() => setSubView({ kind: 'workspace' })}
        onSaved={(saved) => {
          notifyAllChanged();
          setSubView({ kind: 'details', invoiceId: saved.id });
        }}
      />
    );
  }

  if (subView.kind === 'details') {
    return (
      <PurchaseInvoiceDetailsView
        invoiceId={subView.invoiceId}
        suppliers={suppliers}
        onBack={() => {
          setSubView({ kind: 'workspace' });
          void loadInvoices();
        }}
        onEditDraft={(invoice) => setSubView({ kind: 'edit', invoice })}
        onDeletedDraft={() => {
          setSubView({ kind: 'workspace' });
          notifyAllChanged();
        }}
        onDataChanged={notifyAllChanged}
      />
    );
  }

  const invoiceColumns: TableColumn<PurchaseInvoiceListItem>[] = [
    {
      key: 'number',
      header: 'رقم الفاتورة',
      render: (row) => (
        <div>
          <button
            type="button"
            onClick={() => setSubView({ kind: 'details', invoiceId: row.id })}
            className="font-mono text-xs font-semibold text-slate-900 hover:text-[#0D9488] dark:text-slate-100 dark:hover:text-[#14B8A6] cursor-pointer"
            dir="ltr"
          >
            {row.invoiceNumber}
          </button>
          {row.supplierInvoiceNumber ? (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              مرجع:{' '}
              <span className="font-mono" dir="ltr">
                {row.supplierInvoiceNumber}
              </span>
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'المورد',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{row.supplierNameAr}</p>
          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
            {row.supplierCode}
          </span>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (row) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {row.invoiceDate}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (row) => (
        <span
          className={`text-xs font-semibold ${
            row.displayStatus === 'paid'
              ? 'text-teal-700 dark:text-teal-400'
              : row.displayStatus === 'cancelled'
                ? 'text-rose-700 dark:text-rose-400'
                : row.displayStatus === 'draft'
                  ? 'text-slate-500 dark:text-slate-400'
                  : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          {row.displayStatusLabelAr}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'الإجمالي',
      align: 'end',
      render: (row) => <span className="tabular-nums font-semibold">{formatIQD(row.totalIqd)}</span>,
    },
    {
      key: 'paid',
      header: 'المدفوع',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums text-teal-700 dark:text-teal-400">
          {formatIQD(row.paidIqd)}
        </span>
      ),
    },
    {
      key: 'due',
      header: 'المتبقي',
      align: 'end',
      render: (row) => (
        <span
          className={`tabular-nums font-semibold ${
            row.balanceDueIqd > 0
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {formatIQD(row.balanceDueIqd)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'عرض',
      align: 'center',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSubView({ kind: 'details', invoiceId: row.id })}
          icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          التفاصيل
        </Button>
      ),
    },
  ];

  const returnColumns: TableColumn<PurchaseReturnRecord>[] = [
    {
      key: 'num',
      header: 'رقم المرتجع',
      render: (r) => (
        <span className="font-mono text-xs font-semibold" dir="ltr">
          {r.returnNumber}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: 'الفاتورة الأصلية',
      render: (r) => (
        <button
          type="button"
          onClick={() => setSubView({ kind: 'details', invoiceId: r.purchaseInvoiceId })}
          className="font-mono text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
          dir="ltr"
        >
          {r.purchaseInvoiceNumber}
        </button>
      ),
    },
    {
      key: 'supplier',
      header: 'المورد',
      render: (r) => <span className="text-xs font-medium">{r.supplierNameAr}</span>,
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (r) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {r.returnDate}
        </span>
      ),
    },
    {
      key: 'items',
      header: 'الأصناف المرتجعة',
      render: (r) => (
        <div className="space-y-0.5 text-xs">
          {r.items.map((item) => (
            <p key={item.id}>
              {item.productNameAr} ({formatQuantity(item.enteredQuantity, item.unitSymbolAr)})
            </p>
          ))}
        </div>
      ),
    },
    {
      key: 'settlement',
      header: 'التسوية والسبب',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium">{r.settlementLabelAr}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.reasonAr}</p>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'قيمة المرتجع',
      align: 'end',
      render: (r) => (
        <span className="tabular-nums font-semibold text-rose-700 dark:text-rose-400">
          {formatIQD(r.totalIqd)}
        </span>
      ),
    },
  ];

  const paymentColumns: TableColumn<SupplierPaymentRecord>[] = [
    {
      key: 'num',
      header: 'رقم السند',
      render: (r) => (
        <span className="font-mono text-xs font-semibold" dir="ltr">
          {r.paymentNumber}
        </span>
      ),
    },
    {
      key: 'supplier',
      header: 'المورد',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{r.supplierNameAr}</p>
          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
            {r.supplierCode}
          </span>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (r) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {r.paymentDate}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: 'الفاتورة',
      render: (r) =>
        r.purchaseInvoiceNumber && r.purchaseInvoiceId ? (
          <button
            type="button"
            onClick={() => setSubView({ kind: 'details', invoiceId: r.purchaseInvoiceId! })}
            className="font-mono text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
            dir="ltr"
          >
            {r.purchaseInvoiceNumber}
          </button>
        ) : (
          <span className="text-xs text-slate-500">على الحساب العام</span>
        ),
    },
    {
      key: 'method',
      header: 'الطريقة والمرجع',
      render: (r) => (
        <div className="text-xs">
          <p>{r.paymentMethodLabelAr}</p>
          {r.referenceNumber ? (
            <p className="font-mono text-[11px] text-slate-500" dir="ltr">
              {r.referenceNumber}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <span
          className={`text-xs font-semibold ${
            r.status === 'posted'
              ? 'text-teal-700 dark:text-teal-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {r.status === 'posted' ? 'معتمد' : 'معكوس'}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'المبلغ',
      align: 'end',
      render: (r) => (
        <span className="tabular-nums font-semibold text-teal-700 dark:text-teal-400">
          {formatIQD(r.amountIqd)}
        </span>
      ),
    },
    {
      key: 'voucher',
      header: 'سند الدفع',
      align: 'center',
      render: (r) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setVoucherPayment(r)}
          icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          السند
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المشتريات والتوريد
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            فواتير المشتريات، المرتجعات، مدفوعات الموردين، وتقارير الأسعار التاريخية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => setPaymentDialogOpen(true)}
            disabled={suppliers.length === 0}
            icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل دفعة لمورد
          </Button>
          <Button
            variant="primary"
            onClick={() => setSubView({ kind: 'create' })}
            disabled={suppliers.length === 0 || products.length === 0}
            icon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            فاتورة مشتريات جديدة
          </Button>
        </div>
      </div>

      {suppliers.length === 0 ? (
        <Alert variant="info">
          لإنشاء فاتورة مشتريات جديدة، يرجى إضافة مورد واحد على الأقل من قسم «الموردون».
        </Alert>
      ) : products.length === 0 ? (
        <Alert variant="info">
          لإنشاء فاتورة مشتريات جديدة، يرجى إضافة منتج واحد على الأقل من قسم «المنتجات».
        </Alert>
      ) : null}

      {/* Top Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            { id: 'invoices', label: 'فواتير المشتريات', icon: FileText },
            { id: 'returns', label: 'مرتجعات المشتريات', icon: RotateCcw },
            { id: 'payments', label: 'مدفوعات الموردين', icon: Wallet },
            { id: 'reports', label: 'تقارير المشتريات والأسعار', icon: BarChart3 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                active
                  ? 'border-[#0D9488] text-[#0D9488]'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {activeTab === 'invoices' ? (
        <Card>
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 dark:border-slate-800 md:grid-cols-5">
            <Input
              label="بحث في الفواتير"
              value={invSearch}
              onChange={(e) => setInvSearch(e.target.value)}
              placeholder="رقم الفاتورة، مرجع المورد، أو الاسم..."
              leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            />
            <Select
              label="المورد"
              value={invSupplierId}
              onChange={(e) => setInvSupplierId(e.target.value)}
              options={[
                { value: '', label: 'جميع الموردين' },
                ...suppliers.map((s) => ({
                  value: String(s.id),
                  label: `${s.nameAr} (${s.code})`,
                })),
              ]}
            />
            <Select
              label="الحالة"
              value={invStatus}
              onChange={(e) => setInvStatus(e.target.value as PurchaseDisplayStatus | 'all')}
              options={[
                { value: 'all', label: 'جميع الحالات' },
                ...(
                  Object.entries(PURCHASE_DISPLAY_STATUS_LABELS_AR) as Array<
                    [PurchaseDisplayStatus, string]
                  >
                ).map(([value, label]) => ({ value, label })),
              ]}
            />
            <Input
              label="من تاريخ"
              type="date"
              dir="ltr"
              className="text-right"
              value={invFromDate}
              onChange={(e) => setInvFromDate(e.target.value)}
            />
            <Input
              label="إلى تاريخ"
              type="date"
              dir="ltr"
              className="text-right"
              value={invToDate}
              onChange={(e) => setInvToDate(e.target.value)}
            />
          </div>

          <DataTable
            columns={invoiceColumns}
            rows={invoices}
            rowKey={(r) => r.id}
            loading={invLoading}
            caption="جدول فواتير المشتريات"
            emptyState={
              <EmptyState
                icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد فواتير مشتريات مطابقة"
                description="أنشئ فاتورة مشتريات جديدة لاستلام البضاعة وتحديث المخزون ومتوسط التكلفة تلقائياً."
                action={
                  suppliers.length > 0 && products.length > 0 ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setSubView({ kind: 'create' })}
                      icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    >
                      فاتورة مشتريات جديدة
                    </Button>
                  ) : null
                }
              />
            }
          />
        </Card>
      ) : activeTab === 'returns' ? (
        <Card>
          <div className="border-b border-slate-100 p-4 dark:border-slate-800">
            <div className="max-w-md">
              <Input
                label="بحث في مرتجعات المشتريات"
                value={retSearch}
                onChange={(e) => setRetSearch(e.target.value)}
                placeholder="رقم المرتجع، رقم الفاتورة، اسم المورد، أو السبب..."
                leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
          </div>
          <DataTable
            columns={returnColumns}
            rows={returns}
            rowKey={(r) => r.id}
            loading={retLoading}
            caption="جدول مرتجعات المشتريات"
            emptyState={
              <EmptyState
                icon={<RotateCcw className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد مرتجعات مشتريات"
                description="لإنشاء مرتجع مشتريات، افتح تفاصيل أي فاتورة مشتريات مؤكدة واضغط على «إنشاء مرتجع مشتريات»."
              />
            }
          />
        </Card>
      ) : activeTab === 'payments' ? (
        <Card>
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 dark:border-slate-800 md:grid-cols-3">
            <Input
              label="بحث في سندات الدفع"
              value={paySearch}
              onChange={(e) => setPaySearch(e.target.value)}
              placeholder="رقم السند، المورد، رقم الفاتورة، أو المرجع..."
              leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            />
            <Select
              label="المورد"
              value={paySupplierId}
              onChange={(e) => setPaySupplierId(e.target.value)}
              options={[
                { value: '', label: 'جميع الموردين' },
                ...suppliers.map((s) => ({
                  value: String(s.id),
                  label: `${s.nameAr} (${s.code})`,
                })),
              ]}
            />
          </div>
          <DataTable
            columns={paymentColumns}
            rows={payments}
            rowKey={(r) => r.id}
            loading={payLoading}
            caption="جدول مدفوعات الموردين"
            emptyState={
              <EmptyState
                icon={<Wallet className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد مدفوعات مسجلة للموردين"
                description="سجّل دفعات الموردين هنا لإصدار سندات دفع قابلة للطباعة وتحديث أرصدة الموردين."
              />
            }
          />
        </Card>
      ) : (
        <PurchaseReportsTab suppliers={suppliers} />
      )}

      <SupplierPaymentDialog
        open={paymentDialogOpen}
        onClose={() => setPaymentDialogOpen(false)}
        suppliers={suppliers}
        onRecorded={(created) => {
          notifyAllChanged();
          setVoucherPayment(created);
        }}
      />

      <PaymentVoucherDialog payment={voucherPayment} onClose={() => setVoucherPayment(null)} />
    </div>
  );
}
