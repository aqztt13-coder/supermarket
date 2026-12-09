import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculatePaymentSettlement,
  calculateSaleReturnLineRefund,
  calculateSalesInvoiceTotals,
} from '../../shared/utils/salesMath';
import { initializeDatabase } from '../database/connection';
import { AuthService, AuthServiceError } from './auth.service';
import { CatalogService } from './catalog.service';
import { InventoryService } from './inventory.service';
import { SalesService } from './sales.service';

function bootstrapSalesTestEnv() {
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  const authService = new AuthService(ctx.adapter);
  const setup = authService.setupInitialAdmin({
    storeName: 'سوبرماركت الرشيد',
    fullName: 'أحمد العلي',
    username: 'admin',
    password: 'StrongPassword2026',
    confirmPassword: 'StrongPassword2026',
    phone: '07701234567',
  });

  const catalogService = new CatalogService(ctx.adapter, ctx.paths);
  const inventoryService = new InventoryService(ctx.adapter);
  const salesService = new SalesService(ctx.adapter);

  const units = catalogService.listUnits();
  const pieceUnit = units.find((u) => u.code === 'piece')!;
  const kgUnit = units.find((u) => u.code === 'kg')!;
  const cartonUnit = units.find((u) => u.code === 'carton')!;

  const dairyCat = catalogService.createCategory(
    { nameAr: 'الألبان والمشروبات', descriptionAr: 'منتجات الألبان والعصائر' },
    setup.user
  );
  const produceCat = catalogService.createCategory(
    { nameAr: 'الفواكه والخضار', descriptionAr: 'منتجات تباع بالوزن' },
    setup.user
  );

  // Piece product with carton unit conversion & 2 barcodes (piece + carton)
  const milk = catalogService.createProduct(
    {
      nameAr: 'حليب طازج 1 لتر',
      categoryId: dairyCat.id,
      baseUnitId: pieceUnit.id,
      costPriceIqd: 1000,
      salePriceIqd: 1500,
      isWeighted: false,
      trackInventory: true,
      trackExpiry: true,
      minStockQty: 5,
      unitConversions: [
        {
          unitId: cartonUnit.id,
          factorToBase: 6,
          salePriceIqd: 8500,
          isDefaultSale: false,
        },
      ],
      barcodes: [
        {
          barcode: '6281001122334',
          unitId: pieceUnit.id,
          conversionFactor: 1,
          labelAr: 'باركود القطعة',
          isPrimary: true,
          isInternal: false,
        },
        {
          barcode: '6281001122399',
          unitId: cartonUnit.id,
          conversionFactor: 6,
          labelAr: 'باركود الكرتون (6 قطع)',
          isPrimary: false,
          isInternal: false,
        },
      ],
    },
    setup.user
  );

  // Add two FEFO batches with different expiry dates & different costs
  inventoryService.recordStockMovement(
    {
      productId: milk.id,
      movementType: 'opening',
      quantity: 4,
      unitCostIqd: 900,
      batchNumber: 'BCH-EARLY',
      expiryDate: '2026-07-01',
      reasonAr: 'رصيد افتتاحي دفعة قريبة الانتهاء',
    },
    setup.user
  );
  inventoryService.recordStockMovement(
    {
      productId: milk.id,
      movementType: 'inflow',
      quantity: 20,
      unitCostIqd: 1100,
      batchNumber: 'BCH-LATE',
      expiryDate: '2027-01-01',
      reasonAr: 'توريد دفعة لاحقة',
    },
    setup.user
  );

  // Weight-based product (kilogram)
  const apples = catalogService.createProduct(
    {
      nameAr: 'تفاح أحمر مستورد',
      categoryId: produceCat.id,
      baseUnitId: kgUnit.id,
      costPriceIqd: 2000,
      salePriceIqd: 3200,
      isWeighted: true,
      trackInventory: true,
      trackExpiry: false,
      minStockQty: 3,
      barcodes: [
        {
          barcode: '2000000001112',
          unitId: kgUnit.id,
          conversionFactor: 1,
          isPrimary: true,
          isInternal: true,
        },
      ],
    },
    setup.user
  );

  inventoryService.recordStockMovement(
    {
      productId: apples.id,
      movementType: 'opening',
      quantity: 10,
      unitCostIqd: 2000,
      reasonAr: 'رصيد افتتاحي تفاح',
    },
    setup.user
  );

  const customer = salesService.quickCreateCustomer(
    {
      nameAr: 'مصطفى كريم الربيعي',
      phone: '07719998877',
      creditLimitIqd: 15000,
    },
    setup.user
  );

  return {
    ctx,
    actor: setup.user,
    catalogService,
    inventoryService,
    salesService,
    units: { pieceUnit, kgUnit, cartonUnit },
    categories: { dairyCat, produceCat },
    products: { milk, apples },
    customer,
  };
}

