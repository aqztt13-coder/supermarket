import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Truck,
  Wallet,
} from 'lucide-react';
import type { SupplierListItem, SupplierPaymentRecord } from '../../../shared/types/purchasing';
import { formatIQD, parseIQDToInteger } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { PaymentVoucherDialog } from './PaymentVoucherDialog';
import { SupplierDetailsView } from './SupplierDetailsView';
import { SupplierPaymentDialog } from './SupplierPaymentDialog';
import { SupplierStatementView } from './SupplierStatementView';

interface SuppliersPageProps {
  onDataChanged?: () => void;
}

type ViewMode =
  | { kind: 'list' }
  | { kind: 'details'; supplierId: number }
  | { kind: 'statement'; supplierId: number };

interface SupplierFormState {
  code: string;
  nameAr: string;
  companyName: string;
  contactPerson: string;
  phone: string;
  secondaryPhone: string;
  address: string;
  taxNumber: string;
  openingBalanceRaw: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  code: '',
  nameAr: '',
  companyName: '',
  contactPerson: '',
  phone: '',
  secondaryPhone: '',
  address: '',
  taxNumber: '',
  openingBalanceRaw: '0',
  notes: '',
};

export function SuppliersPage({ onDataChanged }: SuppliersPageProps) {
  const [suppliers, setSuppliers] = useState<SupplierListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'owed' | 'credit' | 'settled'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>({ kind: 'list' });

  // Create / Edit Dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierListItem | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Payment & Voucher Dialogs
  const [paymentSupplierId, setPaymentSupplierId] = useState<number | undefined>(undefined);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [voucherPayment, setVoucherPayment] = useState<SupplierPaymentRecord | null>(null);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      params.set('status', statusFilter);
      params.set('balance', balanceFilter);
      const res = await apiRequest<{ items: SupplierListItem[] }>(
        `/api/suppliers?${params.toString()}`
      );
      setSuppliers(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الموردين.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, balanceFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSuppliers();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadSuppliers]);

  const kpis = useMemo(() => {
    const totalCount = suppliers.length;
    const totalPayable = suppliers.reduce(
      (sum, s) => sum + (s.currentBalanceIqd > 0 ? s.currentBalanceIqd : 0),
      0
    );
    const totalPurchases = suppliers.reduce((sum, s) => sum + s.totalPurchasesIqd, 0);
    const totalPayments = suppliers.reduce((sum, s) => sum + s.totalPaymentsIqd, 0);
    return { totalCount, totalPayable, totalPurchases, totalPayments };
  }, [suppliers]);

  const openCreateDialog = () => {
    setEditingSupplier(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (supplier: SupplierListItem) => {
    setEditingSupplier(supplier);
    setForm({
      code: supplier.code,
      nameAr: supplier.nameAr,
      companyName: supplier.companyName ?? '',
      contactPerson: supplier.contactPerson ?? '',
      phone: supplier.phone ?? '',
      secondaryPhone: supplier.secondaryPhone ?? '',
      address: supplier.address ?? '',
      taxNumber: supplier.taxNumber ?? '',
      openingBalanceRaw: String(supplier.openingBalanceIqd),
      notes: supplier.notes ?? '',
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSaveSupplier = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (form.nameAr.trim().length < 2) {
      setFormError('يرجى إدخال اسم المورد (حرفين على الأقل).');
      return;
    }

    let openingBalanceIqd = 0;
    if (!editingSupplier) {
      const parsed = parseIQDToInteger(form.openingBalanceRaw || '0');
      if (parsed === null) {
        setFormError('الرصيد الافتتاحي يجب أن يكون عدداً صحيحاً بالدينار العراقي.');
        return;
      }
      openingBalanceIqd = parsed;
    }

    setSaving(true);
    try {
      const basePayload = {
        code: form.code.trim() || null,
        nameAr: form.nameAr.trim(),
        companyName: form.companyName.trim() || null,
        contactPerson: form.contactPerson.trim() || null,
        phone: form.phone.trim() || null,
        secondaryPhone: form.secondaryPhone.trim() || null,
        address: form.address.trim() || null,
        taxNumber: form.taxNumber.trim() || null,
        notes: form.notes.trim() || null,
      };

      if (editingSupplier) {
        await apiRequest<SupplierListItem>(`/api/suppliers/${editingSupplier.id}`, {
          method: 'PUT',
          body: JSON.stringify(basePayload),
        });
      } else {
        await apiRequest<SupplierListItem>('/api/suppliers', {
          method: 'POST',
          body: JSON.stringify({
            ...basePayload,
            openingBalanceIqd,
          }),
        });
      }

      setDialogOpen(false);
      await loadSuppliers();
      onDataChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ بيانات المورد.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (supplier: SupplierListItem) => {
    try {
      await apiRequest(`/api/suppliers/${supplier.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: supplier.isActive }),
      });
      await loadSuppliers();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة المورد.');
    }
  };

  if (viewMode.kind === 'statement') {
    return (
      <SupplierStatementView
        supplierId={viewMode.supplierId}
        onBack={() => setViewMode({ kind: 'details', supplierId: viewMode.supplierId })}
      />
    );
  }

  if (viewMode.kind === 'details') {
    return (
      <>
        <SupplierDetailsView
          supplierId={viewMode.supplierId}
          allSuppliers={suppliers}
          onBack={() => setViewMode({ kind: 'list' })}
          onEdit={(sup) => openEditDialog(sup)}
          onOpenStatement={(id) => setViewMode({ kind: 'statement', supplierId: id })}
          onDataChanged={() => {
            void loadSuppliers();
            onDataChanged?.();
          }}
        />
        <SupplierFormDialog
          open={dialogOpen}
          editingSupplier={editingSupplier}
          form={form}
          setForm={setForm}
          formError={formError}
          saving={saving}
          onClose={() => setDialogOpen(false)}
          onSubmit={handleSaveSupplier}
        />
      </>
    );
  }

  const columns: TableColumn<SupplierListItem>[] = [
    {
      key: 'supplier',
      header: 'المورد',
      render: (row) => (
        <div className="min-w-[180px]">
          <button
            type="button"
            onClick={() => setViewMode({ kind: 'details', supplierId: row.id })}
            className="text-right font-semibold text-slate-900 hover:text-[#0D9488] dark:text-slate-100 dark:hover:text-[#14B8A6] cursor-pointer"
          >
            {row.nameAr}
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-mono" dir="ltr">
              {row.code}
            </span>
            {row.companyName ? <span>• {row.companyName}</span> : null}
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'التواصل',
      render: (row) => (
        <div className="text-xs">
          <p className="text-slate-700 dark:text-slate-300">{row.contactPerson || '—'}</p>
          {row.phone ? (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-block tabular-nums" dir="ltr">
                {row.phone}
              </span>
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'purchases',
      header: 'إجمالي المشتريات',
      align: 'end',
      render: (row) => (
        <div className="tabular-nums">
          <p className="font-medium">{formatIQD(row.totalPurchasesIqd)}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {row.invoicesCount} فاتورة
          </p>
        </div>
      ),
    },
    {
      key: 'payments',
      header: 'إجمالي المدفوعات',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums font-medium text-teal-700 dark:text-teal-400">
          {formatIQD(row.totalPaymentsIqd)}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'الرصيد الحالي',
      align: 'end',
      render: (row) => (
        <div className="tabular-nums">
          <p
            className={`font-semibold ${
              row.currentBalanceIqd > 0
                ? 'text-amber-700 dark:text-amber-400'
                : row.currentBalanceIqd < 0
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {formatIQD(Math.abs(row.currentBalanceIqd))}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {row.currentBalanceIqd > 0
              ? 'مستحق للمورد'
              : row.currentBalanceIqd < 0
                ? 'دائن للمتجر'
                : 'مسوّى'}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'center',
      render: (row) => (
        <div className="flex items-center justify-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setViewMode({ kind: 'details', supplierId: row.id })}
            title="عرض الملف والحساب"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            التفاصيل
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setPaymentSupplierId(row.id);
              setPaymentDialogOpen(true);
            }}
            title="تسجيل دفعة للمورد"
            icon={<Wallet className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            دفع
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setViewMode({ kind: 'statement', supplierId: row.id })}
            title="كشف الحساب"
            icon={<FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            كشف
          </Button>
          <button
            type="button"
            onClick={() => openEditDialog(row)}
            aria-label={`تعديل ${row.nameAr}`}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleArchive(row)}
            aria-label={row.isActive ? `أرشفة ${row.nameAr}` : `استعادة ${row.nameAr}`}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
          >
            {row.isActive ? (
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة الموردين والذمم الدائنة
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            ملفات الموردين، الأرصدة الافتتاحية والحالية، كشوفات الحساب، وسندات الدفع
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setPaymentSupplierId(undefined);
              setPaymentDialogOpen(true);
            }}
            disabled={suppliers.length === 0}
            icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل دفعة لمورد
          </Button>
          <Button
            variant="primary"
            onClick={openCreateDialog}
            icon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            إضافة مورد جديد
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">عدد الموردين المعروضين</p>
            <p className="mt-1.5 font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {kpis.totalCount}
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المستحقات للموردين</p>
            <p className="mt-1.5 font-display text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {formatIQD(kpis.totalPayable)}
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المشتريات المؤكدة</p>
            <p className="mt-1.5 font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatIQD(kpis.totalPurchases)}
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المدفوعات المسجلة</p>
            <p className="mt-1.5 font-display text-xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {formatIQD(kpis.totalPayments)}
            </p>
          </CardBody>
        </Card>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* Filter Toolbar & Table */}
      <Card>
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 dark:border-slate-800 md:grid-cols-4">
          <div className="md:col-span-2">
            <Input
              label="بحث عن مورد"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="الاسم، الرمز، الشركة، جهة الاتصال، أو رقم الهاتف..."
              leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            />
          </div>

          <Select
            label="حالة المورد"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'archived' | 'all')}
            options={[
              { value: 'active', label: 'الموردون النشطون' },
              { value: 'archived', label: 'المؤرشفون' },
              { value: 'all', label: 'الكل' },
            ]}
          />

          <Select
            label="حالة الرصيد"
            value={balanceFilter}
            onChange={(e) =>
              setBalanceFilter(e.target.value as 'all' | 'owed' | 'credit' | 'settled')
            }
            options={[
              { value: 'all', label: 'جميع الأرصدة' },
              { value: 'owed', label: 'له رصيد مستحق' },
              { value: 'credit', label: 'رصيد دائن للمتجر' },
              { value: 'settled', label: 'حساب مسوّى (صفر)' },
            ]}
          />
        </div>

        <DataTable
          columns={columns}
          rows={suppliers}
          rowKey={(r) => r.id}
          loading={loading}
          caption="جدول الموردين"
          emptyState={
            <EmptyState
              icon={<Truck className="h-6 w-6" aria-hidden="true" />}
              title="لا يوجد موردون مطابقون"
              description="أضف موردك الأول لبدء إصدار فواتير المشتريات ومتابعة الأرصدة والمدفوعات."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={openCreateDialog}
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                >
                  إضافة مورد جديد
                </Button>
              }
            />
          }
        />
      </Card>

      <SupplierFormDialog
        open={dialogOpen}
        editingSupplier={editingSupplier}
        form={form}
        setForm={setForm}
        formError={formError}
        saving={saving}
        onClose={() => setDialogOpen(false)}
        onSubmit={handleSaveSupplier}
      />

      <SupplierPaymentDialog
        open={paymentDialogOpen}
        onClose={() => setPaymentDialogOpen(false)}
        suppliers={suppliers}
        lockedSupplierId={paymentSupplierId}
        onRecorded={(created) => {
          void loadSuppliers();
          onDataChanged?.();
          setVoucherPayment(created);
        }}
      />

      <PaymentVoucherDialog payment={voucherPayment} onClose={() => setVoucherPayment(null)} />
    </div>
  );
}

interface SupplierFormDialogProps {
  open: boolean;
  editingSupplier: SupplierListItem | null;
  form: SupplierFormState;
  setForm: (next: SupplierFormState) => void;
  formError: string | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => Promise<void>;
}

function SupplierFormDialog({
  open,
  editingSupplier,
  form,
  setForm,
  formError,
  saving,
  onClose,
  onSubmit,
}: SupplierFormDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editingSupplier ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
      subtitle={
        editingSupplier
          ? `تعديل ملف المورد (${editingSupplier.code})`
          : 'أدخل بيانات المورد والرصيد الافتتاحي إن وُجد'
      }
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            إلغاء
          </Button>
          <Button variant="primary" type="submit" form="supplier-form" loading={saving}>
            {editingSupplier ? 'حفظ التعديلات' : 'إضافة المورد'}
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={onSubmit} className="space-y-4">
        {formError ? <Alert variant="error">{formError}</Alert> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="اسم المورد"
            required
            value={form.nameAr}
            onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
            placeholder="مثال: شركة الرافدين للتجارة الغذائية"
          />
          <Input
            label="رمز المورد (اختياري — يُولّد تلقائياً)"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            placeholder="يُولّد تلقائياً عند تركه فارغاً"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="اسم الشركة / المؤسسة"
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            placeholder="مثال: مجموعة الرافدين للاستيراد والتوزيع"
          />
          <Input
            label="اسم جهة الاتصال (المندوب / المسؤول)"
            value={form.contactPerson}
            onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
            placeholder="مثال: الأستاذ كريم العامري"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="رقم الهاتف الأساسي"
            dir="ltr"
            className="text-right"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="07701234567"
          />
          <Input
            label="رقم الهاتف الإضافي"
            dir="ltr"
            className="text-right"
            value={form.secondaryPhone}
            onChange={(e) => setForm({ ...form, secondaryPhone: e.target.value })}
            placeholder="07801234567"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="الرقم الضريبي / السجل التجاري (اختياري)"
            value={form.taxNumber}
            onChange={(e) => setForm({ ...form, taxNumber: e.target.value })}
            placeholder="رقم السجل التجاري أو الضريبي"
          />
          {!editingSupplier ? (
            <Input
              label="الرصيد الافتتاحي (د.ع)"
              type="number"
              step={1}
              dir="ltr"
              className="text-right tabular-nums"
              value={form.openingBalanceRaw}
              onChange={(e) => setForm({ ...form, openingBalanceRaw: e.target.value })}
              helperText="موجب = مستحق للمورد، سالب = رصيد دائن للمتجر لدى المورد"
            />
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-slate-500 dark:text-slate-400">الرصيد الافتتاحي (ثابت محاسبياً)</p>
              <p className="mt-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatIQD(editingSupplier.openingBalanceIqd)}
              </p>
            </div>
          )}
        </div>

        <Input
          label="العنوان"
          value={form.address}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
          placeholder="مثال: بغداد — الشورجة — شارع الجمهورية"
        />

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
            ملاحظات
          </label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="ملاحظات شروط التوريد، مواعيد التسليم، أو شروط السداد..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </form>
    </Dialog>
  );
}
