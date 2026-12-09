import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  Lock,
  Plus,
  Save,
  Shield,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import {
  PERMISSION_MODULE_LABELS_AR,
  type PermissionItem,
  type RoleRecord,
} from '../../../shared/types/security';
import { createRoleSchema, updateRoleSchema } from '../../../shared/validation/security.schema';
import { ApiClientError, apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';

interface RolesPermissionsTabProps {
  roles: RoleRecord[];
  permissions: PermissionItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onPermissionsChanged?: () => void;
}

export function RolesPermissionsTab({
  roles,
  permissions,
  loading,
  onRefresh,
  onPermissionsChanged,
}: RolesPermissionsTabProps) {
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [editNameAr, setEditNameAr] = useState('');
  const [editDescriptionAr, setEditDescriptionAr] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Custom Role modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [templateRoleId, setTemplateRoleId] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Delete Custom Role confirm modal
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null,
    [roles, selectedRoleId]
  );

  useEffect(() => {
    if (!selectedRoleId && roles.length > 0) {
      setSelectedRoleId(roles[0].id);
    }
  }, [roles, selectedRoleId]);

  useEffect(() => {
    if (!selectedRole) return;
    setEditNameAr(selectedRole.nameAr);
    setEditDescriptionAr(selectedRole.descriptionAr ?? '');
    setSelectedPerms(new Set(selectedRole.permissions));
    setError(null);
    setNotice(null);
  }, [selectedRole]);

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, PermissionItem[]>();
    for (const perm of permissions) {
      const list = groups.get(perm.moduleCode) ?? [];
      list.push(perm);
      groups.set(perm.moduleCode, list);
    }
    return Array.from(groups.entries()).map(([moduleCode, items]) => ({
      moduleCode,
      labelAr: PERMISSION_MODULE_LABELS_AR[moduleCode] ?? moduleCode,
      items,
    }));
  }, [permissions]);

  const isAdminRole = selectedRole?.code === 'admin';

  const hasChanges = useMemo(() => {
    if (!selectedRole || isAdminRole) return false;
    if (!selectedRole.isSystem && editNameAr.trim() !== selectedRole.nameAr) return true;
    if ((editDescriptionAr.trim() || '') !== (selectedRole.descriptionAr ?? '')) return true;
    if (selectedPerms.size !== selectedRole.permissions.length) return true;
    for (const p of selectedRole.permissions) {
      if (!selectedPerms.has(p)) return true;
    }
    return false;
  }, [selectedRole, isAdminRole, editNameAr, editDescriptionAr, selectedPerms]);

  const togglePermission = (code: string) => {
    if (isAdminRole) return;
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.add(code);
      }
      return next;
    });
  };

  const toggleModuleGroup = (items: PermissionItem[]) => {
    if (isAdminRole) return;
    const allSelected = items.every((i) => selectedPerms.has(i.code));
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      for (const item of items) {
        if (allSelected) {
          next.delete(item.code);
        } else {
          next.add(item.code);
        }
      }
      return next;
    });
  };

  const handleSaveRole = async () => {
    if (!selectedRole || isAdminRole) return;
    setError(null);
    setNotice(null);

    const parsed = updateRoleSchema.safeParse({
      nameAr: selectedRole.isSystem ? selectedRole.nameAr : editNameAr.trim(),
      descriptionAr: editDescriptionAr.trim() || null,
      permissionCodes: Array.from(selectedPerms),
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة بيانات الدور.');
      return;
    }

    setSaving(true);
    try {
      await apiRequest<RoleRecord>(`/api/roles/${selectedRole.id}`, {
        method: 'PUT',
        body: parsed.data,
      });
      setNotice(`تم حفظ صلاحيات الدور «${selectedRole.nameAr}» وتحديثها فوراً.`);
      await onRefresh();
      onPermissionsChanged?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر حفظ صلاحيات الدور.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomRole = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);

    const template = roles.find((r) => String(r.id) === templateRoleId);
    const initialPerms = template ? template.permissions : ['dashboard.view'];

    const parsed = createRoleSchema.safeParse({
      nameAr: newRoleName.trim(),
      descriptionAr: newRoleDesc.trim() || null,
      permissionCodes: initialPerms,
    });

    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'يرجى إدخال اسم الدور المخصص.');
      return;
    }

    setCreating(true);
    try {
      const created = await apiRequest<RoleRecord>('/api/roles', {
        method: 'POST',
        body: parsed.data,
      });
      setCreateOpen(false);
      setNewRoleName('');
      setNewRoleDesc('');
      setTemplateRoleId('');
      await onRefresh();
      setSelectedRoleId(created.id);
      setNotice(`تم إنشاء الدور المخصص «${created.nameAr}». يمكنك تخصيص صلاحياته أدناه.`);
    } catch (err) {
      setCreateError(err instanceof ApiClientError ? err.message : 'تعذر إنشاء الدور الجديد.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteRole = async () => {
    if (!selectedRole || selectedRole.isSystem) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/roles/${selectedRole.id}`, { method: 'DELETE' });
      setDeleteConfirmOpen(false);
      setNotice(`تم حذف الدور المخصص «${selectedRole.nameAr}» بنجاح.`);
      setSelectedRoleId(null);
      await onRefresh();
    } catch (err) {
      setDeleteConfirmOpen(false);
      setError(err instanceof ApiClientError ? err.message : 'تعذر حذف الدور.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Right Column: Roles Selector List */}
        <div className="lg:col-span-4 xl:col-span-3">
          <Card>
            <CardHeader
              title="الأدوار الوظيفية"
              subtitle={`${roles.length} أدوار مسجلة`}
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setCreateError(null);
                    setNewRoleName('');
                    setNewRoleDesc('');
                    setTemplateRoleId('');
                    setCreateOpen(true);
                  }}
                  icon={<Plus className="h-3.5 w-3.5" />}
                >
                  دور مخصص
                </Button>
              }
            />
            <CardBody className="p-2">
              {loading && roles.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  جارٍ تحميل الأدوار...
                </p>
              ) : (
                <ul className="space-y-1">
                  {roles.map((role) => {
                    const active = selectedRole?.id === role.id;
                    return (
                      <li key={role.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedRoleId(role.id)}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0D9488] bg-[#0D9488]/10 text-slate-900 dark:bg-[#0D9488]/15 dark:text-white'
                              : 'border-transparent text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <Shield
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  active ? 'text-[#0D9488]' : 'text-slate-400'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="text-sm font-semibold truncate">{role.nameAr}</span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {role.isSystem ? 'دور أساسي' : 'دور مخصص'} · {role.permissions.length}{' '}
                              صلاحية
                            </p>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                            {role.usersCount}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Left Column: Granular Permissions Matrix */}
        <div className="lg:col-span-8 xl:col-span-9">
          {selectedRole ? (
            <Card>
              <CardHeader
                title={`مصفوفة صلاحيات: ${selectedRole.nameAr}`}
                subtitle={`عدد الصلاحيات المفعّلة: ${selectedPerms.size} من أصل ${permissions.length} صلاحية مستقلة`}
                action={
                  <div className="flex items-center gap-2">
                    {!selectedRole.isSystem ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={selectedRole.usersCount > 0}
                        title={
                          selectedRole.usersCount > 0
                            ? 'انقل المستخدمين المرتبطين بهذا الدور قبل الحذف'
                            : 'حذف الدور المخصص'
                        }
                        onClick={() => setDeleteConfirmOpen(true)}
                        icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
                      >
                        حذف الدور
                      </Button>
                    ) : null}
                    {!isAdminRole ? (
                      <Button
                        size="sm"
                        loading={saving}
                        disabled={!hasChanges}
                        onClick={() => void handleSaveRole()}
                        icon={<Save className="h-3.5 w-3.5" />}
                      >
                        حفظ التعديلات
                      </Button>
                    ) : null}
                  </div>
                }
              />

              <CardBody className="space-y-5">
                {isAdminRole ? (
                  <Alert variant="info" title="دور مدير النظام محمي بالكامل">
                    يمتلك مدير النظام جميع الصلاحيات التشغيلية والإدارية تلقائياً ولا يمكن تقليص صلاحياته لمنع فقدان السيطرة على النظام.
                  </Alert>
                ) : (
                  <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/40">
                    <Input
                      label="اسم الدور الوظيفي"
                      value={editNameAr}
                      disabled={selectedRole.isSystem}
                      onChange={(e) => setEditNameAr(e.target.value)}
                      helperText={
                        selectedRole.isSystem
                          ? 'الأدوار الأساسية تحتفظ باسمها القياسي ويمكن تعديل صلاحياتها بحرية'
                          : undefined
                      }
                    />
                    <Input
                      label="وصف الدور (اختياري)"
                      value={editDescriptionAr}
                      onChange={(e) => setEditDescriptionAr(e.target.value)}
                      placeholder="وصف موجز لمسؤوليات هذا الدور الوظيفي"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {groupedPermissions.map((group) => {
                    const selectedInGroup = group.items.filter((i) =>
                      selectedPerms.has(i.code)
                    ).length;
                    const allSelected = selectedInGroup === group.items.length;

                    return (
                      <div
                        key={group.moduleCode}
                        className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                          <div>
                            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {group.labelAr}
                            </h3>
                            <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                              {selectedInGroup} / {group.items.length} مفعّلة
                            </p>
                          </div>
                          {!isAdminRole ? (
                            <button
                              type="button"
                              onClick={() => toggleModuleGroup(group.items)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#0F766E] transition-colors hover:bg-[#0D9488]/10 dark:text-[#14B8A6] cursor-pointer"
                            >
                              {allSelected ? (
                                <>
                                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>إلغاء الكل</span>
                                </>
                              ) : (
                                <>
                                  <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>تحديد الكل</span>
                                </>
                              )}
                            </button>
                          ) : (
                            <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          )}
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {group.items.map((perm) => {
                            const checked = isAdminRole || selectedPerms.has(perm.code);
                            return (
                              <label
                                key={perm.code}
                                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                                  isAdminRole
                                    ? 'cursor-default opacity-80'
                                    : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={isAdminRole}
                                    onChange={() => togglePermission(perm.code)}
                                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488] dark:border-slate-600"
                                  />
                                  <span className="font-medium text-slate-800 dark:text-slate-200">
                                    {perm.nameAr}
                                  </span>
                                </div>
                                <span
                                  dir="ltr"
                                  className="shrink-0 font-mono text-[10px] text-slate-400 dark:text-slate-500"
                                >
                                  {perm.code}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      {/* Create Custom Role Modal */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="إنشاء دور وظيفي مخصص"
        subtitle="أضف دوراً مخصصاً بمجموعة صلاحيات مستقلة تناسب هيكل عمل السوبرماركت."
        size="md"
      >
        <form onSubmit={handleCreateCustomRole} className="space-y-4">
          {createError ? <Alert variant="error">{createError}</Alert> : null}

          <Input
            label="اسم الدور الجديد"
            required
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
            placeholder="مثال: مشرف وردية مسائية"
          />

          <Input
            label="وصف مختصر (اختياري)"
            value={newRoleDesc}
            onChange={(e) => setNewRoleDesc(e.target.value)}
            placeholder="مثال: يشرف على الكاشير والمرتجعات والخصومات المحدودة"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="role-template-select"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              نسخ الصلاحيات الأولية من دور موجود (اختياري)
            </label>
            <select
              id="role-template-select"
              value={templateRoleId}
              onChange={(e) => setTemplateRoleId(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">البدء بصلاحية لوحة التحكم فقط</option>
              {roles
                .filter((r) => r.code !== 'admin')
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr} ({r.permissions.length} صلاحية)
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" loading={creating} icon={<Plus className="h-4 w-4" />}>
              إنشاء الدور
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Custom Role Confirm Dialog */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        title="تأكيد حذف الدور المخصص"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteConfirmOpen(false)}>
              إلغاء
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={() => void handleDeleteRole()}
              icon={<Trash2 className="h-4 w-4" />}
            >
              تأكيد الحذف
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          هل أنت متأكد من حذف الدور المخصص «<strong>{selectedRole?.nameAr}</strong>»؟ سيتم توثيق
          عملية الحذف في سجل التدقيق ولا يمكن التراجع عنها.
        </p>
      </Dialog>
    </div>
  );
}
