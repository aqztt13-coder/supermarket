import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { UserProfile } from '../../shared/types/domain';
import { calculateCashReconciliation } from '../../shared/utils/financeMath';
import { initializeDatabase } from '../database/connection';
import { AccountingService } from './accounting.service';
import { AuthService, AuthServiceError } from './auth.service';
import { CashRegisterService } from './cashRegister.service';
import { CatalogService } from './catalog.service';
import { CustomerService } from './customer.service';
import { ExpenseService } from './expense.service';
import { InventoryService } from './inventory.service';
import { SalesService } from './sales.service';

function createTempFinanceEnv() {
  const prevDataDir = process.env.MARKET_PRO_DATA_DIR;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'marketpro-fin-test-'));
  process.env.MARKET_PRO_DATA_DIR = tmpRoot;
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  const authService = new AuthService(ctx.adapter);
  const setup = authService.setupInitialAdmin({
    storeName: 'سوبرماركت البشائر',
    fullName: 'علي الكاظمي',
    username: 'admin',
    password: 'StrongPassword2026',
    confirmPassword: 'StrongPassword2026',
    phone: '07701112233',
  });

  const cashService = new CashRegisterService(ctx.adapter);
  const customerService = new CustomerService(ctx.adapter);
  const expenseService = new ExpenseService(ctx.adapter, ctx.paths);
  const accountingService = new AccountingService(ctx.adapter);
  const catalogService = new CatalogService(ctx.adapter, ctx.paths);
  const inventoryService = new InventoryService(ctx.adapter);
  const salesService = new SalesService(ctx.adapter);

  const cleanup = () => {
    ctx.adapter.close();
    if (prevDataDir === undefined) {
      delete process.env.MARKET_PRO_DATA_DIR;
    } else {
      process.env.MARKET_PRO_DATA_DIR = prevDataDir;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  };

  return {
    ctx,
    admin: setup.user,
    cashService,
    customerService,
    expenseService,
    accountingService,
    catalogService,
    inventoryService,
    salesService,
    cleanup,
  };
}

test('calculateCashReconciliation enforces exact physical cash drawer formula and variance classification', () => {
  // Expected = 50,000 + 80,000 + 20,000 + 10,000 - 5,000 - 15,000 - 10,000 = 130,000
  const balanced = calculateCashReconciliation({
    openingBalanceIqd: 50000,
    cashSalesIqd: 80000,
    cashReceiptsIqd: 20000,
    cashDepositsIqd: 10000,
    cashRefundsIqd: 5000,
    cashExpensesIqd: 15000,
    cashWithdrawalsIqd: 10000,
    actualClosingIqd: 130000,
    status: 'closed',
  });
  assert.equal(balanced.expectedClosingIqd, 130000);
  assert.equal(balanced.varianceIqd, 0);
  assert.equal(balanced.reconciliationStatus, 'balanced');

  const surplus = calculateCashReconciliation({
    openingBalanceIqd: 50000,
    cashSalesIqd: 10000,
    cashReceiptsIqd: 0,
    cashDepositsIqd: 0,
    cashRefundsIqd: 0,
    cashExpensesIqd: 0,
    cashWithdrawalsIqd: 0,
    actualClosingIqd: 62500,
    status: 'closed',
  });
  assert.equal(surplus.expectedClosingIqd, 60000);
  assert.equal(surplus.varianceIqd, 2500);
  assert.equal(surplus.reconciliationStatus, 'surplus');

  const shortage = calculateCashReconciliation({
    openingBalanceIqd: 50000,
    cashSalesIqd: 10000,
    cashReceiptsIqd: 0,
    cashDepositsIqd: 0,
    cashRefundsIqd: 0,
    cashExpensesIqd: 0,
    cashWithdrawalsIqd: 0,
    actualClosingIqd: 57000,
    status: 'closed',
  });
  assert.equal(shortage.varianceIqd, -3000);
  assert.equal(shortage.reconciliationStatus, 'shortage');
});

