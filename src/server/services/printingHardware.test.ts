import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  computeEan13CheckDigit,
  computeEan8CheckDigit,
  encodeBarcode,
  formatInternalBarcode,
  isValidCode128B,
  isValidEan13,
  isValidEan8,
} from '../../shared/utils/barcodeEngine';
import {
  buildCashDrawerKickBytes,
  buildEscPosReceiptPayload,
  buildPaperCutBytes,
  getColumnsForThermalWidth,
} from '../../shared/utils/escposBuilder';
import type { SaleInvoiceDetail } from '../../shared/types/sales';
import { initializeDatabase } from '../database/connection';
import { errorMiddleware } from '../middleware/error.middleware';
import { createApiRouter } from '../routes/index';
import { AuthService } from './auth.service';
import { CatalogService } from './catalog.service';
import { InventoryService } from './inventory.service';
import { PrintingService } from './printing.service';
import { SalesService } from './sales.service';
import { StoreService } from './store.service';
import { UserRoleService } from './userRole.service';

function makeSampleLargeInvoice(itemCount: number): SaleInvoiceDetail {
  const items = Array.from({ length: itemCount }, (_, idx) => {
    const qty = (idx % 3) + 1;
    const discountIqd = idx % 4 === 0 ? 250 : 0;
    return {
      id: idx + 1,
      productId: idx + 1,
      productNameAr: `منتج تجريبي رقم ${idx + 1}`,
      productSku: `SKU-${String(idx + 1).padStart(4, '0')}`,
      barcodeSnapshot: `628100000${String(idx + 1).padStart(4, '0')}`,
      unitId: 1,
      unitSymbolAr: 'قطعة',
      conversionFactor: 1,
      quantity: qty,
      baseQuantity: qty,
      returnedBaseQty: 0,
      returnableBaseQty: qty,
      unitPriceIqd: 1500,
      unitCostIqd: 1000,
      totalCostIqd: qty * 1000,
      discountIqd,
      taxIqd: 0,
      lineTotalIqd: qty * 1500 - discountIqd,
      isWeighted: false,
      allowsDecimal: false,
      allocations: [],
    };
  });

  const subtotalIqd = items.reduce((sum, i) => sum + i.quantity * i.unitPriceIqd, 0);
  const lineDiscountTotalIqd = items.reduce((sum, i) => sum + i.discountIqd, 0);
  const totalIqd = subtotalIqd - lineDiscountTotalIqd;
  const totalCostIqd = items.reduce((sum, i) => sum + i.totalCostIqd, 0);

  return {
    id: 900,
    invoiceNumber: 'SAL-2026-000900',
    customerId: null,
    customerNameAr: 'عميل نقدي',
    invoiceDate: '2026-08-10',
    status: 'completed',
    statusLabelAr: 'مكتملة',
    isHeld: false,
    holdLabel: null,
    paymentStatus: 'paid',
    paymentStatusLabelAr: 'مدفوعة بالكامل',
    subtotalIqd,
    lineDiscountTotalIqd,
    discountIqd: 0,
    taxRateBps: 0,
    taxIqd: 0,
    totalIqd,
    paidIqd: totalIqd,
    tenderedIqd: totalIqd + 5000,
    changeIqd: 5000,
    balanceDueIqd: 0,
    totalCostIqd,
    grossProfitIqd: totalIqd - totalCostIqd,
    itemsCount: items.length,
    paymentMethodsSummaryAr: 'نقدي',
    cashierId: 1,
    cashierNameAr: 'أحمد الكاشير',
    notes: null,
    completedAt: '2026-08-10T10:30:00.000Z',
    cancelledAt: null,
    cancellationReasonAr: null,
    createdAt: '2026-08-10T10:30:00.000Z',
    items,
    payments: [
      {
        id: 1,
        paymentMethod: 'cash',
        paymentMethodLabelAr: 'نقدي',
        amountIqd: totalIqd,
        referenceNumber: null,
        status: 'posted',
        notes: null,
        paidAt: '2026-08-10T10:30:00.000Z',
      },
    ],
    returns: [],
    hasReturns: false,
    canReturn: true,
    canCancel: true,
  };
}