test('salesMath pure calculations enforce integer IQD totals, cash change, and unpaid balance rules', () => {
  const totals = calculateSalesInvoiceTotals({
    lines: [
      { quantity: 2, unitPriceIqd: 1500, discountIqd: 200 }, // gross 3000, net 2800
      { quantity: 1.25, unitPriceIqd: 3200, discountIqd: 0 }, // gross 4000, net 4000
    ],
    invoiceDiscountIqd: 300, // taxable base = 6500
    taxRateBps: 500, // 5% = 325
  });

  assert.equal(totals.subtotalIqd, 7000);
  assert.equal(totals.lineDiscountTotalIqd, 200);
  assert.equal(totals.invoiceDiscountIqd, 300);
  assert.equal(totals.taxableBaseIqd, 6500);
  assert.equal(totals.taxIqd, 325);
  assert.equal(totals.grandTotalIqd, 6825);

  // Split payment with cash overpayment -> computes exact cash change and marks paid
  const paidSettlement = calculatePaymentSettlement({
    grandTotalIqd: 6825,
    payments: [
      { paymentMethod: 'card', amountIqd: 3000 },
      { paymentMethod: 'cash', amountIqd: 5000 },
    ],
  });
  assert.equal(paidSettlement.appliedPaidIqd, 6825);
  assert.equal(paidSettlement.balanceDueIqd, 0);
  assert.equal(paidSettlement.changeIqd, 1175);
  assert.equal(paidSettlement.paymentStatus, 'paid');

  // Partial payment + credit -> NEVER marks paid when balanceDue > 0
  const partialSettlement = calculatePaymentSettlement({
    grandTotalIqd: 10000,
    payments: [
      { paymentMethod: 'cash', amountIqd: 4000 },
      { paymentMethod: 'credit', amountIqd: 6000 },
    ],
  });
  assert.equal(partialSettlement.appliedPaidIqd, 4000);
  assert.equal(partialSettlement.balanceDueIqd, 6000);
  assert.equal(partialSettlement.changeIqd, 0);
  assert.equal(partialSettlement.paymentStatus, 'partially_paid');

  // Return refund preserves proportional net price
  assert.equal(
    calculateSaleReturnLineRefund({
      returnQty: 1,
      originalQty: 2,
      originalLineNetTotalIqd: 2800,
    }),
    1400
  );
});

test('POS barcode scanning resolves piece, carton unit conversion, unknown barcodes, and archived products', () => {
  const env = bootstrapSalesTestEnv();
  try {
    const pieceHit = env.salesService.scanBarcode('6281001122334');
    assert.equal(pieceHit.found, true);
    assert.equal(pieceHit.product?.id, env.products.milk.id);
    assert.equal(pieceHit.matchedConversionFactor, 1);
    assert.equal(pieceHit.matchedUnitPriceIqd, 1500);

    const cartonHit = env.salesService.scanBarcode('6281001122399');
    assert.equal(cartonHit.found, true);
    assert.equal(cartonHit.matchedUnitId, env.units.cartonUnit.id);
    assert.equal(cartonHit.matchedConversionFactor, 6);
    assert.equal(cartonHit.matchedUnitPriceIqd, 8500);

    const unknown = env.salesService.scanBarcode('9999999999999');
    assert.equal(unknown.found, false);
    assert.equal(unknown.product, null);
    assert.ok(unknown.messageAr?.includes('غير مسجل'));

    // Archive product -> barcode scan must block selling it
    env.catalogService.setProductArchived(env.products.apples.id, true, env.actor);
    const archivedHit = env.salesService.scanBarcode('2000000001112');
    assert.equal(archivedHit.found, false);
    assert.ok(archivedHit.messageAr?.includes('مؤرشف'));
  } finally {
    env.ctx.adapter.close();
  }
});

