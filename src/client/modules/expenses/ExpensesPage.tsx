import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Ban,
  FolderPlus,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import type {
  ExpenseCategoryRecord,
  ExpensePaymentMethod,
  ExpenseRecord,
} from '../../../shared/types/finance';
import { formatIQD } from '../../../shared/utils/formatters';
import { apiRequest, getAuthToken } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';

interface ExpensesPageProps {
  onDataChanged: () => void;
}

export function ExpensesPage({ onDataChanged }: ExpensesPageProps) {
  const { store } = useAuth();
  const sym = store?.currencySymbolAr || 'د.ع';

  const [categories, setCategories] = useState<ExpenseCategoryRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [filterCatId, setFilterCatId] = useState('');
  const [filterMethod, setFilterMethod] = useState<'all' | ExpensePaymentMethod>('all');
  const [filterStatus, setFilterStatus] = useState<'posted' | 'all' | 'void'>('posted');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Add Expense Modal
  const [addOpen, setAddOpen] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [amountIqd, setAmountIqd] = useState('');
  const [expenseDate, setExpenseDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<{
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
    dataBase64: string;
    originalName: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Categories Modal
  const [catOpen, setCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  // Void Modal
  const [voidTarget, setVoidTarget] = useState<ExpenseRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (filterCatId) qs.set('categoryId', filterCatId);
      if (filterMethod !== 'all') qs.set('paymentMethod', filterMethod);
      qs.set('status', filterStatus);
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);

      const [catRes, expRes] = await Promise.all([
        apiRequest<{ items: ExpenseCategoryRecord[] }>('/api/expenses/categories?includeInactive=1'),
        apiRequest<{ items: ExpenseRecord[] }>(`/api/expenses?${qs.toString()}`),
      ]);
      setCategories(catRes.items);
      setExpenses(expRes.items);
      if (!categoryId && catRes.items.length > 0) {
        const firstActive = catRes.items.find((c) => c.isActive);
        if (firstActive) setCategoryId(String(firstActive.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المصروفات.');
    } finally {
      setLoading(false);
    }
  }, [search, filterCatId, filterMethod, filterStatus, fromDate, toDate, categoryId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAttachmentPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setAttachment(null);
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setFormError('صيغة المرفق المسموح بها هي PDF أو PNG أو JPG أو WEBP فقط.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setFormError('حجم المرفق يجب ألا يتجاوز 4 ميغابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachment({
          mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf',
          dataBase64: reader.result,
          originalName: file.name,
        });
        setFormError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateExpense = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const catNum = Number.parseInt(categoryId, 10);
    const amt = Number.parseInt(amountIqd || '0', 10);
    if (!catNum) {
      setFormError('يرجى اختيار تصنيف المصروف.');
      return;
    }
    if (descriptionAr.trim().length < 2) {
      setFormError('يرجى إدخال وصف واضح للمصروف.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: {
          categoryId: catNum,
          descriptionAr: descriptionAr.trim(),
          amountIqd: amt,
          expenseDate: expenseDate || undefined,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || null,
          notes: notes.trim() || null,
          attachment: attachment || null,
        },
      });
      setAddOpen(false);
      setDescriptionAr('');
      setAmountIqd('');
      setReferenceNumber('');
      setNotes('');
      setAttachment(null);
      setSuccessMsg('تم تسجيل المصروف التشغيلي بنجاح.');
      await loadData();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر تسجيل المصروف.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (newCatName.trim().length < 2) {
      setFormError('اسم التصنيف يجب أن يكون حرفين على الأقل.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/expenses/categories', {
        method: 'POST',
        body: { nameAr: newCatName.trim(), descriptionAr: newCatDesc.trim() || null },
      });
      setNewCatName('');
      setNewCatDesc('');
      setSuccessMsg('تمت إضافة التصنيف المخصص بنجاح.');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر إضافة التصنيف.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoidExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setFormError(null);
    if (voidReason.trim().length < 3) {
      setFormError('يرجى إدخال سبب الإلغاء (3 أحرف على الأقل).');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/api/expenses/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reasonAr: voidReason.trim() },
      });
      setVoidTarget(null);
      setVoidReason('');
      setSuccessMsg('تم إلغاء المصروف وعكس أثره النقدي إن كانت الوردية مفتوحة.');
      await loadData();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر إلغاء المصروف.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadAttachment = async (exp: ExpenseRecord) => {
    if (!exp.attachmentUrl) return;
    try {
      const token = getAuthToken();
      const resp = await fetch(exp.attachmentUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('تعذر تحميل المرفق.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exp.attachmentOriginalName || `${exp.expenseNumber}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل المرفق.');
    }
  };

  const postedExpenses = expenses.filter((e) => e.status === 'posted');
  const totalPosted = postedExpenses.reduce((s, e) => s + e.amountIqd, 0);
  const cashPosted = postedExpenses
    .filter((e) => e.paymentMethod === 'cash')
    .reduce((s, e) => s + e.amountIqd, 0);
  const nonCashPosted = totalPosted - cashPosted;

  const columns: TableColumn<ExpenseRecord>[] = [
    {
      key: 'num',
      header: 'رقم السند',
      render: (e) => (
        <span dir="ltr" className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
          {e.expenseNumber}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (e) => <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{e.expenseDate}</span>,
    },
    {
      key: 'cat',
      header: 'التصنيف والبيان',
      render: (e) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{e.categoryNameAr}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{e.descriptionAr}</p>
        </div>
      ),
    },
    {
      key: 'method',
      header: 'طريقة الدفع',
      render: (e) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">{e.paymentMethodLabelAr}</span>
      ),
    },
    {
      key: 'amount',
      header: 'المبلغ',
      render: (e) => (
        <span
          className={`font-bold tabular-nums ${
            e.status === 'void'
              ? 'text-slate-400 line-through'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {formatIQD(e.amountIqd, { symbol: sym })}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'المسجّل',
      render: (e) => <span className="text-xs text-slate-500 dark:text-slate-400">{e.actorNameAr}</span>,
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'end',
      render: (e) => (
        <div className="flex items-center justify-end gap-1.5">
          {e.attachmentUrl ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleDownloadAttachment(e)}
              icon={<Paperclip className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              مرفق
            </Button>
          ) : null}
          {e.status === 'posted' ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setFormError(null);
                setVoidReason('');
                setVoidTarget(e);
              }}
              icon={<Ban className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />}
            >
              إلغاء
            </Button>
          ) : (
            <span className="text-xs text-rose-600 dark:text-rose-400">ملغى</span>
          )}
        </div>
      ),
    },
  ];

  const activeCategories = categories.filter((c) => c.isActive);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المصروفات التشغيلية
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            توثيق المصروفات اليومية (إيجار، كهرباء، ماء، رواتب، نقل، صيانة) بشكل منفصل عن مشتريات المخزون
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void loadData()}
            loading={loading}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setFormError(null);
              setCatOpen(true);
            }}
            icon={<FolderPlus className="h-4 w-4" aria-hidden="true" />}
          >
            التصنيفات ({categories.length})
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setFormError(null);
              setAddOpen(true);
            }}
            icon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل مصروف جديد
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error" title="تنبيه">{error}</Alert> : null}
      {successMsg ? <Alert variant="success" title="تم التنفيذ">{successMsg}</Alert> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المصروفات المعتمدة</p>
          <p className="mt-2 font-display text-2xl font-bold text-rose-700 tabular-nums dark:text-rose-400">
            {formatIQD(totalPosted, { symbol: sym })}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">{postedExpenses.length} سند مصروف</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">مصروفات نقدية (من الصندوق)</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatIQD(cashPosted, { symbol: sym })}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">تحويلات وبطاقات مصرفية</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatIQD(nonCashPosted, { symbol: sym })}
          </p>
        </Card>
      </div>

      <Card>
        <CardBody className="grid grid-cols-1 gap-3 border-b border-slate-100 sm:grid-cols-2 lg:grid-cols-6 dark:border-slate-800">
          <div className="lg:col-span-2">
            <Input
              label="بحث"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="رقم السند، الوصف، التصنيف..."
            />
          </div>
          <Select
            label="التصنيف"
            value={filterCatId}
            onChange={(e) => setFilterCatId(e.target.value)}
            options={[
              { value: '', label: 'جميع التصنيفات' },
              ...categories.map((c) => ({ value: String(c.id), label: c.nameAr })),
            ]}
          />
          <Select
            label="طريقة الدفع"
            value={filterMethod}
            onChange={(e) => setFilterMethod(e.target.value as 'all' | ExpensePaymentMethod)}
            options={[
              { value: 'all', label: 'الكل' },
              { value: 'cash', label: 'نقدي من الصندوق' },
              { value: 'transfer', label: 'تحويل مصرفي' },
              { value: 'card', label: 'بطاقة مصرفية' },
            ]}
          />
          <Input label="من تاريخ" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <Input label="إلى تاريخ" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </CardBody>

        <DataTable
          caption="سجل المصروفات التشغيلية"
          columns={columns}
          rows={expenses}
          rowKey={(e) => e.id}
          loading={loading}
          emptyState={
            <EmptyState
              icon={<Wallet className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد مصروفات مسجلة"
              description="سجّل مصروفات التشغيل مثل الكهرباء والإيجار والرواتب لحساب الربح التشغيلي بدقة."
              action={
                <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                  تسجيل أول مصروف
                </Button>
              }
            />
          }
        />
      </Card>

      {/* Add Expense Dialog */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="تسجيل مصروف تشغيلي جديد"
        subtitle="المصروف النقدي يُخصم تلقائياً من وردية الصندوق المفتوحة"
        size="lg"
      >
        <form onSubmit={handleCreateExpense} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="تصنيف المصروف *"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              options={activeCategories.map((c) => ({ value: String(c.id), label: c.nameAr }))}
            />
            <Input
              label={`المبلغ (${sym}) *`}
              type="number"
              min={1}
              step="1"
              value={amountIqd}
              onChange={(e) => setAmountIqd(e.target.value)}
              required
            />
            <Select
              label="طريقة الدفع *"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              options={[
                { value: 'cash', label: 'نقدي من الصندوق' },
                { value: 'transfer', label: 'تحويل مصرفي' },
                { value: 'card', label: 'بطاقة مصرفية' },
              ]}
            />
            <Input
              label="تاريخ المصروف"
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              helperText="اتركه فارغاً لتاريخ اليوم"
            />
          </div>
          <Input
            label="بيان / وصف المصروف *"
            value={descriptionAr}
            onChange={(e) => setDescriptionAr(e.target.value)}
            placeholder="مثال: فاتورة المولدة الكهربائية لشهر كانون الأول"
            required
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="رقم الفاتورة / المرجع (اختياري)"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
            />
            <div className="space-y-1.5">
              <label
                htmlFor="expense-attachment-file"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                مرفق داعم (PDF / صورة — حد 4MB)
              </label>
              <input
                id="expense-attachment-file"
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={handleAttachmentPick}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              />
              {attachment ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  تم إرفاق: {attachment.originalName}
                </p>
              ) : null}
            </div>
          </div>
          <Input label="ملاحظات إضافية" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              حفظ المصروف
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Manage Categories Dialog */}
      <Dialog
        open={catOpen}
        onClose={() => setCatOpen(false)}
        title="تصنيفات المصروفات"
        subtitle="التصنيفات الأساسية السبعة والتصنيفات المخصصة"
        size="lg"
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateCategory} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {formError ? (
              <div className="sm:col-span-3">
                <Alert variant="error" title="خطأ">{formError}</Alert>
              </div>
            ) : null}
            <Input
              label="اسم تصنيف جديد"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="مثال: ضيافة ونظافة"
              required
            />
            <Input
              label="وصف مختصر"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
            />
            <div className="flex items-end">
              <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                إضافة تصنيف
              </Button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{c.nameAr}</p>
                  {c.descriptionAr ? (
                    <p className="text-xs text-slate-500">{c.descriptionAr}</p>
                  ) : null}
                </div>
                <div className="text-left text-xs tabular-nums text-slate-600 dark:text-slate-400">
                  <p>{c.expensesCount} مصروف</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {formatIQD(c.totalAmountIqd, { symbol: sym })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Dialog>

      {/* Void Expense Dialog */}
      <Dialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={`إلغاء المصروف ${voidTarget?.expenseNumber ?? ''}`}
        subtitle="سيتم استبعاد المصروف من الحسابات وعكس أثره النقدي إن كانت الوردية ما تزال مفتوحة"
      >
        <form onSubmit={handleVoidExpense} noValidate className="space-y-4">
          {formError ? <Alert variant="error" title="خطأ">{formError}</Alert> : null}
          <Input
            label="سبب الإلغاء *"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="مثال: تكرار تسجيل سند المصروف بالخطأ"
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setVoidTarget(null)}>
              تراجع
            </Button>
            <Button type="submit" variant="danger" loading={submitting}>
              تأكيد الإلغاء
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
