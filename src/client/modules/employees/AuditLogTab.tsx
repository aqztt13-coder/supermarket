import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileClock,
  Filter,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  AUDIT_MODULE_LABELS_AR,
  type AuditLogSearchResponse,
  type DetailedAuditLogEntry,
  type ManagedUserRecord,
} from '../../../shared/types/security';
import { DEFAULT_TIMEZONE, formatArabicDateTime, formatNumber } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { DataTable, type TableColumn } from '../../components/ui/Table';

interface AuditLogTabProps {
  users: ManagedUserRecord[];
  timezone?: string;
}

const AUDIT_FIELD_LABELS_AR: Record<string, string> = {
  username: 'اسم المستخدم',
  fullName: 'الاسم الكامل',
  email: 'البريد الإلكتروني',
  phone: 'رقم الهاتف',
  roleCode: 'رمز الدور',
  roleNameAr: 'الدور الوظيفي',
  isActive: 'الحالة النشطة',
  revokedSessions: 'الجلسات المنهية',
  reasonAr: 'السبب',
  nameAr: 'الاسم',
  sku: 'الرمز (SKU)',
  costPriceIqd: 'سعر الشراء (د.ع)',
  salePriceIqd: 'سعر البيع (د.ع)',
  retailPriceIqd: 'سعر البيع (د.ع)',
  wholesalePriceIqd: 'سعر الجملة (د.ع)',
  minStockQty: 'الحد الأدنى للمخزون',
  minStockLevel: 'الحد الأدنى للمخزون',
  quantityBefore: 'الكمية قبل الحركة',
  quantityDelta: 'مقدار التغيير',
  quantityAfter: 'الكمية بعد الحركة',
  movementType: 'نوع الحركة',
  invoiceNumber: 'رقم الفاتورة',
  subtotalIqd: 'المجموع الفرعي',
  totalDiscountIqd: 'إجمالي الخصم (د.ع)',
  discountTotalIqd: 'إجمالي الخصم (د.ع)',
  finalTotalIqd: 'الإجمالي النهائي',
  totalIqd: 'الإجمالي',
  paidIqd: 'المدفوع',
  status: 'الحالة',
  lifecycleStatus: 'حالة الاعتماد',
  amountIqd: 'المبلغ',
  paymentMethod: 'طريقة الدفع',
  storeName: 'اسم المتجر',
  city: 'المدينة',
  defaultTaxRateBps: 'نسبة الضريبة (نقاط أساس)',
  lowStockThresholdDefault: 'حد التنبيه الافتراضي',
  permissionsCount: 'عدد الصلاحيات',
  addedPermissions: 'الصلاحيات المضافة',
  removedPermissions: 'الصلاحيات المزالة',
  permissions: 'الصلاحيات',
  keyHint: 'تلميح المفتاح',
  newRecoveryKeyHint: 'تلميح المفتاح الجديد',
  recoveryKeyHint: 'تلميح مفتاح الاستعادة',
  recoveryMethod: 'طريقة الاستعادة',
  reportType: 'نوع التقرير',
  format: 'صيغة التصدير',
};

