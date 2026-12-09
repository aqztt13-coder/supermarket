import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { initializeDatabase } from '../database/connection';
import { AuthService, AuthServiceError } from './auth.service';
import { CatalogService } from './catalog.service';
import { InventoryService } from './inventory.service';
import { NotificationRepository } from '../repositories/notification.repository';
import { StoreRepository } from '../repositories/store.repository';
import { ensureDataDirectories, type DataPaths } from '../config/paths';
import {
  allocateBatchesFEFO,
  calculateProfitMargin,
  calculateWeightedAverageCost,
  classifyExpiryStatus,
  convertFromBaseQuantity,
  convertToBaseQuantity,
  generateInternalEan13,
} from '../../shared/utils/inventoryMath';
import type { UserProfile } from '../../shared/types/domain';

function createTestRuntime() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marketpro-test-'));
  const paths: DataPaths = {
    dataDir: tempDir,
    databaseFile: path.join(tempDir, 'market_pro.sqlite'),
    backupsDir: path.join(tempDir, 'backups'),
    tempDir: path.join(tempDir, 'temp'),
    mediaProductsDir: path.join(tempDir, 'media', 'products'),
    mediaExpensesDir: path.join(tempDir, 'media', 'expenses'),
    mediaStoreDir: path.join(tempDir, 'media', 'store'),
    windowsProductionTemplate: '%LOCALAPPDATA%/MarketPro/data/',
  };
  ensureDataDirectories(paths);
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  const authService = new AuthService(ctx.adapter);
  const session = authService.setupInitialAdmin({
    storeName: 'سوبرماركت الرافدين',
    fullName: 'أحمد العراقي',
    username: 'admin',
    password: 'StrongPassword2026',
    confirmPassword: 'StrongPassword2026',
    phone: '07701234567',
  });

  const cashierActor: UserProfile = {
    ...session.user,
    id: session.user.id,
    roleCode: 'cashier',
    roleNameAr: 'كاشير',
  };

  const catalogService = new CatalogService(ctx.adapter, paths);
  const inventoryService = new InventoryService(ctx.adapter);
  const notificationRepo = new NotificationRepository(ctx.adapter, new StoreRepository(ctx.adapter));

  const cleanup = () => {
    ctx.adapter.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  };

  return {
    ctx,
    admin: session.user,
    cashierActor,
    catalogService,
    inventoryService,
    notificationRepo,
    cleanup,
  };
}

test('Pure inventory math: profit margin, unit conversions, weighted average cost, FEFO, expiry, EAN-13', () => {
  const margin = calculateProfitMargin(1000, 1250);
  assert.equal(margin.profitIqd, 250);
  assert.equal(margin.marginPercent, 20);
  assert.equal(margin.markupPercent, 25);

  assert.equal(convertToBaseQuantity(1.5, 24), 36);
  assert.equal(convertFromBaseQuantity(36, 24), 1.5);
  assert.equal(convertToBaseQuantity(0.375, 1), 0.375);

  // Weighted average: 10 units @ 1000 + 20 units @ 1300 = 36,000 / 30 = 1200
  assert.equal(calculateWeightedAverageCost(10, 1000, 20, 1300), 1200);

  // FEFO ordering: earliest expiry date first, null expiry last
  const fefo = allocateBatchesFEFO(
    [
      {
        id: 1,
        batchNumber: 'B1',
        purchaseDate: '2026-01-01',
        expiryDate: '2027-05-01',
        remainingQty: 10,
        unitCostIqd: 1000,
      },
      {
        id: 2,
        batchNumber: 'B2',
        purchaseDate: '2026-01-02',
        expiryDate: '2026-10-01',
        remainingQty: 6,
        unitCostIqd: 1200,
      },
      {
        id: 3,
        batchNumber: 'B3',
        purchaseDate: '2026-01-03',
        expiryDate: null,
        remainingQty: 20,
        unitCostIqd: 900,
      },
    ],
    9
  );
  assert.deepEqual(
    fefo.allocations.map((a) => ({ batchId: a.batchId, allocatedQty: a.allocatedQty })),
    [
      { batchId: 2, allocatedQty: 6 },
      { batchId: 1, allocatedQty: 3 },
    ]
  );
  assert.equal(fefo.shortfallQty, 0);

  // Expiry classification
  const refDate = '2026-06-15';
  assert.equal(classifyExpiryStatus('2026-06-10', refDate, 30).status, 'expired');
  assert.equal(classifyExpiryStatus('2026-06-25', refDate, 30).status, 'expiring_soon');
  assert.equal(classifyExpiryStatus('2026-12-01', refDate, 30).status, 'valid');
  assert.equal(classifyExpiryStatus(null, refDate, 30).status, 'no_expiry');

  // Internal EAN-13
  const ean = generateInternalEan13(42);
  assert.equal(ean.length, 13);
  assert.ok(ean.startsWith('200'));
});

