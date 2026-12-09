import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { initializeDatabase } from '../database/connection';
import { createApiRouter } from '../routes/index';
import { errorMiddleware } from '../middleware/error.middleware';
import {
  generateAdminRecoveryKey,
  hashPassword,
  needsPasswordRehash,
  verifyAdminRecoveryKey,
  verifyPassword,
} from '../security/password';
import {
  evaluatePasswordPolicy,
  hasAnyPermission,
  inferAuditModuleCode,
  isAccountLocked,
  sanitizeAuditValue,
} from '../../shared/utils/securityPolicy';

async function startTestServer() {
  const dbContext = initializeDatabase({ driver: 'preview-memory' });
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter(dbContext));
  app.use(errorMiddleware);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function request<T = unknown>(
    path: string,
    opts?: { method?: string; token?: string; body?: unknown }
  ): Promise<{ status: number; data: T; rawText: string }> {
    const headers: Record<string, string> = {};
    if (opts?.token) {
      headers.Authorization = `Bearer ${opts.token}`;
    }
    if (opts?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts?.method ?? 'GET',
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const rawText = await res.text();
    let data: T;
    try {
      data = rawText ? (JSON.parse(rawText) as T) : ({} as T);
    } catch {
      data = rawText as unknown as T;
    }
    return { status: res.status, data, rawText };
  }

  async function close() {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    dbContext.adapter.close();
  }

  return { dbContext, request, close };
}

test('Pure security policy, PBKDF2-SHA512 hashing, legacy scrypt verification, recovery keys & audit redaction', () => {
  // Password policy
  assert.equal(evaluatePasswordPolicy('short1').valid, false);
  assert.equal(evaluatePasswordPolicy('12345678').valid, false);
  assert.equal(evaluatePasswordPolicy('password123').valid, false);
  assert.equal(evaluatePasswordPolicy('OnlyLetters').valid, false);

  const strongEval = evaluatePasswordPolicy('MarketPro@2026');
  assert.equal(strongEval.valid, true);
  assert.equal(strongEval.strength, 'strong');

  // PBKDF2-SHA512 hashing & verification
  const hashed = hashPassword('SecurePass#2026');
  assert.ok(hashed.startsWith('pbkdf2_sha512$310000$'));
  assert.equal(verifyPassword('SecurePass#2026', hashed), true);
  assert.equal(verifyPassword('WrongPass#2026', hashed), false);
  assert.equal(needsPasswordRehash(hashed), false);

  // Legacy scrypt hash backward compatibility + rehash flag
  const salt = crypto.randomBytes(16).toString('hex');
  const scryptDerived = crypto
    .scryptSync('LegacyPass2026', salt, 64, { N: 16384, r: 8, p: 1 })
    .toString('hex');
  const legacyHash = `scrypt$${salt}$${scryptDerived}`;
  assert.equal(verifyPassword('LegacyPass2026', legacyHash), true);
  assert.equal(verifyPassword('WrongPass', legacyHash), false);
  assert.equal(needsPasswordRehash(legacyHash), true);

  // Recovery key generation & verification
  const rk = generateAdminRecoveryKey();
  assert.ok(rk.plainKey.startsWith('MP-'));
  assert.ok(rk.keyHint.includes('****'));
  assert.equal(verifyAdminRecoveryKey(rk.plainKey, rk.keyHash), true);
  assert.equal(verifyAdminRecoveryKey(rk.plainKey.toLowerCase(), rk.keyHash), true);
  assert.equal(verifyAdminRecoveryKey('MP-0000-0000-0000-0000-0000', rk.keyHash), false);

  // Audit redaction never leaks passwords, hashes, tokens, or recovery keys
  const sanitized = sanitizeAuditValue({
    username: 'cashier1',
    password: 'MySecretPassword99',
    nested: {
      passwordHash: 'pbkdf2_sha512$310000$abc$def',
      recoveryKey: 'MP-AAAA-BBBB-CCCC-DDDD-EEEE',
      token: 'secret-token-value',
      safeField: 'ظاهر',
    },
  });
  const serialized = JSON.stringify(sanitized);
  assert.ok(!serialized.includes('MySecretPassword99'));
  assert.ok(!serialized.includes('pbkdf2_sha512'));
  assert.ok(!serialized.includes('MP-AAAA'));
  assert.ok(!serialized.includes('secret-token-value'));
  assert.equal(sanitized.nested.safeField, 'ظاهر');

  // Module inference & permission helpers
  assert.equal(inferAuditModuleCode('auth.login', 'users'), 'auth');
  assert.equal(inferAuditModuleCode('roles.update', 'roles'), 'roles');
  assert.equal(inferAuditModuleCode('sales.discount_applied', 'sales_invoices'), 'sales');
  assert.equal(inferAuditModuleCode('reports.export', 'reports'), 'reports');
  assert.equal(
    hasAnyPermission({ roleCode: 'cashier', permissions: ['pos.operate'] }, 'pos.operate'),
    true
  );
  assert.equal(
    hasAnyPermission({ roleCode: 'cashier', permissions: ['pos.operate'] }, 'profits.view'),
    false
  );
  assert.equal(hasAnyPermission({ roleCode: 'admin', permissions: [] }, 'profits.view'), true);

  assert.equal(isAccountLocked(new Date(Date.now() + 60_000).toISOString()), true);
  assert.equal(isAccountLocked(new Date(Date.now() - 60_000).toISOString()), false);
});