test('Pure retail barcode engine validates check digits and encodes EAN-13, EAN-8, and Code 128B', () => {
  assert.equal(computeEan13CheckDigit('628100123456'), '2');
  assert.equal(isValidEan13('6281001234562'), true);
  assert.equal(isValidEan13('6281001234569'), false);

  assert.equal(computeEan8CheckDigit('2000001'), '1');
  assert.equal(isValidEan8('20000011'), true);
  assert.equal(isValidEan8('20000019'), false);

  assert.equal(isValidCode128B('MP200-000042'), true);
  assert.equal(isValidCode128B('عربي'), false);

  const ean13Internal = formatInternalBarcode(42, 'EAN13', '205');
  assert.equal(ean13Internal.length, 13);
  assert.ok(ean13Internal.startsWith('205'));
  assert.equal(isValidEan13(ean13Internal), true);

  const ean8Internal = formatInternalBarcode(42, 'EAN8', '205');
  assert.equal(ean8Internal.length, 8);
  assert.ok(ean8Internal.startsWith('20'));
  assert.equal(isValidEan8(ean8Internal), true);

  const c128Internal = formatInternalBarcode(42, 'CODE128', '205');
  assert.equal(c128Internal, 'MP205-000042');
  assert.equal(isValidCode128B(c128Internal), true);

  const enc13 = encodeBarcode(ean13Internal, 'EAN13');
  assert.equal(enc13.valid, true);
  assert.equal(enc13.totalModules, 95);
  assert.ok(enc13.rects.some((r) => r.isGuard));

  const enc8 = encodeBarcode(ean8Internal, 'EAN8');
  assert.equal(enc8.valid, true);
  assert.equal(enc8.totalModules, 67);

  const enc128 = encodeBarcode(c128Internal, 'CODE128');
  assert.equal(enc128.valid, true);
  assert.ok(enc128.totalModules > 50);

  const invalidEan13 = encodeBarcode('6281001234569', 'EAN13');
  assert.equal(invalidEan13.valid, false);
  assert.ok(invalidEan13.errorAr);
});

test('Pure ESC/POS builder formats 58mm/80mm Arabic receipts, large 30-item invoices, duplicate badge, cut & cash drawer commands', () => {
  assert.equal(getColumnsForThermalWidth('58mm'), 32);
  assert.equal(getColumnsForThermalWidth('80mm'), 48);

  const drawerKick = buildCashDrawerKickBytes(2, 120);
  assert.deepEqual(Array.from(drawerKick.slice(0, 3)), [0x1b, 0x70, 0x00]);

  const drawerKickPin5 = buildCashDrawerKickBytes(5, 100);
  assert.deepEqual(Array.from(drawerKickPin5.slice(0, 3)), [0x1b, 0x70, 0x01]);

  const partialCut = buildPaperCutBytes('partial');
  assert.deepEqual(Array.from(partialCut), [0x1d, 0x56, 66, 0x00]);

  const fullCut = buildPaperCutBytes('full');
  assert.deepEqual(Array.from(fullCut), [0x1d, 0x56, 65, 0x00]);

  const largeInvoice = makeSampleLargeInvoice(30);
  const store = {
    storeName: 'سوبرماركت دجلة',
    address: 'بغداد - الكرادة',
    phone: '07701234567',
    receiptHeader: 'أهلاً بكم',
    receiptFooter: 'شكراً لتسوقكم معنا',
  };
  const printing = {
    paperWidth: '80mm' as const,
    autoCutPaper: true,
    cutMode: 'partial' as const,
    showStoreAddress: true,
    showStorePhone: true,
    showCashier: true,
    showCustomer: true,
    showItemDiscounts: true,
    showTaxBreakdown: true,
    duplicateBadgeTextAr: 'نسخة مكررة — إعادة طباعة',
    cashDrawerPin: 2 as const,
    cashDrawerPulseMs: 100,
  };

  const out80 = buildEscPosReceiptPayload(largeInvoice, store, printing, {
    paperWidth: '80mm',
    isDuplicate: false,
    includeDrawerKick: true,
  });
  assert.equal(out80.columnsPerLine, 48);
  assert.equal(out80.includesCutCommand, true);
  assert.equal(out80.includesDrawerKick, true);
  assert.ok(out80.previewText.includes('منتج تجريبي رقم 30'));
  assert.ok(!out80.previewText.includes('نسخة مكررة'));
  assert.deepEqual(Array.from(out80.bytes.slice(-4)), [0x1d, 0x56, 66, 0x00]);

  const out58 = buildEscPosReceiptPayload(largeInvoice, store, printing, {
    paperWidth: '58mm',
    isDuplicate: true,
    cutMode: 'full',
    includeDrawerKick: false,
  });
  assert.equal(out58.columnsPerLine, 32);
  assert.equal(out58.includesDrawerKick, false);
  assert.ok(out58.previewText.includes('نسخة مكررة — إعادة طباعة'));
  assert.deepEqual(Array.from(out58.bytes.slice(-4)), [0x1d, 0x56, 65, 0x00]);
});

