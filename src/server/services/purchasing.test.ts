import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePurchaseInvoiceTotals,
  calculateReturnableBaseQty,
  deriveDisplayStatus,
  derivePaymentStatus,
} from '../../shared/utils/purchaseMath';
import { initializeDatabase } from '../database/connection';
import { AuthService, AuthServiceError } from './auth.service';
import { CatalogService } from './catalog.service';
import { InventoryService } from './inventory.service';
import { PurchaseService } from './purchase.service';
import { SupplierService } from './supplier.service';

function createTestRuntime() {
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  const authService = new AuthService(ctx.adapter);
  const session = authService.setupInitialAdmin({
    storeName: 'سوبرماركت الاختبار التجاري',
    fullName: 'المدير العام',
    username: 'admin',
    password: 'StrongPassword2026',
    confirmPassword: 'StrongPassword2026',
    phone: '07701234567',
  });

  const catalogService = new CatalogService(ctx.adapter, ctx.paths);
  const inventoryService = new InventoryService(ctx.adapter);
  const supplierService = new SupplierService(ctx.adapter);
  const purchaseService = new PurchaseService(ctx.adapter);

  const units = catalogService.listUnits();
  const pieceUnit = units.find((u) => u.code === 'piece')!;
  const cartonUnit = units.find((u) => u.code === 'carton')!;

  const cleanup = () => {
    ctx.adapter.close();
  };

  return {
    ctx,
    actor: session.user,
    catalogService,
    inventoryService,
    supplierService,
    purchaseService,
    pieceUnit,
    cartonUnit,
    cleanup,
  };
}

test('purchaseMath computes exact integer IQD totals, proportional landed costs, and payment statuses', () => {
  const computed = calculatePurchaseInvoiceTotals({
    lines: [
      { quantity: 2, factorToBase: 12, unitCostIqd: 12000, discountIqd: 0 }, // 24 pcs = 24,000
      { quantity: 10, factorToBase: 1, unitCostIqd: 1000, discountIqd: 2000 }, // 10 pcs = 8,000 net
    ],
    invoiceDiscountIqd: 2000, // taxable = 30,000
    taxRateBps: 1000, // 10% -> 3,000
    additionalCostsIqd: 3000, // grand = 36,000
  });

  assert.equal(computed.grossSubtotalIqd, 34000);
  assert.equal(computed.lineDiscountTotalIqd, 2000);
  assert.equal(computed.netSubtotalAfterLineDiscountsIqd, 32000);
  assert.equal(computed.invoiceDiscountIqd, 2000);
  assert.equal(computed.taxIqd, 3000);
  assert.equal(computed.additionalCostsIqd, 3000);
  assert.equal(computed.grandTotalIqd, 36000);

  // Line 1 weight = 24000 / 32000 = 0.75 -> landed = 24000 - 1500 + 2250 + 2250 = 27000 / 24 = 1125 IQD/pc
  assert.equal(computed.lines[0].baseQuantity, 24);
  assert.equal(computed.lines[0].effectiveUnitCostIqd, 1125);
  // Line 2 weight = 8000 / 32000 = 0.25 -> landed = 8000 - 500 + 750 + 750 = 9000 / 10 = 900 IQD/pc
  assert.equal(computed.lines[1].baseQuantity, 10);
  assert.equal(computed.lines[1].effectiveUnitCostIqd, 900);

  assert.deepEqual(derivePaymentStatus(36000, 0), { paymentStatus: 'unpaid', balanceDueIqd: 36000 });
  assert.deepEqual(derivePaymentStatus(36000, 10000), {
    paymentStatus: 'partially_paid',
    balanceDueIqd: 26000,
  });
  assert.deepEqual(derivePaymentStatus(36000, 36000), { paymentStatus: 'paid', balanceDueIqd: 0 });
  assert.deepEqual(derivePaymentStatus(36000, 26000, 10000), {
    paymentStatus: 'paid',
    balanceDueIqd: 0,
  });

  assert.equal(deriveDisplayStatus('draft', 'unpaid'), 'draft');
  assert.equal(deriveDisplayStatus('posted', 'unpaid'), 'confirmed');
  assert.equal(deriveDisplayStatus('posted', 'partially_paid'), 'partially_paid');
  assert.equal(deriveDisplayStatus('posted', 'paid'), 'paid');
  assert.equal(deriveDisplayStatus('void', 'unpaid'), 'cancelled');
  assert.equal(calculateReturnableBaseQty(24, 6), 18);
});

