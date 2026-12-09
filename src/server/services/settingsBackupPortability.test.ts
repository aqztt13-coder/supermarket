import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  autoMapColumns,
  buildCsvString,
  formatBytesAr,
  generateBackupFilename,
  parseCsvText,
  sanitizeSpreadsheetCell,
} from '../../shared/utils/portabilityUtils';
import type { DataPaths } from '../config/paths';
import { initializeDatabase } from '../database/connection';
import { StoreRepository } from '../repositories/store.repository';
import { AuthService, AuthServiceError } from './auth.service';
import { BackupScheduler, BackupService } from './backup.service';
import { CatalogService } from './catalog.service';
import { CustomerService } from './customer.service';
import { PortabilityService } from './portability.service';
import { StoreService } from './store.service';
import { SupplierService } from './supplier.service';
import { UserRoleService } from './userRole.service';

function makeTempEnv(): {
  rootDir: string;
  paths: DataPaths;
  cleanup: () => void;
} {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-pro-p8-'));
  const paths: DataPaths = {
    dataDir: rootDir,
    databaseFile: path.join(rootDir, 'market_pro.sqlite'),
    backupsDir: path.join(rootDir, 'backups'),
    tempDir: path.join(rootDir, 'temp'),
    mediaProductsDir: path.join(rootDir, 'media', 'products'),
    mediaExpensesDir: path.join(rootDir, 'media', 'expenses'),
    mediaStoreDir: path.join(rootDir, 'media', 'store'),
    windowsProductionTemplate: '%LOCALAPPDATA%/MarketPro/data/',
  };
  fs.mkdirSync(paths.backupsDir, { recursive: true });
  fs.mkdirSync(paths.tempDir, { recursive: true });
  fs.mkdirSync(paths.mediaProductsDir, { recursive: true });
  fs.mkdirSync(paths.mediaExpensesDir, { recursive: true });
  fs.mkdirSync(paths.mediaStoreDir, { recursive: true });

  return {
    rootDir,
    paths,
    cleanup: () => {
      try {
        fs.rmSync(rootDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure
      }
    },
  };
}

// 1x1 valid PNG pixel for logo upload testing
const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('Pure portability utilities parse CSV, sanitize spreadsheet formulas, auto-map Arabic/English headers, and generate timestamped backup names', () => {
  const csv = '\uFEFF"اسم المنتج",السعر,الملاحظة\r\n"حليب, طازج",2000,"=SUM(A1:A2)"\r\nشاي فاخر,4500,"عادي"';
  const parsed = parseCsvText(csv);
  assert.deepEqual(parsed.headers, ['اسم المنتج', 'السعر', 'الملاحظة']);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0][0], 'حليب, طازج');

  assert.equal(sanitizeSpreadsheetCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeSpreadsheetCell('+123'), "'+123");
  assert.equal(sanitizeSpreadsheetCell('-50'), "'-50");
  assert.equal(sanitizeSpreadsheetCell('@hack'), "'@hack");
  assert.equal(sanitizeSpreadsheetCell(1500), '1500');

  const built = buildCsvString(['الاسم', 'صيغة'], [['منتج', '=1+1']]);
  assert.ok(built.startsWith('\uFEFF'));
  assert.ok(built.includes("'=1+1"));

  const mapped = autoMapColumns('products', ['اسم المنتج', 'الباركود', 'سعر الشراء', 'سعر البيع']);
  assert.equal(mapped.nameAr, 'اسم المنتج');
  assert.equal(mapped.barcode, 'الباركود');
  assert.equal(mapped.costPriceIqd, 'سعر الشراء');
  assert.equal(mapped.salePriceIqd, 'سعر البيع');

  const manualName = generateBackupFilename('manual', new Date('2026-05-01T10:20:30Z'));
  assert.equal(manualName, 'market_pro_manual_20260501_102030.sqlite');
  assert.equal(formatBytesAr(2048), '2.0 كيلوبايت');
});