test('Multi-product weighted checkout allocates FEFO batches accurately, records exact COGS, and preserves immutable snapshots', () => {
  const env = bootstrapSalesTestEnv();
  try {
    // Sell 6 pieces of milk (4 from BCH-EARLY @ 900 + 2 from BCH-LATE @ 1100 => COGS = 3600 + 2200 = 5800)
    // AND 1.25 kg of apples (@ cost 2000 => COGS = 2500, price = 4000)
    const { invoice, deduplicated } = env.salesService.completeSale(
      {
        idempotencyKey: 'checkout-key-001',
        customerId: null,
        invoiceDiscountIqd: 500,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: env.products.milk.id,
            unitId: env.units.pieceUnit.id,
            barcodeSnapshot: '6281001122334',
            quantity: 6,
            unitPriceIqd: 1500,
            discountIqd: 0,
          },
          {
            productId: env.products.apples.id,
            unitId: env.units.kgUnit.id,
            barcodeSnapshot: '2000000001112',
            quantity: 1.25,
            unitPriceIqd: 3200,
            discountIqd: 0,
          },
        ],
        payments: [
          { paymentMethod: 'card', amountIqd: 5000, referenceNumber: 'POS-991' },
          { paymentMethod: 'cash', amountIqd: 10000 },
        ],
      },
      env.actor
    );

    assert.equal(deduplicated, false);
    assert.equal(invoice.invoiceNumber, 'SAL-000001');
    assert.equal(invoice.subtotalIqd, 13000);
    assert.equal(invoice.totalIqd, 12500);
    assert.equal(invoice.paidIqd, 12500);
    assert.equal(invoice.tenderedIqd, 15000);
    assert.equal(invoice.changeIqd, 2500);
    assert.equal(invoice.balanceDueIqd, 0);
    assert.equal(invoice.paymentStatus, 'paid');

    // Exact FEFO COGS check: milk 5800 + apples 2500 = 8300
    assert.equal(invoice.totalCostIqd, 8300);
    assert.equal(invoice.grossProfitIqd, 4200);

    // Check FEFO batches: BCH-EARLY depleted (0), BCH-LATE has 18 remaining
    const batches = env.inventoryService.listBatches({ productId: env.products.milk.id });
    const earlyBatch = batches.find((b) => b.batchNumber === 'BCH-EARLY')!;
    const lateBatch = batches.find((b) => b.batchNumber === 'BCH-LATE')!;
    assert.equal(earlyBatch.remainingQty, 0);
    assert.equal(earlyBatch.status, 'depleted');
    assert.equal(lateBatch.remainingQty, 18);

    // Check updated product stock
    const milkAfter = env.catalogService.getProductDetail(env.products.milk.id)!;
    const applesAfter = env.catalogService.getProductDetail(env.products.apples.id)!;
    assert.equal(milkAfter.currentStockQty, 18);
    assert.equal(applesAfter.currentStockQty, 8.75);

    // Idempotency check: re-submitting same idempotencyKey must NOT duplicate sale or deduct stock twice
    const retry = env.salesService.completeSale(
      {
        idempotencyKey: 'checkout-key-001',
        customerId: null,
        invoiceDiscountIqd: 500,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: env.products.milk.id,
            unitId: env.units.pieceUnit.id,
            quantity: 6,
            unitPriceIqd: 1500,
            discountIqd: 0,
          },
        ],
        payments: [{ paymentMethod: 'cash', amountIqd: 15000 }],
      },
      env.actor
    );
    assert.equal(retry.deduplicated, true);
    assert.equal(retry.invoice.id, invoice.id);
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 18);

    // Historical snapshot immutability: rename product & change price later -> invoice keeps historical values
    env.catalogService.updateProduct(
      env.products.milk.id,
      {
        nameAr: 'حليب محدث بسعر جديد',
        categoryId: env.categories.dairyCat.id,
        baseUnitId: env.units.pieceUnit.id,
        costPriceIqd: 1800,
        salePriceIqd: 2500,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: true,
        minStockQty: 5,
      },
      env.actor
    );
    const reloadedInvoice = env.salesService.getInvoiceDetail(invoice.id, env.actor)!;
    assert.equal(reloadedInvoice.items[0].productNameAr, 'حليب طازج 1 لتر');
    assert.equal(reloadedInvoice.items[0].unitPriceIqd, 1500);
    assert.equal(reloadedInvoice.items[0].totalCostIqd, 5800);
  } finally {
    env.ctx.adapter.close();
  }
});

