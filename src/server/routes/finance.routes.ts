import { Router, type RequestHandler } from 'express';
import type { CustomerReceiptMethod, ExpensePaymentMethod } from '../../shared/types/finance';
import {
  closeCashSessionSchema,
  createCashMovementSchema,
  createCustomerReceiptSchema,
  createCustomerSchema,
  createExpenseCategorySchema,
  createExpenseSchema,
  openCashSessionSchema,
  reopenCashSessionSchema,
  updateCustomerSchema,
  updateExpenseCategorySchema,
  voidExpenseSchema,
} from '../../shared/validation/finance.schema';
import {
  requireAnyPermission,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import type { AccountingService } from '../services/accounting.service';
import { AuthServiceError } from '../services/auth.service';
import type { CashRegisterService } from '../services/cashRegister.service';
import type { CustomerService } from '../services/customer.service';
import type { ExpenseService } from '../services/expense.service';

function parsePositiveId(raw: string): number {
  const num = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AuthServiceError('المعرف المطلوب غير صالح.', 400, 'INVALID_ID');
  }
  return num;
}

export function createFinanceRouter(
  cashRegisterService: CashRegisterService,
  customerService: CustomerService,
  expenseService: ExpenseService,
  accountingService: AccountingService,
  authGuard: RequestHandler
): Router {
  const router = Router();

  // ============================================================================
  // 1. Cash Register Routes
  // ============================================================================
  router.get(
    '/cash-register/overview',
    authGuard,
    requirePermission('cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        res.json(cashRegisterService.getOverview(req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/cash-register/sessions',
    authGuard,
    requirePermission('cash.manage'),
    (req, res, next) => {
      try {
        const status =
          typeof req.query.status === 'string'
            ? (req.query.status as 'all' | 'open' | 'closed')
            : 'all';
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        const cashierId =
          typeof req.query.cashierId === 'string' && req.query.cashierId
            ? parsePositiveId(req.query.cashierId)
            : undefined;
        const limit =
          typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;
        res.json({
          items: cashRegisterService.listSessions({ status, fromDate, toDate, cashierId, limit }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/cash-register/sessions/:id',
    authGuard,
    requirePermission('cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const detail = cashRegisterService.getSessionDetail(id, req.authUser!);
        if (!detail) {
          throw new AuthServiceError('وردية الصندوق غير موجودة.', 404, 'CASH_SESSION_NOT_FOUND');
        }
        res.json(detail);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/cash-register/sessions/open',
    authGuard,
    requirePermission('cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = openCashSessionSchema.parse(req.body);
        const created = cashRegisterService.openSession(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/cash-register/sessions/:id/movements',
    authGuard,
    requirePermission('cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = createCashMovementSchema.parse(req.body);
        const updated = cashRegisterService.recordManualMovement(id, parsed, req.authUser!);
        res.status(201).json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/cash-register/sessions/:id/close',
    authGuard,
    requirePermission('cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = closeCashSessionSchema.parse(req.body);
        const closed = cashRegisterService.closeSession(id, parsed, req.authUser!);
        res.json(closed);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/cash-register/sessions/:id/reopen',
    authGuard,
    requirePermission('cash.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = reopenCashSessionSchema.parse(req.body);
        const reopened = cashRegisterService.reopenSession(id, parsed, req.authUser!);
        res.json(reopened);
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // 2. Customers & Customer Receipts Routes
  // ============================================================================
  router.get(
    '/customers/receipts',
    authGuard,
    requirePermission('customers.view'),
    (req, res, next) => {
      try {
        const customerId =
          typeof req.query.customerId === 'string' && req.query.customerId
            ? parsePositiveId(req.query.customerId)
            : undefined;
        const paymentMethod =
          typeof req.query.paymentMethod === 'string'
            ? (req.query.paymentMethod as 'all' | CustomerReceiptMethod)
            : 'all';
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        const limit =
          typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;
        res.json({
          items: customerService.listReceipts({
            customerId,
            paymentMethod,
            fromDate,
            toDate,
            limit,
          }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/customers/receipts/:id',
    authGuard,
    requirePermission('customers.view'),
    (req, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const receipt = customerService.getReceiptById(id);
        if (!receipt) {
          throw new AuthServiceError('سند القبض غير موجود.', 404, 'RECEIPT_NOT_FOUND');
        }
        res.json(receipt);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/customers/receipts',
    authGuard,
    requirePermission('customers.payment'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createCustomerReceiptSchema.parse(req.body);
        const result = customerService.recordReceipt(parsed, req.authUser!);
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/customers', authGuard, requirePermission('customers.view'), (req, res, next) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const status =
        typeof req.query.status === 'string'
          ? (req.query.status as 'active' | 'archived' | 'all')
          : 'active';
      const onlyWithBalance =
        req.query.onlyWithBalance === '1' || req.query.onlyWithBalance === 'true';
      res.json({
        items: customerService.listCustomers({ search, status, onlyWithBalance }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/customers',
    authGuard,
    requirePermission('customers.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createCustomerSchema.parse(req.body);
        const created = customerService.createCustomer(parsed, req.authUser!);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/customers/:id', authGuard, requirePermission('customers.view'), (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      const detail = customerService.getCustomerDetail(id);
      if (!detail) {
        throw new AuthServiceError('العميل غير موجود.', 404, 'CUSTOMER_NOT_FOUND');
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/customers/:id',
    authGuard,
    requirePermission('customers.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = updateCustomerSchema.parse(req.body);
        res.json(customerService.updateCustomer(id, parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/customers/:id/archive',
    authGuard,
    requirePermission('customers.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const archived = Boolean((req.body as { archived?: boolean } | undefined)?.archived);
        res.json(customerService.setCustomerArchived(id, archived, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/customers/:id/statement',
    authGuard,
    requirePermission('customers.view'),
    (req, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        res.json(customerService.getStatement(id, { fromDate, toDate }));
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // 3. Expenses & Categories Routes
  // ============================================================================
  const expensesReadGuard = requireAnyPermission('expenses.view', 'expenses.create', 'expenses.manage');
  const expensesCreateGuard = requireAnyPermission('expenses.create', 'expenses.manage');
  const expensesVoidGuard = requireAnyPermission('expenses.void', 'expenses.manage');

  router.get(
    '/expenses/categories',
    authGuard,
    expensesReadGuard,
    (req, res, next) => {
      try {
        const includeInactive =
          req.query.includeInactive === '1' || req.query.includeInactive === 'true';
        res.json({ items: expenseService.listCategories(includeInactive) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/expenses/categories',
    authGuard,
    requirePermission('expenses.categories'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createExpenseCategorySchema.parse(req.body);
        res.status(201).json(expenseService.createCategory(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/expenses/categories/:id',
    authGuard,
    requirePermission('expenses.categories'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = updateExpenseCategorySchema.parse(req.body);
        res.json(expenseService.updateCategory(id, parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/expenses/attachments/:filename',
    authGuard,
    expensesReadGuard,
    (req, res, next) => {
      try {
        const filename = typeof req.params.filename === 'string' ? req.params.filename : '';
        const resolved = expenseService.resolveAttachmentFile(filename);
        if (!resolved) {
          throw new AuthServiceError('المرفق المطلوب غير موجود.', 404, 'ATTACHMENT_NOT_FOUND');
        }
        res.setHeader('Content-Type', resolved.contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.sendFile(resolved.fullPath);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/expenses', authGuard, expensesReadGuard, (req, res, next) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const categoryId =
        typeof req.query.categoryId === 'string' && req.query.categoryId
          ? parsePositiveId(req.query.categoryId)
          : undefined;
      const paymentMethod =
        typeof req.query.paymentMethod === 'string'
          ? (req.query.paymentMethod as 'all' | ExpensePaymentMethod)
          : 'all';
      const status =
        typeof req.query.status === 'string'
          ? (req.query.status as 'all' | 'posted' | 'void')
          : 'posted';
      const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
      const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
      const limit =
        typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;
      res.json({
        items: expenseService.listExpenses({
          search,
          categoryId,
          paymentMethod,
          status,
          fromDate,
          toDate,
          limit,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/expenses',
    authGuard,
    expensesCreateGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createExpenseSchema.parse(req.body);
        res.status(201).json(expenseService.createExpense(parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/expenses/:id/void',
    authGuard,
    expensesVoidGuard,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const id = parsePositiveId(req.params.id);
        const parsed = voidExpenseSchema.parse(req.body);
        res.json(expenseService.voidExpense(id, parsed, req.authUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  // ============================================================================
  // 4. Operational Accounting Routes
  // ============================================================================
  router.get(
    '/accounting/report',
    authGuard,
    requireAnyPermission('accounting.view', 'profits.view'),
    (req, res, next) => {
      try {
        const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
        const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
        res.json(accountingService.getOperationalReport({ fromDate, toDate }));
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
