import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeDatabase } from './connection';
import { AuthService, AuthServiceError } from '../services/auth.service';
import { DashboardService } from '../services/dashboard.service';
import { StoreService } from '../services/store.service';
import { SearchRepository } from '../repositories/search.repository';
import path from 'node:path';
import { assertConfinedPath } from '../config/paths';

const EXPECTED_CORE_TABLES = [
  'users',
  'roles',
  'permissions',
  'store_settings',
  'products',
  'categories',
  'units',
  'product_barcodes',
  'suppliers',
  'customers',
  'purchase_invoices',
  'purchase_items',
  'sales_invoices',
  'sales_items',
  'sales_payments',
  'sales_returns',
  'sales_return_items',
  'product_batches',
  'stock_movements',
  'stock_counts',
  'cash_sessions',
  'cash_movements',
  'expenses',
  'supplier_payments',
  'customer_receipts',
  'audit_logs',
  'document_sequences',
  'product_unit_conversions',
  'purchase_returns',
  'purchase_return_items',
  'supplier_ledger_entries',
  'customer_ledger_entries',
  'expense_categories',
  'admin_recovery_keys',
  'backup_records',
  'data_import_logs',
  'printing_settings',
  'print_jobs',
  'hardware_logs',
];

test('SQLite migrations create all core tables, enforce FKs, seed 6 system roles, 8 units, and 7 expense categories, and pass integrity check', () => {
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  try {
    assert.equal(ctx.schemaVersion, 10);

    const cashierIndexColumns = ctx.adapter
      .all<{ name: string | null }>("PRAGMA index_info('idx_sales_invoices_cashier_date');")
      .map((row) => row.name);
    assert.deepEqual(cashierIndexColumns, ['created_by', 'invoice_date']);

    const integrity = ctx.adapter.checkIntegrity();
    assert.equal(integrity.ok, true);
    assert.equal(integrity.foreignKeysEnabled, true);
    assert.equal(integrity.foreignKeyViolations, 0);

    const tables = ctx.adapter
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table';")
      .map((row) => row.name);

    for (const requiredTable of EXPECTED_CORE_TABLES) {
      assert.ok(tables.includes(requiredTable), `Missing table: ${requiredTable}`);
    }

    const roleCodes = ctx.adapter
      .all<{ code: string }>('SELECT code FROM roles WHERE is_system = 1 ORDER BY id ASC;')
      .map((row) => row.code);
    for (const expectedRole of ['admin', 'manager', 'cashier', 'inventory', 'accountant', 'viewer']) {
      assert.ok(roleCodes.includes(expectedRole), `Missing system role: ${expectedRole}`);
    }

    const unitCodes = ctx.adapter
      .all<{ code: string }>('SELECT code FROM units ORDER BY id ASC;')
      .map((row) => row.code);
    for (const expectedUnit of ['piece', 'kg', 'gram', 'liter', 'ml', 'box', 'carton', 'pack']) {
      assert.ok(unitCodes.includes(expectedUnit), `Missing unit: ${expectedUnit}`);
    }

    const expenseCatCount = ctx.adapter.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM expense_categories WHERE is_system = 1;'
    );
    assert.equal(expenseCatCount?.cnt, 7);

    // Verify default Iraqi Dinar, Baghdad timezone, Gregorian calendar, 0% tax
    const storeService = new StoreService(ctx.adapter);
    const settings = storeService.getSettings();
    assert.equal(settings.currencyCode, 'IQD');
    assert.equal(settings.currencySymbolAr, 'د.ع');
    assert.equal(settings.timezone, 'Asia/Baghdad');
    assert.equal(settings.calendarType, 'gregorian');
    assert.equal(settings.defaultTaxRateBps, 0);
  } finally {
    ctx.adapter.close();
  }
});

test('Initial admin setup creates admin, locks repeat setup, and authenticates sessions', () => {
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  try {
    const authService = new AuthService(ctx.adapter);

    const beforeStatus = authService.getAuthStatus();
    assert.equal(beforeStatus.needsInitialSetup, true);

    const created = authService.setupInitialAdmin({
      storeName: 'سوبرماركت دجلة',
      fullName: 'حيدر الساعدي',
      username: 'admin',
      password: 'StrongPassword2026',
      confirmPassword: 'StrongPassword2026',
      phone: '07701234567',
    });

    assert.equal(created.user.username, 'admin');
    assert.equal(created.user.roleCode, 'admin');
    assert.equal(created.store.storeName, 'سوبرماركت دجلة');
    assert.ok(created.token.length >= 32);

    // Repeat setup must be blocked
    assert.throws(
      () =>
        authService.setupInitialAdmin({
          storeName: 'متجر آخر',
          fullName: 'شخص آخر',
          username: 'admin2',
          password: 'AnotherPassword123',
          confirmPassword: 'AnotherPassword123',
          phone: '',
        }),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 409
    );

    // Wrong password fails
    assert.throws(
      () => authService.login({ username: 'admin', password: 'WrongPassword' }),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 401
    );

    // Correct password succeeds and resolves active session
    const loggedIn = authService.login({ username: 'admin', password: 'StrongPassword2026' });
    const resolved = authService.resolveSession(loggedIn.token);
    assert.equal(resolved?.username, 'admin');

    // Logout revokes session token
    authService.logout(loggedIn.token, loggedIn.user);
    assert.equal(authService.resolveSession(loggedIn.token), null);

    // Dashboard reflects real zero business stats + real audit logs
    const dashboard = new DashboardService(ctx.adapter, ctx.schemaVersion).getSummary();
    assert.equal(dashboard.metrics.todaySalesTotal, 0);
    assert.equal(dashboard.metrics.activeProductsCount, 0);
    assert.ok(dashboard.recentAuditLogs.length >= 3);

    // Global search finds Arabic modules
    const searchRepo = new SearchRepository(ctx.adapter);
    const hits = searchRepo.search('المخزون');
    assert.ok(hits.some((h) => h.targetModule === 'inventory'));
  } finally {
    ctx.adapter.close();
  }
});

test('assertConfinedPath blocks directory traversal outside local data folder', () => {
  const baseDir = path.join(path.sep, 'tmp', 'marketpro-data');
  const safe = assertConfinedPath(baseDir, path.join('backups', 'daily.sqlite'));
  assert.equal(safe, path.resolve(baseDir, 'backups', 'daily.sqlite'));

  assert.throws(() => assertConfinedPath('/tmp/marketpro-data', '../secrets.txt'));
});