test('Cash Register lifecycle: open, movements, close lock, permission guards, and authorized reopen', () => {
  const env = createTempFinanceEnv();
  try {
    const opened = env.cashService.openSession(
      { openingBalanceIqd: 100000, notes: 'وردية الصباح' },
      env.admin
    );
    assert.equal(opened.status, 'open');
    assert.equal(opened.breakdown.expectedClosingIqd, 100000);

    // Deposit +25,000 and Withdrawal -10,000 => expected 115,000
    const afterDeposit = env.cashService.recordManualMovement(
      opened.id,
      { movementType: 'in', amountIqd: 25000, referenceNumber: 'DEP-1', notes: 'فكة نقدية إضافية' },
      env.admin
    );
    assert.equal(afterDeposit.breakdown.expectedClosingIqd, 125000);

    const restrictedCashier: UserProfile = {
      ...env.admin,
      id: 999,
      roleCode: 'cashier',
      permissions: ['cash.view', 'cash.open', 'cash.close'],
    };

    // Non-privileged cashier cannot withdraw cash (missing cash.withdraw)
    assert.throws(
      () =>
        env.cashService.recordManualMovement(
          opened.id,
          { movementType: 'out', amountIqd: 5000, referenceNumber: null, notes: 'سحب غير مصرح' },
          restrictedCashier
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 403
    );

    const afterWithdraw = env.cashService.recordManualMovement(
      opened.id,
      { movementType: 'out', amountIqd: 10000, referenceNumber: 'WDR-1', notes: 'توريد للخزنة' },
      env.admin
    );
    assert.equal(afterWithdraw.breakdown.expectedClosingIqd, 115000);

    // Close with actual 113,000 => shortage -2,000
    const closed = env.cashService.closeSession(
      opened.id,
      { actualClosingIqd: 113000, closingNotes: 'عجز طفيف' },
      env.admin
    );
    assert.equal(closed.status, 'closed');
    assert.equal(closed.breakdown.varianceIqd, -2000);
    assert.equal(closed.breakdown.reconciliationStatus, 'shortage');

    // Closed session rejects new movements (409)
    assert.throws(
      () =>
        env.cashService.recordManualMovement(
          opened.id,
          { movementType: 'in', amountIqd: 1000, referenceNumber: null, notes: 'محاولة بعد الإغلاق' },
          env.admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 409
    );

    // Unauthorized user cannot reopen closed session (403)
    assert.throws(
      () =>
        env.cashService.reopenSession(
          opened.id,
          { reasonAr: 'محاولة غير مخولة لإعادة الفتح' },
          restrictedCashier
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 403
    );

    // Admin with cash.reopen can reopen closed session
    const reopened = env.cashService.reopenSession(
      opened.id,
      { reasonAr: 'تصحيح خطأ عد نقدي بموافقة الإدارة' },
      env.admin
    );
    assert.equal(reopened.status, 'open');
  } finally {
    env.cleanup();
  }
});

test('Customers, receipts idempotency, Expenses with attachments/void reversal, and Accounting COGS immutability', () => {
  const env = createTempFinanceEnv();
  try {
    const shift = env.cashService.openSession(
      { openingBalanceIqd: 50000, notes: 'افتتاح الاختبار' },
      env.admin
    );

    // 1. Customer creation with opening balance + cash receipt + idempotent retry + transfer receipt
    const customer = env.customerService.createCustomer(
      {
        nameAr: 'محمود الجبوري',
        phone: '07801234567',
        address: 'بغداد - الكرادة',
        notes: null,
        creditLimitIqd: 500000,
        openingBalanceIqd: 60000,
      },
      env.admin
    );
    assert.equal(customer.currentBalanceIqd, 60000);

    const firstReceipt = env.customerService.recordReceipt(
      {
        customerId: customer.id,
        salesInvoiceId: null,
        amountIqd: 25000,
        paymentMethod: 'cash',
        referenceNumber: 'RCP-01',
        notes: 'دفعة نقدية أولى',
        idempotencyKey: 'idem-rcp-001',
      },
      env.admin
    );
    assert.equal(firstReceipt.deduplicated, false);

    // Duplicate idempotencyKey must return same receipt without double credit
    const dupReceipt = env.customerService.recordReceipt(
      {
        customerId: customer.id,
        salesInvoiceId: null,
        amountIqd: 25000,
        paymentMethod: 'cash',
        referenceNumber: 'RCP-01',
        notes: 'دفعة نقدية أولى',
        idempotencyKey: 'idem-rcp-001',
      },
      env.admin
    );
    assert.equal(dupReceipt.deduplicated, true);
    assert.equal(dupReceipt.receipt.id, firstReceipt.receipt.id);

    // Transfer receipt does NOT enter physical cash drawer
    env.customerService.recordReceipt(
      {
        customerId: customer.id,
        salesInvoiceId: null,
        amountIqd: 15000,
        paymentMethod: 'transfer',
        referenceNumber: 'TRF-99',
        notes: 'تحويل بنكي',
        idempotencyKey: null,
      },
      env.admin
    );

    const statement = env.customerService.getStatement(customer.id);
    assert.equal(statement.customer.currentBalanceIqd, 20000); // 60,000 - 25,000 - 15,000

    // Cash drawer should have +25,000 cash receipt only (50,000 + 25,000 = 75,000)
    const afterReceiptsShift = env.cashService.getSessionDetail(shift.id, env.admin)!;
    assert.equal(afterReceiptsShift.breakdown.cashReceiptsIqd, 25000);
    assert.equal(afterReceiptsShift.breakdown.expectedClosingIqd, 75000);

    // 2. Expenses: 7 default categories + custom category + attachment upload + void cash reversal
    const defaultCats = env.expenseService.listCategories();
    assert.equal(defaultCats.length, 7);

    const customCat = env.expenseService.createCategory(
      { nameAr: 'أكياس وتغليف', descriptionAr: 'مستلزمات تعبئة للزبائن' },
      env.admin
    );

    // Valid 1x1 PNG base64
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const cashExp = env.expenseService.createExpense(
      {
        categoryId: customCat.id,
        descriptionAr: 'شراء أكياس نايلون',
        amountIqd: 10000,
        paymentMethod: 'cash',
        referenceNumber: 'INV-BAG-1',
        notes: null,
        attachment: {
          mimeType: 'image/png',
          dataBase64: tinyPngBase64,
          originalName: 'receipt.png',
        },
      },
      env.admin
    );
    assert.ok(cashExp.attachmentUrl);
    const savedFilename = decodeURIComponent(cashExp.attachmentUrl!.split('/').pop()!);
    const resolvedFile = env.expenseService.resolveAttachmentFile(savedFilename);
    assert.ok(resolvedFile && fs.existsSync(resolvedFile.fullPath));
    // Path traversal blocked
    assert.equal(env.expenseService.resolveAttachmentFile('../secret.png'), null);

    // Transfer expense does NOT reduce physical cash drawer
    env.expenseService.createExpense(
      {
        categoryId: defaultCats[0].id,
        descriptionAr: 'إيجار المحل الشهري',
        amountIqd: 30000,
        paymentMethod: 'transfer',
        referenceNumber: 'RENT-01',
        notes: null,
        attachment: null,
      },
      env.admin
    );

    const shiftAfterExp = env.cashService.getSessionDetail(shift.id, env.admin)!;
    assert.equal(shiftAfterExp.breakdown.cashExpensesIqd, 10000);
    assert.equal(shiftAfterExp.breakdown.expectedClosingIqd, 65000); // 75,000 - 10,000

    // Voiding the cash expense reverses the cash drawer deduction back to 75,000
    env.expenseService.voidExpense(cashExp.id, { reasonAr: 'سند مسجل بالخطأ' }, env.admin);
    const shiftAfterVoid = env.cashService.getSessionDetail(shift.id, env.admin)!;
    assert.equal(shiftAfterVoid.breakdown.expectedClosingIqd, 75000);

    // 3. Accounting historical COGS immutability check
    const pieceUnit = env.catalogService.listUnits().find((u) => u.code === 'piece')!;
    const prod = env.catalogService.createProduct(
      {
        nameAr: 'زيت طعام 1 لتر',
        baseUnitId: pieceUnit.id,
        costPriceIqd: 2000,
        salePriceIqd: 3000,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: false,
        minStockQty: 2,
      },
      env.admin
    );
    env.inventoryService.recordStockMovement(
      {
        productId: prod.id,
        movementType: 'opening',
        quantity: 10,
        unitCostIqd: 2000,
        reasonAr: 'رصيد افتتاحي',
      },
      env.admin
    );

    env.salesService.completeSale(
      {
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: prod.id,
            unitId: pieceUnit.id,
            quantity: 5,
            unitPriceIqd: 3000,
            discountIqd: 0,
          },
        ],
        payments: [{ paymentMethod: 'cash', amountIqd: 15000 }],
      },
      env.admin
    );

    // Mutate current product cost price AFTER sale to 99,000 IQD
    env.ctx.adapter.run('UPDATE products SET cost_price_iqd = 99000 WHERE id = ?;', [prod.id]);

    const accReport = env.accountingService.getOperationalReport();
    assert.equal(accReport.profitAndLoss.netSalesIqd, 15000);
    // Must still use historical COGS = 5 * 2,000 = 10,000 (NOT 5 * 99,000)
    assert.equal(accReport.profitAndLoss.netCostOfGoodsSoldIqd, 10000);
    assert.equal(accReport.profitAndLoss.grossProfitIqd, 5000);
    // Operating expenses = 30,000 (voided 10,000 excluded)
    assert.equal(accReport.profitAndLoss.operatingExpensesIqd, 30000);
    assert.equal(accReport.profitAndLoss.operatingProfitIqd, -25000);
  } finally {
    env.cleanup();
  }
});
