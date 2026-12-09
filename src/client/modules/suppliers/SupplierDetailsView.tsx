import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Building2,
  FileSpreadsheet,
  FileText,
  MapPin,
  Pencil,
  Phone,
  Printer,
  RotateCcw,
  User,
  Wallet,
} from 'lucide-react';
import type {
  PurchaseInvoiceListItem,
  PurchaseReturnRecord,
  SupplierDetailRecord,
  SupplierLedgerEntryRecord,
  SupplierListItem,
  SupplierPaymentRecord,
} from '../../../shared/types/purchasing';
import { formatIQD } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Skeleton } from '../../components/ui/Skeleton';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { PaymentVoucherDialog } from './PaymentVoucherDialog';
import { SupplierPaymentDialog } from './SupplierPaymentDialog';

type DetailTab = 'ledger' | 'invoices' | 'payments' | 'returns';

interface SupplierDetailsViewProps {
  supplierId: number;
  allSuppliers: SupplierListItem[];
  onBack: () => void;
  onEdit: (supplier: SupplierListItem) => void;
  onOpenStatement: (supplierId: number) => void;
  onDataChanged: () => void;
}

export function SupplierDetailsView({
  supplierId,
  allSuppliers,
  onBack,
  onEdit,
  onOpenStatement,
  onDataChanged,
}: SupplierDetailsViewProps) {
  const [detail, setDetail] = useState<SupplierDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('ledger');
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [voucherPayment, setVoucherPayment] = useState<SupplierPaymentRecord | null>(null);
  const [archiving, setArchiving] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<SupplierDetailRecord>(`/api/suppliers/${supplierId}`);
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المورد.');
    } finally {
      setLoading(false);
    }
  }, [supplierId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleToggleArchive = async () => {
    if (!detail) return;
    setArchiving(true);
    setError(null);
    try {
      await apiRequest(`/api/suppliers/${detail.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: detail.isActive }),
      });
      await loadDetail();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة أرشفة المورد.');
    } finally {
      setArchiving(false);
    }
  };

  const ledgerColumns: TableColumn<SupplierLedgerEntryRecord>[] = [
    {
      key: 'date',
      header: 'التاريخ',
      render: (row) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {row.entryDate}
        </span>
      ),
    },
    {
      key: 'ref',
      header: 'المرجع',
      render: (row) =>
        row.referenceNumber ? (
          <span className="font-mono text-xs font-medium" dir="ltr">
            {row.referenceNumber}
          </span>
        ) : (
          '—'
        ),
    },
    {
      key: 'type',
      header: 'نوع القيد',
      render: (row) => <span className="text-xs font-medium">{row.entryTypeLabelAr}</span>,
    },
    {
      key: 'desc',
      header: 'البيان',
      render: (row) => <span className="text-xs text-slate-600 dark:text-slate-300">{row.descriptionAr}</span>,
    },
    {
      key: 'credit',
      header: 'دائن (له)',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums text-xs font-medium text-amber-700 dark:text-amber-400">
          {row.creditIqd > 0 ? formatIQD(row.creditIqd) : '—'}
        </span>
      ),
    },
    {
      key: 'debit',
      header: 'مدين (مسدد)',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums text-xs font-medium text-teal-700 dark:text-teal-400">
          {row.debitIqd > 0 ? formatIQD(row.debitIqd) : '—'}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'الرصيد بعد الحركة',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
          {formatIQD(row.balanceAfterIqd)}
        </span>
      ),
    },
  ];

  const invoiceColumns: TableColumn<PurchaseInvoiceListItem>[] = [
    {
      key: 'invoiceNumber',
      header: 'رقم الفاتورة',
      render: (row) => (
        <div>
          <span className="font-mono text-xs font-semibold" dir="ltr">
            {row.invoiceNumber}
          </span>
          {row.supplierInvoiceNumber ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              مرجع المورد:{' '}
              <span className="font-mono" dir="ltr">
                {row.supplierInvoiceNumber}
              </span>
            </p>
          ) : null}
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
      render: (row) => <span className="tabular-nums font-medium">{formatIQD(row.totalIqd)}</span>,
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
        <span className="tabular-nums font-semibold text-amber-700 dark:text-amber-400">
          {formatIQD(row.balanceDueIqd)}
        </span>
      ),
    },
  ];

  const paymentColumns: TableColumn<SupplierPaymentRecord>[] = [
    {
      key: 'num',
      header: 'رقم السند',
      render: (row) => (
        <span className="font-mono text-xs font-semibold" dir="ltr">
          {row.paymentNumber}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (row) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {row.paymentDate}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: 'الفاتورة المرتبطة',
      render: (row) =>
        row.purchaseInvoiceNumber ? (
          <span className="font-mono text-xs" dir="ltr">
            {row.purchaseInvoiceNumber}
          </span>
        ) : (
          <span className="text-xs text-slate-500">على الحساب العام</span>
        ),
    },
    {
      key: 'method',
      header: 'الطريقة',
      render: (row) => <span className="text-xs">{row.paymentMethodLabelAr}</span>,
    },
    {
      key: 'amount',
      header: 'المبلغ',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums font-semibold text-teal-700 dark:text-teal-400">
          {formatIQD(row.amountIqd)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'السند',
      align: 'center',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setVoucherPayment(row)}
          icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          عرض وطباعة
        </Button>
      ),
    },
  ];

  const returnColumns: TableColumn<PurchaseReturnRecord>[] = [
    {
      key: 'num',
      header: 'رقم المرتجع',
      render: (row) => (
        <span className="font-mono text-xs font-semibold" dir="ltr">
          {row.returnNumber}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: 'الفاتورة الأصلية',
      render: (row) => (
        <span className="font-mono text-xs" dir="ltr">
          {row.purchaseInvoiceNumber}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (row) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {row.returnDate}
        </span>
      ),
    },
    {
      key: 'settlement',
      header: 'التسوية',
      render: (row) => <span className="text-xs">{row.settlementLabelAr}</span>,
    },
    {
      key: 'reason',
      header: 'السبب',
      render: (row) => <span className="text-xs text-slate-600 dark:text-slate-300">{row.reasonAr}</span>,
    },
    {
      key: 'total',
      header: 'القيمة',
      align: 'end',
      render: (row) => (
        <span className="tabular-nums font-semibold text-rose-700 dark:text-rose-400">
          {formatIQD(row.totalIqd)}
        </span>
      ),
    },
  ];

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Button
          variant="secondary"
          size="sm"
          onClick={onBack}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          العودة إلى قائمة الموردين
        </Button>
        <Alert variant="error">{error || 'المورد غير موجود.'}</Alert>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Action Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onBack}
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            الموردون
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                {detail.nameAr}
              </h1>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                {detail.code}
              </span>
              <span
                className={`text-xs font-semibold ${
                  detail.isActive
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                • {detail.isActive ? 'نشط' : 'مؤرشف'}
              </span>
            </div>
            {detail.companyName ? (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {detail.companyName}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => setPaymentDialogOpen(true)}
            icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
          >
            تسجيل دفعة
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenStatement(detail.id)}
            icon={<FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
          >
            كشف الحساب
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onEdit(detail)}
            icon={<Pencil className="h-4 w-4" aria-hidden="true" />}
          >
            تعديل
          </Button>
          <Button
            variant="ghost"
            size="sm"
            loading={archiving}
            onClick={() => void handleToggleArchive()}
            icon={
              detail.isActive ? (
                <Archive className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {detail.isActive ? 'أرشفة' : 'استعادة'}
          </Button>
        </div>
      </div>

      {/* Financial Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">الرصيد الحالي المستحق</p>
            <p
              className={`mt-1.5 font-display text-lg font-bold tabular-nums ${
                detail.currentBalanceIqd > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : detail.currentBalanceIqd < 0
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatIQD(Math.abs(detail.currentBalanceIqd))}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {detail.currentBalanceIqd > 0
                ? 'مستحق للمورد'
                : detail.currentBalanceIqd < 0
                  ? 'رصيد دائن للمتجر'
                  : 'الحساب مسوّى'}
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">الرصيد الافتتاحي</p>
            <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatIQD(detail.openingBalanceIqd)}
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المشتريات المؤكدة</p>
            <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatIQD(detail.totalPurchasesIqd)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {detail.invoicesCount} فاتورة مؤكدة
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المدفوعات</p>
            <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {formatIQD(detail.totalPaymentsIqd)}
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي مرتجعات المشتريات</p>
            <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
              {formatIQD(detail.totalReturnsIqd)}
            </p>
          </CardBody>
        </Card>
      </div>

      {/* Contact & Company Profile Strip */}
      <Card>
        <CardBody className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-start gap-2.5">
            <User className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-slate-500 dark:text-slate-400">جهة الاتصال</p>
              <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {detail.contactPerson || '—'}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-slate-500 dark:text-slate-400">أرقام الهاتف</p>
              <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                <span className="inline-block tabular-nums" dir="ltr">
                  {detail.phone || '—'}
                  {detail.secondaryPhone ? ` / ${detail.secondaryPhone}` : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-slate-500 dark:text-slate-400">الشركة والرقم الضريبي</p>
              <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {detail.companyName || '—'}
                {detail.taxNumber ? (
                  <span className="mr-1.5 font-mono text-slate-500" dir="ltr">
                    ({detail.taxNumber})
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-slate-500 dark:text-slate-400">العنوان والملاحظات</p>
              <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {detail.address || detail.notes || '—'}
              </p>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Sub-Tabs for Ledger, Invoices, Payments, Returns */}
      <Card>
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-4 pt-3 dark:border-slate-800">
          {(
            [
              {
                id: 'ledger',
                label: `سجل الحركات المالية (${detail.ledger.length})`,
                icon: FileSpreadsheet,
              },
              {
                id: 'invoices',
                label: `فواتير المشتريات (${detail.recentInvoices.length})`,
                icon: FileText,
              },
              {
                id: 'payments',
                label: `المدفوعات (${detail.recentPayments.length})`,
                icon: Wallet,
              },
              {
                id: 'returns',
                label: `مرتجعات المشتريات (${detail.recentReturns.length})`,
                icon: RotateCcw,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0D9488] text-[#0D9488]'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === 'ledger' ? (
          <DataTable
            columns={ledgerColumns}
            rows={detail.ledger}
            rowKey={(r) => r.id}
            emptyState={
              <EmptyState
                icon={<FileSpreadsheet className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد قيود مالية لهذا المورد بعد"
                description="ستظهر هنا كل فواتير المشتريات المؤكدة والمدفوعات والمرتجعات تلقائياً."
              />
            }
          />
        ) : activeTab === 'invoices' ? (
          <DataTable
            columns={invoiceColumns}
            rows={detail.recentInvoices}
            rowKey={(r) => r.id}
            emptyState={
              <EmptyState
                icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد فواتير مشتريات لهذا المورد"
                description="يمكنك إنشاء فاتورة مشتريات جديدة من قسم المشتريات."
              />
            }
          />
        ) : activeTab === 'payments' ? (
          <DataTable
            columns={paymentColumns}
            rows={detail.recentPayments}
            rowKey={(r) => r.id}
            emptyState={
              <EmptyState
                icon={<Wallet className="h-6 w-6" aria-hidden="true" />}
                title="لم تُسجّل مدفوعات لهذا المورد بعد"
                description="اضغط على زر تسجيل دفعة لإصدار سند دفع جديد."
              />
            }
          />
        ) : (
          <DataTable
            columns={returnColumns}
            rows={detail.recentReturns}
            rowKey={(r) => r.id}
            emptyState={
              <EmptyState
                icon={<RotateCcw className="h-6 w-6" aria-hidden="true" />}
                title="لا توجد مرتجعات مشتريات لهذا المورد"
                description="يمكن إنشاء مرتجع مشتريات من داخل تفاصيل أي فاتورة مشتريات مؤكدة."
              />
            }
          />
        )}
      </Card>

      <SupplierPaymentDialog
        open={paymentDialogOpen}
        onClose={() => setPaymentDialogOpen(false)}
        suppliers={allSuppliers}
        lockedSupplierId={detail.id}
        availableInvoices={detail.recentInvoices}
        onRecorded={(createdPayment) => {
          void loadDetail();
          onDataChanged();
          setVoucherPayment(createdPayment);
        }}
      />

      <PaymentVoucherDialog payment={voucherPayment} onClose={() => setVoucherPayment(null)} />
    </div>
  );
}
