import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Edit3,
  FileClock,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import type {
  ActiveSessionRecord,
  AdminRecoveryKeyStatus,
  GeneratedRecoveryKeyResponse,
  ManagedUserRecord,
  PermissionItem,
  RoleRecord,
  UserActivityResponse,
} from '../../../shared/types/security';
import { DEFAULT_TIMEZONE, formatArabicDateTime, formatNumber } from '../../../shared/utils/formatters';
import { hasAnyPermission } from '../../../shared/utils/securityPolicy';
import {
  createUserSchema,
  resetUserPasswordSchema,
  rotateRecoveryKeySchema,
  updateUserSchema,
} from '../../../shared/validation/security.schema';
import { ApiClientError, apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import {
  OneTimeRecoveryKeyDialog,
  PasswordStrengthIndicator,
} from './AccountSecurityDialogs';
import { AuditLogTab } from './AuditLogTab';
import { RolesPermissionsTab } from './RolesPermissionsTab';

type EmployeesTabId = 'users' | 'roles' | 'audit' | 'security';

interface EmployeesPageProps {
  onDataChanged?: () => void;
}

export function EmployeesPage({ onDataChanged }: EmployeesPageProps) {
  const { user: currentUser, store, refreshMe } = useAuth();
  const tz = store?.timezone || DEFAULT_TIMEZONE;

  const canManageUsers = hasAnyPermission(currentUser, 'users.manage');
  const canManageRoles = hasAnyPermission(currentUser, 'roles.manage');
  const canViewAudit = hasAnyPermission(currentUser, 'audit.view');
  const isAdmin = currentUser?.roleCode === 'admin';

  const availableTabs = useMemo(() => {
    const tabs: Array<{ id: EmployeesTabId; labelAr: string; icon: typeof Users }> = [];
    if (canManageUsers) {
      tabs.push({ id: 'users', labelAr: 'الموظفون والمستخدمون', icon: Users });
    }
    if (canManageRoles) {
      tabs.push({ id: 'roles', labelAr: 'الأدوار ومصفوفة الصلاحيات', icon: Shield });
    }
    if (canViewAudit) {
      tabs.push({ id: 'audit', labelAr: 'سجل التدقيق والنشاطات', icon: FileClock });
    }
    if (isAdmin) {
      tabs.push({ id: 'security', labelAr: 'أمان النظام والاستعادة', icon: ShieldCheck });
    }
    return tabs;
  }, [canManageUsers, canManageRoles, canViewAudit, isAdmin]);

  const [activeTab, setActiveTab] = useState<EmployeesTabId>(availableTabs[0]?.id ?? 'users');

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id);
    }
  }, [availableTabs, activeTab]);

  // Shared core datasets
  const [users, setUsers] = useState<ManagedUserRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Users filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'locked'>('all');

  // Create / Edit User Modal
  const [userFormMode, setUserFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingUser, setEditingUser] = useState<ManagedUserRecord | null>(null);
  const [formUsername, setFormUsername] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formRoleId, setFormRoleId] = useState<string>('');
  const [formPassword, setFormPassword] = useState('');
  const [formConfirmPassword, setFormConfirmPassword] = useState('');
  const [formMustChange, setFormMustChange] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<ManagedUserRecord | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetAdminConfirm, setResetAdminConfirm] = useState('');
  const [resetMustChange, setResetMustChange] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSaving, setResetSaving] = useState(false);

  // Activate/Deactivate Modal
  const [statusTarget, setStatusTarget] = useState<ManagedUserRecord | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // User Activity Modal
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityData, setActivityData] = useState<UserActivityResponse | null>(null);

  // Security & Recovery tab state (admin only)
  const [recoveryStatus, setRecoveryStatus] = useState<AdminRecoveryKeyStatus | null>(null);
  const [allSessions, setAllSessions] = useState<ActiveSessionRecord[]>([]);
  const [securityLoading, setSecurityLoading] = useState(false);
  const [rotateDialogOpen, setRotateDialogOpen] = useState(false);
  const [rotatePassword, setRotatePassword] = useState('');
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [freshRecoveryKey, setFreshRecoveryKey] = useState<string | null>(null);

  const loadCoreData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tasks: Promise<void>[] = [];
      if (canManageUsers) {
        tasks.push(
          apiRequest<{ items: ManagedUserRecord[] }>('/api/users').then((res) => setUsers(res.items))
        );
      }
      if (canManageUsers || canManageRoles) {
        tasks.push(
          apiRequest<{ items: RoleRecord[] }>('/api/roles').then((res) => setRoles(res.items))
        );
        tasks.push(
          apiRequest<{ items: PermissionItem[] }>('/api/permissions').then((res) =>
            setPermissions(res.items)
          )
        );
      }
      await Promise.all(tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الموظفين والصلاحيات.');
    } finally {
      setLoading(false);
    }
  }, [canManageUsers, canManageRoles]);

  const loadSecurityData = useCallback(async () => {
    if (!isAdmin) return;
    setSecurityLoading(true);
    try {
      const [recRes, sessRes] = await Promise.all([
        apiRequest<AdminRecoveryKeyStatus>('/api/auth/recovery-key/status'),
        apiRequest<{ items: ActiveSessionRecord[] }>('/api/sessions'),
      ]);
      setRecoveryStatus(recRes);
      setAllSessions(sessRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات أمان النظام.');
    } finally {
      setSecurityLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    if (activeTab === 'security' && isAdmin) {
      void loadSecurityData();
    }
  }, [activeTab, isAdmin, loadSecurityData]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && String(u.roleId) !== roleFilter) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (statusFilter === 'locked' && !u.isLocked) return false;
      if (q) {
        const hay = `${u.fullName} ${u.username} ${u.phone ?? ''} ${u.email ?? ''} ${u.roleNameAr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const kpis = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.isActive).length;
    const inactive = users.filter((u) => !u.isActive).length;
    const locked = users.filter((u) => u.isLocked).length;
    return { total, active, inactive, locked };
  }, [users]);

  const openCreateUser = () => {
    setEditingUser(null);
    setFormUsername('');
    setFormFullName('');
    setFormEmail('');
    setFormPhone('');
    const defaultRole = roles.find((r) => r.code === 'cashier') ?? roles[0];
    setFormRoleId(defaultRole ? String(defaultRole.id) : '');
    setFormPassword('');
    setFormConfirmPassword('');
    setFormMustChange(false);
    setFormError(null);
    setUserFormMode('create');
  };

  const openEditUser = (target: ManagedUserRecord) => {
    setEditingUser(target);
    setFormUsername(target.username);
    setFormFullName(target.fullName);
    setFormEmail(target.email ?? '');
    setFormPhone(target.phone ?? '');
    setFormRoleId(String(target.roleId));
    setFormError(null);
    setUserFormMode('edit');
  };

  const handleSaveUser = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (userFormMode === 'create') {
      const parsed = createUserSchema.safeParse({
        username: formUsername,
        fullName: formFullName,
        email: formEmail,
        phone: formPhone,
        roleId: Number(formRoleId),
        password: formPassword,
        confirmPassword: formConfirmPassword,
        mustChangePassword: formMustChange,
      });
      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة بيانات الموظف.');
        return;
      }

      setFormSaving(true);
      try {
        const created = await apiRequest<ManagedUserRecord>('/api/users', {
          method: 'POST',
          body: parsed.data,
        });
        setUserFormMode(null);
        setNotice(`تم إنشاء حساب الموظف «${created.fullName}» بدور ${created.roleNameAr}.`);
        await loadCoreData();
        onDataChanged?.();
      } catch (err) {
        setFormError(err instanceof ApiClientError ? err.message : 'تعذر إنشاء الحساب.');
      } finally {
        setFormSaving(false);
      }
    } else if (userFormMode === 'edit' && editingUser) {
      const parsed = updateUserSchema.safeParse({
        fullName: formFullName,
        email: formEmail,
        phone: formPhone,
        roleId: Number(formRoleId),
      });
      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة البيانات المدخلة.');
        return;
      }

      setFormSaving(true);
      try {
        const updated = await apiRequest<ManagedUserRecord>(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: parsed.data,
        });
        setUserFormMode(null);
        setNotice(`تم تحديث بيانات الموظف «${updated.fullName}» بنجاح.`);
        await loadCoreData();
        if (updated.id === currentUser?.id) {
          await refreshMe();
        }
        onDataChanged?.();
      } catch (err) {
        setFormError(err instanceof ApiClientError ? err.message : 'تعذر تحديث بيانات الحساب.');
      } finally {
        setFormSaving(false);
      }
    }
  };

  const handleResetPasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!resetTarget) return;
    setResetError(null);

    const parsed = resetUserPasswordSchema.safeParse({
      newPassword: resetNewPassword,
      confirmPassword: resetConfirmPassword,
      mustChangePassword: resetMustChange,
      confirmAdminPassword:
        resetTarget.roleCode === 'admin' ? resetAdminConfirm : undefined,
    });
    if (!parsed.success) {
      setResetError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة كلمة المرور الجديدة.');
      return;
    }

    setResetSaving(true);
    try {
      const res = await apiRequest<{ ok: true; revokedSessions: number }>(
        `/api/users/${resetTarget.id}/reset-password`,
        { method: 'POST', body: parsed.data }
      );
      setNotice(
        `تمت إعادة تعيين كلمة مرور «${resetTarget.fullName}» وإلغاء ${res.revokedSessions} جلسة نشطة.`
      );
      setResetTarget(null);
      await loadCoreData();
      onDataChanged?.();
    } catch (err) {
      setResetError(
        err instanceof ApiClientError ? err.message : 'تعذر إعادة تعيين كلمة المرور.'
      );
    } finally {
      setResetSaving(false);
    }
  };

  const handleToggleUserStatus = async () => {
    if (!statusTarget) return;
    setStatusError(null);
    setStatusSaving(true);
    try {
      const nextActive = !statusTarget.isActive;
      await apiRequest<ManagedUserRecord>(`/api/users/${statusTarget.id}/status`, {
        method: 'POST',
        body: { isActive: nextActive, reasonAr: statusReason.trim() || null },
      });
      setNotice(
        nextActive
          ? `تم إعادة تفعيل حساب الموظف «${statusTarget.fullName}».`
          : `تم تعطيل حساب الموظف «${statusTarget.fullName}» وإنهاء جميع جلساته النشطة فوراً.`
      );
      setStatusTarget(null);
      setStatusReason('');
      await loadCoreData();
      onDataChanged?.();
    } catch (err) {
      setStatusError(err instanceof ApiClientError ? err.message : 'تعذر تغيير حالة الحساب.');
    } finally {
      setStatusSaving(false);
    }
  };

  const handleUnlockUser = async (target: ManagedUserRecord) => {
    setError(null);
    try {
      await apiRequest(`/api/users/${target.id}/unlock`, { method: 'POST' });
      setNotice(`تم فك القفل المؤقت عن حساب «${target.fullName}».`);
      await loadCoreData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر فك قفل الحساب.');
    }
  };

  const handleRevokeUserSessions = async (target: ManagedUserRecord) => {
    setError(null);
    try {
      const res = await apiRequest<{ ok: true; revokedCount: number }>(
        `/api/users/${target.id}/revoke-sessions`,
        { method: 'POST' }
      );
      setNotice(`تم إنهاء ${res.revokedCount} جلسة نشطة للحساب «${target.fullName}».`);
      await loadCoreData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر إنهاء جلسات المستخدم.');
    }
  };

  const openUserActivity = async (target: ManagedUserRecord) => {
    setActivityOpen(true);
    setActivityLoading(true);
    setActivityData(null);
    try {
      const data = await apiRequest<UserActivityResponse>(`/api/users/${target.id}/activity`);
      setActivityData(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تحميل نشاط المستخدم.');
      setActivityOpen(false);
    } finally {
      setActivityLoading(false);
    }
  };

  const handleRotateRecoveryKey = async (event: FormEvent) => {
    event.preventDefault();
    setRotateError(null);
    const parsed = rotateRecoveryKeySchema.safeParse({ currentPassword: rotatePassword });
    if (!parsed.success) {
      setRotateError(parsed.error.issues[0]?.message ?? 'يرجى إدخال كلمة المرور الحالية.');
      return;
    }

    setRotating(true);
    try {
      const res = await apiRequest<GeneratedRecoveryKeyResponse>('/api/auth/recovery-key/rotate', {
        method: 'POST',
        body: parsed.data,
      });
      setRotateDialogOpen(false);
      setRotatePassword('');
      setFreshRecoveryKey(res.recoveryKey);
      await loadSecurityData();
      onDataChanged?.();
    } catch (err) {
      setRotateError(
        err instanceof ApiClientError ? err.message : 'تعذر توليد مفتاح الاستعادة الجديد.'
      );
    } finally {
      setRotating(false);
    }
  };

  const handleRevokeSystemSession = async (sessionId: number) => {
    try {
      await apiRequest(`/api/sessions/${sessionId}`, { method: 'DELETE' });
      setNotice(`تم إنهاء جلسة العمل رقم #${sessionId}.`);
      await loadSecurityData();
      await loadCoreData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر إنهاء الجلسة.');
    }
  };

  const userColumns: TableColumn<ManagedUserRecord>[] = [
    {
      key: 'name',
      header: 'الموظف',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {row.fullName}
            {row.id === currentUser?.id ? (
              <span className="mr-1.5 text-[11px] font-medium text-[#0F766E] dark:text-[#14B8A6]">
                (أنت)
              </span>
            ) : null}
          </p>
          <p dir="ltr" className="text-right font-mono text-xs text-slate-500 dark:text-slate-400">
            @{row.username}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'الدور الوظيفي',
      render: (row) => (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <Shield
            className={`h-3.5 w-3.5 ${
              row.roleCode === 'admin' ? 'text-[#0D9488]' : 'text-slate-400'
            }`}
            aria-hidden="true"
          />
          {row.roleNameAr}
        </span>
      ),
    },
    {
      key: 'contact',
      header: 'التواصل',
      render: (row) => (
        <div className="text-xs text-slate-600 dark:text-slate-400">
          <p dir="ltr" className="text-right tabular-nums">
            {row.phone || '—'}
          </p>
          {row.email ? (
            <p dir="ltr" className="text-right text-[11px] text-slate-400">
              {row.email}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'lastLogin',
      header: 'آخر تسجيل دخول',
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-slate-600 tabular-nums dark:text-slate-400">
          {row.lastLoginAt ? formatArabicDateTime(row.lastLoginAt, tz) : 'لم يسجّل الدخول بعد'}
        </span>
      ),
    },
    {
      key: 'sessions',
      header: 'الجلسات',
      align: 'center',
      render: (row) => (
        <span
          className={`text-xs font-semibold tabular-nums ${
            row.activeSessionsCount > 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-slate-400'
          }`}
        >
          {row.activeSessionsCount}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (row) => {
        if (row.isLocked) {
          return (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              مقفل مؤقتاً
            </span>
          );
        }
        if (!row.isActive) {
          return (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
              معطّل
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            نشط
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'center',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="عرض نشاط وجلسات الموظف"
            onClick={() => void openUserActivity(row)}
            icon={<Activity className="h-3.5 w-3.5" />}
          >
            النشاط
          </Button>
          <Button
            variant="ghost"
            size="sm"
            title="تعديل بيانات ودور الموظف"
            onClick={() => openEditUser(row)}
            icon={<Edit3 className="h-3.5 w-3.5" />}
          >
            تعديل
          </Button>
          <Button
            variant="ghost"
            size="sm"
            title="إعادة تعيين كلمة المرور"
            onClick={() => {
              setResetTarget(row);
              setResetNewPassword('');
              setResetConfirmPassword('');
              setResetAdminConfirm('');
              setResetMustChange(false);
              setResetError(null);
            }}
            icon={<KeyRound className="h-3.5 w-3.5" />}
          >
            كلمة المرور
          </Button>
          {row.isLocked ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleUnlockUser(row)}
              icon={<Unlock className="h-3.5 w-3.5 text-amber-600" />}
            >
              فك القفل
            </Button>
          ) : null}
          {row.activeSessionsCount > 0 && row.id !== currentUser?.id ? (
            <Button
              variant="ghost"
              size="sm"
              title="إنهاء جميع الجلسات النشطة لهذا الموظف"
              onClick={() => void handleRevokeUserSessions(row)}
              icon={<LogOut className="h-3.5 w-3.5 text-slate-500" />}
            />
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            disabled={row.id === currentUser?.id}
            title={
              row.id === currentUser?.id
                ? 'لا يمكنك تعطيل حسابك الشخصي'
                : row.isActive
                  ? 'تعطيل الحساب'
                  : 'إعادة تفعيل الحساب'
            }
            onClick={() => {
              setStatusTarget(row);
              setStatusReason('');
              setStatusError(null);
            }}
            icon={
              row.isActive ? (
                <UserX className="h-3.5 w-3.5 text-rose-600" />
              ) : (
                <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
              )
            }
          >
            {row.isActive ? 'تعطيل' : 'تفعيل'}
          </Button>
        </div>
      ),
    },
  ];

  const assignableRoles = useMemo(
    () => (isAdmin ? roles : roles.filter((r) => r.code !== 'admin')),
    [roles, isAdmin]
  );

  return (
    <div className="space-y-5">
      {/* Module Header & Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            الموظفون، الأدوار، الصلاحيات وسجل التدقيق
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إدارة حسابات الموظفين، توزيع الصلاحيات التفصيلية لكل عملية، ومراقبة سجل التدقيق الأمني.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          {availableTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488] dark:text-slate-950'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.labelAr}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* TAB 1: USERS MANAGEMENT */}
      {activeTab === 'users' && canManageUsers ? (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <CardBody className="flex items-center justify-between py-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    إجمالي الحسابات
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatNumber(kpis.total)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-[#0B1F3A] dark:bg-slate-800 dark:text-[#14B8A6]">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="flex items-center justify-between py-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    الحسابات النشطة
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                    {formatNumber(kpis.active)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                  <UserCheck className="h-5 w-5" aria-hidden="true" />
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="flex items-center justify-between py-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    الحسابات المعطلة
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-rose-700 tabular-nums dark:text-rose-400">
                    {formatNumber(kpis.inactive)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400">
                  <UserX className="h-5 w-5" aria-hidden="true" />
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="flex items-center justify-between py-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    مقفل مؤقتاً (أمان)
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-400">
                    {formatNumber(kpis.locked)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
                  <Lock className="h-5 w-5" aria-hidden="true" />
                </div>
              </CardBody>
            </Card>
          </div>

          {/* Filter & Action Toolbar */}
          <Card>
            <CardHeader
              title="قائمة حسابات الموظفين"
              subtitle={`عرض ${filteredUsers.length} من أصل ${users.length} حساب`}
              action={
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadCoreData()}
                    icon={<RefreshCw className="h-3.5 w-3.5" />}
                  >
                    تحديث
                  </Button>
                  <Button
                    size="sm"
                    onClick={openCreateUser}
                    icon={<UserPlus className="h-4 w-4" />}
                  >
                    إضافة موظف جديد
                  </Button>
                </div>
              }
            />
            <CardBody className="space-y-4">
              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
                <Input
                  label="بحث عن موظف"
                  placeholder="بحث بالاسم، اسم المستخدم، الهاتف..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  leadingIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="users-role-filter"
                    className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                  >
                    الدور الوظيفي
                  </label>
                  <select
                    id="users-role-filter"
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="">جميع الأدوار الوظيفية</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="users-status-filter"
                    className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                  >
                    حالة الحساب
                  </label>
                  <select
                    id="users-status-filter"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'all' | 'active' | 'inactive' | 'locked')
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="all">جميع الحالات</option>
                    <option value="active">نشط فقط</option>
                    <option value="inactive">معطل فقط</option>
                    <option value="locked">مقفل مؤقتاً</option>
                  </select>
                </div>
              </div>

              {!loading && filteredUsers.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" />}
                  title="لا توجد حسابات مطابقة"
                  description="جرّب تغيير عبارة البحث أو إضافة حساب موظف جديد."
                />
              ) : (
                <DataTable
                  columns={userColumns}
                  rows={filteredUsers}
                  rowKey={(u) => u.id}
                  loading={loading}
                />
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}

      {/* TAB 2: ROLES & GRANULAR PERMISSIONS MATRIX */}
      {activeTab === 'roles' && canManageRoles ? (
        <RolesPermissionsTab
          roles={roles}
          permissions={permissions}
          loading={loading}
          onRefresh={loadCoreData}
          onPermissionsChanged={() => {
            void refreshMe();
            onDataChanged?.();
          }}
        />
      ) : null}

      {/* TAB 3: AUDIT LOG EXPLORER */}
      {activeTab === 'audit' && canViewAudit ? (
        <AuditLogTab users={users} timezone={tz} />
      ) : null}

      {/* TAB 4: SYSTEM SECURITY, ACTIVE SESSIONS & OFFLINE ADMIN RECOVERY */}
      {activeTab === 'security' && isAdmin ? (
        <div className="space-y-5">
          {/* Admin Recovery Key Card */}
          <Card>
            <CardHeader
              title="مفتاح استعادة مدير النظام (بدون إنترنت)"
              subtitle="يُستخدم لاستعادة حساب المدير عند نسيان كلمة المرور أو القفل المؤقت دون الاعتماد على أي خادم خارجي."
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setRotatePassword('');
                    setRotateError(null);
                    setRotateDialogOpen(true);
                  }}
                  icon={<KeyRound className="h-3.5 w-3.5" />}
                >
                  توليد مفتاح استعادة جديد
                </Button>
              }
            />
            <CardBody>
              {securityLoading && !recoveryStatus ? (
                <p className="py-4 text-xs text-slate-500">جارٍ التحقق من حالة مفتاح الاستعادة...</p>
              ) : recoveryStatus ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <p className="text-xs text-slate-500 dark:text-slate-400">حالة المفتاح المحلي</p>
                    <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      {recoveryStatus.configured ? 'مفعّل ومشفّر بأمان' : 'غير مولّد بعد'}
                    </p>
                    {recoveryStatus.keyHint ? (
                      <p dir="ltr" className="mt-1 text-right font-mono text-xs text-slate-600 dark:text-slate-400">
                        {recoveryStatus.keyHint}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <p className="text-xs text-slate-500 dark:text-slate-400">تاريخ التوليد</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {recoveryStatus.createdAt
                        ? formatArabicDateTime(recoveryStatus.createdAt, tz)
                        : '—'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <p className="text-xs text-slate-500 dark:text-slate-400">آخر استخدام للاستعادة</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {recoveryStatus.lastUsedAt
                        ? formatArabicDateTime(recoveryStatus.lastUsedAt, tz)
                        : 'لم يُستخدم بعد'}
                    </p>
                  </div>
                </div>
              ) : null}
            </CardBody>
          </Card>

          {/* Active System Sessions */}
          <Card>
            <CardHeader
              title="جميع جلسات العمل النشطة في النظام"
              subtitle={`${allSessions.length} جلسة مفتوحة حالياً عبر حسابات الموظفين`}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadSecurityData()}
                  icon={<RefreshCw className="h-3.5 w-3.5" />}
                >
                  تحديث
                </Button>
              }
            />
            <CardBody className="p-0">
              {allSessions.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Monitor className="h-6 w-6" />}
                    title="لا توجد جلسات نشطة"
                    description="ستظهر هنا جميع الجلسات المفتوحة للموظفين فور تسجيل دخولهم."
                  />
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {allSessions.map((sess) => (
                    <div
                      key={sess.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {sess.fullName}
                          </span>
                          <span dir="ltr" className="font-mono text-xs text-slate-500">
                            @{sess.username}
                          </span>
                          <span className="text-xs text-slate-500">· {sess.roleNameAr}</span>
                          {sess.isCurrent ? (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              · جلستك الحالية
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          جلسة #{sess.id} · بدأت: {formatArabicDateTime(sess.createdAt, tz)} · تنتهي:{' '}
                          {formatArabicDateTime(sess.expiresAt, tz)}
                        </p>
                      </div>

                      {!sess.isCurrent ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleRevokeSystemSession(sess.id)}
                          icon={<LogOut className="h-3.5 w-3.5 text-rose-600" />}
                        >
                          إنهاء الجلسة
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}

      {/* MODAL: Create / Edit User */}
      <Dialog
        open={userFormMode !== null}
        onClose={() => setUserFormMode(null)}
        title={userFormMode === 'create' ? 'إضافة حساب موظف جديد' : 'تعديل بيانات ودور الموظف'}
        subtitle={
          userFormMode === 'create'
            ? 'أنشئ حساباً مستقلاً للموظف وحدد دوره الوظيفي وكلمة مرور قوية.'
            : `تعديل حساب ${editingUser?.fullName ?? ''} (@${editingUser?.username ?? ''})`
        }
        size="md"
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <Input
            label="الاسم الكامل للموظف"
            required
            value={formFullName}
            onChange={(e) => setFormFullName(e.target.value)}
            placeholder="مثال: علي حسين الكاظمي"
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="اسم المستخدم للدخول"
              required
              disabled={userFormMode === 'edit'}
              dir="ltr"
              className="text-left"
              value={formUsername}
              onChange={(e) => setFormUsername(e.target.value)}
              placeholder="cashier1"
            />

            <div className="space-y-1.5">
              <label
                htmlFor="user-role-select"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                الدور الوظيفي <span className="text-rose-600">*</span>
              </label>
              <select
                id="user-role-select"
                value={formRoleId}
                onChange={(e) => setFormRoleId(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {assignableRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="رقم الهاتف (اختياري)"
              dir="ltr"
              className="text-left tabular-nums"
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
              placeholder="07700000000"
            />
            <Input
              label="البريد الإلكتروني (اختياري)"
              dir="ltr"
              className="text-left"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="name@store.local"
            />
          </div>

          {userFormMode === 'create' ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="كلمة المرور"
                  type="password"
                  required
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  autoComplete="new-password"
                />
                <Input
                  label="تأكيد كلمة المرور"
                  type="password"
                  required
                  value={formConfirmPassword}
                  onChange={(e) => setFormConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </div>

              <PasswordStrengthIndicator password={formPassword} />

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formMustChange}
                  onChange={(e) => setFormMustChange(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                />
                <span>مطالبة الموظف بتغيير كلمة المرور بعد أول دخول</span>
              </label>
            </>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setUserFormMode(null)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              loading={formSaving}
              icon={userFormMode === 'create' ? <Plus className="h-4 w-4" /> : undefined}
            >
              {userFormMode === 'create' ? 'إنشاء الحساب' : 'حفظ التعديلات'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* MODAL: Reset User Password */}
      <Dialog
        open={resetTarget !== null}
        onClose={() => setResetTarget(null)}
        title={`إعادة تعيين كلمة مرور: ${resetTarget?.fullName ?? ''}`}
        subtitle="سيتم تشفير كلمة المرور الجديدة وإنهاء جميع الجلسات النشطة لهذا الحساب فوراً."
        size="md"
      >
        <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
          {resetError ? <Alert variant="error">{resetError}</Alert> : null}

          {resetTarget?.roleCode === 'admin' ? (
            <Alert variant="warning" title="حماية حساب مدير النظام">
              لإعادة تعيين كلمة مرور حساب مدير نظام، يرجى تأكيد كلمة مرورك الحالية أولاً.
            </Alert>
          ) : null}

          {resetTarget?.roleCode === 'admin' ? (
            <Input
              label="كلمة مرورك الحالية للتأكيد"
              type="password"
              required
              value={resetAdminConfirm}
              onChange={(e) => setResetAdminConfirm(e.target.value)}
              autoComplete="current-password"
            />
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="كلمة المرور الجديدة"
              type="password"
              required
              value={resetNewPassword}
              onChange={(e) => setResetNewPassword(e.target.value)}
              autoComplete="new-password"
            />
            <Input
              label="تأكيد كلمة المرور الجديدة"
              type="password"
              required
              value={resetConfirmPassword}
              onChange={(e) => setResetConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>

          <PasswordStrengthIndicator password={resetNewPassword} />

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={resetMustChange}
              onChange={(e) => setResetMustChange(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
            />
            <span>إلزام المستخدم بتغيير كلمة المرور عند الدخول التالي</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setResetTarget(null)}>
              إلغاء
            </Button>
            <Button type="submit" loading={resetSaving} icon={<KeyRound className="h-4 w-4" />}>
              تحديث كلمة المرور
            </Button>
          </div>
        </form>
      </Dialog>

      {/* MODAL: Activate / Deactivate Confirmation */}
      <Dialog
        open={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        title={statusTarget?.isActive ? 'تأكيد تعطيل حساب الموظف' : 'تأكيد تفعيل حساب الموظف'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setStatusTarget(null)}>
              إلغاء
            </Button>
            <Button
              variant={statusTarget?.isActive ? 'danger' : 'primary'}
              loading={statusSaving}
              onClick={() => void handleToggleUserStatus()}
            >
              {statusTarget?.isActive ? 'تأكيد التعطيل وإنهاء الجلسات' : 'تأكيد إعادة التفعيل'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {statusError ? <Alert variant="error">{statusError}</Alert> : null}
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {statusTarget?.isActive ? (
              <>
                سيؤدي تعطيل حساب «<strong>{statusTarget.fullName}</strong>» إلى منعه من تسجيل الدخول
                وإلغاء جميع جلساته النشطة فوراً مع الحفاظ الكامل على فواتيره وسجل التدقيق السابق.
              </>
            ) : (
              <>
                سيتم إعادة تفعيل حساب «<strong>{statusTarget?.fullName}</strong>» والسماح له بتسجيل
                الدخول وفق صلاحيات دوره الحالي ({statusTarget?.roleNameAr}).
              </>
            )}
          </p>
          <Input
            label="ملاحظة أو سبب التغيير (اختياري — يُحفظ في سجل التدقيق)"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
            placeholder="مثال: انتهاء الوردية أو إجازة سنوية"
          />
        </div>
      </Dialog>

      {/* MODAL: User Activity & Sessions */}
      <Dialog
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        title={activityData ? `سجل نشاط: ${activityData.user.fullName}` : 'سجل نشاط الموظف'}
        subtitle={
          activityData
            ? `${activityData.user.roleNameAr} (@${activityData.user.username}) · آخر دخول: ${
                activityData.user.lastLoginAt
                  ? formatArabicDateTime(activityData.user.lastLoginAt, tz)
                  : 'لم يسجل بعد'
              }`
            : undefined
        }
        size="xl"
        footer={
          <Button variant="secondary" onClick={() => setActivityOpen(false)}>
            إغلاق
          </Button>
        }
      >
        {activityLoading || !activityData ? (
          <p className="py-8 text-center text-sm text-slate-500">جارٍ تحميل سجل نشاط الموظف...</p>
        ) : (
          <div className="space-y-5">
            <div>
              <h3 className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                الجلسات النشطة حالياً ({activityData.activeSessions.length})
              </h3>
              {activityData.activeSessions.length === 0 ? (
                <p className="rounded-lg border border-slate-200 px-3 py-3 text-xs text-slate-500 dark:border-slate-800">
                  لا توجد جلسات نشطة حالياً لهذا الموظف.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {activityData.activeSessions.map((s) => (
                    <div key={s.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        جلسة #{s.id}
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        بدأت: {formatArabicDateTime(s.createdAt, tz)} · تنتهي:{' '}
                        {formatArabicDateTime(s.expiresAt, tz)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                آخر العمليات المسجلة في سجل التدقيق ({activityData.recentLogs.length})
              </h3>
              {activityData.recentLogs.length === 0 ? (
                <p className="rounded-lg border border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800">
                  لا توجد عمليات مسجلة لهذا الموظف بعد.
                </p>
              ) : (
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {activityData.recentLogs.map((log) => (
                    <div key={log.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {log.actionLabelAr}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {formatArabicDateTime(log.createdAt, tz)}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">{log.summaryAr}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Dialog>

      {/* MODAL: Rotate Admin Recovery Key */}
      <Dialog
        open={rotateDialogOpen}
        onClose={() => setRotateDialogOpen(false)}
        title="توليد مفتاح استعادة جديد لمدير النظام"
        subtitle="سيؤدي توليد مفتاح جديد إلى إلغاء المفتاح السابق فوراً. يرجى تأكيد كلمة مرورك الحالية."
        size="md"
      >
        <form onSubmit={handleRotateRecoveryKey} className="space-y-4">
          {rotateError ? <Alert variant="error">{rotateError}</Alert> : null}
          <Input
            label="كلمة مرور مدير النظام الحالية"
            type="password"
            required
            value={rotatePassword}
            onChange={(e) => setRotatePassword(e.target.value)}
            autoComplete="current-password"
          />
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRotateDialogOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" loading={rotating} icon={<KeyRound className="h-4 w-4" />}>
              توليد المفتاح الجديد
            </Button>
          </div>
        </form>
      </Dialog>

      <OneTimeRecoveryKeyDialog
        recoveryKey={freshRecoveryKey}
        onClose={() => setFreshRecoveryKey(null)}
        title="تم توليد مفتاح استعادة جديد لمدير النظام"
      />
    </div>
  );
}
