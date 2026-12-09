import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  CreditCard,
  Eye,
  FileText,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
} from 'lucide-react';
import type {
  CustomerDetailRecord,
  CustomerListRecord,
  CustomerReceiptMethod,
  CustomerReceiptRecord,
  CustomerStatementResponse,
} from '../../../shared/types/finance';
import { formatArabicDate, formatIQD } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';

interface CustomersPageProps {
  onDataChanged: () => void;
}

export function CustomersPage({ onDataChanged }: CustomersPageProps) {
  const { store } = useAuth();
  const sym = store?.currencySymbolAr || 'د.ع';

  const [customers, setCustomers] = useState<CustomerListRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'active' | 'with_balance' | 'archived'>('active');

  // Create / Edit Customer modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerListRecord | null>(null);
  const [nameAr, setNameAr] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [creditLimit, setCreditLimit] = useState('0');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail & Statement modal
  const [detail, setDetail] = useState<CustomerDetailRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'outstanding' | 'statement' | 'receipts' | 'sales'>('outstanding');
  const [statement, setStatement] = useState<CustomerStatementResponse | null>(null);
  const [stmtFrom, setStmtFrom] = useState('');
  const [stmtTo, setStmtTo] = useState('');

  // Payment / Receipt modal
  const [payCustomer, setPayCustomer] = useState<CustomerListRecord | null>(null);
  const [payInvoices, setPayInvoices] = useState<CustomerDetailRecord['outstandingInvoices']>([]);
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<CustomerReceiptMethod>('cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState('');

  // Printable Receipt modal
  const [printReceipt, setPrintReceipt] = useState<CustomerReceiptRecord | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (filterMode === 'archived') qs.set('status', 'archived');
      else qs.set('status', 'active');
      if (filterMode === 'with_balance') qs.set('onlyWithBalance', '1');
      const res = await apiRequest<{ items: CustomerListRecord[] }>(`/api/customers?${qs.toString()}`);
      setCustomers(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة العملاء.');
    } finally {
      setLoading(false);
    }
  }, [search, filterMode]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const openCreateModal = () => {
    setEditing(null);
    setNameAr('');
    setPhone('');
    setAddress('');
    setCreditLimit('0');
    setOpeningBalance('0');
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (c: CustomerListRecord) => {
    setEditing(c);
    setNameAr(c.nameAr);
    setPhone(c.phone || '');
    setAddress(c.address || '');
    setCreditLimit(String(c.creditLimitIqd));
    setOpeningBalance(String(c.openingBalanceIqd));
    setNotes(c.notes || '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (nameAr.trim().length < 2) {
      setFormError('اسم العميل مطلوب (حرفان على الأقل).');
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await apiRequest(`/api/customers/${editing.id}`, {
          method: 'PUT',
          body: {
            nameAr: nameAr.trim(),
            phone: phone.trim() || null,
            address: address.trim() || null,
            notes: notes.trim() || null,
            creditLimitIqd: Math.max(0, Number.parseInt(creditLimit || '0', 10) || 0),
          },
        });
        setSuccessMsg('تم تحديث بيانات العميل بنجاح.');
      } else {
        await apiRequest('/api/customers', {
          method: 'POST',
          body: {
            nameAr: nameAr.trim(),
            phone: phone.trim() || null,
            address: address.trim() || null,
            notes: notes.trim() || null,
            creditLimitIqd: Math.max(0, Number.parseInt(creditLimit || '0', 10) || 0),
            openingBalanceIqd: Number.parseInt(openingBalance || '0', 10) || 0,
          },
        });
        setSuccessMsg('تم تسجيل العميل بنجاح.');
      }
      setFormOpen(false);
      await loadCustomers();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ بيانات العميل.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveToggle = async (c: CustomerListRecord) => {
    setError(null);
    try {
      await apiRequest(`/api/customers/${c.id}/archive`, {
        method: 'PATCH',
        body: { archived: c.isActive },
      });
      setSuccessMsg(c.isActive ? 'تمت أرشفة العميل.' : 'تمت استعادة العميل.');
      await loadCustomers();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة العميل.');
    }
  };

  const openDetailModal = async (c: CustomerListRecord) => {
    setError(null);
    try {
      const [det, stmt] = await Promise.all([
        apiRequest<CustomerDetailRecord>(`/api/customers/${c.id}`),
        apiRequest<CustomerStatementResponse>(`/api/customers/${c.id}/statement`),
      ]);
      setDetail(det);
      setStatement(stmt);
      setStmtFrom('');
      setStmtTo('');
      setDetailTab('outstanding');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل ملف العميل.');
    }
  };

  const refreshStatement = async () => {
    if (!detail) return;
    const qs = new URLSearchParams();
    if (stmtFrom) qs.set('fromDate', stmtFrom);
    if (stmtTo) qs.set('toDate', stmtTo);
    const stmt = await apiRequest<CustomerStatementResponse>(
      `/api/customers/${detail.id}/statement?${qs.toString()}`
    );
    setStatement(stmt);
  };

  const openPaymentModal = async (c: CustomerListRecord, presetInvoiceId?: number, presetAmount?: number) => {
    setFormError(null);
    setPayCustomer(c);
    setPayInvoiceId(presetInvoiceId ? String(presetInvoiceId) : '');
    setPayAmount(presetAmount ? String(presetAmount) : c.currentBalanceIqd > 0 ? String(c.currentBalanceIqd) : '');
    setPayMethod('cash');
    setPayRef('');
    setPayNotes('');
    setPayIdempotencyKey(`crc-${c.id}-${Date.now()}`);
    try {
      const det = await apiRequest<CustomerDetailRecord>(`/api/customers/${c.id}`);
      setPayInvoices(det.outstandingInvoices);
    } catch {
      setPayInvoices([]);
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payCustomer) return;
    setFormError(null);
    const amt = Number.parseInt(payAmount || '0', 10);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('يرجى إدخال مبلغ دفعة صحيح أكبر من صفر.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ receipt: CustomerReceiptRecord }>('/api/customers/receipts', {
        method: 'POST',
        body: {
          customerId: payCustomer.id,
          salesInvoiceId: payInvoiceId ? Number.parseInt(payInvoiceId, 10) : null,
          amountIqd: amt,
          paymentMethod: payMethod,
          referenceNumber: payRef.trim() || null,
          notes: payNotes.trim() || null,
          idempotencyKey: payIdempotencyKey || undefined,
        },
      });
      setPayCustomer(null);
      setPrintReceipt(res.receipt);
      setSuccessMsg(`تم تسجيل سند القبض ${res.receipt.receiptNumber} بنجاح.`);
      await loadCustomers();
      if (detail && detail.id === payCustomer.id) {
        await openDetailModal(payCustomer);
      }
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر تسجيل الدفعة.');
    } finally {
      setSubmitting(false);
    }
  };

  const totalReceivables = customers.reduce((s, c) => s + Math.max(0, c.currentBalanceIqd), 0);
  const withDebtCount = customers.filter((c) => c.currentBalanceIqd > 0).length;
  const totalPayments = customers.reduce((s, c) => s + c.totalPaymentsIqd, 0);

  const columns: TableColumn<CustomerListRecord>[] = [
    {
      key: 'code',
      header: 'الرمز',
      render: (c) => (
        <span dir="ltr" className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
          {c.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'اسم العميل',
      render: (c) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{c.nameAr}</p>
          {c.phone ? (
            <p dir="ltr" className="text-xs text-slate-500 dark:text-slate-400">
              {c.phone}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'limit',
      header: 'الحد الائتماني',
      render: (c) => (
        <span className="tabular-nums text-slate-600 dark:text-slate-300">
          {formatIQD(c.creditLimitIqd, { symbol: sym })}
        </span>
      ),
    },
    {
      key: 'sales',
      header: 'إجمالي المبيعات',
      render: (c) => (
        <span className="tabular-nums text-slate-700 dark:text-slate-300">
          {formatIQD(c.totalSalesIqd, { symbol: sym })}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'الرصيد المستحق',
      render: (c) => (
        <span
          className={`font-bold tabular-nums ${
            c.currentBalanceIqd > 0
              ? 'text-rose-700 dark:text-rose-400'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {formatIQD(c.currentBalanceIqd, { symbol: sym })}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'end',
      render: (c) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void openDetailModal(c)}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            الملف والكشف
          </Button>
          {c.isActive ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void openPaymentModal(c)}
              icon={<CreditCard className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              قبض دفعة
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => openEditModal(c)}>
            تعديل
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleArchiveToggle(c)}
            icon={
              c.isActive ? (
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
          >
            {c.isActive ? 'أرشفة' : 'استعادة'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة العملاء والذمم المدينة وسندات القبض
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            متابعة أرصدة العملاء والحدود الائتمانية والفواتير المستحقة وكشوفات الحساب القابلة للطباعة
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void loadCustomers()}
            loading={loading}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
          <Button
            variant="primary"
            onClick={openCreateModal}
            icon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل عميل جديد
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error" title="تنبيه">{error}</Alert> : null}
      {successMsg ? <Alert variant="success" title="تم التنفيذ">{successMsg}</Alert> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">عدد العملاء المعروضين</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {customers.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي الذمم المدينة القائمة</p>
          <p className="mt-2 font-display text-2xl font-bold text-rose-700 tabular-nums dark:text-rose-400">
            {formatIQD(totalReceivables, { symbol: sym })}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">عملاء عليهم أرصدة مستحقة</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {withDebtCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المقبوضات المحصلة</p>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
            {formatIQD(totalPayments, { symbol: sym })}
          </p>
        </Card>
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-end gap-3 border-b border-slate-100 dark:border-slate-800">
          <div className="min-w-[240px] flex-1">
            <Input
              label="بحث عن عميل"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="الاسم، الرمز، رقم الهاتف، أو العنوان..."
            />
          </div>
          <div className="w-52">
            <Select
              label="تصفية القائمة"
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as 'active' | 'with_balance' | 'archived')}
              options={[
                { value: 'active', label: 'العملاء النشطون' },
                { value: 'with_balance', label: 'عليهم ذمم مستحقة فقط' },
                { value: 'archived', label: 'العملاء المؤرشفون' },
              ]}
            />
          </div>
        </CardBody>
        <DataTable
          caption="قائمة العملاء"
          columns={columns}
          rows={customers}
          rowKey={(c) => c.id}
          loading={loading}
          emptyState={
            <EmptyState
              icon={<Users className="h-6 w-6" aria-hidden="true" />}
              title="لا يوجد عملاء مطابقون"
              description="سجّل عملاء المتجر لإدارة المبيعات الآجلة وسندات القبض وكشوفات الحساب."
              action={
                <Button variant="primary" size="sm" onClick={openCreateModal}>
                  إضافة أول عميل
                </Button>
              }
            />
          }
        />
      </Card>

      {/* Register / Edit Customer Dialog */}
      <Dialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'تعديل بيانات العميل' : 'تسجيل عميل جديد'}
        size="lg"
      >
        <form onSubmit={handleSaveCustomer} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="اسم العميل *"
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              required
            />
            <Input
              label="رقم الهاتف"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              dir="ltr"
            />
            <Input
              label={`الحد الائتماني (${sym})`}
              type="number"
              min={0}
              step="1"
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
            />
            {!editing ? (
              <Input
                label={`الرصيد الافتتاحي (${sym})`}
                type="number"
                step="1"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                helperText="موجب = ذمة على العميل، سالب = رصيد دائن للعميل"
              />
            ) : null}
          </div>
          <Input label="العنوان" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Input label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              {editing ? 'حفظ التعديلات' : 'حفظ العميل'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Record Customer Payment Dialog */}
      <Dialog
        open={Boolean(payCustomer)}
        onClose={() => setPayCustomer(null)}
        title={`تسجيل سند قبض — ${payCustomer?.nameAr ?? ''}`}
        subtitle={
          payCustomer
            ? `الرصيد المستحق الحالي: ${formatIQD(payCustomer.currentBalanceIqd, { symbol: sym })}`
            : undefined
        }
        size="lg"
      >
        <form onSubmit={handleRecordPayment} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="تخصيص الدفعة"
              value={payInvoiceId}
              onChange={(e) => {
                setPayInvoiceId(e.target.value);
                const found = payInvoices.find((i) => String(i.id) === e.target.value);
                if (found) setPayAmount(String(found.balanceDueIqd));
              }}
              options={[
                { value: '', label: 'دفعة عامة (توزيع تلقائي على أقدم الفواتير)' },
                ...payInvoices.map((inv) => ({
                  value: String(inv.id),
                  label: `${inv.invoiceNumber} — متبقي ${formatIQD(inv.balanceDueIqd, { symbol: sym })}`,
                })),
              ]}
            />
            <Input
              label={`مبلغ الدفعة (${sym}) *`}
              type="number"
              min={1}
              step="1"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />
            <Select
              label="طريقة القبض"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as CustomerReceiptMethod)}
              options={[
                { value: 'cash', label: 'نقدي (يُضاف للصندوق المفتوح)' },
                { value: 'card', label: 'بطاقة مصرفية' },
                { value: 'wallet', label: 'دفع إلكتروني / محفظة' },
                { value: 'transfer', label: 'تحويل مصرفي' },
              ]}
            />
            <Input
              label="رقم المرجع / الحوالة (اختياري)"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </div>
          <Input label="ملاحظات السند" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPayCustomer(null)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              اعتماد سند القبض
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Customer Detail & Statement Modal */}
      <Dialog
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.nameAr} (${detail.code})` : ''}
        subtitle={
          detail
            ? `الرصيد المستحق: ${formatIQD(detail.currentBalanceIqd, { symbol: sym })} · الحد الائتماني: ${formatIQD(detail.creditLimitIqd, { symbol: sym })}`
            : undefined
        }
        size="xl"
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['outstanding', `الفواتير المستحقة (${detail.outstandingInvoices.length})`],
                    ['statement', 'كشف الحساب'],
                    ['receipts', `سندات القبض (${detail.recentReceipts.length})`],
                    ['sales', `سجل المبيعات (${detail.recentSales.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    variant={detailTab === key ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setDetailTab(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void openPaymentModal(detail)}
                icon={<CreditCard className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                قبض دفعة جديدة
              </Button>
            </div>

            {detailTab === 'outstanding' ? (
              detail.outstandingInvoices.length === 0 ? (
                <EmptyState
                  icon={<FileText className="h-5 w-5" aria-hidden="true" />}
                  title="لا توجد فواتير مستحقة على العميل"
                  description="جميع فواتير هذا العميل مسددة بالكامل."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-sm">
                    <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                      <tr>
                        <th className="py-2">رقم الفاتورة</th>
                        <th className="py-2">التاريخ</th>
                        <th className="py-2">الإجمالي</th>
                        <th className="py-2">المدفوع</th>
                        <th className="py-2">المتبقي</th>
                        <th className="py-2 text-left">سداد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.outstandingInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-2 font-mono text-xs" dir="ltr">{inv.invoiceNumber}</td>
                          <td className="py-2 text-xs tabular-nums">{formatArabicDate(inv.invoiceDate)}</td>
                          <td className="py-2 tabular-nums">{formatIQD(inv.totalIqd, { symbol: sym })}</td>
                          <td className="py-2 tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatIQD(inv.paidIqd, { symbol: sym })}
                          </td>
                          <td className="py-2 font-bold tabular-nums text-rose-700 dark:text-rose-400">
                            {formatIQD(inv.balanceDueIqd, { symbol: sym })}
                          </td>
                          <td className="py-2 text-left">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void openPaymentModal(detail, inv.id, inv.balanceDueIqd)}
                            >
                              سداد
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}

            {detailTab === 'statement' && statement ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2 print:hidden">
                  <Input
                    label="من تاريخ"
                    type="date"
                    value={stmtFrom}
                    onChange={(e) => setStmtFrom(e.target.value)}
                  />
                  <Input
                    label="إلى تاريخ"
                    type="date"
                    value={stmtTo}
                    onChange={(e) => setStmtTo(e.target.value)}
                  />
                  <Button variant="secondary" size="md" onClick={() => void refreshStatement()}>
                    تطبيق الفترة
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => window.print()}
                    icon={<Printer className="h-4 w-4" aria-hidden="true" />}
                  >
                    طباعة الكشف
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                  <div>
                    <span className="text-slate-500">إجمالي المدين:</span>{' '}
                    <strong className="tabular-nums">{formatIQD(statement.totalDebitIqd, { symbol: sym })}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">إجمالي الدائن:</span>{' '}
                    <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatIQD(statement.totalCreditIqd, { symbol: sym })}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">الرصيد الختامي:</span>{' '}
                    <strong className="tabular-nums">{formatIQD(statement.closingBalanceInRangeIqd, { symbol: sym })}</strong>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                      <tr>
                        <th className="py-2">التاريخ</th>
                        <th className="py-2">الحركة</th>
                        <th className="py-2">المرجع</th>
                        <th className="py-2">مدين</th>
                        <th className="py-2">دائن</th>
                        <th className="py-2">الرصيد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {statement.entries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="py-2 tabular-nums">{entry.entryDate}</td>
                          <td className="py-2">{entry.entryTypeLabelAr}</td>
                          <td className="py-2 font-mono" dir="ltr">{entry.referenceNumber || '—'}</td>
                          <td className="py-2 tabular-nums">{entry.debitIqd > 0 ? formatIQD(entry.debitIqd, { symbol: sym }) : '—'}</td>
                          <td className="py-2 tabular-nums text-emerald-700 dark:text-emerald-400">
                            {entry.creditIqd > 0 ? formatIQD(entry.creditIqd, { symbol: sym }) : '—'}
                          </td>
                          <td className="py-2 font-semibold tabular-nums">
                            {formatIQD(entry.balanceAfterIqd, { symbol: sym })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {detailTab === 'receipts' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2">رقم السند</th>
                      <th className="py-2">التاريخ</th>
                      <th className="py-2">المبلغ</th>
                      <th className="py-2">الطريقة</th>
                      <th className="py-2 text-left">طباعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detail.recentReceipts.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 font-mono" dir="ltr">{r.receiptNumber}</td>
                        <td className="py-2 tabular-nums">{r.receiptDate}</td>
                        <td className="py-2 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatIQD(r.amountIqd, { symbol: sym })}
                        </td>
                        <td className="py-2">{r.paymentMethodLabelAr}</td>
                        <td className="py-2 text-left">
                          <Button variant="secondary" size="sm" onClick={() => setPrintReceipt(r)}>
                            سند قبض
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {detailTab === 'sales' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2">رقم الفاتورة</th>
                      <th className="py-2">التاريخ</th>
                      <th className="py-2">الإجمالي</th>
                      <th className="py-2">المدفوع</th>
                      <th className="py-2">المتبقي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detail.recentSales.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 font-mono" dir="ltr">{s.invoiceNumber}</td>
                        <td className="py-2 tabular-nums">{formatArabicDate(s.invoiceDate)}</td>
                        <td className="py-2 tabular-nums">{formatIQD(s.totalIqd, { symbol: sym })}</td>
                        <td className="py-2 tabular-nums">{formatIQD(s.paidIqd, { symbol: sym })}</td>
                        <td className="py-2 tabular-nums">{formatIQD(s.balanceDueIqd, { symbol: sym })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Printable Customer Receipt Dialog */}
      <Dialog
        open={Boolean(printReceipt)}
        onClose={() => setPrintReceipt(null)}
        title={`سند قبض رقم ${printReceipt?.receiptNumber ?? ''}`}
        subtitle={store?.storeName}
        footer={
          <div className="flex items-center gap-2 print:hidden">
            <Button variant="secondary" onClick={() => setPrintReceipt(null)}>
              إغلاق
            </Button>
            <Button
              variant="primary"
              onClick={() => window.print()}
              icon={<Printer className="h-4 w-4" aria-hidden="true" />}
            >
              طباعة سند القبض
            </Button>
          </div>
        }
      >
        {printReceipt ? (
          <div className="space-y-3 rounded-lg border border-slate-200 p-4 text-sm dark:border-slate-800">
            <div className="border-b border-slate-200 pb-3 text-center dark:border-slate-800">
              <h3 className="font-display text-base font-bold">{store?.storeName}</h3>
              <p className="text-xs text-slate-500">سند قبض مالي من عميل</p>
            </div>
            <dl className="space-y-2">
              <div className="flex justify-between">
                <dt className="text-slate-500">رقم السند:</dt>
                <dd dir="ltr" className="font-mono font-semibold">{printReceipt.receiptNumber}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">التاريخ:</dt>
                <dd className="tabular-nums">{printReceipt.receiptDate}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">استلمنا من العميل:</dt>
                <dd className="font-semibold">{printReceipt.customerNameAr} ({printReceipt.customerCode})</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">المبلغ المقبوض:</dt>
                <dd className="font-display text-base font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {formatIQD(printReceipt.amountIqd, { symbol: sym })}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">طريقة الدفع:</dt>
                <dd>{printReceipt.paymentMethodLabelAr}</dd>
              </div>
              {printReceipt.salesInvoiceNumber ? (
                <div className="flex justify-between">
                  <dt className="text-slate-500">مخصص للفاتورة:</dt>
                  <dd dir="ltr" className="font-mono">{printReceipt.salesInvoiceNumber}</dd>
                </div>
              ) : null}
              {printReceipt.customerBalanceAfterIqd !== null ? (
                <div className="flex justify-between border-t border-slate-200 pt-2 dark:border-slate-800">
                  <dt className="text-slate-500">الرصيد المتبقي بعد السند:</dt>
                  <dd className="font-bold tabular-nums">
                    {formatIQD(printReceipt.customerBalanceAfterIqd, { symbol: sym })}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between text-xs text-slate-500">
                <dt>المستلم:</dt>
                <dd>{printReceipt.actorNameAr}</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