test('Suppliers CRUD, opening balance ledger, archive/restore, and date-range statements', () => {
  const env = createTestRuntime();
  try {
    const supplier = env.supplierService.createSupplier(
      {
        nameAr: 'شركة الرافدين للتجارة الغذائية',
        companyName: 'مجموعة الرافدين',
        contactPerson: 'أحمد العلي',
        phone: '07701112233',
        secondaryPhone: '07801112233',
        address: 'بغداد — الشورجة',
        taxNumber: 'TAX-9911',
        openingBalanceIqd: 500000,
        notes: 'مورد أساسي للمواد الغذائية',
      },
      env.actor
    );

    assert.equal(supplier.code, 'SUP-0001');
    assert.equal(supplier.openingBalanceIqd, 500000);
    assert.equal(supplier.currentBalanceIqd, 500000);

    // Duplicate supplier code blocked
    assert.throws(
      () =>
        env.supplierService.createSupplier(
          {
            code: 'SUP-0001',
            nameAr: 'مورد مكرر',
          },
          env.actor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'DUPLICATE_SUPPLIER_CODE'
    );

    // Update & archive / restore
    const updated = env.supplierService.updateSupplier(
      supplier.id,
      { nameAr: 'شركة الرافدين الحديثة', phone: '07709998877' },
      env.actor
    );
    assert.equal(updated.nameAr, 'شركة الرافدين الحديثة');

    const archived = env.supplierService.setSupplierArchived(supplier.id, true, env.actor);
    assert.equal(archived.isActive, false);
    assert.equal(env.supplierService.listSuppliers({ status: 'active' }).length, 0);

    const restored = env.supplierService.setSupplierArchived(supplier.id, false, env.actor);
    assert.equal(restored.isActive, true);

    // Statement reflects opening ledger entry
    const statement = env.supplierService.getSupplierStatement(supplier.id);
    assert.equal(statement.entries.length, 1);
    assert.equal(statement.entries[0].entryType, 'opening');
    assert.equal(statement.closingBalanceIqd, 500000);
  } finally {
    env.cleanup();
  }
});

test('Purchase invoice confirmation updates stock, batches, weighted average cost, supplier balance, and never touches expenses', () => {
  const env = createTestRuntime();
  try {
    const supplier = env.supplierService.createSupplier(
      { nameAr: 'شركة دجلة للتوريد', openingBalanceIqd: 100000 },
      env.actor
    );

    const product = env.catalogService.createProduct(
      {
        nameAr: 'حليب كامل الدسم 1 لتر',
        baseUnitId: env.pieceUnit.id,
        costPriceIqd: 1000,
        salePriceIqd: 1500,
        trackInventory: true,
        trackExpiry: true,
        openingStock: {
          quantity: 10,
          unitCostIqd: 1000,
        },
        unitConversions: [
          {
            unitId: env.cartonUnit.id,
            factorToBase: 12,
            salePriceIqd: 17500,
          },
        ],
      },
      env.actor
    );

    // 1. Create Draft (must NOT alter stock or supplier balance)
    const draft = env.purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: '2026-06-10',
        supplierInvoiceNumber: 'SUP-INV-2026-88',
        additionalCostsIqd: 2400, // adds 100 IQD per piece across 24 pcs!
        paymentMethod: 'credit',
        confirmImmediately: false,
        items: [
          {
            productId: product.id,
            unitId: env.cartonUnit.id, // 2 cartons = 24 pieces
            quantity: 2,
            unitCostIqd: 14400, // 1,200 IQD/pc before additional cost -> 1,300 IQD/pc landed!
            discountIqd: 0,
            batchNumber: 'BATCH-MILK-01',
            expiryDate: '2026-12-31',
          },
        ],
      },
      env.actor
    );

    assert.equal(draft.displayStatus, 'draft');
    assert.equal(draft.totalIqd, 31200); // 28,800 + 2,400
    assert.equal(env.catalogService.getProductDetail(product.id)!.currentStockQty, 10);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 100000);

    // 2. Confirm Draft with partial payment (11,200 IQD paid, 20,000 IQD due)
    const confirmed = env.purchaseService.confirmInvoice(
      draft.id,
      {
        initialPaidIqd: 11200,
        paymentMethod: 'cash',
        paymentReferenceNumber: 'CASH-01',
      },
      env.actor
    );

    assert.equal(confirmed.displayStatus, 'partially_paid');
    assert.equal(confirmed.paidIqd, 11200);
    assert.equal(confirmed.balanceDueIqd, 20000);
    assert.equal(confirmed.payments.length, 1);

    // Check inventory stock & weighted average cost:
    // Old: 10 * 1,000 = 10,000; New: 24 * 1,300 = 31,200 -> Total 34 pcs = 41,200 -> avg = round(41200/34) = 1212 IQD
    const prodAfter = env.catalogService.getProductDetail(product.id)!;
    assert.equal(prodAfter.currentStockQty, 34);
    assert.equal(prodAfter.weightedAvgCostIqd, 1212);
    assert.equal(prodAfter.costPriceIqd, 1300);

    // Verify batch created & purchase stock movement recorded
    const batches = env.inventoryService.listBatches({ productId: product.id });
    const purchaseBatch = batches.find((b) => b.batchNumber === 'BATCH-MILK-01');
    assert.ok(purchaseBatch);
    assert.equal(purchaseBatch.remainingQty, 24);
    assert.equal(purchaseBatch.unitCostIqd, 1300);

    const movements = env.inventoryService.listMovements({
      productId: product.id,
      movementType: 'purchase',
    });
    assert.equal(movements.length, 1);
    assert.equal(movements[0].quantityDelta, 24);

    // Verify supplier balance: 100,000 opening + 31,200 invoice - 11,200 payment = 120,000 IQD
    const supAfter = env.supplierService.getSupplierDetail(supplier.id)!;
    assert.equal(supAfter.currentBalanceIqd, 120000);

    // Accounting rule: expenses table MUST remain untouched (0 rows)
    const expCount = env.ctx.adapter.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM expenses;')!;
    assert.equal(Number(expCount.cnt), 0);

    // Duplicate supplier invoice reference rejected
    assert.throws(
      () =>
        env.purchaseService.createInvoice(
          {
            supplierId: supplier.id,
            invoiceDate: '2026-06-11',
            supplierInvoiceNumber: 'SUP-INV-2026-88',
            confirmImmediately: false,
            items: [{ productId: product.id, quantity: 1, unitCostIqd: 1000 }],
          },
          env.actor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'DUPLICATE_SUPPLIER_INVOICE'
    );

    // Double confirmation rejected
    assert.throws(
      () => env.purchaseService.confirmInvoice(draft.id, {}, env.actor),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'INVOICE_ALREADY_CONFIRMED'
    );

    // Permanent deletion of confirmed invoice blocked
    assert.throws(
      () => env.purchaseService.deleteDraftInvoice(draft.id, env.actor),
      (err: unknown) =>
        err instanceof AuthServiceError && err.code === 'CANNOT_DELETE_CONFIRMED_INVOICE'
    );

    // Price history preserves immutable purchase cost record
    const priceHistory = env.purchaseService.getProductPriceHistory({ productId: product.id });
    assert.equal(priceHistory.length, 1);
    assert.equal(priceHistory[0].effectiveUnitCostIqd, 1300);
    assert.equal(priceHistory[0].invoiceNumber, confirmed.invoiceNumber);
  } finally {
    env.cleanup();
  }
});