test('Printing settings persist, sync with store settings, and internal barcode generation preserves manufacturer barcodes', () => {
  const ctx = initializeDatabase({ driver: 'preview-memory' });
  try {
    const authService = new AuthService(ctx.adapter);
    const setup = authService.setupInitialAdmin({
      storeName: 'سوبرماركت المنصور',
      fullName: 'مدير المتجر',
      username: 'admin',
      password: 'StrongPassword2026',
      confirmPassword: 'StrongPassword2026',
      phone: '07701234567',
    });

    const printingService = new PrintingService(ctx.adapter);
    const storeService = new StoreService(ctx.adapter);
    const catalogService = new CatalogService(ctx.adapter, ctx.paths);

    const current = printingService.getSettings(setup.user);
    const updated = printingService.updateSettings(
      {
        ...current,
        paperWidth: '58mm',
        marginTopMm: 3,
        marginBottomMm: 5,
        marginLeftMm: 2,
        marginRightMm: 2,
        fontSize: 'small',
        copiesCount: 2,
        autoPrintAfterSale: true,
        autoCutPaper: true,
        cutMode: 'full',
        receiptPrinterName: 'XP-80C Thermal',
        labelPrinterName: 'Xprinter XP-365B',
        labelWidthMm: 40,
        labelHeightMm: 25,
        cashDrawerEnabled: true,
        cashDrawerPin: 5,
        cashDrawerPulseMs: 120,
      },
      setup.user
    );

    assert.equal(updated.paperWidth, '58mm');
    assert.equal(updated.fontSize, 'small');
    assert.equal(updated.autoPrintAfterSale, true);
    assert.equal(updated.cutMode, 'full');
    assert.equal(updated.receiptPrinterName, 'XP-80C Thermal');
    assert.equal(updated.labelWidthMm, 40);
    assert.equal(updated.cashDrawerPin, 5);

    const store = storeService.getSettings();
    assert.equal(store.receiptPaperWidth, '58mm');
    assert.equal(store.receiptAutoPrint, true);

    const pieceUnit = catalogService.listUnits().find((u) => u.code === 'piece')!;
    const product = catalogService.createProduct(
      {
        nameAr: 'زيت زيتون بكر 500 مل',
        baseUnitId: pieceUnit.id,
        costPriceIqd: 4500,
        salePriceIqd: 6000,
        barcodes: [
          {
            barcode: '6281001234561',
            unitId: pieceUnit.id,
            conversionFactor: 1,
            labelAr: 'باركود المصنع الأصلي',
            isPrimary: true,
            isInternal: false,
          },
        ],
      },
      setup.user
    );

    const gen1 = printingService.generateInternalBarcode(
      { format: 'EAN13', prefix: '200', attachToProductId: product.id },
      setup.user
    );
    const gen2 = printingService.generateInternalBarcode(
      { format: 'EAN8', prefix: '200', attachToProductId: product.id },
      setup.user
    );
    const gen3 = printingService.generateInternalBarcode(
      { format: 'CODE128', prefix: '200', attachToProductId: product.id },
      setup.user
    );

    assert.equal(gen1.isUnique, true);
    assert.equal(isValidEan13(gen1.barcode), true);
    assert.equal(gen1.preservedManufacturerBarcodesCount, 1);

    assert.equal(gen2.isUnique, true);
    assert.equal(isValidEan8(gen2.barcode), true);
    assert.equal(gen2.preservedManufacturerBarcodesCount, 1);

    assert.equal(gen3.isUnique, true);
    assert.equal(isValidCode128B(gen3.barcode), true);
    assert.notEqual(gen1.barcode, gen2.barcode);

    // Verify original manufacturer barcode was NEVER overwritten or demoted
    const detail = catalogService.getProductDetail(product.id);
    assert.equal(detail.barcodes.length, 4);
    const manufacturerBarcode = detail.barcodes.find((b) => b.barcode === '6281001234561');
    assert.ok(manufacturerBarcode, 'Original manufacturer barcode must remain intact');
    assert.equal(manufacturerBarcode.isInternal, false);
    assert.equal(manufacturerBarcode.isPrimary, true);

    const internalBarcodes = detail.barcodes.filter((b) => b.isInternal);
    assert.equal(internalBarcodes.length, 3);
    assert.ok(internalBarcodes.every((b) => b.isPrimary === false));

    // Duplicate barcode check detects collision
    const dupCheck = printingService.validateBarcode(gen1.barcode, 'EAN13', undefined, setup.user);
    assert.equal(dupCheck.validFormat, true);
    assert.equal(dupCheck.isUnique, false);
    assert.equal(dupCheck.duplicateProductNameAr, 'زيت زيتون بكر 500 مل');
  } finally {
    ctx.adapter.close();
  }
});

