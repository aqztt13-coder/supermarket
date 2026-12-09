import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  CheckCircle2,
  CornerDownLeft,
  Edit3,
  FolderTree,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { CategoryRecord } from '../../../shared/types/catalog';
import { formatArabicShortDate } from '../../../shared/utils/formatters';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { DataTable, type TableColumn } from '../../components/ui/Table';

interface CategoriesPageProps {
  onDataChanged?: () => void;
}

interface CategoryFormState {
  nameAr: string;
  code: string;
  parentId: string;
  sortOrder: string;
  descriptionAr: string;
}

const EMPTY_FORM: CategoryFormState = {
  nameAr: '',
  code: '',
  parentId: '',
  sortOrder: '0',
  descriptionAr: '',
};

interface HierarchicalCategoryRow {
  category: CategoryRecord;
  depth: number;
}

function buildHierarchyRows(categories: CategoryRecord[]): HierarchicalCategoryRow[] {
  const byId = new Map<number, CategoryRecord>();
  const childrenMap = new Map<number | null, CategoryRecord[]>();

  for (const cat of categories) {
    byId.set(cat.id, cat);
  }

  for (const cat of categories) {
    const parentKey = cat.parentId !== null && byId.has(cat.parentId) ? cat.parentId : null;
    const list = childrenMap.get(parentKey) ?? [];
    list.push(cat);
    childrenMap.set(parentKey, list);
  }

  const ordered: HierarchicalCategoryRow[] = [];
  const visited = new Set<number>();

  const walk = (parentId: number | null, depth: number) => {
    const list = childrenMap.get(parentId) ?? [];
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar'));
    for (const item of list) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      ordered.push({ category: item, depth });
      walk(item.id, Math.min(depth + 1, 4));
    }
  };

  walk(null, 0);

  for (const cat of categories) {
    if (!visited.has(cat.id)) {
      ordered.push({ category: cat, depth: 0 });
    }
  }

  return ordered;
}

function collectDescendantIds(categories: CategoryRecord[], rootId: number): Set<number> {
  const result = new Set<number>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const cat of categories) {
      if (cat.parentId !== null && result.has(cat.parentId) && !result.has(cat.id)) {
        result.add(cat.id);
        changed = true;
      }
    }
  }
  return result;
}

