import type { AuditLogEntry } from './domain';

export interface PermissionItem {
  id: number;
  code: string;
  moduleCode: string;
  nameAr: string;
  descriptionAr: string | null;
}

export interface RoleRecord {
  id: number;
  code: string;
  nameAr: string;
  descriptionAr: string | null;
  isSystem: boolean;
  usersCount: number;
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ManagedUserRecord {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  roleId: number;
  roleCode: string;
  roleNameAr: string;
  isActive: boolean;
  isLocked: boolean;
  lockedUntil: string | null;
  failedLoginAttempts: number;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  activeSessionsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserActivityResponse {
  user: ManagedUserRecord;
  activeSessions: ActiveSessionRecord[];
  recentLogs: DetailedAuditLogEntry[];
}

export interface ActiveSessionRecord {
  id: number;
  userId: number;
  username: string;
  fullName: string;
  roleNameAr: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface DetailedAuditLogEntry extends AuditLogEntry {
  moduleCode: string;
  username: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
}

export interface AuditLogSearchFilters {
  search?: string;
  userId?: number;
  actionCode?: string;
  moduleCode?: string;
  entityId?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}

export interface AuditLogSearchResponse {
  items: DetailedAuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
  filterOptions: {
    users: Array<{ id: number; username: string; fullName: string }>;
    actionCodes: Array<{ code: string; labelAr: string }>;
    modules: Array<{ code: string; labelAr: string }>;
  };
}

export interface AdminRecoveryKeyStatus {
  configured: boolean;
  keyHint: string | null;
  createdAt: string | null;
  lastUsedAt: string | null;
  envOverrideConfigured: boolean;
}

export interface GeneratedRecoveryKeyResponse {
  recoveryKey: string;
  keyHint: string;
  createdAt: string;
}

export const PERMISSION_MODULE_LABELS_AR: Record<string, string> = {
  dashboard: 'لوحة التحكم',
  products: 'المنتجات والتسعير',
  categories: 'التصنيفات',
  inventory: 'المخزون والجرد',
  printing: 'الطباعة والباركود',
  purchases: 'المشتريات',
  suppliers: 'الموردون',
  pos: 'نقطة البيع والخصومات',
  sales: 'فواتير المبيعات',
  returns: 'مرتجعات المبيعات',
  customers: 'العملاء والذمم',
  cash_register: 'الصندوق والورديات',
  expenses: 'المصروفات التشغيلية',
  accounting: 'المحاسبة والأرباح',
  reports: 'التقارير والتصدير',
  employees: 'الموظفون والأدوار والتدقيق',
  backup: 'النسخ الاحتياطي والاستعادة',
  settings: 'إعدادات المتجر',
};

export const AUDIT_MODULE_LABELS_AR: Record<string, string> = {
  auth: 'الدخول والأمان',
  employees: 'الموظفون والمستخدمون',
  roles: 'الأدوار والصلاحيات',
  products: 'المنتجات والتصنيفات',
  inventory: 'المخزون والجرد',
  purchases: 'المشتريات والموردون',
  sales: 'المبيعات والمرتجعات',
  customers: 'العملاء والقبض',
  cash_register: 'الصندوق النقدي',
  expenses: 'المصروفات',
  reports: 'التقارير والتصدير',
  settings: 'إعدادات المتجر',
  backup: 'النسخ الاحتياطي',
  system: 'النظام',
};