test('Reprinting marks duplicate copy without creating another invoice, printer failure preserves sale & logs error, and RBAC is enforced', async () => {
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

  async function req<T = unknown>(
    path: string,
    opts?: { method?: string; token?: string; body?: unknown }
  ): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = {};
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts?.method ?? 'GET',
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, data: (text ? JSON.parse(text) : {}) as T };
  }

  try {
    const authService = new AuthService(dbContext.adapter);
    const adminSetup = authService.setupInitialAdmin({
      storeName: 'سوبرماركت الفرات',
      fullName: 'المدير العام',
      username: 'admin',
      password: 'StrongPassword2026',
      confirmPassword: 'StrongPassword2026',
      phone: '07701234567',
    });

    const userRoleService = new UserRoleService(dbContext.adapter);
    const roles = userRoleService.listRoles(adminSetup.user);
    const cashierRole = roles.find((r) => r.code === 'cashier')!;
    const viewerRole = roles.find((r) => r.code === 'viewer')!;

    userRoleService.createUser(adminSetup.user, {
      fullName: 'علي الكاشير',
      username: 'cashier1',
      email: null,
      phone: null,
      password: 'CashierPass2026',
      roleId: cashierRole.id,
      isActive: true,
      mustChangePassword: false,
    });
    userRoleService.createUser(adminSetup.user, {
      fullName: 'مشاهد فقط',
      username: 'viewer1',
      email: null,
      phone: null,
      password: 'ViewerPass2026',
      roleId: viewerRole.id,
      isActive: true,
      mustChangePassword: false,
    });

    const cashierLogin = authService.login({ username: 'cashier1', password: 'CashierPass2026' });
    const viewerLogin = authService.login({ username: 'viewer1', password: 'ViewerPass2026' });

    const catalogService = new CatalogService(dbContext.adapter, dbContext.paths);
    const inventoryService = new InventoryService(dbContext.adapter);
    const salesService = new SalesService(dbContext.adapter);

    const pieceUnit = catalogService.listUnits().find((u) => u.code === 'piece')!;
    const prod = catalogService.createProduct(
      {
        nameAr: 'شاي سيلاني فاخر 500 غم',
        baseUnitId: pieceUnit.id,
        costPriceIqd: 3500,
        salePriceIqd: 5000,
        trackInventory: true,
      },
      adminSetup.user
    );
    inventoryService.recordStockMovement(
      {
        productId: prod.id,
        movementType: 'opening',
        quantity: 20,
        unitCostIqd: 3500,
        reasonAr: 'رصيد افتتاحي',
      },
      adminSetup.user
    );

    const { invoice: sale } = salesService.completeSale(
      {
        invoiceDiscountIqd: 0,
        taxRateBps: 0,
        allowNegativeOverride: false,
        items: [
          {
            productId: prod.id,
            unitId: pieceUnit.id,
            quantity: 2,
            unitPriceIqd: 5000,
            discountIqd: 0,
          },
        ],
        payments: [{ paymentMethod: 'cash', amountIqd: 10000 }],
      },
      cashierLogin.user
    );

    const countInvoices = () =>
      dbContext.adapter.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM sales_invoices;')!.cnt;
    assert.equal(countInvoices(), 1);

    // 1. Original print by cashier -> isDuplicate=false, copySequence=1
    const firstPrint = await req<{ id: number; isDuplicate: boolean; copySequence: number }>(
      '/api/printing/jobs',
      {
        method: 'POST',
        token: cashierLogin.token,
        body: {
          jobType: 'receipt',
          referenceType: 'sales_invoice',
          referenceId: sale.id,
          referenceNumber: sale.invoiceNumber,
          paperWidth: '80mm',
          mode: 'browser_preview',
          status: 'completed',
        },
      }
    );
    assert.equal(firstPrint.status, 201);
    assert.equal(firstPrint.data.isDuplicate, false);
    assert.equal(firstPrint.data.copySequence, 1);

    // 2. Reprint of same invoice -> automatically flagged isDuplicate=true, copySequence=2
    const reprint = await req<{ id: number; isDuplicate: boolean; copySequence: number }>(
      '/api/printing/jobs',
      {
        method: 'POST',
        token: cashierLogin.token,
        body: {
          jobType: 'receipt',
          referenceType: 'sales_invoice',
          referenceId: sale.id,
          referenceNumber: sale.invoiceNumber,
          paperWidth: '58mm',
          mode: 'browser_preview',
          status: 'completed',
        },
      }
    );
    assert.equal(reprint.status, 201);
    assert.equal(reprint.data.isDuplicate, true);
    assert.equal(reprint.data.copySequence, 2);

    // Verify ESC/POS route automatically flags duplicate on reprint
    const escposRes = await req<{ isDuplicate: boolean; previewText: string }>(
      '/api/printing/escpos/receipt',
      {
        method: 'POST',
        token: cashierLogin.token,
        body: { invoiceId: sale.id, paperWidth: '58mm' },
      }
    );
    assert.equal(escposRes.status, 200);
    assert.equal(escposRes.data.isDuplicate, true);
    assert.ok(escposRes.data.previewText.includes('نسخة مكررة'));

    // CRITICAL: Reprinting MUST NEVER create another invoice
    assert.equal(countInvoices(), 1);

    // 3. Printer disconnected failure -> logs hardware error, NEVER cancels or deletes the sale
    const failedPrint = await req<{ status: string; errorCode: string }>(
      '/api/printing/jobs',
      {
        method: 'POST',
        token: cashierLogin.token,
        body: {
          jobType: 'receipt',
          referenceType: 'sales_invoice',
          referenceId: sale.id,
          referenceNumber: sale.invoiceNumber,
          printerName: 'XP-80C Thermal',
          paperWidth: '80mm',
          mode: 'electron_escpos',
          status: 'failed',
          errorCode: 'PRINTER_DISCONNECTED',
          errorMessageAr: 'الطابعة الحرارية غير متصلة حالياً — تم حفظ الفاتورة بأمان.',
        },
      }
    );
    assert.equal(failedPrint.status, 201);
    assert.equal(failedPrint.data.status, 'failed');

    // Sale invoice must still be 'completed' and intact
    const reloadedSale = salesService.getInvoiceDetail(sale.id);
    assert.equal(reloadedSale?.status, 'completed');
    assert.equal(reloadedSale?.totalIqd, 10000);
    assert.equal(countInvoices(), 1);

    // Hardware log recorded for admin review
    const logsRes = await req<{ items: Array<{ eventCode: string; relatedInvoiceNumber: string | null }> }>(
      '/api/printing/hardware-logs',
      { token: adminSetup.token }
    );
    assert.equal(logsRes.status, 200);
    assert.ok(
      logsRes.data.items.some(
        (l) => l.eventCode === 'PRINTER_DISCONNECTED' && l.relatedInvoiceNumber === sale.invoiceNumber
      )
    );

    // 4. RBAC Enforcement: viewer cannot update settings or generate internal barcodes
    const viewerUpdateSettings = await req('/api/printing/settings', {
      method: 'PUT',
      token: viewerLogin.token,
      body: { paperWidth: '58mm' },
    });
    assert.equal(viewerUpdateSettings.status, 403);

    const viewerGenBarcode = await req('/api/printing/barcodes/generate', {
      method: 'POST',
      token: viewerLogin.token,
      body: { format: 'EAN13' },
    });
    assert.equal(viewerGenBarcode.status, 403);

    // Cashier can read printing settings
    const cashierReadSettings = await req('/api/printing/settings', {
      token: cashierLogin.token,
    });
    assert.equal(cashierReadSettings.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    dbContext.adapter.close();
  }
});