export function CategoriesPage({ onDataChanged }: CategoriesPageProps) {
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [allCategories, setAllCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('active');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRecord | null>(null);
  const [form, setForm] = useState<CategoryFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [archivingId, setArchivingId] = useState<number | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('status', statusFilter);
      if (search.trim()) {
        params.set('search', search.trim());
      }
      const [filteredRes, allRes] = await Promise.all([
        apiRequest<{ items: CategoryRecord[] }>(`/api/categories?${params.toString()}`),
        apiRequest<{ items: CategoryRecord[] }>('/api/categories?status=all'),
      ]);
      setCategories(filteredRes.items);
      setAllCategories(allRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة التصنيفات.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCategories();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadCategories]);

  const rows = useMemo(() => buildHierarchyRows(categories), [categories]);

  const summaryStats = useMemo(() => {
    const total = allCategories.length;
    const active = allCategories.filter((c) => c.isActive && !c.archivedAt).length;
    const roots = allCategories.filter((c) => c.parentId === null && c.isActive).length;
    const subs = allCategories.filter((c) => c.parentId !== null && c.isActive).length;
    return { total, active, roots, subs };
  }, [allCategories]);

  const parentSelectOptions = useMemo(() => {
    const excluded = editing ? collectDescendantIds(allCategories, editing.id) : new Set<number>();
    const options = [{ value: '', label: 'تصنيف رئيسي (بدون أب)' }];
    const hierarchy = buildHierarchyRows(
      allCategories.filter((c) => c.isActive && !c.archivedAt && !excluded.has(c.id))
    );
    for (const item of hierarchy) {
      const prefix = item.depth > 0 ? `${'— '.repeat(item.depth)}` : '';
      options.push({
        value: String(item.category.id),
        label: `${prefix}${item.category.nameAr}`,
      });
    }
    return options;
  }, [allCategories, editing]);

  const openCreateDialog = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (cat: CategoryRecord) => {
    setEditing(cat);
    setForm({
      nameAr: cat.nameAr,
      code: cat.code ?? '',
      parentId: cat.parentId ? String(cat.parentId) : '',
      sortOrder: String(cat.sortOrder),
      descriptionAr: cat.descriptionAr ?? '',
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const trimmedName = form.nameAr.trim();
    if (trimmedName.length < 2) {
      setFormError('اسم التصنيف مطلوب ويجب أن يتكون من حرفين على الأقل.');
      return;
    }

    const sortOrderNum = Number.parseInt(form.sortOrder || '0', 10);
    const payload = {
      nameAr: trimmedName,
      code: form.code.trim() || null,
      parentId: form.parentId ? Number(form.parentId) : null,
      sortOrder: Number.isFinite(sortOrderNum) && sortOrderNum >= 0 ? sortOrderNum : 0,
      descriptionAr: form.descriptionAr.trim() || null,
    };

    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/categories/${editing.id}`, {
          method: 'PUT',
          body: payload,
        });
        setNotice(`تم تحديث التصنيف "${trimmedName}" بنجاح.`);
      } else {
        await apiRequest('/api/categories', {
          method: 'POST',
          body: payload,
        });
        setNotice(`تم إنشاء التصنيف "${trimmedName}" بنجاح.`);
      }
      setDialogOpen(false);
      await loadCategories();
      onDataChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ بيانات التصنيف.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (cat: CategoryRecord) => {
    const shouldArchive = cat.isActive && !cat.archivedAt;
    setArchivingId(cat.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/categories/${cat.id}/archive`, {
        method: 'POST',
        body: { archived: shouldArchive },
      });
      setNotice(
        shouldArchive
          ? `تمت أرشفة التصنيف "${cat.nameAr}".`
          : `تمت استعادة التصنيف "${cat.nameAr}" إلى القائمة النشطة.`
      );
      await loadCategories();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة التصنيف.');
    } finally {
      setArchivingId(null);
    }
  };

  const columns: TableColumn<HierarchicalCategoryRow>[] = [
    {
      key: 'name',
      header: 'اسم التصنيف',
      render: ({ category, depth }) => (
        <div
          className="flex items-center gap-2"
          style={{ paddingRight: `${depth * 20}px` }}
        >
          {depth > 0 ? (
            <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          ) : (
            <FolderTree className="h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="font-medium text-slate-900 dark:text-slate-100">{category.nameAr}</p>
            {category.descriptionAr ? (
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {category.descriptionAr}
              </p>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: 'parent',
      header: 'التصنيف الأب',
      render: ({ category }) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {category.parentNameAr ?? 'تصنيف رئيسي'}
        </span>
      ),
    },
    {
      key: 'code',
      header: 'الرمز',
      render: ({ category }) => (
        <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
          {category.code || '—'}
        </span>
      ),
    },
    {
      key: 'products',
      header: 'عدد المنتجات',
      align: 'center',
      render: ({ category }) => (
        <span className="tabular-nums font-medium text-slate-900 dark:text-slate-100">
          {category.productsCount}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: ({ category }) =>
        category.isActive && !category.archivedAt ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            نشط
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            مؤرشف
          </span>
        ),
    },
    {
      key: 'updated',
      header: 'آخر تحديث',
      render: ({ category }) => (
        <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
          {formatArabicShortDate(category.updatedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'end',
      render: ({ category }) => {
        const isArchived = !category.isActive || Boolean(category.archivedAt);
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => openEditDialog(category)}
              icon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              تعديل
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={archivingId === category.id}
              onClick={() => {
                void handleToggleArchive(category);
              }}
              icon={
                isArchived ? (
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                )
              }
            >
              {isArchived ? 'استعادة' : 'أرشفة'}
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            التصنيفات والأقسام
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تنظيم منتجات السوبرماركت ضمن أقسام رئيسية وفرعية لتسهيل البحث والجرد والتقارير.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={openCreateDialog}
          icon={<Plus className="h-4 w-4" aria-hidden="true" />}
        >
          إضافة تصنيف جديد
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي التصنيفات</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summaryStats.total}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">التصنيفات النشطة</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {summaryStats.active}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">أقسام رئيسية</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summaryStats.roots}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="py-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">تصنيفات فرعية</p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summaryStats.subs}
            </p>
          </CardBody>
        </Card>
      </div>

      {error ? <Alert variant="error" title="خطأ في البيانات">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Table Card */}
      <Card>
        <CardHeader
          title="شجرة التصنيفات"
          subtitle="يعرض الجدول التصنيفات الرئيسية والفرعية مع عدد الأصناف المرتبطة بكل تصنيف."
          action={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-60">
                <Input
                  label="بحث"
                  aria-label="البحث في التصنيفات"
                  placeholder="ابحث بالاسم أو الرمز..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                  className="h-9"
                />
              </div>
              <div className="w-40">
                <Select
                  label="الحالة"
                  aria-label="تصفية حسب الحالة"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'archived')}
                  options={[
                    { value: 'active', label: 'النشطة فقط' },
                    { value: 'archived', label: 'المؤرشفة فقط' },
                    { value: 'all', label: 'الكل' },
                  ]}
                  className="h-9"
                />
              </div>
            </div>
          }
        />

        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.category.id}
          loading={loading}
          caption="جدول تصنيفات المنتجات"
          emptyState={
            <EmptyState
              icon={<FolderTree className="h-6 w-6" aria-hidden="true" />}
              title="لا توجد تصنيفات مطابقة"
              description="أضف أقسام المتجر مثل الألبان والمشروبات والمواد الغذائية لتنظيم الأصناف والبحث السريع."
              action={
                <Button
                  variant="primary"
                  onClick={openCreateDialog}
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                >
                  إضافة أول تصنيف
                </Button>
              }
            />
          }
        />
      </Card>

      {/* Create / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'تعديل التصنيف' : 'إضافة تصنيف جديد'}
        subtitle="يمكنك إنشاء قسم رئيسي أو ربطه بتصنيف أب لتكوين هيكل هرمي واضح."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => {
                const formEl = document.getElementById('category-form') as HTMLFormElement | null;
                formEl?.requestSubmit();
              }}
            >
              {editing ? 'حفظ التعديلات' : 'إنشاء التصنيف'}
            </Button>
          </>
        }
      >
        <form id="category-form" onSubmit={handleSubmit} className="space-y-4">
          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <Input
            label="اسم التصنيف"
            required
            placeholder="مثال: الألبان والأجبان"
            value={form.nameAr}
            onChange={(e) => setForm((prev) => ({ ...prev, nameAr: e.target.value }))}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="رمز التصنيف (اختياري)"
              placeholder="مثال: 01"
              value={form.code}
              onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value }))}
            />
            <Input
              label="ترتيب العرض"
              type="number"
              min={0}
              max={10000}
              value={form.sortOrder}
              onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: e.target.value }))}
            />
          </div>

          <Select
            label="التصنيف الأب"
            value={form.parentId}
            onChange={(e) => setForm((prev) => ({ ...prev, parentId: e.target.value }))}
            options={parentSelectOptions}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="category-description"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              الوصف (اختياري)
            </label>
            <textarea
              id="category-description"
              rows={3}
              placeholder="وصف مختصر للأصناف التابعة لهذا القسم..."
              value={form.descriptionAr}
              onChange={(e) => setForm((prev) => ({ ...prev, descriptionAr: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </form>
      </Dialog>
    </div>
  );
}
