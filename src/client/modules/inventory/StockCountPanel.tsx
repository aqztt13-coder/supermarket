import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Plus,
  Save,
  ShieldAlert,
} from 'lucide-react';
import type {
  CategoryRecord,
  StockCountDetailRecord,
  StockCountRecord,
} from '../../../shared/types/catalog';
import {
  formatArabicShortDate,
  formatIQD,
  formatQuantity,
} from '../../../shared/utils/formatters';
import { roundQty } from '../../../shared/utils/inventoryMath';
import { apiRequest } from '../../api/httpClient';
import { useAuth } from '../../context/AuthContext';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';

interface StockCountPanelProps {
  categories: CategoryRecord[];
  onInventoryUpdated: () => void;
}

export function StockCountPanel({ categories, onInventoryUpdated }: StockCountPanelProps) {
  const { user } = useAuth();
  const isAdmin = user?.roleCode === 'admin';

  const [counts, setCounts] = useState<StockCountRecord[]>([]);
  const [activeCount, setActiveCount] = useState<StockCountDetailRecord | null>(null);
  const [draftValues, setDraftValues] = useState<Record<number, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<number, string>>({});

  const [newCategoryId, setNewCategoryId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [allowNegativeOverride, setAllowNegativeOverride] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ items: StockCountRecord[] }>('/api/inventory/counts');
      setCounts(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل جلسات الجرد.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  const openCountDetail = async (id: number) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await apiRequest<StockCountDetailRecord>(`/api/inventory/counts/${id}`);
      setActiveCount(detail);
      const nextVals: Record<number, string> = {};
      const nextNotes: Record<number, string> = {};
      for (const item of detail.items) {
        nextVals[item.productId] = String(item.countedQty);
        nextNotes[item.productId] = item.notes ?? '';
      }
      setDraftValues(nextVals);
      setDraftNotes(nextNotes);
      setAllowNegativeOverride(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فتح تفاصيل جلسة الجرد.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartCount = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiRequest<StockCountDetailRecord>('/api/inventory/counts', {
        method: 'POST',
        body: {
          categoryId: newCategoryId ? Number(newCategoryId) : null,
          notes: newNotes.trim() || null,
        },
      });
      setNewNotes('');
      setNewCategoryId('');
      setNotice(`تم إنشاء جلسة الجرد رقم ${created.countNumber} بنجاح.`);
      await loadCounts();
      await openCountDetail(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر بدء جلسة جرد جديدة.');
    } finally {
      setBusy(false);
    }
  };

  const buildItemsPayload = () => {
    if (!activeCount) return [];
    return activeCount.items.map((item) => {
      const parsed = Number.parseFloat(draftValues[item.productId] ?? String(item.countedQty));
      return {
        productId: item.productId,
        countedQty: Number.isFinite(parsed) && parsed >= 0 ? roundQty(parsed) : 0,
        notes: (draftNotes[item.productId] ?? '').trim() || null,
      };
    });
  };

  const handleSaveDraft = async () => {
    if (!activeCount) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiRequest<StockCountDetailRecord>(
        `/api/inventory/counts/${activeCount.id}/items`,
        {
          method: 'PUT',
          body: { items: buildItemsPayload() },
        }
      );
      setActiveCount(updated);
      setNotice('تم حفظ كميات الجرد الفعلية كمسودة.');
      await loadCounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ مسودة الجرد.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveCount = async () => {
    if (!activeCount) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // Save latest entered quantities first, then approve and post variance movements
      await apiRequest<StockCountDetailRecord>(`/api/inventory/counts/${activeCount.id}/items`, {
        method: 'PUT',
        body: { items: buildItemsPayload() },
      });
      const approved = await apiRequest<StockCountDetailRecord>(
        `/api/inventory/counts/${activeCount.id}/approve`,
        {
          method: 'POST',
          body: { allowNegativeOverride: isAdmin ? allowNegativeOverride : false },
        }
      );
      setActiveCount(approved);
      setNotice(
        `تم اعتماد جلسة الجرد ${approved.countNumber} وتسوية فروقات المخزون في سجل الحركات.`
      );
      await loadCounts();
      onInventoryUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد جلسة الجرد.');
    } finally {
      setBusy(false);
    }
  };

  const liveVarianceTotals = useMemo(() => {
    if (!activeCount) return { changedCount: 0, totalValueIqd: 0 };
    let changedCount = 0;
    let totalValueIqd = 0;
    for (const item of activeCount.items) {
      const counted = Number.parseFloat(draftValues[item.productId] ?? String(item.countedQty));
      const safeCounted = Number.isFinite(counted) && counted >= 0 ? counted : 0;
      const variance = roundQty(safeCounted - item.systemQty);
      if (Math.abs(variance) > 0) {
        changedCount += 1;
        totalValueIqd += Math.round(variance * item.unitCostIqd);
      }
    }
    return { changedCount, totalValueIqd };
  }, [activeCount, draftValues]);

  const listColumns: TableColumn<StockCountRecord>[] = [
    {
      key: 'number',
      header: 'رقم الجرد',
      render: (c) => <span className="font-mono text-xs font-semibold">{c.countNumber}</span>,
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (c) => (
        <span className="inline-block tabular-nums text-xs" dir="ltr">
          {c.countDate}
        </span>
      ),
    },
    {
      key: 'scope',
      header: 'النطاق',
      render: (c) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {c.categoryNameAr ?? 'كافة الأصناف المتتبَّعة'}
        </span>
      ),
    },
    {
      key: 'items',
      header: 'عدد الأصناف',
      align: 'center',
      render: (c) => <span className="tabular-nums font-medium">{c.itemsCount}</span>,
    },
    {
      key: 'variance',
      header: 'قيمة الفروقات',
      align: 'end',
      render: (c) => (
        <span
          className={`tabular-nums font-semibold ${
            c.totalVarianceValueIqd < 0
              ? 'text-rose-700 dark:text-rose-400'
              : c.totalVarianceValueIqd > 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          {formatIQD(c.totalVarianceValueIqd)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (c) =>
        c.status === 'completed' ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            معتمد ومُرحَّل
          </span>
        ) : (
          <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
            مسودة قيد الجرد
          </span>
        ),
    },
    {
      key: 'actions',
      header: 'الإجراء',
      align: 'end',
      render: (c) => (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void openCountDetail(c.id);
          }}
          icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {c.status === 'draft' ? 'متابعة الجرد' : 'عرض التفاصيل'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* New Count Session Launcher */}
      <Card>
        <CardHeader
          title="بدء جلسة جرد مخزني جديدة"
          subtitle="اختر قسماً محدداً أو اجرد كافة أصناف المتجر ثم اعتمد الفروقات لتسوية الأرصدة تلقائياً."
        />
        <CardBody>
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <Select
                label="نطاق الجرد"
                value={newCategoryId}
                onChange={(e) => setNewCategoryId(e.target.value)}
                options={[
                  { value: '', label: 'كافة الأصناف المتتبَّعة في المتجر' },
                  ...categories
                    .filter((c) => c.isActive && !c.archivedAt)
                    .map((c) => ({ value: String(c.id), label: c.nameAr })),
                ]}
              />
            </div>
            <div className="sm:col-span-5">
              <Input
                label="ملاحظات الجرد (اختياري)"
                placeholder="مثال: الجرد الدوري الشهري لقسم الألبان"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
              />
            </div>
            <div className="sm:col-span-3">
              <Button
                variant="primary"
                className="w-full"
                loading={busy}
                onClick={() => {
                  void handleStartCount();
                }}
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                إنشاء جلسة جرد
              </Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Active Count Workspace */}
      {activeCount ? (
        <Card>
          <CardHeader
            title={`جلسة الجرد ${activeCount.countNumber}`}
            subtitle={`تاريخ الجرد: ${activeCount.countDate} • المنشئ: ${activeCount.createdByName}${
              activeCount.completedAt
                ? ` • تاريخ الاعتماد: ${formatArabicShortDate(activeCount.completedAt)}`
                : ''
            }`}
            action={
              <div className="flex flex-wrap items-center gap-2">
                {activeCount.status === 'draft' ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busy}
                      onClick={() => {
                        void handleSaveDraft();
                      }}
                      icon={<Save className="h-4 w-4" aria-hidden="true" />}
                    >
                      حفظ المسودة
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={busy}
                      onClick={() => {
                        void handleApproveCount();
                      }}
                      icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                    >
                      اعتماد وترحيل الفروقات
                    </Button>
                  </>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => setActiveCount(null)}>
                  إغلاق
                </Button>
              </div>
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center gap-6">
              <span>
                عدد الأصناف: <strong className="tabular-nums">{activeCount.items.length}</strong>
              </span>
              <span>
                الأصناف ذات الفروقات:{' '}
                <strong className="tabular-nums">{liveVarianceTotals.changedCount}</strong>
              </span>
              <span>
                صافي قيمة الفروقات:{' '}
                <strong
                  className={`tabular-nums ${
                    liveVarianceTotals.totalValueIqd < 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : liveVarianceTotals.totalValueIqd > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : ''
                  }`}
                >
                  {formatIQD(liveVarianceTotals.totalValueIqd)}
                </strong>
              </span>
            </div>

            {activeCount.status === 'draft' && isAdmin ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={allowNegativeOverride}
                  onChange={(e) => setAllowNegativeOverride(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#0D9488]"
                />
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                <span>السماح بتجاوز الرصيد السالب عند الاعتماد</span>
              </label>
            ) : null}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/75 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-4 py-3 text-right">المنتج</th>
                  <th className="px-4 py-3 text-left">الرصيد الدفتري</th>
                  <th className="px-4 py-3 text-right">الكمية المجرودة فعلياً</th>
                  <th className="px-4 py-3 text-left">الفرق</th>
                  <th className="px-4 py-3 text-left">قيمة الفرق</th>
                  <th className="px-4 py-3 text-right">ملاحظة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activeCount.items.map((item) => {
                  const rawVal = draftValues[item.productId] ?? String(item.countedQty);
                  const numVal = Number.parseFloat(rawVal);
                  const safeCounted = Number.isFinite(numVal) && numVal >= 0 ? numVal : 0;
                  const variance = roundQty(safeCounted - item.systemQty);
                  const varianceVal = Math.round(variance * item.unitCostIqd);

                  return (
                    <tr key={item.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {item.productNameAr}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">{item.productSku}</p>
                      </td>
                      <td className="px-4 py-2.5 text-left tabular-nums text-xs">
                        {formatQuantity(item.systemQty, item.baseUnitSymbolAr)}
                      </td>
                      <td className="px-4 py-2.5">
                        {activeCount.status === 'draft' ? (
                          <input
                            type="number"
                            min={0}
                            step={item.isWeighted ? '0.001' : 'any'}
                            aria-label={`الكمية المجرودة لصنف ${item.productNameAr}`}
                            value={rawVal}
                            onChange={(e) =>
                              setDraftValues((prev) => ({
                                ...prev,
                                [item.productId]: e.target.value,
                              }))
                            }
                            className="h-9 w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        ) : (
                          <span className="tabular-nums font-medium">
                            {formatQuantity(item.countedQty, item.baseUnitSymbolAr)}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-left tabular-nums font-semibold ${
                          variance < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : variance > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {variance > 0 ? '+' : ''}
                        {formatQuantity(variance, item.baseUnitSymbolAr)}
                      </td>
                      <td className="px-4 py-2.5 text-left tabular-nums text-xs">
                        {formatIQD(varianceVal)}
                      </td>
                      <td className="px-4 py-2.5">
                        {activeCount.status === 'draft' ? (
                          <input
                            type="text"
                            placeholder="سبب الفرق..."
                            value={draftNotes[item.productId] ?? ''}
                            onChange={(e) =>
                              setDraftNotes((prev) => ({
                                ...prev,
                                [item.productId]: e.target.value,
                              }))
                            }
                            className="h-9 w-full min-w-[140px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        ) : (
                          <span className="text-xs text-slate-500">{item.notes || '—'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Past & Draft Sessions */}
      <Card>
        <CardHeader
          title="سجل جلسات الجرد المخزني"
          subtitle="جميع جلسات الجرد المسودة والمعتمدة مع قيمة الفروقات."
        />
        <DataTable
          columns={listColumns}
          rows={counts}
          rowKey={(c) => c.id}
          loading={loading}
          caption="جلسات الجرد المخزني"
          emptyState={
            <EmptyState
              icon={<ClipboardCheck className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد جلسات جرد مسجلة بعد"
              description="ابدأ أول جلسة جرد من النموذج أعلاه لمطابقة الكميات الفعلية على الرفوف مع رصيد النظام."
            />
          }
        />
      </Card>
    </div>
  );
}
