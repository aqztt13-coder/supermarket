import { Router } from 'express';
import { initialAdminSetupSchema, loginSchema } from '../../shared/validation/auth.schema';
import { updateStoreSettingsSchema } from '../../shared/validation/store.schema';
import type { DatabaseContext } from '../database/connection';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { AuditRepository } from '../repositories/audit.repository';
import { NotificationRepository } from '../repositories/notification.repository';
import { SearchRepository } from '../repositories/search.repository';
import { StoreRepository } from '../repositories/store.repository';
import { hasPermission } from '../security/permissions';
import { AccountingService } from '../services/accounting.service';
import { AuthService } from '../services/auth.service';
import { BackupService } from '../services/backup.service';
import { CashRegisterService } from '../services/cashRegister.service';
import { CatalogService } from '../services/catalog.service';
import { CustomerService } from '../services/customer.service';
import { DashboardService } from '../services/dashboard.service';
import { ExpenseService } from '../services/expense.service';
import { InventoryService } from '../services/inventory.service';
import { PortabilityService } from '../services/portability.service';
import { PrintingService } from '../services/printing.service';
import { PurchaseService } from '../services/purchase.service';
import { ReportsService } from '../services/reports.service';
import { SalesService } from '../services/sales.service';
import { StoreService } from '../services/store.service';
import { SupplierService } from '../services/supplier.service';
import { UserRoleService } from '../services/userRole.service';
import { createCatalogRouter } from './catalog.routes';
import { createFinanceRouter } from './finance.routes';
import { createInventoryRouter } from './inventory.routes';
import { createPrintingRouter } from './printing.routes';
import { createPurchasingRouter } from './purchasing.routes';
import { createReportsRouter } from './reports.routes';
import { createSalesRouter } from './sales.routes';
import { createSecurityRouter } from './security.routes';
import { createSettingsBackupRouter } from './settingsBackup.routes';

export function createApiRouter(dbContext: DatabaseContext): Router {
  const router = Router();
  const { adapter, paths, schemaVersion } = dbContext;

  const authService = new AuthService(adapter);
  const storeService = new StoreService(adapter, paths);
  const backupService = new BackupService(adapter, paths, schemaVersion);
  const portabilityService = new PortabilityService(adapter);
  const dashboardService = new DashboardService(adapter, schemaVersion);
  const catalogService = new CatalogService(adapter, paths);
  const inventoryService = new InventoryService(adapter);
  const supplierService = new SupplierService(adapter);
  const purchaseService = new PurchaseService(adapter);
  const salesService = new SalesService(adapter);
  const cashRegisterService = new CashRegisterService(adapter);
  const customerService = new CustomerService(adapter);
  const expenseService = new ExpenseService(adapter, paths);
  const accountingService = new AccountingService(adapter);
  const reportsService = new ReportsService(adapter);
  const userRoleService = new UserRoleService(adapter);
  const printingService = new PrintingService(adapter);
  const auditRepo = new AuditRepository(adapter);
  const searchRepo = new SearchRepository(adapter);
  const storeRepo = new StoreRepository(adapter);
  const notificationRepo = new NotificationRepository(adapter, storeRepo);

  const authGuard = requireAuth(authService);

  // Health & Auth Status (public to local client before login)
  router.get('/health', (_req, res) => {
    const integrity = adapter.checkIntegrity();
    res.json({
      ok: integrity.ok,
      driver: adapter.driverName,
      schemaVersion,
      foreignKeysEnabled: integrity.foreignKeysEnabled,
      journalMode: integrity.journalMode,
    });
  });

  router.get('/auth/status', (_req, res, next) => {
    try {
      res.json(authService.getAuthStatus());
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/setup', (req, res, next) => {
    try {
      const parsed = initialAdminSetupSchema.parse(req.body);
      const session = authService.setupInitialAdmin(parsed);
      res.status(201).json(session);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const session = authService.login(parsed);
      res.json(session);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.authToken && req.authUser) {
        authService.logout(req.authToken, req.authUser);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/me', authGuard, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({
        user: req.authUser,
        store: storeService.getSettings(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Protected Dashboard Summary (redacts profits/audit logs if caller lacks permission)
  router.get(
    '/dashboard/summary',
    authGuard,
    requirePermission('dashboard.view'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const summary = dashboardService.getSummary();
        const actor = req.authUser!;
        const canViewProfits = hasPermission(actor, 'profits.view');
        const canViewAudit = hasPermission(actor, 'audit.view');
        const canViewExpenses = hasPermission(actor, 'expenses.view', 'expenses.manage');
        const canViewCosts = hasPermission(actor, 'products.view_cost');

        res.json({
          ...summary,
          metrics: {
            ...summary.metrics,
            monthlyGrossProfit: canViewProfits ? summary.metrics.monthlyGrossProfit : 0,
            monthlyOperatingProfit: canViewProfits ? summary.metrics.monthlyOperatingProfit : 0,
            monthlyExpensesTotal: canViewExpenses ? summary.metrics.monthlyExpensesTotal : 0,
            todayExpensesTotal: canViewExpenses ? summary.metrics.todayExpensesTotal : 0,
            currentInventoryValue: canViewCosts ? summary.metrics.currentInventoryValue : 0,
          },
          recentAuditLogs: canViewAudit ? summary.recentAuditLogs : [],
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Protected Store Settings
  router.get(
    '/store/settings',
    authGuard,
    requirePermission('settings.manage'),
    (_req, res, next) => {
      try {
        res.json(storeService.getSettings());
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/store/settings',
    authGuard,
    requirePermission('settings.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updateStoreSettingsSchema.parse(req.body);
        const updated = storeService.updateSettings(parsed, req.authUser!);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // Protected Global Search
  router.get('/search', authGuard, (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      res.json({ items: searchRepo.search(q) });
    } catch (err) {
      next(err);
    }
  });

  // Protected Notifications
  router.get('/notifications', authGuard, (_req, res, next) => {
    try {
      res.json({ items: notificationRepo.getActiveNotifications() });
    } catch (err) {
      next(err);
    }
  });

  // Catalog (Units, Categories, Products, Barcodes, Local Product Images)
  router.use(createCatalogRouter(catalogService, authGuard));

  // Inventory (Overview, Valuation, FEFO Batches, Movements, Counts, Alerts)
  router.use(createInventoryRouter(inventoryService, authGuard));

  // Suppliers & Purchase Management (Suppliers, Payments, Invoices, Returns, Reports)
  router.use(createPurchasingRouter(supplierService, purchaseService, authGuard));

  // POS, Sales Invoices, Split Payments, Sales Returns & Sales Reports
  router.use(createSalesRouter(salesService, authGuard));

  // Cash Register, Customers & Receipts, Expenses, and Operational Accounting
  router.use(
    createFinanceRouter(
      cashRegisterService,
      customerService,
      expenseService,
      accountingService,
      authGuard
    )
  );

  // Reports, Analytics & Business Intelligence
  router.use(createReportsRouter(reportsService, auditRepo, authGuard));

  // Employees, Roles, Granular Permissions, Sessions, Recovery & Audit Log Explorer
  router.use(createSecurityRouter(authService, userRoleService, authGuard));

  // Extended Store Settings (Logo, Sequences, Units), Local Backups/Restore & Excel/CSV Portability
  router.use(
    createSettingsBackupRouter(
      storeService,
      backupService,
      portabilityService,
      schemaVersion,
      authGuard
    )
  );

  // Thermal Receipt Printing, Barcode Labels, Internal Barcode Generator & Hardware Diagnostics
  router.use(createPrintingRouter(printingService, authGuard));

  return router;
}