function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (typeof value === 'number') return formatNumber(value);
  if (Array.isArray(value)) {
    return value.length === 0 ? '—' : value.map((v) => String(v)).join('، ');
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

function renderSnapshotTable(
  title: string,
  data: Record<string, unknown> | null,
  tone: 'before' | 'after' | 'meta'
) {
  if (!data || Object.keys(data).length === 0) return null;
  const headerTone =
    tone === 'before'
      ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
      : tone === 'after'
        ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
        : 'bg-slate-50 text-slate-800 dark:bg-slate-800/70 dark:text-slate-200';

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
      <div className={`border-b border-slate-200 px-3.5 py-2 text-xs font-bold dark:border-slate-800 ${headerTone}`}>
        {title}
      </div>
      <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
        {Object.entries(data).map(([key, val]) => (
          <div key={key} className="grid grid-cols-12 gap-2 px-3.5 py-2">
            <dt className="col-span-5 font-medium text-slate-500 dark:text-slate-400">
              {AUDIT_FIELD_LABELS_AR[key] ?? key}
            </dt>
            <dd className="col-span-7 break-words font-medium text-slate-900 dark:text-slate-100">
              {formatAuditValue(val)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const PAGE_SIZE = 30;

export function AuditLogTab({ users, timezone }: AuditLogTabProps) {
  const tz = timezone || DEFAULT_TIMEZONE;
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [moduleCode, setModuleCode] = useState('');
  const [actionCode, setActionCode] = useState('');
  const [entityId, setEntityId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [offset, setOffset] = useState(0);

  const [response, setResponse] = useState<AuditLogSearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<DetailedAuditLogEntry | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_SIZE));
      params.set('offset', String(offset));
      if (search.trim()) params.set('search', search.trim());
      if (userId) params.set('userId', userId);
      if (moduleCode) params.set('moduleCode', moduleCode);
      if (actionCode) params.set('actionCode', actionCode);
      if (entityId.trim()) params.set('entityId', entityId.trim());
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);

      const res = await apiRequest<AuditLogSearchResponse>(`/api/audit-logs?${params.toString()}`);
      setResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل التدقيق.');
    } finally {
      setLoading(false);
    }
  }, [search, userId, moduleCode, actionCode, entityId, fromDate, toDate, offset]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void loadLogs();
    }, 180);
    return () => window.clearTimeout(handle);
  }, [loadLogs]);

  const resetFilters = () => {
    setSearch('');
    setUserId('');
    setModuleCode('');
    setActionCode('');
    setEntityId('');
    setFromDate('');
    setToDate('');
    setOffset(0);
  };

  const hasFilters = Boolean(search || userId || moduleCode || actionCode || entityId || fromDate || toDate);
  const total = response?.total ?? 0;
  const items = response?.items ?? [];

  const columns: TableColumn<DetailedAuditLogEntry>[] = [
    {
      key: 'time',
      header: 'التاريخ والوقت',
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-slate-600 tabular-nums dark:text-slate-300">
          {formatArabicDateTime(row.createdAt, tz)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'المستخدم',
      render: (row) => (
        <span className="font-medium text-slate-900 dark:text-slate-100">{row.actorName}</span>
      ),
    },
    {
      key: 'action',
      header: 'نوع العملية',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {row.actionLabelAr}
          </p>
          <p dir="ltr" className="text-right font-mono text-[10px] text-slate-400">
            {row.actionCode}
          </p>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'الوحدة',
      render: (row) => (
        <span className="text-xs font-medium text-[#0F766E] dark:text-[#14B8A6]">
          {AUDIT_MODULE_LABELS_AR[row.moduleCode] ?? row.moduleCode}
        </span>
      ),
    },
    {
      key: 'entity',
      header: 'معرّف السجل',
      render: (row) => (
        <span dir="ltr" className="font-mono text-xs text-slate-600 dark:text-slate-400">
          {row.entityId ? `#${row.entityId}` : '—'}
        </span>
      ),
    },
    {
      key: 'summary',
      header: 'ملخص العملية',
      render: (row) => (
        <p className="max-w-md text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          {row.summaryAr}
        </p>
      ),
    },
    {
      key: 'inspect',
      header: 'التفاصيل',
      align: 'center',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSelectedEntry(row)}
          icon={<Eye className="h-3.5 w-3.5" />}
        >
          عرض
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* Filter Bar */}
      <Card>
        <CardHeader
          title="تصفية وبحث سجل التدقيق"
          subtitle={`إجمالي السجلات المطابقة: ${formatNumber(total)} سجل`}
          action={
            <div className="flex items-center gap-2">
              {hasFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                >
                  إعادة ضبط
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadLogs()}
                icon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                تحديث
              </Button>
            </div>
          }
        />
        <CardBody>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="بحث نصي في التفاصيل"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="ابحث بالاسم أو الوصف أو العملية..."
              leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            />

            <div className="space-y-1.5">
              <label
                htmlFor="audit-user-filter"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                المستخدم
              </label>
              <select
                id="audit-user-filter"
                value={userId}
                onChange={(e) => {
                  setUserId(e.target.value);
                  setOffset(0);
                }}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع المستخدمين</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.username})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="audit-module-filter"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                الوحدة
              </label>
              <select
                id="audit-module-filter"
                value={moduleCode}
                onChange={(e) => {
                  setModuleCode(e.target.value);
                  setOffset(0);
                }}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع الوحدات</option>
                {Object.entries(AUDIT_MODULE_LABELS_AR).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="audit-action-filter"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                نوع العملية
              </label>
              <select
                id="audit-action-filter"
                value={actionCode}
                onChange={(e) => {
                  setActionCode(e.target.value);
                  setOffset(0);
                }}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع العمليات</option>
                {(response?.filterOptions.actionCodes ?? []).map((act) => (
                  <option key={act.code} value={act.code}>
                    {act.labelAr}
                  </option>
                ))}
              </select>
            </div>

            <Input
              label="معرّف السجل (رقم الفاتورة/المنتج/المستخدم)"
              dir="ltr"
              className="text-left font-mono"
              value={entityId}
              onChange={(e) => {
                setEntityId(e.target.value);
                setOffset(0);
              }}
              placeholder="مثال: 12"
              leadingIcon={<Filter className="h-4 w-4" aria-hidden="true" />}
            />

            <Input
              label="من تاريخ"
              type="date"
              className="dark:[color-scheme:dark]"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setOffset(0);
              }}
            />

            <Input
              label="إلى تاريخ"
              type="date"
              className="dark:[color-scheme:dark]"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setOffset(0);
              }}
            />
          </div>
        </CardBody>
      </Card>

      {/* Audit Table */}
      <Card>
        <CardBody className="p-0">
          {!loading && items.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<FileClock className="h-6 w-6" />}
                title="لا توجد سجلات تدقيق مطابقة"
                description="جرّب تعديل معايير التصفية أو النطاق الزمني لعرض النشاطات المسجلة."
              />
            </div>
          ) : (
            <DataTable
              columns={columns}
              rows={items}
              rowKey={(row) => row.id}
              loading={loading}
            />
          )}

          {/* Pagination */}
          {total > PAGE_SIZE ? (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <span className="tabular-nums">
                عرض {offset + 1} إلى {Math.min(offset + PAGE_SIZE, total)} من أصل{' '}
                {formatNumber(total)} سجل
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                  icon={<ChevronRight className="h-3.5 w-3.5" />}
                >
                  السابق
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset + PAGE_SIZE >= total}
                  onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                  icon={<ChevronLeft className="h-3.5 w-3.5" />}
                >
                  التالي
                </Button>
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {/* Audit Entry Details / Before & After Inspector Dialog */}
      <Dialog
        open={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title={selectedEntry ? `تفاصيل سجل التدقيق #${selectedEntry.id}` : ''}
        subtitle={
          selectedEntry
            ? `${selectedEntry.actionLabelAr} · ${formatArabicDateTime(selectedEntry.createdAt, tz)}`
            : undefined
        }
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setSelectedEntry(null)}>
            إغلاق
          </Button>
        }
      >
        {selectedEntry ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div>
                <p className="text-slate-500 dark:text-slate-400">المستخدم</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selectedEntry.actorName}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">الوحدة</p>
                <p className="mt-0.5 font-semibold text-[#0F766E] dark:text-[#14B8A6]">
                  {AUDIT_MODULE_LABELS_AR[selectedEntry.moduleCode] ?? selectedEntry.moduleCode}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">نوع السجل</p>
                <p dir="ltr" className="mt-0.5 text-right font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {selectedEntry.entityType}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">معرّف السجل</p>
                <p dir="ltr" className="mt-0.5 text-right font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {selectedEntry.entityId ?? '—'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">ملخص الحدث</p>
              <p className="mt-1 text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                {selectedEntry.summaryAr}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {renderSnapshotTable('القيم قبل التعديل', selectedEntry.beforeData, 'before')}
              {renderSnapshotTable('القيم بعد التعديل', selectedEntry.afterData, 'after')}
            </div>

            {renderSnapshotTable('بيانات إضافية مرجعية', selectedEntry.metadata, 'meta')}

            {!selectedEntry.beforeData && !selectedEntry.afterData && !selectedEntry.metadata ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                لا توجد قيم تفصيلية إضافية مسجلة لهذه العملية.
              </p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