test('End-to-end HTTP RBAC, granular permission enforcement, cost/profit redaction, lockout prevention & audit logging', async () => {
  const env = await startTestServer();
  const adminPassword = 'AdminStrong#2026';
  const cashierPassword = 'CashierPass#2026';
  const viewerPassword = 'ViewerPass#2026';

  try {
    // 1. Setup initial admin and capture one-time recovery key
    const setupRes = await env.request<{
      token: string;
      user: { id: number; username: string; roleCode: string; permissions: string[] };
      recoveryKey?: string;
    }>('/api/auth/setup', {
      method: 'POST',
      body: {
        storeName: 'سوبرماركت الأمان',
        fullName: 'أحمد المدير',
        username: 'admin',
        password: adminPassword,
        confirmPassword: adminPassword,
        phone: '07701112233',
      },
    });
    assert.equal(setupRes.status, 201);
    assert.ok(setupRes.data.token.length >= 32);
    assert.ok(setupRes.data.recoveryKey && setupRes.data.recoveryKey.startsWith('MP-'));
    assert.ok(!setupRes.rawText.includes('passwordHash'));
    assert.ok(!setupRes.rawText.includes('password_hash'));
    assert.ok(!setupRes.rawText.includes('pbkdf2_sha512'));
    assert.ok(!setupRes.rawText.includes(adminPassword));

    const adminToken = setupRes.data.token;
    const adminId = setupRes.data.user.id;
    let currentRecoveryKey = setupRes.data.recoveryKey!;

    // 2. Inspect default 6 roles (including Viewer) & granular permissions catalog
    const rolesRes = await env.request<{
      items: Array<{ id: number; code: string; nameAr: string; isSystem: boolean; permissions: string[] }>;
    }>('/api/roles', { token: adminToken });
    assert.equal(rolesRes.status, 200);
    const rolesByCode = new Map(rolesRes.data.items.map((r) => [r.code, r]));
    for (const code of ['admin', 'manager', 'cashier', 'inventory', 'accountant', 'viewer']) {
      assert.ok(rolesByCode.has(code), `Missing role ${code}`);
    }

    const permsRes = await env.request<{ items: Array<{ code: string }> }>('/api/permissions', {
      token: adminToken,
    });
    assert.equal(permsRes.status, 200);
    const permCodes = new Set(permsRes.data.items.map((p) => p.code));
    for (const requiredPerm of [
      'products.view',
      'products.create',
      'products.edit',
      'products.archive',
      'products.view_cost',
      'purchases.create',
      'purchases.confirm',
      'purchases.return',
      'pos.operate',
      'pos.discount',
      'sales.void',
      'profits.view',
      'expenses.create',
      'reports.export',
      'users.manage',
      'roles.manage',
      'audit.view',
      'settings.manage',
      'backup.restore',
    ]) {
      assert.ok(permCodes.has(requiredPerm), `Missing granular permission ${requiredPerm}`);
    }

    // 3. Create custom role and edit its permissions
    const customRoleRes = await env.request<{ id: number; code: string }>('/api/roles', {
      method: 'POST',
      token: adminToken,
      body: {
        nameAr: 'مشرف مبيعات مسائي',
        descriptionAr: 'يبيع ويطبق خصومات بدون عرض الأرباح',
        permissionCodes: ['dashboard.view', 'products.view', 'pos.operate', 'pos.discount', 'sales.view'],
      },
    });
    assert.equal(customRoleRes.status, 201);

    const updateRoleRes = await env.request('/api/roles/' + customRoleRes.data.id, {
      method: 'PUT',
      token: adminToken,
      body: {
        nameAr: 'مشرف مبيعات مسائي محدث',
        descriptionAr: 'صلاحيات محدثة',
        permissionCodes: ['dashboard.view', 'products.view', 'pos.operate', 'sales.view'],
      },
    });
    assert.equal(updateRoleRes.status, 200);

    // 4. Create Cashier & Viewer users
    const cashierCreate = await env.request<{ id: number; username: string }>('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        fullName: 'مصطفى الكاشير',
        username: 'cashier1',
        phone: '07702223344',
        roleId: rolesByCode.get('cashier')!.id,
        password: cashierPassword,
        isActive: true,
      },
    });
    assert.equal(cashierCreate.status, 201);
    assert.ok(!cashierCreate.rawText.includes(cashierPassword));
    assert.ok(!cashierCreate.rawText.includes('passwordHash'));

    const viewerCreate = await env.request<{ id: number; username: string }>('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        fullName: 'زينب المراقب',
        username: 'viewer1',
        phone: '07703334455',
        roleId: rolesByCode.get('viewer')!.id,
        password: viewerPassword,
        isActive: true,
      },
    });
    assert.equal(viewerCreate.status, 201);

    // Seed a category, unit & product with stock via Admin
    const catRes = await env.request<{ id: number }>('/api/categories', {
      method: 'POST',
      token: adminToken,
      body: { nameAr: 'مواد غذائية' },
    });
    assert.equal(catRes.status, 201);

    const unitsRes = await env.request<{ items: Array<{ id: number; code: string }> }>('/api/units', {
      token: adminToken,
    });
    const pieceUnitId = unitsRes.data.items.find((u) => u.code === 'piece')!.id;

    const prodRes = await env.request<{ id: number; costPriceIqd: number; salePriceIqd: number }>(
      '/api/products',
      {
        method: 'POST',
        token: adminToken,
        body: {
          nameAr: 'زيت طبخ 1 لتر',
          categoryId: catRes.data.id,
          baseUnitId: pieceUnitId,
          costPriceIqd: 2000,
          salePriceIqd: 2750,
          openingStock: { quantity: 20, unitCostIqd: 2000 },
          barcodes: [{ barcode: '6281000000011', isPrimary: true }],
        },
      }
    );
    assert.equal(prodRes.status, 201);
    assert.equal(prodRes.data.costPriceIqd, 2000);

    // Update product price so we generate an audit log with before/after snapshot
    const prodEditRes = await env.request(`/api/products/${prodRes.data.id}`, {
      method: 'PUT',
      token: adminToken,
      body: {
        nameAr: 'زيت طبخ 1 لتر',
        categoryId: catRes.data.id,
        baseUnitId: pieceUnitId,
        costPriceIqd: 2000,
        salePriceIqd: 2800,
      },
    });
    assert.equal(prodEditRes.status, 200);

    // Update store settings so we generate an audit log with before/after snapshot
    const storeUpdateRes = await env.request('/api/store/settings', {
      method: 'PUT',
      token: adminToken,
      body: {
        storeName: 'سوبرماركت الأمان التجاري',
        defaultTaxRateBps: 0,
        lowStockThresholdDefault: 5,
      },
    });
    assert.equal(storeUpdateRes.status, 200);

    // 5. Log in as Cashier and verify strict backend permission enforcement
    const cashierLogin = await env.request<{ token: string; user: { id: number } }>('/api/auth/login', {
      method: 'POST',
      body: { username: 'cashier1', password: cashierPassword },
    });
    assert.equal(cashierLogin.status, 200);
    const cashierToken = cashierLogin.data.token;

    // Forbidden endpoints for Cashier must return 403
    assert.equal((await env.request('/api/users', { token: cashierToken })).status, 403);
    assert.equal((await env.request('/api/roles', { token: cashierToken })).status, 403);
    assert.equal((await env.request('/api/audit-logs', { token: cashierToken })).status, 403);
    assert.equal((await env.request('/api/store/settings', { token: cashierToken })).status, 403);
    assert.equal((await env.request('/api/reports/profit', { token: cashierToken })).status, 403);
    assert.equal((await env.request('/api/reports/financial', { token: cashierToken })).status, 403);
    assert.equal(
      (
        await env.request('/api/products', {
          method: 'POST',
          token: cashierToken,
          body: { nameAr: 'غير مصرح', baseUnitId: pieceUnitId, costPriceIqd: 500, salePriceIqd: 1000 },
        })
      ).status,
      403
    );

    // Cashier viewing products must have purchase cost, profit & stock cost value redacted to 0
    const cashierProducts = await env.request<{
      items: Array<{
        id: number;
        costPriceIqd: number;
        profitIqd: number;
        profitMarginPercent: number;
        stockValueIqd: number;
      }>;
    }>('/api/products', { token: cashierToken });
    assert.equal(cashierProducts.status, 200);
    assert.equal(cashierProducts.data.items[0].costPriceIqd, 0);
    assert.equal(cashierProducts.data.items[0].profitIqd, 0);
    assert.equal(cashierProducts.data.items[0].profitMarginPercent, 0);
    assert.equal(cashierProducts.data.items[0].stockValueIqd, 0);

    // Cashier dashboard must redact profits, expenses, inventory cost value, and audit logs
    const cashierDash = await env.request<{
      metrics: { monthlyGrossProfit: number; currentInventoryValue: number };
      recentAuditLogs: unknown[];
    }>('/api/dashboard/summary', { token: cashierToken });
    assert.equal(cashierDash.status, 200);
    assert.equal(cashierDash.data.metrics.monthlyGrossProfit, 0);
    assert.equal(cashierDash.data.metrics.currentInventoryValue, 0);
    assert.equal(cashierDash.data.recentAuditLogs.length, 0);

    // Cashier attempting to apply a discount without pos.discount must be blocked (403)
    const discountSaleAttempt = await env.request('/api/sales/invoices/complete', {
      method: 'POST',
      token: cashierToken,
      body: {
        items: [{ productId: prodRes.data.id, quantity: 1, unitPriceIqd: 2800, discountIqd: 250 }],
        invoiceDiscountIqd: 0,
        payments: [{ paymentMethod: 'cash', amountIqd: 2550 }],
      },
    });
    assert.equal(discountSaleAttempt.status, 403);

    // Cashier completing a regular sale WITHOUT discount succeeds (201)
    const normalSale = await env.request<{ id: number }>('/api/sales/invoices/complete', {
      method: 'POST',
      token: cashierToken,
      body: {
        items: [{ productId: prodRes.data.id, quantity: 1, unitPriceIqd: 2800, discountIqd: 0 }],
        invoiceDiscountIqd: 0,
        payments: [{ paymentMethod: 'cash', amountIqd: 2800 }],
      },
    });
    assert.equal(normalSale.status, 201);

    // Cashier attempting to cancel/void the sale without sales.void must be blocked (403)
    const cancelByCashier = await env.request(`/api/sales/invoices/${normalSale.data.id}/cancel`, {
      method: 'POST',
      token: cashierToken,
      body: { reasonAr: 'محاولة إلغاء غير مصرح بها' },
    });
    assert.equal(cancelByCashier.status, 403);

    // 6. Log in as Viewer and verify read-only access (GET allowed, all writes 403)
    const viewerLogin = await env.request<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { username: 'viewer1', password: viewerPassword },
    });
    assert.equal(viewerLogin.status, 200);
    const viewerToken = viewerLogin.data.token;

    assert.equal((await env.request('/api/products', { token: viewerToken })).status, 200);
    assert.equal((await env.request('/api/sales/invoices', { token: viewerToken })).status, 200);
    assert.equal((await env.request('/api/reports/sales', { token: viewerToken })).status, 200);
    assert.equal(
      (
        await env.request('/api/products', {
          method: 'POST',
          token: viewerToken,
          body: { nameAr: 'رفض', baseUnitId: pieceUnitId, costPriceIqd: 100, salePriceIqd: 200 },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await env.request('/api/expenses', {
          method: 'POST',
          token: viewerToken,
          body: { categoryId: 1, amountIqd: 5000, paymentMethod: 'cash', descriptionAr: 'اختبار' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await env.request('/api/sales/invoices/complete', {
          method: 'POST',
          token: viewerToken,
          body: {
            items: [{ productId: prodRes.data.id, quantity: 1, unitPriceIqd: 2800, discountIqd: 0 }],
            payments: [{ paymentMethod: 'cash', amountIqd: 2800 }],
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await env.request('/api/store/settings', {
          method: 'PUT',
          token: viewerToken,
          body: { storeName: 'محاولة تغيير', defaultTaxRateBps: 0, lowStockThresholdDefault: 5 },
        })
      ).status,
      403
    );

    // 7. Deactivating Cashier immediately revokes active token and blocks login
    const deactivateCashier = await env.request(`/api/users/${cashierCreate.data.id}/status`, {
      method: 'POST',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(deactivateCashier.status, 200);

    const revokedCheck = await env.request('/api/auth/me', { token: cashierToken });
    assert.equal(revokedCheck.status, 401);

    const disabledLogin = await env.request<{ code: string }>('/api/auth/login', {
      method: 'POST',
      body: { username: 'cashier1', password: cashierPassword },
    });
    assert.equal(disabledLogin.status, 403);
    assert.equal(disabledLogin.data.code, 'ACCOUNT_DISABLED');

    // 8. Admin Lockout Prevention & Protected Admin Password Reset
    const selfDeactivate = await env.request<{ code: string }>(`/api/users/${adminId}/status`, {
      method: 'POST',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(selfDeactivate.status, 409);
    assert.equal(selfDeactivate.data.code, 'CANNOT_DEACTIVATE_SELF');

    const demoteLastAdmin = await env.request<{ code: string }>(`/api/users/${adminId}`, {
      method: 'PUT',
      token: adminToken,
      body: { fullName: 'أحمد المدير', roleId: rolesByCode.get('cashier')!.id },
    });
    assert.equal(demoteLastAdmin.status, 409);
    assert.equal(demoteLastAdmin.data.code, 'LAST_ADMIN_PROTECTED');

    // Resetting admin password requires current admin password confirmation
    const resetNoConfirm = await env.request(`/api/users/${adminId}/reset-password`, {
      method: 'POST',
      token: adminToken,
      body: { newPassword: 'NewAdminPass#2026' },
    });
    assert.equal(resetNoConfirm.status, 400);

    const resetWrongConfirm = await env.request(`/api/users/${adminId}/reset-password`, {
      method: 'POST',
      token: adminToken,
      body: { newPassword: 'NewAdminPass#2026', confirmAdminPassword: 'WrongAdminPassword99' },
    });
    assert.equal(resetWrongConfirm.status, 401);

    // 9. Failed Login Lockout (5 attempts -> 423) & Offline Admin Recovery Flow
    for (let i = 0; i < 4; i += 1) {
      const failAttempt = await env.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'admin', password: `WrongAttempt${i}!` },
      });
      assert.equal(failAttempt.status, 401);
    }
    const fifthFail = await env.request<{ code: string }>('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'WrongAttempt5!' },
    });
    assert.equal(fifthFail.status, 423);
    assert.equal(fifthFail.data.code, 'ACCOUNT_LOCKED');

    // Even correct password is blocked while locked
    const lockedLogin = await env.request<{ code: string }>('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: adminPassword },
    });
    assert.equal(lockedLogin.status, 423);

    // Recover admin offline with recovery key -> resets password, unlocks, revokes sessions, rotates key
    const recoveredPassword = 'RecoveredAdmin#2027';
    const recoverRes = await env.request<{
      ok: boolean;
      newRecoveryKey: string;
      newKeyHint: string;
    }>('/api/auth/recover-admin', {
      method: 'POST',
      body: {
        username: 'admin',
        recoveryKey: currentRecoveryKey,
        newPassword: recoveredPassword,
        confirmPassword: recoveredPassword,
      },
    });
    assert.equal(recoverRes.status, 200);
    assert.equal(recoverRes.data.ok, true);
    assert.ok(recoverRes.data.newRecoveryKey.startsWith('MP-'));
    assert.notEqual(recoverRes.data.newRecoveryKey, currentRecoveryKey);

    // Old recovery key must no longer work
    const reuseOldKey = await env.request('/api/auth/recover-admin', {
      method: 'POST',
      body: {
        username: 'admin',
        recoveryKey: currentRecoveryKey,
        newPassword: 'AnotherPassword#2028',
        confirmPassword: 'AnotherPassword#2028',
      },
    });
    assert.equal(reuseOldKey.status, 401);
    currentRecoveryKey = recoverRes.data.newRecoveryKey;

    // Prior admin token must be revoked after recovery
    assert.equal((await env.request('/api/auth/me', { token: adminToken })).status, 401);

    // Login with recovered password works
    const relogin = await env.request<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: recoveredPassword },
    });
    assert.equal(relogin.status, 200);
    const freshAdminToken = relogin.data.token;

    // 10. Searchable Audit Log & Zero Secret Exposure Verification
    const auditRes = await env.request<{
      total: number;
      items: Array<{
        actionCode: string;
        moduleCode: string;
        entityType: string;
        beforeData: Record<string, unknown> | null;
        afterData: Record<string, unknown> | null;
      }>;
    }>('/api/audit-logs?limit=100', { token: freshAdminToken });
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.data.total >= 10);

    const actionCodes = new Set(auditRes.data.items.map((a) => a.actionCode));
    assert.ok(actionCodes.has('auth.login'));
    assert.ok(actionCodes.has('auth.login_failed'));
    assert.ok(actionCodes.has('auth.account_locked'));
    assert.ok(actionCodes.has('auth.admin_recovery'));
    assert.ok(actionCodes.has('users.created'));
    assert.ok(actionCodes.has('roles.permissions_updated'));
    assert.ok(actionCodes.has('product.update'));
    assert.ok(actionCodes.has('store.settings_updated'));

    const productUpdateAudit = auditRes.data.items.find((a) => a.actionCode === 'product.update');
    assert.ok(productUpdateAudit?.beforeData);
    assert.ok(productUpdateAudit?.afterData);
    assert.equal(productUpdateAudit?.beforeData?.salePriceIqd, 2750);
    assert.equal(productUpdateAudit?.afterData?.salePriceIqd, 2800);

    const roleUpdateAudit = auditRes.data.items.find(
      (a) => a.actionCode === 'roles.permissions_updated'
    );
    assert.ok(roleUpdateAudit?.afterData);

    // Filter audit logs by moduleCode = 'auth'
    const authOnlyAudit = await env.request<{
      items: Array<{ moduleCode: string }>;
    }>('/api/audit-logs?moduleCode=auth', { token: freshAdminToken });
    assert.equal(authOnlyAudit.status, 200);
    assert.ok(authOnlyAudit.data.items.length > 0);
    assert.ok(authOnlyAudit.data.items.every((a) => a.moduleCode === 'auth'));

    // Ensure ZERO secret or password hash exposure across users, auth/me, and audit-logs
    const usersDump = await env.request('/api/users', { token: freshAdminToken });
    const meDump = await env.request('/api/auth/me', { token: freshAdminToken });
    const combinedPayload = `${usersDump.rawText}\n${meDump.rawText}\n${auditRes.rawText}`;

    for (const secret of [
      'passwordHash',
      'password_hash',
      'pbkdf2_sha512$',
      adminPassword,
      cashierPassword,
      viewerPassword,
      recoveredPassword,
      currentRecoveryKey,
    ]) {
      assert.ok(!combinedPayload.includes(secret), `Secret leaked in API response: ${secret}`);
    }
  } finally {
    await env.close();
  }
});
