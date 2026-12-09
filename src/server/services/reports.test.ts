import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildCsvContent,
  buildExcelHtmlWorkbook,
  classifyInventoryVelocity,
  computeAverageInvoiceValue,
  resolveDateRangePreset,
  sanitizeSpreadsheetCell,
} from '../../shared/utils/reportsMath';
import { initializeDatabase } from '../database/connection';
import { AuthService } from './auth.service';
import { CashRegisterService } from './cashRegister.service';
import { CatalogService } from './catalog.service';
import { CustomerService } from './customer.service';
import { DashboardService } from './dashboard.service';
import { ExpenseService } from './expense.service';
import { InventoryService } from './inventory.service';
import { PurchaseService } from './purchase.service';
import { ReportsService } from './reports.service';
import { SalesService } from './sales.service';
import { SupplierService } from './supplier.service';

test('reportsMath pure utilities: date presets, velocity classification, and spreadsheet formula-injection safety', () => {
  // Reference date: Wednesday 2026-04-15 12:00 UTC -> 2026-04-15 in Asia/Baghdad
  const refNow = new Date('2026-04-15T12:00:00Z');

  assert.deepEqual(resolveDateRangePreset('today', { now: refNow }), {
    fromDate: '2026-04-15',
    toDate: '2026-04-15',
  });
  assert.deepEqual(resolveDateRangePreset('yesterday', { now: refNow }), {
    fromDate: '2026-04-14',
    toDate: '2026-04-14',
  });
  // Saturday before Wed 2026-04-15 is 2026-04-11
  assert.deepEqual(resolveDateRangePreset('this_week', { now: refNow }), {
    fromDate: '2026-04-11',
    toDate: '2026-04-15',
  });
  assert.deepEqual(resolveDateRangePreset('this_month', { now: refNow }), {
    fromDate: '2026-04-01',
    toDate: '2026-04-15',
  });
  assert.deepEqual(resolveDateRangePreset('prev_month', { now: refNow }), {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  assert.deepEqual(resolveDateRangePreset('this_year', { now: refNow }), {
    fromDate: '2026-01-01',
    toDate: '2026-04-15',
  });
  // Custom swaps inverted bounds safely
  assert.deepEqual(
    resolveDateRangePreset('custom', { customFrom: '2026-04-20', customTo: '2026-04-05', now: refNow }),
    { fromDate: '2026-04-05', toDate: '2026-04-20' }
  );

  assert.equal(computeAverageInvoiceValue(45000, 3), 15000);
  assert.equal(computeAverageInvoiceValue(10000, 0), 0);

  assert.equal(classifyInventoryVelocity(0, 10).status, 'dead');
  assert.equal(classifyInventoryVelocity(12, 20).status, 'fast');
  assert.equal(classifyInventoryVelocity(2, 15).status, 'slow');
  assert.equal(classifyInventoryVelocity(4, 20).status, 'normal');

  // Spreadsheet formula injection defense
  assert.equal(sanitizeSpreadsheetCell('=CMD("calc")'), '\'=CMD("calc")');
  assert.equal(sanitizeSpreadsheetCell('+1+2'), "'+1+2");
  assert.equal(sanitizeSpreadsheetCell('-5000'), "'-5000");
  assert.equal(sanitizeSpreadsheetCell('@SUM(A1:A5)'), "'@SUM(A1:A5)");
  assert.equal(sanitizeSpreadsheetCell(-5000), '-5000'); // numeric values remain numeric strings

  const csv = buildCsvContent({
    reportTitleAr: 'تقرير المبيعات',
    storeName: 'متجر الرافدين',
    storePhone: '07700000000',
    fromDate: '2026-04-01',
    toDate: '2026-04-15',
    generatedAtIso: '2026-04-15T10:00:00Z',
    currencySymbolAr: 'د.ع',
    summaryPairs: [{ labelAr: 'صافي المبيعات', valueText: '100,000 د.ع' }],
    columns: [
      { key: 'name', headerAr: 'الصنف' },
      { key: 'amount', headerAr: 'المبلغ', isNumeric: true },
    ],
    rows: [{ name: '=MALICIOUS()', amount: 100000 }],
    totalsRow: { name: 'الإجمالي', amount: 100000 },
  });
  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  assert.ok(csv.includes('متجر الرافدين'));
  assert.ok(csv.includes("'=MALICIOUS()"));
  assert.ok(csv.includes('الإجمالي,100000'));

  const xls = buildExcelHtmlWorkbook({
    reportTitleAr: 'تقرير الأرباح',
    storeName: 'متجر الرافدين',
    fromDate: '2026-04-01',
    toDate: '2026-04-15',
    generatedAtIso: '2026-04-15T10:00:00Z',
    currencySymbolAr: 'د.ع',
    summaryPairs: [],
    columns: [{ key: 'item', headerAr: 'البند' }],
    rows: [{ item: '<script>alert(1)</script>' }],
  });
  assert.ok(xls.includes('dir="rtl"'));
  assert.ok(xls.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!xls.includes('<script>'));
});

test('End-to-end BI Reports & Main Business Dashboard match manually verified SQLite accounting scenario', () => {
  const prevDataDir = process.env.MARKET_PRO_DATA_DIR;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'marketpro-bi-test-'));
  process.env.MARKET_PRO_DATA_DIR = tmpRoot;
  const ctx = initializeDatabase({ driver: 'preview-memory' });

  try {
    const authService = new AuthService(ctx.adapter);
    const setup = authService.setupInitialAdmin({
      storeName: 'سوبرماركت الكرخ التجاري',
      fullName: 'مصطفى المدير',
      username: 'admin',
      password: 'StrongPassword2026',
      confirmPassword: 'StrongPassword2026',
      phone: '07709998877',
    });
    const admin = setup.user;

    const catalogService = new CatalogService(ctx.adapter, ctx.paths);
    const inventoryService = new InventoryService(ctx.adapter);
    const supplierService = new SupplierService(ctx.adapter);
    const purchaseService = new PurchaseService(ctx.adapter);
    const customerService = new CustomerService(ctx.adapter);
    const cashService = new CashRegisterService(ctx.adapter);
    const expenseService = new ExpenseService(ctx.adapter, ctx.paths);
    const salesService = new SalesService(ctx.adapter);
    const dashboardService = new DashboardService(ctx.adapter, ctx.schemaVersion);
    const reportsService = new ReportsService(ctx.adapter);

    const today = resolveDateRangePreset('today').fromDate;
    const pastDate = '2024-01-10';
    const soonDate = (() => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + 10);
      return d.toISOString().slice(0, 10);
    })();

    // Open cash session with 100,000 IQD
    cashService.openSession({ openingBalanceIqd: 100000, notes: 'وردية اليوم' }, admin);

    const pieceUnit = catalogService.listUnits().find((u) => u.code === 'piece')!;
    const dairyCat = catalogService.createCategory({ nameAr: 'الألبان' }, admin);
    const groceryCat = catalogService.createCategory({ nameAr: 'المواد الغذائية' }, admin);

    // 4 Products covering fast, slow, dead, out-of-stock, low-stock, expiry
    const milk = catalogService.createProduct(
      {
        nameAr: 'حليب طازج',
        categoryId: dairyCat.id,
        baseUnitId: pieceUnit.id,
        costPriceIqd: 1000,
        salePriceIqd: 2000,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: true,
        minStockQty: 5,
      },
      admin
    );
    const oil = catalogService.createProduct(
      {
        nameAr: 'زيت زيتون',
        categoryId: groceryCat.id,
        baseUnitId: pieceUnit.id,
        costPriceIqd: 5000,
        salePriceIqd: 8000,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: false,
        minStockQty: 10, // will have 8 left -> low stock
      },
      admin
    );
    const coffee = catalogService.createProduct(
      {
        nameAr: 'قهوة عربية',
        categoryId: groceryCat.id,
        baseUnitId: pieceUnit.id,
        costPriceIqd: 4000,
        salePriceIqd: 6000,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: false,
        minStockQty: 2,
      },
      admin
    );
    const tea = catalogService.createProduct(
      {
        nameAr: 'شاي سيلاني',
        categoryId: groceryCat.id,
        baseUnitId: pieceUnit.id,
        costPriceIqd: 3000,
        salePriceIqd: 4500,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: false,
        minStockQty: 5,
      },
      admin
    );
    assert.ok(tea.id > 0); // 0 stock -> out of stock

    // Create Supplier & Post Purchase Invoice #1
    const supplier = supplierService.createSupplier(
      {
        nameAr: 'شركة دجلة للتوريد',
        phone: '07705554433',
        openingBalanceIqd: 0,
      },
      admin
    );

    // Purchase 20 Milk @ 1,000 + 10 Oil @ 5,000 + 5 Coffee @ 4,000 = 90,000 subtotal + 0 tax + 0 additional = 90,000
    // Wait: let's add 9,000 additional freight cost -> grand total 99,000, paid 40,000 cash on invoice, due 59,000
    const purchase1 = purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: today,
        confirmImmediately: true,
        discountIqd: 0,
        taxRateBps: 0,
        additionalCostsIqd: 0,
        initialPaidIqd: 40000,
        paymentMethod: 'cash',
        items: [
          {
            productId: milk.id,
            unitId: pieceUnit.id,
            quantity: 20,
            unitCostIqd: 1000,
            discountIqd: 0,
            batchNumber: 'MLK-SOON',
            expiryDate: soonDate,
          },
          {
            productId: oil.id,
            unitId: pieceUnit.id,
            quantity: 10,
            unitCostIqd: 5000,
            discountIqd: 0,
          },
          {
            productId: coffee.id,
            unitId: pieceUnit.id,
            quantity: 5,
            unitCostIqd: 4000,
            discountIqd: 0,
          },
        ],
      },
      admin
    );
    assert.equal(purchase1.totalIqd, 90000);

    // Purchase Invoice #2 — confirmed then cancelled (MUST be excluded from purchase totals!)
    const purchase2 = purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: today,
        confirmImmediately: true,
        discountIqd: 0,
        taxRateBps: 0,
        additionalCostsIqd: 0,
        initialPaidIqd: 0,
        paymentMethod: 'credit',
        items: [
          {
            productId: coffee.id,
            unitId: pieceUnit.id,
            quantity: 2,
            unitCostIqd: 4000,
            discountIqd: 0,
          },
        ],
      },
      admin
    );
    purchaseService.cancelInvoice(purchase2.id, { reasonAr: 'فاتورة مكررة' }, admin);

    // Supplier payment of 10,000 transfer -> supplier outstanding balance = 90,000 - 40,000 - 10,000 = 40,000
    purchaseService.recordPayment(
      {
        supplierId: supplier.id,
        purchaseInvoiceId: purchase1.id,
        amountIqd: 10000,
        paymentDate: today,
        paymentMethod: 'transfer',
        referenceNumber: 'SUP-TRF-1',
      },
      admin
    );

    // Create Customer with 5,000 opening balance
    const customer = customerService.createCustomer(
      {
        nameAr: 'كريم العزاوي',
        phone: '07703332211',
        address: 'بغداد',
        notes: null,
        creditLimitIqd: 200000,
        openingBalanceIqd: 5000,
      },
      admin
    );

    // SALE 1 (Cash): 12 Milk @ 2,000 = 24,000 gross, 2,000 invoice discount -> 22,000 net, paid 22,000 cash
    // COGS = 12 * 1,000 = 12,000
    const { invoice: sale1 } = salesService.completeSale(
      {
        invoiceDiscountIqd: 2000,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: milk.id,
            unitId: pieceUnit.id,
            quantity: 12,
            unitPriceIqd: 2000,
            discountIqd: 0,
          },
        ],
        payments: [{ paymentMethod: 'cash', amountIqd: 22000 }],
      },
      admin
    );

    // SALE 2 (Split Payment: Cash 6,000 + Card 10,000): 2 Oil @ 8,000 = 16,000
    // COGS = 2 * 5,000 = 10,000
    salesService.completeSale(
      {
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: oil.id,
            unitId: pieceUnit.id,
            quantity: 2,
            unitPriceIqd: 8000,
            discountIqd: 0,
          },
        ],
        payments: [
          { paymentMethod: 'cash', amountIqd: 6000 },
          { paymentMethod: 'card', amountIqd: 10000 },
        ],
      },
      admin
    );

    // SALE 3 (Credit - Unpaid): 4 Milk @ 2,000 = 8,000 -> customer balance becomes 5,000 + 8,000 = 13,000
    // COGS = 4 * 1,000 = 4,000
    salesService.completeSale(
      {
        customerId: customer.id,
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: milk.id,
            unitId: pieceUnit.id,
            quantity: 4,
            unitPriceIqd: 2000,
            discountIqd: 0,
          },
        ],
        payments: [{ paymentMethod: 'credit', amountIqd: 8000 }],
      },
      admin
    );

    // SALE 4 (Cancelled/Void): 1 Oil @ 8,000 -> MUST BE EXCLUDED from active sales totals!
    const { invoice: sale4 } = salesService.completeSale(
      {
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: oil.id,
            unitId: pieceUnit.id,
            quantity: 1,
            unitPriceIqd: 8000,
            discountIqd: 0,
          },
        ],
        payments: [{ paymentMethod: 'cash', amountIqd: 8000 }],
      },
      admin
    );
    salesService.cancelInvoice(sale4.id, { reasonAr: 'إلغاء فاتورة اختبار' }, admin);

    // SALES RETURNS on Sale 1: return 1 resalable Milk + 1 damaged Milk (two separate vouchers)
    const sale1LineId = sale1.items[0].id;
    const returnResalable = salesService.createSalesReturn(
      {
        salesInvoiceId: sale1.id,
        refundMethod: 'cash',
        reason: 'إرجاع قطعة صالحة للبيع',
        items: [{ salesItemId: sale1LineId, quantity: 1, itemCondition: 'resalable' }],
      },
      admin
    );
    const returnDamaged = salesService.createSalesReturn(
      {
        salesInvoiceId: sale1.id,
        refundMethod: 'cash',
        reason: 'إرجاع قطعة تالفة',
        items: [{ salesItemId: sale1LineId, quantity: 1, itemCondition: 'damaged' }],
      },
      admin
    );
    const returnTotal = returnResalable.refundTotalIqd + returnDamaged.refundTotalIqd;
    assert.ok(returnTotal > 0);

    // Add 1 expired batch of Milk (2 pcs @ 1,000 IQD) AFTER sales so FEFO doesn't consume it
    inventoryService.recordStockMovement(
      {
        productId: milk.id,
        movementType: 'inflow',
        quantity: 2,
        unitCostIqd: 1000,
        batchNumber: 'MLK-EXP',
        expiryDate: pastDate,
        reasonAr: 'دفعة منتهية للفحص',
      },
      admin
    );

    // Mutate Milk cost prices AFTER sales to verify historical COGS immutability
    ctx.adapter.run(
      'UPDATE products SET cost_price_iqd = 777777, weighted_avg_cost_iqd = 777777 WHERE id = ?;',
      [milk.id]
    );

    // Expenses: 1 posted cash expense (5,000) + 1 void expense (99,000 - MUST be excluded)
    const expCat = expenseService.listCategories()[0];
    expenseService.createExpense(
      {
        categoryId: expCat.id,
        descriptionAr: 'فاتورة كهرباء',
        amountIqd: 5000,
        expenseDate: today,
        paymentMethod: 'cash',
        referenceNumber: null,
        notes: null,
        attachment: null,
      },
      admin
    );
    const voidedExp = expenseService.createExpense(
      {
        categoryId: expCat.id,
        descriptionAr: 'مصروف ملغي',
        amountIqd: 99000,
        expenseDate: today,
        paymentMethod: 'transfer',
        referenceNumber: null,
        notes: null,
        attachment: null,
      },
      admin
    );
    expenseService.voidExpense(voidedExp.id, { reasonAr: 'تكرار خاطئ' }, admin);

    // =========================================================================
    // ASSERTION 1 — PROFIT REPORT (while milk.cost_price_iqd = 777,777!)
    // =========================================================================
    const expectedNetSales = 46000 - returnTotal;
    const expectedNetCogs = 25000;
    const expectedGrossProfit = expectedNetSales - expectedNetCogs;
    const expectedOperatingProfit = expectedGrossProfit - 5000;

    const profitReport = reportsService.getProfitReport({ preset: 'today' });
    assert.equal(profitReport.summary.grossSalesBeforeDiscountsIqd, 48000);
    assert.equal(profitReport.summary.salesDiscountsIqd, 2000);
    assert.equal(profitReport.summary.salesReturnsIqd, returnTotal);
    assert.equal(profitReport.summary.netSalesIqd, expectedNetSales);
    assert.equal(profitReport.summary.grossHistoricalCogsIqd, 26000);
    assert.equal(profitReport.summary.resalableReturnedCogsIqd, 1000);
    assert.equal(profitReport.summary.damagedReturnedCogsIqd, 1000);
    assert.equal(profitReport.summary.netCostOfGoodsSoldIqd, expectedNetCogs);
    assert.equal(profitReport.summary.grossProfitIqd, expectedGrossProfit);
    assert.equal(profitReport.summary.operatingExpensesIqd, 5000);
    assert.equal(profitReport.summary.operatingProfitIqd, expectedOperatingProfit);

    // Restore milk cost columns to 1,000 so inventory valuation is predictable
    ctx.adapter.run(
      'UPDATE products SET cost_price_iqd = 1000, weighted_avg_cost_iqd = 1000 WHERE id = ?;',
      [milk.id]
    );

    // =========================================================================
    // ASSERTION 2 — MAIN BUSINESS DASHBOARD (ALL 10 EXECUTIVE KPIs)
    // =========================================================================
    const dash = dashboardService.getSummary();
    assert.equal(dash.metrics.todaySalesTotal, expectedNetSales);
    assert.equal(dash.metrics.monthlySalesTotal, expectedNetSales);
    assert.equal(dash.metrics.monthlySalesCount, 3);
    assert.equal(dash.metrics.monthlyGrossProfit, expectedGrossProfit);
    assert.equal(dash.metrics.monthlyOperatingProfit, expectedOperatingProfit);
    assert.equal(dash.metrics.monthlyPurchasesTotal, 90000);
    assert.equal(dash.metrics.monthlyExpensesTotal, 5000);
    assert.equal(dash.metrics.outstandingCustomerBalances, 13000);
    assert.equal(dash.metrics.outstandingSupplierBalances, 40000);
    // Stock left: Milk 7@1000=7000 + Oil 8@5000=40000 + Coffee 5@4000=20000 + Tea 0 = 67,000
    assert.equal(dash.metrics.currentInventoryValue, 67000);

    // =========================================================================
    // ASSERTION 3 — SALES ANALYTICS
    // =========================================================================
    const salesBI = reportsService.getSalesAnalytics({ preset: 'today', granularity: 'daily' });
    assert.equal(salesBI.summary.completedInvoicesCount, 3);
    assert.equal(salesBI.summary.cancelledInvoicesCount, 1);
    assert.equal(salesBI.summary.grossSalesBeforeDiscountsIqd, 48000);
    assert.equal(salesBI.summary.totalDiscountsIqd, 2000);
    assert.equal(salesBI.summary.salesReturnsIqd, returnTotal);
    assert.equal(salesBI.summary.netSalesIqd, expectedNetSales);
    assert.equal(salesBI.summary.reconciledInvoiceTotalIqd, 46000);
    assert.equal(
      salesBI.summary.reconciledInvoiceTotalIqd - salesBI.summary.salesReturnsIqd,
      salesBI.summary.netSalesIqd
    );
    assert.equal(salesBI.summary.cashReceivedIqd, 28000);
    assert.equal(salesBI.summary.nonCashReceivedIqd, 10000);
    assert.equal(salesBI.summary.unpaidCreditIqd, 8000);
    assert.equal(salesBI.summary.averageInvoiceValueIqd, Math.round(expectedNetSales / 3));
    assert.equal(salesBI.byCategory.length, 2);
    assert.equal(salesBI.byCashier.length, 1);

    // Category filter returns only Grocery (Oil: 16,000)
    const grocerySales = reportsService.getSalesAnalytics({
      preset: 'today',
      categoryId: groceryCat.id,
    });
    assert.equal(grocerySales.summary.completedInvoicesCount, 1);
    assert.equal(grocerySales.summary.netSalesIqd, 16000);

    // =========================================================================
    // ASSERTION 4 — INVENTORY ANALYTICS
    // =========================================================================
    const invBI = reportsService.getInventoryAnalytics({ preset: 'today' });
    assert.equal(invBI.summary.totalTrackedProducts, 4);
    assert.equal(invBI.summary.totalInventoryValuationIqd, 67000);
    assert.equal(invBI.summary.lowStockCount, 1);
    assert.equal(invBI.summary.outOfStockCount, 1);
    assert.equal(invBI.summary.expiredBatchesCount, 1);
    assert.equal(invBI.summary.expiringSoonBatchesCount, 1);
    assert.equal(invBI.summary.fastMovingCount, 1);
    assert.equal(invBI.summary.slowMovingCount, 1);
    assert.equal(invBI.summary.deadStockCount, 1);
    assert.ok(invBI.movementHistory.length >= 6);

    // =========================================================================
    // ASSERTION 5 — PURCHASE REPORTS
    // =========================================================================
    const purBI = reportsService.getPurchaseReport({ preset: 'today' });
    assert.equal(purBI.summary.postedInvoicesCount, 1);
    assert.equal(purBI.summary.cancelledInvoicesCount, 1);
    assert.equal(purBI.summary.totalPurchasesIqd, 90000);
    assert.equal(purBI.summary.netPurchasesIqd, 90000);
    assert.equal(purBI.summary.supplierPaymentsTotalIqd, 50000);
    assert.equal(purBI.bySupplier.length, 1);
    assert.equal(purBI.bySupplier[0].currentBalanceIqd, 40000);

    // =========================================================================
    // ASSERTION 6 — FINANCIAL REPORTS
    // =========================================================================
    const finBI = reportsService.getFinancialReport({ preset: 'today' });
    assert.equal(finBI.profitAndLoss.netSalesIqd, expectedNetSales);
    assert.equal(finBI.profitAndLoss.operatingProfitIqd, expectedOperatingProfit);
    assert.equal(finBI.balancesSummary.totalCustomerReceivablesIqd, 13000);
    assert.equal(finBI.balancesSummary.totalSupplierPayablesIqd, 40000);
    assert.equal(finBI.cashRegisterSessions.length, 1);
    assert.ok(finBI.paymentMethodDistribution.some((m) => m.method === 'cash' && m.inflowIqd === 28000));
    assert.ok(finBI.paymentMethodDistribution.some((m) => m.method === 'card' && m.inflowIqd === 10000));
  } finally {
    ctx.adapter.close();
    if (prevDataDir === undefined) {
      delete process.env.MARKET_PRO_DATA_DIR;
    } else {
      process.env.MARKET_PRO_DATA_DIR = prevDataDir;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