test('Split payment with customer credit, credit limit guard, held/draft resume, and atomic stock rollback', () => {
  const env = bootstrapSalesTestEnv();
  try {
    // 1. Atomic rollback test: line 1 valid (milk qty 2), line 2 exceeds apples stock (qty 999)
    assert.throws(
      () =>
        env.salesService.completeSale(
          {
            customerId: env.customer.id,
            invoiceDiscountIqd: 0,
            taxRateBps: 0,
            allowNegativeOverride: false,
            items: [
              {
                productId: env.products.milk.id,
                unitId: env.units.pieceUnit.id,
                quantity: 2,
                unitPriceIqd: 1500,
                discountIqd: 0,
              },
              {
                productId: env.products.apples.id,
                unitId: env.units.kgUnit.id,
                quantity: 999,
                unitPriceIqd: 3200,
                discountIqd: 0,
              },
            ],
            payments: [{ paymentMethod: 'cash', amountIqd: 3200000 }],
          },
          env.actor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'INSUFFICIENT_STOCK'
    );

    // Verify ZERO partial side effects from failed transaction
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 24);
    assert.equal(env.salesService.listInvoices().length, 0);
    assert.equal(env.salesService.listCustomers()[0].currentBalanceIqd, 0);

    // 2. Hold invoice -> edit -> resume & complete with cash + credit split payment
    const held = env.salesService.saveDraftOrHold(
      {
        customerId: env.customer.id,
        isHeld: true,
        holdLabel: 'عميل سيعود بعد قليل',
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        items: [
          {
            productId: env.products.milk.id,
            unitId: env.units.cartonUnit.id,
            quantity: 2,
            unitPriceIqd: 8500,
            discountIqd: 0,
          },
        ],
      },
      env.actor
    );
    assert.equal(held.status, 'draft');
    assert.equal(held.isHeld, true);
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 24);

    // Total = 17,000; pay 7,000 cash + 10,000 credit (within customer's 15,000 credit limit)
    const { invoice: completed } = env.salesService.completeSale(
      {
        draftInvoiceId: held.id,
        customerId: env.customer.id,
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: env.products.milk.id,
            unitId: env.units.cartonUnit.id,
            quantity: 2,
            unitPriceIqd: 8500,
            discountIqd: 0,
          },
        ],
        payments: [
          { paymentMethod: 'cash', amountIqd: 7000 },
          { paymentMethod: 'credit', amountIqd: 10000 },
        ],
      },
      env.actor
    );

    assert.equal(completed.id, held.id);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.isHeld, false);
    assert.equal(completed.paymentStatus, 'partially_paid');
    assert.equal(completed.paidIqd, 7000);
    assert.equal(completed.balanceDueIqd, 10000);
    assert.equal(env.salesService.listHeldAndDraftInvoices().length, 0);

    // Stock deducted by 2 cartons * 6 = 12 base pieces (24 - 12 = 12)
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 12);

    // Customer balance updated to 10,000
    assert.equal(env.salesService.listCustomers()[0].currentBalanceIqd, 10000);

    // 3. Exceed customer credit limit (limit 15,000, current 10,000, trying to add 8,500 credit -> blocked)
    assert.throws(
      () =>
        env.salesService.completeSale(
          {
            customerId: env.customer.id,
            invoiceDiscountIqd: 0,
            taxRateBps: 0,
            allowNegativeOverride: false,
            items: [
              {
                productId: env.products.milk.id,
                unitId: env.units.cartonUnit.id,
                quantity: 1,
                unitPriceIqd: 8500,
                discountIqd: 0,
              },
            ],
            payments: [{ paymentMethod: 'credit', amountIqd: 8500 }],
          },
          env.actor
        ),
      (err: unknown) =>
        err instanceof AuthServiceError && err.code === 'CUSTOMER_CREDIT_LIMIT_EXCEEDED'
    );

    // 4. Controlled cancellation reverses stock, batches, payments, and customer credit balance
    const cancelled = env.salesService.cancelInvoice(
      completed.id,
      { reasonAr: 'طلب العميل إلغاء الفاتورة بالكامل' },
      env.actor
    );
    assert.equal(cancelled.status, 'void');
    assert.ok(cancelled.payments.every((p) => p.status === 'reversed'));
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 24);
    assert.equal(env.salesService.listCustomers()[0].currentBalanceIqd, 0);
  } finally {
    env.ctx.adapter.close();
  }
});