test('Supplier payments enforce balance caps, idempotency duplicate prevention, and full settlement', () => {
  const env = createTestRuntime();
  try {
    const supplier = env.supplierService.createSupplier({ nameAr: 'مورد المشروبات' }, env.actor);
    const product = env.catalogService.createProduct(
      {
        nameAr: 'عصير برتقال طبيعي',
        baseUnitId: env.pieceUnit.id,
        costPriceIqd: 2000,
        salePriceIqd: 3000,
      },
      env.actor
    );

    const inv = env.purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: '2026-06-12',
        paymentMethod: 'credit',
        confirmImmediately: true,
        items: [{ productId: product.id, quantity: 10, unitCostIqd: 2000 }], // 20,000 IQD
      },
      env.actor
    );
    assert.equal(inv.displayStatus, 'confirmed');
    assert.equal(inv.balanceDueIqd, 20000);

    // Overpayment rejected
    assert.throws(
      () =>
        env.purchaseService.recordPayment(
          {
            supplierId: supplier.id,
            purchaseInvoiceId: inv.id,
            amountIqd: 25000,
            paymentDate: '2026-06-13',
            paymentMethod: 'cash',
          },
          env.actor
        ),
      (err: unknown) =>
        err instanceof AuthServiceError && err.code === 'PAYMENT_EXCEEDS_INVOICE_BALANCE'
    );

    // Partial payment with idempotency key succeeds
    const p1 = env.purchaseService.recordPayment(
      {
        supplierId: supplier.id,
        purchaseInvoiceId: inv.id,
        amountIqd: 8000,
        paymentDate: '2026-06-13',
        paymentMethod: 'transfer',
        referenceNumber: 'TRF-550',
        idempotencyKey: 'idem-key-001',
      },
      env.actor
    );
    assert.equal(p1.paymentNumber, 'SPY-000001');

    // Re-submitting same idempotency key blocked!
    assert.throws(
      () =>
        env.purchaseService.recordPayment(
          {
            supplierId: supplier.id,
            purchaseInvoiceId: inv.id,
            amountIqd: 8000,
            paymentDate: '2026-06-13',
            paymentMethod: 'transfer',
            idempotencyKey: 'idem-key-001',
          },
          env.actor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'DUPLICATE_PAYMENT_POSTING'
    );

    // Final payment settles invoice completely
    env.purchaseService.recordPayment(
      {
        supplierId: supplier.id,
        purchaseInvoiceId: inv.id,
        amountIqd: 12000,
        paymentDate: '2026-06-14',
        paymentMethod: 'cash',
      },
      env.actor
    );

    const invAfter = env.purchaseService.getInvoiceDetail(inv.id)!;
    assert.equal(invAfter.displayStatus, 'paid');
    assert.equal(invAfter.balanceDueIqd, 0);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 0);
  } finally {
    env.cleanup();
  }
});