test('Store profile, local logo upload/confinement, system settings, sequences, and product units work with RBAC', () => {
  const env = makeTempEnv();
  const ctx = initializeDatabase({ filePath: env.paths.databaseFile });
  try {
    const authService = new AuthService(ctx.adapter);
    const admin = authService.setupInitialAdmin({
      storeName: 'أسواق الرافدين',
      fullName: 'أحمد المدير',
      username: 'admin',
      password: 'AdminPassword2026',
      confirmPassword: 'AdminPassword2026',
      phone: '07701234567',
    }).user;

    const userRoleService = new UserRoleService(ctx.adapter);
    const roles = userRoleService.listRoles(admin);
    const cashierRole = roles.find((r) => r.code === 'cashier')!;
    userRoleService.createUser(admin, {
      username: 'cashier1',
      fullName: 'كاشير أول',
      password: 'CashierPassword123',
      roleId: cashierRole.id,
      email: null,
      phone: null,
      isActive: true,
      mustChangePassword: false,
    });
    const cashier = authService.login({
      username: 'cashier1',
      password: 'CashierPassword123',
    }).user;

    const storeService = new StoreService(ctx.adapter, env.paths);

    // Defaults: IQD, Asia/Baghdad, 0% tax
    const initial = storeService.getSettings();
    assert.equal(initial.currencyCode, 'IQD');
    assert.equal(initial.timezone, 'Asia/Baghdad');
    assert.equal(initial.defaultTaxRateBps, 0);
    assert.equal(initial.negativeStockPolicy, 'block');
    assert.equal(initial.expiryWarningDays, 30);

    // Update extended profile + system settings
    const updated = storeService.updateSettings(
      {
        storeName: 'سوبرماركت الرافدين الحديث',
        email: 'info@rafidain-market.iq',
        phone: '07701112233',
        city: 'بغداد',
        address: 'الكرادة داخل',
        defaultTaxRateBps: 0,
        lowStockThresholdDefault: 8,
        negativeStockPolicy: 'warn_override',
        expiryWarningDays: 45,
        expiryCriticalDays: 10,
        maxDiscountPercent: 15,
        enabledPaymentMethods: ['cash', 'card'],
        defaultPaymentMethod: 'cash',
        receiptPaperWidth: '58mm',
        receiptAutoPrint: true,
        cashRequireOpenShift: true,
        cashDefaultOpeningFloatIqd: 100000,
        defaultTheme: 'dark',
      },
      admin
    );
    assert.equal(updated.email, 'info@rafidain-market.iq');
    assert.equal(updated.negativeStockPolicy, 'warn_override');
    assert.equal(updated.expiryWarningDays, 45);
    assert.equal(updated.receiptPaperWidth, '58mm');
    assert.equal(updated.defaultTheme, 'dark');
    assert.deepEqual(updated.enabledPaymentMethods, ['cash', 'card']);

    // Logo upload & serve resolution
    const withLogo = storeService.uploadStoreLogo(
      { mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
      admin
    );
    assert.ok(withLogo.logoFilename);
    assert.ok(withLogo.logoUrl?.startsWith('/api/media/store/'));
    const resolvedLogo = storeService.resolveStoreLogo(withLogo.logoFilename!);
    assert.ok(resolvedLogo && fs.existsSync(resolvedLogo.fullPath));
    // Path traversal blocked
    assert.equal(storeService.resolveStoreLogo('../market_pro.sqlite'), null);

    // Sequences update & protection against lowering currentNumber
    const sequences = storeService.listSequences(admin);
    assert.ok(sequences.length >= 5);
    const updatedSeq = storeService.updateSequence(
      'sales_invoice',
      {
        prefix: 'POS',
        currentNumber: 50,
        paddingLength: 6,
        resetPolicy: 'yearly',
      },
      admin
    );
    assert.equal(updatedSeq.nextPreview, 'POS-000051');

    assert.throws(
      () =>
        storeService.updateSequence(
          'sales_invoice',
          {
            prefix: 'POS',
            currentNumber: 10,
            paddingLength: 6,
            resetPolicy: 'yearly',
          },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'SEQUENCE_CANNOT_DECREASE'
    );

    // Units create & update
    const createdUnit = storeService.createUnit(
      { code: 'dozen', nameAr: 'درزن', symbolAr: 'دز', allowsDecimal: false },
      admin
    );
    assert.equal(createdUnit.code, 'dozen');
    const updatedUnit = storeService.updateUnit(
      createdUnit.id,
      { nameAr: 'درزن قياسي', symbolAr: 'دز', allowsDecimal: false, isActive: true },
      admin
    );
    assert.equal(updatedUnit.nameAr, 'درزن قياسي');

    // RBAC: cashier cannot modify settings
    assert.throws(
      () =>
        storeService.updateSettings(
          {
            storeName: 'محاولة غير مصرحة',
            defaultTaxRateBps: 0,
            lowStockThresholdDefault: 5,
          },
          cashier
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 403
    );
  } finally {
    ctx.adapter.close();
    env.cleanup();
  }
});

test('Offline WAL-safe backup, verification, scheduled retention, safe restore with safety snapshot, and corrupt backup rejection', () => {
  const env = makeTempEnv();
  const ctx = initializeDatabase({ filePath: env.paths.databaseFile });
  try {
    const authService = new AuthService(ctx.adapter);
    const admin = authService.setupInitialAdmin({
      storeName: 'متجر السلام الأصلي',
      fullName: 'المدير العام',
      username: 'admin',
      password: 'MasterPassword2026',
      confirmPassword: 'MasterPassword2026',
      phone: '07700001111',
    }).user;

    const catalogService = new CatalogService(ctx.adapter, env.paths);
    const backupService = new BackupService(ctx.adapter, env.paths, ctx.schemaVersion);

    // Seed real data before backup
    const cat = catalogService.createCategory(
      { nameAr: 'المشروبات الساخنة', code: 'HOT', parentId: null, descriptionAr: null, sortOrder: 1 },
      admin
    );
    catalogService.createProduct(
      {
        nameAr: 'شاي محمود 500 غرام',
        categoryId: cat.id,
        baseUnitId: 1,
        costPriceIqd: 4500,
        salePriceIqd: 6000,
        taxRateBps: 0,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: false,
        minStockQty: 5,
        barcodes: [],
        unitConversions: [],
      },
      admin
    );

    // 1. Create consistent WAL-safe manual backup
    const backup1 = backupService.createBackup(
      { triggerType: 'manual', notesAr: 'نسخة قبل التعديلات' },
      admin
    );
    assert.equal(backup1.status, 'verified');
    assert.equal(backup1.fileExists, true);
    assert.ok(backup1.sizeBytes >= 4096);
    assert.equal(backup1.sha256.length, 64);

    // 2. Verify backup integrity & record counts
    const verified = backupService.verifyBackupRecord(backup1.id, admin);
    assert.equal(verified.inspection.valid, true);
    assert.equal(verified.inspection.storeName, 'متجر السلام الأصلي');
    assert.equal(verified.inspection.counts.products, 1);

    // 3. Mutate live DB AFTER backup
    const storeService = new StoreService(ctx.adapter, env.paths);
    storeService.updateSettings(
      {
        storeName: 'متجر معدل لاحقاً',
        defaultTaxRateBps: 0,
        lowStockThresholdDefault: 5,
      },
      admin
    );
    catalogService.createProduct(
      {
        nameAr: 'منتج مؤقت بعد النسخة',
        categoryId: cat.id,
        baseUnitId: 1,
        costPriceIqd: 1000,
        salePriceIqd: 1500,
        taxRateBps: 0,
        isWeighted: false,
        trackInventory: true,
        trackExpiry: false,
        minStockQty: 2,
        barcodes: [],
        unitConversions: [],
      },
      admin
    );
    assert.equal(catalogService.listProducts({ status: 'all' }).length, 2);

    // 4. Reject corrupt/non-SQLite backup BEFORE touching live DB
    const corruptBase64 = Buffer.from('NOT A SQLITE DATABASE CONTENT 1234567890').toString('base64');
    const corruptInspection = backupService.inspectUploadedBackup(
      { filename: 'corrupt.sqlite', dataBase64: corruptBase64 },
      admin
    );
    assert.equal(corruptInspection.valid, false);
    assert.throws(
      () =>
        backupService.restoreBackup(
          {
            uploadedFilename: 'corrupt.sqlite',
            uploadedDataBase64: corruptBase64,
            confirmAdminPassword: 'MasterPassword2026',
          },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'INVALID_BACKUP_FILE'
    );
    // Live DB must be completely untouched after failed restore attempt!
    assert.equal(storeService.getSettings().storeName, 'متجر معدل لاحقاً');
    assert.equal(catalogService.listProducts({ status: 'all' }).length, 2);

    // 5. Reject valid SQLite DB that does NOT belong to MARKET PRO
    const foreignDbPath = path.join(env.rootDir, 'foreign.sqlite');
    const foreignDb = new DatabaseSync(foreignDbPath);
    foreignDb.exec('CREATE TABLE random_notes (id INTEGER PRIMARY KEY, body TEXT);');
    foreignDb.close();
    const foreignBase64 = fs.readFileSync(foreignDbPath).toString('base64');
    assert.throws(
      () =>
        backupService.restoreBackup(
          {
            uploadedFilename: 'foreign.sqlite',
            uploadedDataBase64: foreignBase64,
            confirmAdminPassword: 'MasterPassword2026',
          },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'INVALID_BACKUP_FILE'
    );

    // 6. Reject wrong admin password on restore
    assert.throws(
      () =>
        backupService.restoreBackup(
          {
            backupId: backup1.id,
            confirmAdminPassword: 'WrongPassword123',
          },
          admin
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 401
    );

    // 7. Execute real safe restore from backup1
    const restored = backupService.restoreBackup(
      {
        backupId: backup1.id,
        confirmAdminPassword: 'MasterPassword2026',
      },
      admin
    );
    assert.equal(restored.ok, true);
    assert.equal(restored.postRestoreIntegrityOk, true);
    assert.equal(restored.storeName, 'متجر السلام الأصلي');
    assert.equal(fs.existsSync(restored.safetyBackup.filePath), true);

    // Live repositories immediately see restored state without restarting process!
    assert.equal(storeService.getSettings().storeName, 'متجر السلام الأصلي');
    assert.equal(catalogService.listProducts({ status: 'all' }).length, 1);

    // Safety backup actually preserved the mutated 2-product state!
    const safetyInspection = backupService.inspectBackupFile(restored.safetyBackup.filePath);
    assert.equal(safetyInspection.valid, true);
    assert.equal(safetyInspection.storeName, 'متجر معدل لاحقاً');
    assert.equal(safetyInspection.counts.products, 2);

    // 8. Scheduled backup & retention pruning
    backupService.updateSchedule(
      {
        backupCustomDir: null,
        autoBackupEnabled: true,
        autoBackupIntervalMinutes: 15,
        autoBackupRetentionCount: 2,
      },
      admin
    );
    const scheduler = new BackupScheduler(
      ctx.adapter,
      backupService,
      new StoreRepository(ctx.adapter)
    );
    assert.equal(scheduler.tick(), true);
    // Force 2 more scheduled backups to verify retention keeps only 2 scheduled generations
    backupService.createBackup({ triggerType: 'scheduled' }, null);
    backupService.createBackup({ triggerType: 'scheduled' }, null);
    const overviewAfterPrune = backupService.getOverview(admin);
    const scheduledRemaining = overviewAfterPrune.backups.filter(
      (b) => b.triggerType === 'scheduled'
    );
    assert.equal(scheduledRemaining.length, 2);
  } finally {
    ctx.adapter.close();
    env.cleanup();
  }
});

test('Excel (.xlsx) and CSV import/export with duplicate detection, error reporting, opening inventory, and RBAC cost redaction', async () => {
  const env = makeTempEnv();
  const ctx = initializeDatabase({ filePath: env.paths.databaseFile });
  try {
    const authService = new AuthService(ctx.adapter);
    const admin = authService.setupInitialAdmin({
      storeName: 'ماركت بابل',
      fullName: 'علي المدير',
      username: 'admin',
      password: 'StrongPassword2026',
      confirmPassword: 'StrongPassword2026',
      phone: '07705556677',
    }).user;

    const userRoleService = new UserRoleService(ctx.adapter);
    const roles = userRoleService.listRoles(admin);
    const viewerRole = roles.find((r) => r.code === 'viewer')!;
    userRoleService.createUser(admin, {
      username: 'viewer1',
      fullName: 'مراقب عرض فقط',
      password: 'ViewerPassword123',
      roleId: viewerRole.id,
      email: null,
      phone: null,
      isActive: true,
      mustChangePassword: false,
    });
    const viewer = authService.login({
      username: 'viewer1',
      password: 'ViewerPassword123',
    }).user;

    const portability = new PortabilityService(ctx.adapter);
    const catalog = new CatalogService(ctx.adapter, env.paths);
    const suppliers = new SupplierService(ctx.adapter);
    const customers = new CustomerService(ctx.adapter);

    // 1. Import Categories from CSV (including 1 invalid row)
    const catCsv = buildCsvString(
      ['اسم التصنيف', 'الرمز', 'الوصف'],
      [
        ['الألبان والأجبان', 'DAIRY', 'منتجات الحليب'],
        ['البقوليات', 'GRAINS', 'أرز وعدس وفاصولياء'],
        ['أ', 'BAD', 'اسم قصير جداً يجب رفضه'],
      ]
    );
    const catBase64 = Buffer.from(catCsv, 'utf8').toString('base64');
    const parsedCat = await portability.parseImportFile(
      { entityType: 'categories', filename: 'categories.csv', dataBase64: catBase64 },
      admin
    );
    assert.equal(parsedCat.totalRows, 3);
    assert.equal(parsedCat.suggestedMapping.nameAr, 'اسم التصنيف');

    const catCommit = await portability.commitImport(
      {
        entityType: 'categories',
        filename: 'categories.csv',
        dataBase64: catBase64,
        columnMapping: parsedCat.suggestedMapping,
        duplicateMode: 'skip',
      },
      admin
    );
    assert.equal(catCommit.importedCount, 2);
    assert.equal(catCommit.errorCount, 1);
    assert.equal(catCommit.errorReport.length, 1);

    // 2. Import Products from real Excel (.xlsx) workbook with duplicate skip & update test
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('المنتجات');
    ws.addRow([
      'اسم المنتج',
      'رمز المنتج',
      'الباركود',
      'التصنيف',
      'الوحدة',
      'سعر الشراء',
      'سعر البيع',
      'الرصيد الافتتاحي',
    ]);
    ws.addRow(['رز عنبر 5 كغم', 'PRD-RICE-1', '6281001001001', 'البقوليات', 'قطعة', 11000, 14000, 10]);
    ws.addRow(['جبن كيري 12 قطعة', 'PRD-CHEESE-1', '6281001001002', 'الألبان والأجبان', 'قطعة', 3500, 4500, 0]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const xlsxBase64 = xlsxBuf.toString('base64');

    const parsedProd = await portability.parseImportFile(
      { entityType: 'products', filename: 'products.xlsx', dataBase64: xlsxBase64 },
      admin
    );
    const prodCommit1 = await portability.commitImport(
      {
        entityType: 'products',
        filename: 'products.xlsx',
        dataBase64: xlsxBase64,
        columnMapping: parsedProd.suggestedMapping,
        duplicateMode: 'skip',
      },
      admin
    );
    assert.equal(prodCommit1.importedCount, 2);
    assert.equal(prodCommit1.errorCount, 0);

    // Re-importing same file with duplicateMode='skip' detects 2 duplicates & skips both
    const prodPreviewDup = await portability.previewImport(
      {
        entityType: 'products',
        filename: 'products.xlsx',
        dataBase64: xlsxBase64,
        columnMapping: parsedProd.suggestedMapping,
        duplicateMode: 'skip',
      },
      admin
    );
    assert.equal(prodPreviewDup.duplicateCount, 2);
    assert.equal(prodPreviewDup.validCount, 0);

    // Re-importing with duplicateMode='update' updates both existing products
    const prodCommitUpdate = await portability.commitImport(
      {
        entityType: 'products',
        filename: 'products.xlsx',
        dataBase64: xlsxBase64,
        columnMapping: parsedProd.suggestedMapping,
        duplicateMode: 'update',
      },
      admin
    );
    assert.equal(prodCommitUpdate.updatedCount, 2);
    assert.equal(prodCommitUpdate.importedCount, 0);

    // 3. Import Opening Inventory for PRD-CHEESE-1 (barcode 6281001001002)
    const invCsv = buildCsvString(
      ['الباركود', 'الكمية الافتتاحية', 'تكلفة الوحدة', 'رقم الدفعة', 'تاريخ الانتهاء'],
      [['6281001001002', '25', '3500', 'B-2026-01', '2027-01-15']]
    );
    const invBase64 = Buffer.from(invCsv, 'utf8').toString('base64');
    const parsedInv = await portability.parseImportFile(
      { entityType: 'opening_inventory', filename: 'opening.csv', dataBase64: invBase64 },
      admin
    );
    const invCommit = await portability.commitImport(
      {
        entityType: 'opening_inventory',
        filename: 'opening.csv',
        dataBase64: invBase64,
        columnMapping: parsedInv.suggestedMapping,
        duplicateMode: 'skip',
      },
      admin
    );
    assert.equal(invCommit.importedCount, 1);
    const cheeseProd = catalog.findProductByBarcode('6281001001002');
    assert.equal(cheeseProd?.currentStockQty, 25);

    // 4. Import Suppliers & Customers via CSV
    const supCsv = buildCsvString(
      ['اسم المورد', 'الهاتف', 'الرصيد الافتتاحي'],
      [['مخازن الكرخ الغذائية', '07709998877', '250000']]
    );
    const supBase64 = Buffer.from(supCsv, 'utf8').toString('base64');
    const parsedSup = await portability.parseImportFile(
      { entityType: 'suppliers', filename: 'suppliers.csv', dataBase64: supBase64 },
      admin
    );
    const supCommit = await portability.commitImport(
      {
        entityType: 'suppliers',
        filename: 'suppliers.csv',
        dataBase64: supBase64,
        columnMapping: parsedSup.suggestedMapping,
        duplicateMode: 'skip',
      },
      admin
    );
    assert.equal(supCommit.importedCount, 1);
    assert.equal(suppliers.listSuppliers({ status: 'all' }).length, 1);

    const cusCsv = buildCsvString(
      ['اسم العميل', 'الهاتف', 'الحد الائتماني'],
      [['حسين الجبوري', '07801112233', '300000']]
    );
    const cusBase64 = Buffer.from(cusCsv, 'utf8').toString('base64');
    const parsedCus = await portability.parseImportFile(
      { entityType: 'customers', filename: 'customers.csv', dataBase64: cusBase64 },
      admin
    );
    const cusCommit = await portability.commitImport(
      {
        entityType: 'customers',
        filename: 'customers.csv',
        dataBase64: cusBase64,
        columnMapping: parsedCus.suggestedMapping,
        duplicateMode: 'skip',
      },
      admin
    );
    assert.equal(cusCommit.importedCount, 1);
    assert.equal(customers.listCustomers({ status: 'all' }).length, 1);

    // 5. Export Datasets (Excel & CSV) for ALL 8 supported entities
    const expProductsXlsx = await portability.exportDataset('products', 'xlsx', {}, admin);
    assert.ok(expProductsXlsx.buffer.length > 500);
    const readBackWb = new ExcelJS.Workbook();
    await readBackWb.xlsx.load(expProductsXlsx.buffer as unknown as ArrayBuffer);
    assert.equal(readBackWb.worksheets[0].rowCount, 3); // header + 2 products

    const allExportEntities = [
      'products',
      'inventory',
      'sales',
      'purchases',
      'customers',
      'suppliers',
      'expenses',
      'reports',
    ] as const;
    for (const entity of allExportEntities) {
      const csvRes = await portability.exportDataset(entity, 'csv', {}, admin);
      assert.ok(csvRes.buffer.toString('utf8').startsWith('\uFEFF'), `CSV BOM missing for ${entity}`);
      const xlsxRes = await portability.exportDataset(entity, 'xlsx', {}, admin);
      assert.ok(xlsxRes.buffer.length > 500, `XLSX empty for ${entity}`);
    }

    // 6. RBAC: Viewer cannot import or export
    await assert.rejects(
      () =>
        portability.parseImportFile(
          { entityType: 'products', filename: 'products.xlsx', dataBase64: xlsxBase64 },
          viewer
        ),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 403
    );
    await assert.rejects(
      () => portability.exportDataset('products', 'csv', {}, viewer),
      (err: unknown) => err instanceof AuthServiceError && err.statusCode === 403
    );

    // 7. RBAC Cost Redaction: Custom exporter without products.view_cost cannot see purchase cost columns
    const exportOnlyRole = userRoleService.createRole(admin, {
      nameAr: 'مصدّر تقارير بدون تكلفة',
      descriptionAr: 'يصدر البيانات بدون إظهار أسعار الشراء',
      permissionCodes: ['reports.view', 'reports.export', 'products.view'],
    });
    userRoleService.createUser(admin, {
      username: 'exporter1',
      fullName: 'موظف تصدير',
      password: 'ExportPassword123',
      roleId: exportOnlyRole.id,
      email: null,
      phone: null,
      isActive: true,
      mustChangePassword: false,
    });
    const exporter = authService.login({
      username: 'exporter1',
      password: 'ExportPassword123',
    }).user;

    const redactedProductsCsv = await portability.exportDataset('products', 'csv', {}, exporter);
    const redactedText = redactedProductsCsv.buffer.toString('utf8');
    assert.equal(redactedText.includes('سعر الشراء'), false);
    assert.equal(redactedText.includes('متوسط التكلفة'), false);
    assert.equal(redactedText.includes('سعر البيع المفرد'), true);
  } finally {
    ctx.adapter.close();
    env.cleanup();
  }
});