test('Sales returns handle resalable vs damaged items, customer credit refund, over-return guard, and analytics reports', () => {
  const env = bootstrapSalesTestEnv();
  try {
    const { invoice } = env.salesService.completeSale(
      {
        customerId: env.customer.id,
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: env.products.milk.id,
            unitId: env.units.pieceUnit.id,
            quantity: 4,
            unitPriceIqd: 1500,
            discountIqd: 0,
          },
          {
            productId: env.products.apples.id,
            unitId: env.units.kgUnit.id,
            quantity: 2,
            unitPriceIqd: 3200,
            discountIqd: 400,
          },
        ],
        payments: [{ paymentMethod: 'credit', amountIqd: 12000 }],
      },
      env.actor
    );

    // Milk stock: 24 - 4 = 20; Apples stock: 10 - 2 = 8; Customer balance: 12,000
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 20);
    assert.equal(env.catalogService.getProductDetail(env.products.apples.id)!.currentStockQty, 8);
    assert.equal(env.salesService.listCustomers()[0].currentBalanceIqd, 12000);

    const milkItem = invoice.items.find((i) => i.productId === env.products.milk.id)!;
    const applesItem = invoice.items.find((i) => i.productId === env.products.apples.id)!;

    // Return 2 pieces of milk as RESALABLE (+2 stock) and 1 kg of apples as DAMAGED (+0 sellable stock!)
    const ret = env.salesService.createSalesReturn(
      {
        salesInvoiceId: invoice.id,
        refundMethod: 'customer_credit',
        reason: 'عبوة تفاح تالفة واسترجاع حليب زائد',
        items: [
          { salesItemId: milkItem.id, quantity: 2, itemCondition: 'resalable' },
          { salesItemId: applesItem.id, quantity: 1, itemCondition: 'damaged' },
        ],
      },
      env.actor
    );

    assert.equal(ret.returnNumber, 'RET-000001');
    assert.equal(ret.resalableItemsCount, 1);
    assert.equal(ret.damagedItemsCount, 1);
    // Refund: 2 * 1500 = 3000 + half of net 6000 apples = 3000 => 6000 IQD
    assert.equal(ret.refundTotalIqd, 6000);

    // Verify stock impact: milk restocked to 22; apples stays at 8 (damaged does NOT restock sellable stock!)
    assert.equal(env.catalogService.getProductDetail(env.products.milk.id)!.currentStockQty, 22);
    assert.equal(env.catalogService.getProductDetail(env.products.apples.id)!.currentStockQty, 8);

    // Verify customer credit refund reduced balance from 12,000 to 6,000
    assert.equal(env.salesService.listCustomers()[0].currentBalanceIqd, 6000);

    // Over-return must be rejected (only 2 milk remain returnable, attempting 3 fails)
    assert.throws(
      () =>
        env.salesService.createSalesReturn(
          {
            salesInvoiceId: invoice.id,
            refundMethod: 'cash',
            reason: 'محاولة إرجاع كمية زائدة',
            items: [{ salesItemId: milkItem.id, quantity: 3, itemCondition: 'resalable' }],
          },
          env.actor
        ),
      (err: unknown) =>
        err instanceof AuthServiceError && err.code === 'RETURN_QUANTITY_EXCEEDS_SOLD'
    );

    // Cannot void an invoice that already has returns
    assert.throws(
      () =>
        env.salesService.cancelInvoice(
          invoice.id,
          { reasonAr: 'محاولة إلغاء بعد مرتجع' },
          env.actor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'INVOICE_HAS_RETURNS'
    );

    // Sales Analytics Reports verify real SQL aggregations
    const report = env.salesService.getSalesAnalyticsReport();
    assert.equal(report.summary.completedInvoicesCount, 1);
    assert.equal(report.summary.grossSalesIqd, 12000);
    assert.equal(report.summary.totalDiscountsIqd, 400);
    assert.equal(report.summary.returnsTotalIqd, 6000);
    assert.equal(report.summary.resalableReturnValueIqd, 3000);
    assert.equal(report.summary.damagedReturnValueIqd, 3000);
    assert.equal(report.summary.netSalesIqd, 6000);
    assert.equal(report.byDate.length, 1);
    assert.equal(report.byCashier.length, 1);
    assert.equal(report.byProduct.length, 2);
    assert.equal(report.byCategory.length, 2);
    assert.equal(report.byPaymentMethod.length, 1);

    // SQLite integrity & FK check
    const integrity = env.ctx.adapter.checkIntegrity();
    assert.equal(integrity.ok, true);
    assert.equal(integrity.foreignKeyViolations, 0);
  } finally {
    env.ctx.adapter.close();
  }
});