test('Purchase returns reduce stock, enforce returnable qty limits, and reverse supplier balances accurately', () => {
  const env = createTestRuntime();
  try {
    const supplier = env.supplierService.createSupplier({ nameAr: 'مورد المنظفات' }, env.actor);
    const product = env.catalogService.createProduct(
      {
        nameAr: 'مسحوق غسيل 3 كغم',
        baseUnitId: env.pieceUnit.id,
        costPriceIqd: 5000,
        salePriceIqd: 7000,
      },
      env.actor
    );

    const inv = env.purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: '2026-06-15',
        paymentMethod: 'credit',
        confirmImmediately: true,
        items: [{ productId: product.id, quantity: 10, unitCostIqd: 5000 }], // 50,000 IQD
      },
      env.actor
    );

    const lineId = inv.items[0].id;

    // Return 4 pcs as supplier credit balance (20,000 IQD)
    const ret1 = env.purchaseService.createPurchaseReturn(
      {
        purchaseInvoiceId: inv.id,
        returnDate: '2026-06-16',
        settlementType: 'credit_balance',
        reasonAr: 'عبوات متضررة أثناء النقل',
        items: [{ purchaseItemId: lineId, quantity: 4 }],
      },
      env.actor
    );

    assert.equal(ret1.returnNumber, 'PRT-000001');
    assert.equal(ret1.totalIqd, 20000);
    assert.equal(env.catalogService.getProductDetail(product.id)!.currentStockQty, 6);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 30000);
    assert.equal(env.purchaseService.getInvoiceDetail(inv.id)!.balanceDueIqd, 30000);

    // Attempting to return 7 more (exceeds remaining returnable 6) MUST fail
    assert.throws(
      () =>
        env.purchaseService.createPurchaseReturn(
          {
            purchaseInvoiceId: inv.id,
            returnDate: '2026-06-16',
            settlementType: 'credit_balance',
            reasonAr: 'كمية زائدة',
            items: [{ purchaseItemId: lineId, quantity: 7 }],
          },
          env.actor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'RETURN_QTY_EXCEEDS_AVAILABLE'
    );

    // Cash refund return of 2 pcs (10,000 IQD) reduces stock to 4 and settles via cash refund (net payable unchanged from 30,000)
    const ret2 = env.purchaseService.createPurchaseReturn(
      {
        purchaseInvoiceId: inv.id,
        returnDate: '2026-06-17',
        settlementType: 'cash_refund',
        reasonAr: 'استرداد نقدي فوري',
        items: [{ purchaseItemId: lineId, quantity: 2 }],
      },
      env.actor
    );
    assert.equal(ret2.totalIqd, 10000);
    assert.equal(env.catalogService.getProductDetail(product.id)!.currentStockQty, 4);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 30000);
  } finally {
    env.cleanup();
  }
});