test('Categories hierarchy, circular parent prevention, and archive/restore', () => {
  const { catalogService, admin, cleanup } = createTestRuntime();
  try {
    const dairy = catalogService.createCategory(
      { nameAr: 'الألبان والأجبان', code: 'DRY', sortOrder: 1 },
      admin
    );
    const milk = catalogService.createCategory(
      { nameAr: 'الحليب الطازج', parentId: dairy.id, sortOrder: 2 },
      admin
    );

    assert.equal(milk.parentId, dairy.id);
    assert.equal(milk.parentNameAr, 'الألبان والأجبان');

    // Circular parent must be rejected (making parent a child of its own child)
    assert.throws(
      () =>
        catalogService.updateCategory(
          dairy.id,
          { nameAr: dairy.nameAr, parentId: milk.id },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 400
    );

    const archived = catalogService.setCategoryArchived(milk.id, true, admin);
    assert.equal(archived.isActive, false);
    assert.ok(archived.archivedAt);

    const restored = catalogService.setCategoryArchived(milk.id, false, admin);
    assert.equal(restored.isActive, true);
    assert.equal(restored.archivedAt, null);
  } finally {
    cleanup();
  }
});

test('Duplicate barcodes, internal barcode generation, decimal weighted quantities, and unit conversions', () => {
  const { catalogService, inventoryService, admin, cleanup } = createTestRuntime();
  try {
    const units = catalogService.listUnits();
    const pieceUnit = units.find((u) => u.code === 'piece')!;
    const cartonUnit = units.find((u) => u.code === 'carton')!;
    const kgUnit = units.find((u) => u.code === 'kg')!;

    const internalCode = catalogService.generateInternalBarcode();
    assert.equal(internalCode.length, 13);

    // Product 1: Piece-based with carton conversion (1 carton = 12 pieces) & multiple barcodes
    const juice = catalogService.createProduct(
      {
        nameAr: 'عصير برتقال طبيعي',
        baseUnitId: pieceUnit.id,
        costPriceIqd: 1000,
        salePriceIqd: 1500,
        wholesalePriceIqd: 1350,
        trackInventory: true,
        trackExpiry: true,
        minStockQty: 10,
        barcodes: [
          { barcode: '6291041500213', unitId: pieceUnit.id, isPrimary: true },
          { barcode: internalCode, unitId: cartonUnit.id, conversionFactor: 12, isInternal: true },
        ],
        unitConversions: [
          { unitId: cartonUnit.id, factorToBase: 12, salePriceIqd: 17000 },
        ],
      },
      admin
    );

    assert.equal(juice.barcodes.length, 2);
    assert.equal(juice.unitConversions.length, 1);

    // Lookup by secondary barcode
    const foundByBarcode = catalogService.findProductByBarcode(internalCode);
    assert.equal(foundByBarcode?.id, juice.id);
    assert.ok(foundByBarcode?.barcodes.some((b) => b.barcode === internalCode));

    // Duplicate barcode on another product must fail with 409
    assert.throws(
      () =>
        catalogService.createProduct(
          {
            nameAr: 'منتج مكرر الباركود',
            baseUnitId: pieceUnit.id,
            costPriceIqd: 500,
            salePriceIqd: 750,
            barcodes: [{ barcode: '6291041500213', isPrimary: true }],
          },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'DUPLICATE_BARCODE'
    );

    // Unit conversion inflow: receive 2 cartons at 12,000 IQD/carton (2 * 12 = 24 pieces @ 1,000 IQD/piece)
    inventoryService.recordStockMovement(
      {
        productId: juice.id,
        movementType: 'inflow',
        quantity: 2,
        unitId: cartonUnit.id,
        unitCostIqd: 12000,
        batchNumber: 'B-JUICE-1',
        expiryDate: '2027-01-15',
      },
      admin
    );

    const refreshedJuice = catalogService.getProductDetail(juice.id);
    assert.equal(refreshedJuice.currentStockQty, 24);
    assert.equal(refreshedJuice.weightedAvgCostIqd, 1000);

    // Product 2: Weight-based with decimal opening stock (5.500 kg) and decimal outflow (1.250 kg)
    const cheese = catalogService.createProduct(
      {
        nameAr: 'جبن أبيض بلدي',
        baseUnitId: kgUnit.id,
        costPriceIqd: 8000,
        salePriceIqd: 10500,
        isWeighted: true,
        trackInventory: true,
        minStockQty: 2,
        openingStock: {
          quantity: 5.5,
          unitCostIqd: 8000,
          batchNumber: 'B-CHEESE-1',
        },
      },
      admin
    );

    assert.equal(cheese.currentStockQty, 5.5);

    inventoryService.recordStockMovement(
      {
        productId: cheese.id,
        movementType: 'outflow',
        quantity: 1.25,
        unitId: kgUnit.id,
        reasonAr: 'تجهيز طلبية مطبخ',
      },
      admin
    );

    const refreshedCheese = catalogService.getProductDetail(cheese.id);
    assert.equal(refreshedCheese.currentStockQty, 4.25);
  } finally {
    cleanup();
  }
});

test('FEFO allocation, weighted average cost, historical sales cost immutability, and negative stock rules', () => {
  const { ctx, catalogService, inventoryService, admin, cashierActor, cleanup } =
    createTestRuntime();
  try {
    const units = catalogService.listUnits();
    const pieceUnit = units.find((u) => u.code === 'piece')!;

    const milk = catalogService.createProduct(
      {
        nameAr: 'حليب مبستر 1 لتر',
        baseUnitId: pieceUnit.id,
        costPriceIqd: 1000,
        salePriceIqd: 1500,
        trackInventory: true,
        trackExpiry: true,
        minStockQty: 5,
      },
      admin
    );

    // Add later-expiring batch FIRST, then earlier-expiring batch SECOND to verify true FEFO
    inventoryService.recordStockMovement(
      {
        productId: milk.id,
        movementType: 'inflow',
        quantity: 10,
        unitCostIqd: 1000,
        batchNumber: 'BATCH-LATE',
        expiryDate: '2027-06-01',
      },
      admin
    );
    inventoryService.recordStockMovement(
      {
        productId: milk.id,
        movementType: 'inflow',
        quantity: 10,
        unitCostIqd: 1400,
        batchNumber: 'BATCH-EARLY',
        expiryDate: '2026-12-20',
      },
      admin
    );

    // Weighted avg cost: (10*1000 + 10*1400) / 20 = 1200
    let detail = catalogService.getProductDetail(milk.id);
    assert.equal(detail.currentStockQty, 20);
    assert.equal(detail.weightedAvgCostIqd, 1200);

    // Insert a historical sale item at cost 1200, then update product costPriceIqd to 2500
    ctx.adapter.run(
      `INSERT INTO sales_invoices (invoice_number, invoice_date, created_by, subtotal_iqd, total_iqd)
       VALUES ('INV-HIST-1', '2026-01-01', ?, 1500, 1500);`,
      [admin.id]
    );
    const invRow = ctx.adapter.get<{ id: number }>(
      "SELECT id FROM sales_invoices WHERE invoice_number = 'INV-HIST-1';"
    )!;
    ctx.adapter.run(
      `INSERT INTO sales_items (sales_invoice_id, product_id, quantity, unit_price_iqd, unit_cost_iqd, line_total_iqd)
       VALUES (?, ?, 1, 1500, 1200, 1500);`,
      [invRow.id, milk.id]
    );

    // Change product purchase cost to 2500 -> must NOT mutate historical sales_items.unit_cost_iqd or stock
    catalogService.updateProduct(
      milk.id,
      {
        nameAr: milk.nameAr,
        baseUnitId: pieceUnit.id,
        costPriceIqd: 2500,
        salePriceIqd: 3000,
        trackInventory: true,
        trackExpiry: true,
        minStockQty: 5,
      },
      admin
    );

    const histSaleCost = ctx.adapter.get<{ unit_cost_iqd: number }>(
      'SELECT unit_cost_iqd FROM sales_items WHERE sales_invoice_id = ?;',
      [invRow.id]
    )!;
    assert.equal(histSaleCost.unit_cost_iqd, 1200);

    // FEFO outflow of 13 units: must fully deplete BATCH-EARLY (10) first, then take 3 from BATCH-LATE (leaving 7)
    inventoryService.recordStockMovement(
      {
        productId: milk.id,
        movementType: 'outflow',
        quantity: 13,
        reasonAr: 'صرف للثلاجة الأمامية',
      },
      admin
    );

    detail = catalogService.getProductDetail(milk.id);
    assert.equal(detail.currentStockQty, 7);
    const earlyBatch = detail.batches.find((b) => b.batchNumber === 'BATCH-EARLY')!;
    const lateBatch = detail.batches.find((b) => b.batchNumber === 'BATCH-LATE')!;
    assert.equal(earlyBatch.remainingQty, 0);
    assert.equal(lateBatch.remainingQty, 7);

    // Negative stock prevention by default (trying to deduct 10 when only 7 remain)
    assert.throws(
      () =>
        inventoryService.recordStockMovement(
          {
            productId: milk.id,
            movementType: 'outflow',
            quantity: 10,
          },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'NEGATIVE_STOCK_NOT_ALLOWED'
    );

    // Non-admin trying negative override must be blocked with 403
    assert.throws(
      () =>
        inventoryService.recordStockMovement(
          {
            productId: milk.id,
            movementType: 'outflow',
            quantity: 10,
            allowNegativeOverride: true,
            reasonAr: 'محاولة غير مصرح بها',
          },
          cashierActor
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 403
    );

    // Admin override succeeds, sets stock to -3, and creates audit log
    const overrideMovements = inventoryService.recordStockMovement(
      {
        productId: milk.id,
        movementType: 'outflow',
        quantity: 10,
        allowNegativeOverride: true,
        reasonAr: 'تسوية طارئة قبل إدخال فاتورة الشراء',
      },
      admin
    );
    assert.ok(overrideMovements.some((m) => m.adminOverride === true));
    assert.equal(catalogService.getProductDetail(milk.id).currentStockQty, -3);

    const overrideAudit = ctx.adapter.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM audit_logs WHERE action_code = 'inventory.negative_stock_override';"
    )!;
    assert.ok(overrideAudit.cnt >= 1);
  } finally {
    cleanup();
  }
});

test('Expiry alerts, stock counting reconciliation, and SQLite integrity consistency', () => {
  const { ctx, catalogService, inventoryService, notificationRepo, admin, cleanup } =
    createTestRuntime();
  try {
    const units = catalogService.listUnits();
    const pieceUnit = units.find((u) => u.code === 'piece')!;

    // Compute dynamic dates relative to today for expired & expiring-soon batches
    const now = new Date();
    const pastDate = new Date(now.getTime() - 10 * 86400000).toISOString().slice(0, 10);
    const soonDate = new Date(now.getTime() + 10 * 86400000).toISOString().slice(0, 10);

    const yogurt = catalogService.createProduct(
      {
        nameAr: 'لبن زبادي عائلي',
        baseUnitId: pieceUnit.id,
        costPriceIqd: 1500,
        salePriceIqd: 2000,
        trackInventory: true,
        trackExpiry: true,
        minStockQty: 20,
        maxStockQty: 50,
      },
      admin
    );

    inventoryService.recordStockMovement(
      {
        productId: yogurt.id,
        movementType: 'inflow',
        quantity: 4,
        unitCostIqd: 1500,
        batchNumber: 'YOG-EXPIRED',
        expiryDate: pastDate,
      },
      admin
    );
    inventoryService.recordStockMovement(
      {
        productId: yogurt.id,
        movementType: 'inflow',
        quantity: 6,
        unitCostIqd: 1500,
        batchNumber: 'YOG-SOON',
        expiryDate: soonDate,
      },
      admin
    );

    // Alerts and TopBar notifications must report expired, expiring soon, and low stock
    const alerts = inventoryService.getAlerts();
    assert.equal(alerts.expiredBatches.length, 1);
    assert.equal(alerts.expiringSoonBatches.length, 1);
    assert.equal(alerts.lowStockProducts.length, 1);

    const notifications = notificationRepo.getActiveNotifications();
    assert.ok(notifications.some((n) => n.id === 'expired-batches-alert'));
    assert.ok(notifications.some((n) => n.id === 'expiring-soon-batches-alert'));
    assert.ok(notifications.some((n) => n.id === 'low-stock-alert'));

    // Stock count lifecycle: system qty is 10, physical count is 8 -> variance -2
    const draftCount = inventoryService.createStockCount({ notes: 'جرد فحص' }, admin);
    assert.equal(draftCount.status, 'draft');
    assert.equal(draftCount.items.length, 1);

    const updatedCount = inventoryService.updateStockCountItems(draftCount.id, {
      items: [{ productId: yogurt.id, countedQty: 8, notes: 'عبوتان مفقودتان' }],
    });
    assert.equal(updatedCount.items[0].varianceQty, -2);

    const approvedCount = inventoryService.approveStockCount(draftCount.id, {}, admin);
    assert.equal(approvedCount.status, 'completed');
    assert.equal(catalogService.getProductDetail(yogurt.id).currentStockQty, 8);

    // Every movement must exist and final SQLite integrity check must be clean
    const movements = inventoryService.listMovements({ productId: yogurt.id });
    assert.ok(movements.some((m) => m.movementType === 'count_variance' && m.quantityDelta === -2));

    const integrity = ctx.adapter.checkIntegrity();
    assert.equal(integrity.ok, true);
    assert.equal(integrity.foreignKeysEnabled, true);
    assert.equal(integrity.foreignKeyViolations, 0);
  } finally {
    cleanup();
  }
});