test('Invoice cancellation rolls back atomically if stock is insufficient, and succeeds cleanly when stock is intact', () => {
  const env = createTestRuntime();
  try {
    const supplier = env.supplierService.createSupplier({ nameAr: 'مورد المخبوزات' }, env.actor);
    const product = env.catalogService.createProduct(
      {
        nameAr: 'بسكويت محشو شوكولاتة',
        baseUnitId: env.pieceUnit.id,
        costPriceIqd: 1000,
        salePriceIqd: 1500,
      },
      env.actor
    );

    // Invoice A: confirm 10 pcs with 4,000 IQD paid, then consume 4 pcs -> cancel MUST roll back cleanly
    const invA = env.purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: '2026-06-18',
        paymentMethod: 'cash',
        initialPaidIqd: 4000,
        confirmImmediately: true,
        items: [{ productId: product.id, quantity: 10, unitCostIqd: 1000 }], // 10,000 IQD
      },
      env.actor
    );

    env.inventoryService.recordStockMovement(
      {
        productId: product.id,
        movementType: 'outflow',
        quantity: 4,
        notes: 'صرف للاختبار',
      },
      env.actor
    );

    const balanceBeforeFailedCancel = env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd;
    assert.equal(balanceBeforeFailedCancel, 6000);

    assert.throws(
      () =>
        env.purchaseService.cancelInvoice(
          invA.id,
          { reasonAr: 'محاولة إلغاء بعد صرف جزء من الكمية' },
          env.actor
        ),
      (err: unknown) =>
        err instanceof AuthServiceError && err.code === 'NEGATIVE_STOCK_NOT_ALLOWED'
    );

    // Verify full atomic rollback: invoice still posted, stock still 6, balance still 6,000, payment still posted
    const invAAfter = env.purchaseService.getInvoiceDetail(invA.id)!;
    assert.equal(invAAfter.lifecycleStatus, 'posted');
    assert.equal(invAAfter.payments[0].status, 'posted');
    assert.equal(env.catalogService.getProductDetail(product.id)!.currentStockQty, 6);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 6000);

    // Invoice B: confirm 5 pcs with 2,000 IQD paid, then cancel cleanly
    const invB = env.purchaseService.createInvoice(
      {
        supplierId: supplier.id,
        invoiceDate: '2026-06-19',
        paymentMethod: 'cash',
        initialPaidIqd: 2000,
        confirmImmediately: true,
        items: [{ productId: product.id, quantity: 5, unitCostIqd: 1000 }], // 5,000 IQD
      },
      env.actor
    );
    assert.equal(env.catalogService.getProductDetail(product.id)!.currentStockQty, 11);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 9000);

    const cancelledB = env.purchaseService.cancelInvoice(
      invB.id,
      { reasonAr: 'فاتورة مدخلة بالخطأ' },
      env.actor
    );
    assert.equal(cancelledB.displayStatus, 'cancelled');
    assert.equal(cancelledB.payments[0].status, 'reversed');
    assert.equal(env.catalogService.getProductDetail(product.id)!.currentStockQty, 6);
    assert.equal(env.supplierService.getSupplierDetail(supplier.id)!.currentBalanceIqd, 6000);

    // Summary report & DB integrity
    const summary = env.purchaseService.getSummaryReport();
    assert.equal(summary.confirmedInvoicesCount, 1);
    assert.equal(summary.cancelledInvoicesCount, 1);
    assert.equal(summary.totalPurchasedIqd, 10000);
    assert.equal(summary.totalSupplierBalanceIqd, 6000);

    const integrity = env.ctx.adapter.checkIntegrity();
    assert.equal(integrity.ok, true);
    assert.equal(integrity.foreignKeyViolations, 0);
  } finally {
    env.cleanup();
  }
});
