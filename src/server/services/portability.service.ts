import ExcelJS from 'exceljs';
import type { UserProfile } from '../../shared/types/domain';
import {
  EXPORT_ENTITY_LABELS_AR,
  IMPORT_ENTITY_LABELS_AR,
  type DataImportLogRecord,
  type ExportEntityType,
  type ImportCommitResponse,
  type ImportDuplicateMode,
  type ImportEntityType,
  type ImportPreviewResponse,
  type ImportRowValidationItem,
  type ParsedImportFileResponse,
  type PortabilityFileFormat,
} from '../../shared/types/settingsBackup';
import {
  autoMapColumns,
  buildCsvString,
  IMPORT_FIELD_SPECS,
  parseCsvText,
  sanitizeSpreadsheetCell,
} from '../../shared/utils/portabilityUtils';
import type {
  CommitImportInput,
  ParseImportFileInput,
  PreviewImportInput,
} from '../../shared/validation/settingsBackup.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { CategoryRepository } from '../repositories/category.repository';
import { CustomerRepository } from '../repositories/customer.repository';
import { InventoryRepository } from '../repositories/inventory.repository';
import { ProductRepository } from '../repositories/product.repository';
import { SupplierRepository } from '../repositories/supplier.repository';
import { UnitRepository } from '../repositories/unit.repository';
import { assertPermission, hasPermission } from '../security/permissions';
import { AuthServiceError } from './auth.service';
import { ReportsService } from './reports.service';

const MAX_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_IMPORT_ROWS = 5000;

interface ParsedSheetData {
  fileFormat: PortabilityFileFormat;
  headers: string[];
  rows: string[][];
}

function detectFormat(filename: string): PortabilityFileFormat {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.xlsx')) {
    return 'xlsx';
  }
  if (lower.endsWith('.csv')) {
    return 'csv';
  }
  throw new AuthServiceError(
    'صيغة الملف غير مدعومة. يرجى استخدام ملف Excel (.xlsx) أو CSV (.csv) فقط.',
    400,
    'UNSUPPORTED_IMPORT_FORMAT'
  );
}

function extractExcelCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('').trim();
    }
    if ('result' in value && value.result !== undefined && value.result !== null) {
      return String(value.result).trim();
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
  }
  return String(value).trim();
}

function parseIntegerIqd(raw: string): number | null {
  const cleaned = raw.replace(/[,\sد.ع]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num);
}

function parseNumberVal(raw: string): number | null {
  const cleaned = raw.replace(/[,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return num;
}

function isValidIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const ts = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(ts);
}

function assertImportPermission(entityType: ImportEntityType, actor: UserProfile): void {
  if (entityType === 'categories') {
    assertPermission(actor, 'categories.manage', 'ليست لديك صلاحية استيراد التصنيفات.');
  } else if (entityType === 'products') {
    assertPermission(actor, 'products.create', 'ليست لديك صلاحية استيراد المنتجات.');
  } else if (entityType === 'suppliers') {
    assertPermission(actor, 'suppliers.manage', 'ليست لديك صلاحية استيراد الموردين.');
  } else if (entityType === 'customers') {
    assertPermission(actor, 'customers.manage', 'ليست لديك صلاحية استيراد العملاء.');
  } else if (entityType === 'opening_inventory') {
    assertPermission(actor, 'inventory.adjust', 'ليست لديك صلاحية استيراد الأرصدة الافتتاحية للمخزون.');
  }
}

async function buildXlsxBuffer(
  sheetTitle: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MARKET PRO';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetTitle.slice(0, 31), {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
  });

  sheet.addRow(headers);
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0B1F3A' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'right' };
  headerRow.height = 26;

  for (const row of rows) {
    const safeRow = row.map((cell) => {
      if (typeof cell === 'number') {
        return Number.isFinite(cell) ? cell : 0;
      }
      return sanitizeSpreadsheetCell(cell);
    });
    const added = sheet.addRow(safeRow);
    added.alignment = { vertical: 'middle', horizontal: 'right' };
  }

  // Auto-size columns reasonably
  headers.forEach((header, idx) => {
    let maxLen = header.length + 4;
    for (let r = 0; r < Math.min(rows.length, 200); r += 1) {
      const val = rows[r]?.[idx];
      const len = val === null || val === undefined ? 0 : String(val).length + 3;
      if (len > maxLen) maxLen = len;
    }
    const col = sheet.getColumn(idx + 1);
    col.width = Math.min(Math.max(maxLen, 14), 42);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export class PortabilityService {
  private readonly categoryRepo: CategoryRepository;
  private readonly productRepo: ProductRepository;
  private readonly unitRepo: UnitRepository;
  private readonly inventoryRepo: InventoryRepository;
  private readonly supplierRepo: SupplierRepository;
  private readonly customerRepo: CustomerRepository;
  private readonly reportsService: ReportsService;
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.categoryRepo = new CategoryRepository(db);
    this.productRepo = new ProductRepository(db);
    this.unitRepo = new UnitRepository(db);
    this.inventoryRepo = new InventoryRepository(db);
    this.supplierRepo = new SupplierRepository(db);
    this.customerRepo = new CustomerRepository(db);
    this.reportsService = new ReportsService(db);
    this.auditRepo = new AuditRepository(db);
  }

  private async decodeSpreadsheet(filename: string, dataBase64: string): Promise<ParsedSheetData> {
    const fileFormat = detectFormat(filename);
    const cleaned = dataBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(cleaned, 'base64');

    if (buffer.length === 0 || buffer.length > MAX_IMPORT_BYTES) {
      throw new AuthServiceError(
        'حجم الملف فارغ أو يتجاوز الحد الأقصى المسموح به (15 ميغابايت).',
        400,
        'IMPORT_FILE_SIZE_INVALID'
      );
    }

    if (fileFormat === 'csv') {
      const parsed = parseCsvText(buffer.toString('utf8'));
      if (parsed.headers.length === 0) {
        throw new AuthServiceError('ملف CSV فارغ ولا يحتوي على أعمدة.', 400, 'IMPORT_FILE_EMPTY');
      }
      if (parsed.rows.length > MAX_IMPORT_ROWS) {
        throw new AuthServiceError(
          `تجاوز الملف الحد الأقصى (${MAX_IMPORT_ROWS} صف في العملية الواحدة).`,
          400,
          'IMPORT_ROW_LIMIT'
        );
      }
      return { fileFormat, headers: parsed.headers, rows: parsed.rows };
    }

    // Verify OpenXML ZIP magic header (PK\x03\x04) before in-memory ExcelJS parsing
    const hasZipSignature =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04;
    if (!hasZipSignature) {
      throw new AuthServiceError(
        'محتوى الملف غير مطابق لصيغة Excel (.xlsx) القياسية.',
        400,
        'INVALID_XLSX_SIGNATURE'
      );
    }

    // Parse Excel (.xlsx) strictly in memory via ExcelJS (never extracts ZIP entries to disk)
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new AuthServiceError(
        'تعذر قراءة ملف Excel. يرجى التأكد من أنه ملف .xlsx صالح وغير تالف.',
        400,
        'INVALID_XLSX_FILE'
      );
    }

    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount === 0) {
      throw new AuthServiceError('ورقة العمل الأولى في ملف Excel فارغة.', 400, 'IMPORT_FILE_EMPTY');
    }

    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    const colCount = Math.max(headerRow.cellCount, sheet.columnCount);
    for (let c = 1; c <= colCount; c += 1) {
      const label = extractExcelCellText(headerRow.getCell(c).value);
      headers.push(label || `عمود_${c}`);
    }

    // Trim trailing empty generated headers if column has no data
    while (headers.length > 0 && headers[headers.length - 1].startsWith('عمود_')) {
      const colIdx = headers.length;
      let hasAnyData = false;
      for (let r = 2; r <= sheet.rowCount; r += 1) {
        if (extractExcelCellText(sheet.getRow(r).getCell(colIdx).value).length > 0) {
          hasAnyData = true;
          break;
        }
      }
      if (!hasAnyData) {
        headers.pop();
      } else {
        break;
      }
    }

    if (headers.length === 0) {
      throw new AuthServiceError('تعذر العثور على صف العناوين في ملف Excel.', 400, 'IMPORT_FILE_EMPTY');
    }

    const rows: string[][] = [];
    for (let r = 2; r <= sheet.rowCount; r += 1) {
      const row = sheet.getRow(r);
      const values: string[] = [];
      let nonEmpty = false;
      for (let c = 1; c <= headers.length; c += 1) {
        const val = extractExcelCellText(row.getCell(c).value);
        if (val.length > 0) nonEmpty = true;
        values.push(val);
      }
      if (nonEmpty) {
        rows.push(values);
      }
    }

    if (rows.length > MAX_IMPORT_ROWS) {
      throw new AuthServiceError(
        `تجاوز الملف الحد الأقصى (${MAX_IMPORT_ROWS} صف في العملية الواحدة).`,
        400,
        'IMPORT_ROW_LIMIT'
      );
    }

    return { fileFormat, headers, rows };
  }

  public async parseImportFile(
    input: ParseImportFileInput,
    actor: UserProfile
  ): Promise<ParsedImportFileResponse> {
    assertImportPermission(input.entityType, actor);
    const parsed = await this.decodeSpreadsheet(input.filename, input.dataBase64);
    const suggestedMapping = autoMapColumns(input.entityType, parsed.headers);

    const sampleRows = parsed.rows.slice(0, 5).map((row) => {
      const obj: Record<string, string> = {};
      parsed.headers.forEach((h, idx) => {
        obj[h] = row[idx] ?? '';
      });
      return obj;
    });

    return {
      entityType: input.entityType,
      filename: input.filename,
      fileFormat: parsed.fileFormat,
      headers: parsed.headers,
      totalRows: parsed.rows.length,
      sampleRows,
      suggestedMapping,
      fields: IMPORT_FIELD_SPECS[input.entityType],
    };
  }

  private mapRowValues(
    headers: string[],
    row: string[],
    columnMapping: Record<string, string>
  ): Record<string, string> {
    const headerIndex = new Map<string, number>();
    headers.forEach((h, idx) => headerIndex.set(h, idx));
    const mapped: Record<string, string> = {};
    for (const [fieldKey, sourceHeader] of Object.entries(columnMapping)) {
      if (!sourceHeader) continue;
      const idx = headerIndex.get(sourceHeader);
      mapped[fieldKey] = idx !== undefined ? (row[idx] ?? '').trim() : '';
    }
    return mapped;
  }

  private evaluateImportRows(
    entityType: ImportEntityType,
    headers: string[],
    rows: string[][],
    columnMapping: Record<string, string>,
    duplicateMode: ImportDuplicateMode
  ): {
    items: ImportRowValidationItem[];
    validCount: number;
    duplicateCount: number;
    errorCount: number;
  } {
    const items: ImportRowValidationItem[] = [];
    let validCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;

    // Preload existing lookup maps for fast & deterministic duplicate detection
    const existingCategories = this.categoryRepo.list({ status: 'all' });
    const existingCatNames = new Set(existingCategories.map((c) => c.nameAr.trim().toLowerCase()));
    const existingCatCodes = new Set(
      existingCategories.map((c) => c.code?.trim().toLowerCase()).filter((v): v is string => Boolean(v))
    );

    const existingProducts = this.productRepo.list({ status: 'all' });
    const existingProdSkus = new Set(existingProducts.map((p) => p.sku.trim().toLowerCase()));
    const existingProdNames = new Set(existingProducts.map((p) => p.nameAr.trim().toLowerCase()));
    const existingBarcodes = new Set(
      this.db
        .all<{ barcode: string }>('SELECT barcode FROM product_barcodes;')
        .map((r) => r.barcode.trim().toLowerCase())
    );

    const existingSuppliers = this.supplierRepo.list({ status: 'all' });
    const existingSupCodes = new Set(existingSuppliers.map((s) => s.code.trim().toLowerCase()));
    const existingSupNames = new Set(existingSuppliers.map((s) => s.nameAr.trim().toLowerCase()));
    const existingSupPhones = new Set(
      existingSuppliers.map((s) => s.phone?.trim()).filter((v): v is string => Boolean(v))
    );

    const existingCustomers = this.customerRepo.listDetailed({ status: 'all' });
    const existingCusCodes = new Set(existingCustomers.map((c) => c.code.trim().toLowerCase()));
    const existingCusNames = new Set(existingCustomers.map((c) => c.nameAr.trim().toLowerCase()));
    const existingCusPhones = new Set(
      existingCustomers.map((c) => c.phone?.trim()).filter((v): v is string => Boolean(v))
    );

    const existingOpeningProductIds = new Set(
      this.db
        .all<{ product_id: number }>(
          "SELECT DISTINCT product_id FROM stock_movements WHERE movement_type = 'opening';"
        )
        .map((r) => Number(r.product_id))
    );

    // Track in-sheet duplicates as well
    const seenSheetKeys = new Set<string>();

    rows.forEach((rawRow, idx) => {
      const rowNumber = idx + 2; // Row 1 is header
      const m = this.mapRowValues(headers, rawRow, columnMapping);
      const errors: string[] = [];
      let duplicateReason: string | null = null;
      let summaryAr = '';

      if (entityType === 'categories') {
        const nameAr = m.nameAr ?? '';
        const code = m.code ?? '';
        summaryAr = nameAr || `صف ${rowNumber}`;

        if (nameAr.length < 2) {
          errors.push('اسم التصنيف مطلوب (حرفان على الأقل).');
        }
        const keyName = `cat:name:${nameAr.toLowerCase()}`;
        const keyCode = code ? `cat:code:${code.toLowerCase()}` : '';

        if (errors.length === 0) {
          if (existingCatNames.has(nameAr.toLowerCase()) || (code && existingCatCodes.has(code.toLowerCase()))) {
            duplicateReason = 'التصنيف موجود مسبقاً في قاعدة البيانات.';
          } else if (seenSheetKeys.has(keyName) || (keyCode && seenSheetKeys.has(keyCode))) {
            duplicateReason = 'تكرار داخل نفس الملف المستورد.';
          } else {
            seenSheetKeys.add(keyName);
            if (keyCode) seenSheetKeys.add(keyCode);
          }
        }
      } else if (entityType === 'products') {
        const nameAr = m.nameAr ?? '';
        const sku = m.sku ?? '';
        const barcode = m.barcode ?? '';
        summaryAr = nameAr || sku || barcode || `صف ${rowNumber}`;

        if (nameAr.length < 2) {
          errors.push('اسم المنتج مطلوب (حرفان على الأقل).');
        }
        const cost = parseIntegerIqd(m.costPriceIqd ?? '');
        const sale = parseIntegerIqd(m.salePriceIqd ?? '');
        if (cost === null || cost < 0) {
          errors.push('سعر الشراء يجب أن يكون رقماً صحيحاً غير سالب.');
        }
        if (sale === null || sale < 0) {
          errors.push('سعر البيع يجب أن يكون رقماً صحيحاً غير سالب.');
        }
        if (m.wholesalePriceIqd) {
          const wh = parseIntegerIqd(m.wholesalePriceIqd);
          if (wh === null || wh < 0) {
            errors.push('سعر الجملة غير صالح.');
          }
        }
        if (m.openingQty) {
          const qty = parseNumberVal(m.openingQty);
          if (qty === null || qty < 0) {
            errors.push('الرصيد الافتتاحي يجب أن يكون رقماً غير سالب.');
          }
        }

        if (errors.length === 0) {
          if (sku && existingProdSkus.has(sku.toLowerCase())) {
            duplicateReason = `رمز المنتج (${sku}) مسجل مسبقاً.`;
          } else if (barcode && existingBarcodes.has(barcode.toLowerCase())) {
            duplicateReason = `الباركود (${barcode}) مسجل مسبقاً لمنتج آخر.`;
          } else if (existingProdNames.has(nameAr.toLowerCase())) {
            duplicateReason = `اسم المنتج "${nameAr}" مسجل مسبقاً.`;
          } else {
            const nameKey = `prod:name:${nameAr.toLowerCase()}`;
            const skuKey = sku ? `prod:sku:${sku.toLowerCase()}` : '';
            const bcKey = barcode ? `prod:bc:${barcode.toLowerCase()}` : '';
            if (
              seenSheetKeys.has(nameKey) ||
              (skuKey && seenSheetKeys.has(skuKey)) ||
              (bcKey && seenSheetKeys.has(bcKey))
            ) {
              duplicateReason = 'منتج مكرر داخل نفس الملف.';
            } else {
              seenSheetKeys.add(nameKey);
              if (skuKey) seenSheetKeys.add(skuKey);
              if (bcKey) seenSheetKeys.add(bcKey);
            }
          }
        }
      } else if (entityType === 'suppliers') {
        const nameAr = m.nameAr ?? '';
        const code = m.code ?? '';
        const phone = m.phone ?? '';
        summaryAr = nameAr || code || `صف ${rowNumber}`;

        if (nameAr.length < 2) {
          errors.push('اسم المورد مطلوب (حرفان على الأقل).');
        }
        if (m.openingBalanceIqd) {
          const bal = parseIntegerIqd(m.openingBalanceIqd);
          if (bal === null) {
            errors.push('الرصيد الافتتاحي للمورد يجب أن يكون رقماً صحيحاً.');
          }
        }

        if (errors.length === 0) {
          if (code && existingSupCodes.has(code.toLowerCase())) {
            duplicateReason = `رمز المورد (${code}) مسجل مسبقاً.`;
          } else if (existingSupNames.has(nameAr.toLowerCase())) {
            duplicateReason = `المورد "${nameAr}" مسجل مسبقاً.`;
          } else if (phone && existingSupPhones.has(phone)) {
            duplicateReason = `رقم هاتف المورد (${phone}) مسجل مسبقاً.`;
          } else {
            const keyName = `sup:name:${nameAr.toLowerCase()}`;
            if (seenSheetKeys.has(keyName)) {
              duplicateReason = 'مورد مكرر داخل نفس الملف.';
            } else {
              seenSheetKeys.add(keyName);
            }
          }
        }
      } else if (entityType === 'customers') {
        const nameAr = m.nameAr ?? '';
        const code = m.code ?? '';
        const phone = m.phone ?? '';
        summaryAr = nameAr || code || `صف ${rowNumber}`;

        if (nameAr.length < 2) {
          errors.push('اسم العميل مطلوب (حرفان على الأقل).');
        }
        if (m.creditLimitIqd) {
          const limit = parseIntegerIqd(m.creditLimitIqd);
          if (limit === null || limit < 0) {
            errors.push('الحد الائتماني يجب أن يكون رقماً غير سالب.');
          }
        }
        if (m.openingBalanceIqd) {
          const bal = parseIntegerIqd(m.openingBalanceIqd);
          if (bal === null) {
            errors.push('الرصيد الافتتاحي للعميل يجب أن يكون رقماً صحيحاً.');
          }
        }

        if (errors.length === 0) {
          if (code && existingCusCodes.has(code.toLowerCase())) {
            duplicateReason = `رمز العميل (${code}) مسجل مسبقاً.`;
          } else if (existingCusNames.has(nameAr.toLowerCase())) {
            duplicateReason = `العميل "${nameAr}" مسجل مسبقاً.`;
          } else if (phone && existingCusPhones.has(phone)) {
            duplicateReason = `رقم هاتف العميل (${phone}) مسجل مسبقاً.`;
          } else {
            const keyName = `cus:name:${nameAr.toLowerCase()}`;
            if (seenSheetKeys.has(keyName)) {
              duplicateReason = 'عميل مكرر داخل نفس الملف.';
            } else {
              seenSheetKeys.add(keyName);
            }
          }
        }
      } else if (entityType === 'opening_inventory') {
        const identifier = m.productIdentifier ?? '';
        const qty = parseNumberVal(m.quantity ?? '');
        summaryAr = identifier ? `${identifier} (الكمية: ${m.quantity || '؟'})` : `صف ${rowNumber}`;

        if (!identifier) {
          errors.push('الباركود أو رمز المنتج (SKU) مطلوب.');
        }
        if (qty === null || qty <= 0) {
          errors.push('الكمية الافتتاحية يجب أن تكون أكبر من صفر.');
        }
        if (m.unitCostIqd) {
          const cost = parseIntegerIqd(m.unitCostIqd);
          if (cost === null || cost < 0) {
            errors.push('تكلفة الوحدة يجب أن تكون رقماً غير سالب.');
          }
        }
        if (m.expiryDate && !isValidIsoDate(m.expiryDate)) {
          errors.push('تاريخ الانتهاء يجب أن يكون بصيغة YYYY-MM-DD.');
        }

        if (errors.length === 0) {
          const matchedProd =
            this.productRepo.findByBarcode(identifier) ||
            existingProducts.find((p) => p.sku.toLowerCase() === identifier.toLowerCase()) ||
            null;
          if (!matchedProd) {
            errors.push(`لم يتم العثور على منتج بالباركود أو الرمز "${identifier}".`);
          } else {
            summaryAr = `${matchedProd.nameAr} (+${qty})`;
            const prodKey = `open:prod:${matchedProd.id}`;
            if (existingOpeningProductIds.has(matchedProd.id)) {
              duplicateReason = 'تم تسجيل رصيد افتتاحي مسبق لهذا المنتج.';
            } else if (seenSheetKeys.has(prodKey)) {
              duplicateReason = 'المنتج مكرر في ملف الأرصدة الافتتاحية.';
            } else {
              seenSheetKeys.add(prodKey);
            }
          }
        }
      }

      if (errors.length > 0) {
        errorCount += 1;
        items.push({
          rowNumber,
          status: 'error',
          actionAr: 'رفض الصف',
          duplicateReasonAr: null,
          errorsAr: errors,
          summaryAr,
          mappedValues: m,
        });
      } else if (duplicateReason) {
        duplicateCount += 1;
        items.push({
          rowNumber,
          status: 'duplicate',
          actionAr: duplicateMode === 'update' ? 'تحديث السجل القائم' : 'تجاهل المكرر',
          duplicateReasonAr: duplicateReason,
          errorsAr: [],
          summaryAr,
          mappedValues: m,
        });
      } else {
        validCount += 1;
        items.push({
          rowNumber,
          status: 'valid',
          actionAr: 'إضافة جديدة',
          duplicateReasonAr: null,
          errorsAr: [],
          summaryAr,
          mappedValues: m,
        });
      }
    });

    return { items, validCount, duplicateCount, errorCount };
  }

  public async previewImport(
    input: PreviewImportInput,
    actor: UserProfile
  ): Promise<ImportPreviewResponse> {
    assertImportPermission(input.entityType, actor);
    const parsed = await this.decodeSpreadsheet(input.filename, input.dataBase64);
    const evaluated = this.evaluateImportRows(
      input.entityType,
      parsed.headers,
      parsed.rows,
      input.columnMapping,
      input.duplicateMode
    );

    return {
      entityType: input.entityType,
      duplicateMode: input.duplicateMode,
      totalRows: parsed.rows.length,
      validCount: evaluated.validCount,
      duplicateCount: evaluated.duplicateCount,
      errorCount: evaluated.errorCount,
      rows: evaluated.items.slice(0, 200),
    };
  }

  public async commitImport(
    input: CommitImportInput,
    actor: UserProfile
  ): Promise<ImportCommitResponse> {
    assertImportPermission(input.entityType, actor);
    const parsed = await this.decodeSpreadsheet(input.filename, input.dataBase64);
    const evaluated = this.evaluateImportRows(
      input.entityType,
      parsed.headers,
      parsed.rows,
      input.columnMapping,
      input.duplicateMode
    );

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errorReport: ImportCommitResponse['errorReport'] = [];

    const defaultUnit =
      this.unitRepo.findByNameOrCode('piece') ?? this.unitRepo.listAll()[0] ?? null;

    this.db.transaction(() => {
      for (const item of evaluated.items) {
        if (item.status === 'error') {
          errorReport.push({
            rowNumber: item.rowNumber,
            summaryAr: item.summaryAr,
            errorsAr: item.errorsAr,
          });
          continue;
        }

        if (item.status === 'duplicate' && input.duplicateMode === 'skip') {
          skippedCount += 1;
          continue;
        }

        const m = item.mappedValues;
        try {
          if (input.entityType === 'categories') {
            let parentId: number | null = null;
            if (m.parentNameAr) {
              const parent = this.categoryRepo
                .list({ status: 'all' })
                .find((c) => c.nameAr.trim().toLowerCase() === m.parentNameAr.toLowerCase());
              if (parent) parentId = parent.id;
            }
            const existing = this.categoryRepo
              .list({ status: 'all' })
              .find(
                (c) =>
                  c.nameAr.trim().toLowerCase() === (m.nameAr ?? '').toLowerCase() ||
                  (m.code && c.code?.toLowerCase() === m.code.toLowerCase())
              );

            if (existing) {
              this.categoryRepo.update(
                existing.id,
                {
                  nameAr: m.nameAr,
                  code: m.code || existing.code,
                  parentId: parentId ?? existing.parentId,
                  descriptionAr: m.descriptionAr || existing.descriptionAr,
                  sortOrder: existing.sortOrder,
                },
                actor.id
              );
              updatedCount += 1;
            } else {
              this.categoryRepo.create(
                {
                  nameAr: m.nameAr,
                  code: m.code || null,
                  parentId,
                  descriptionAr: m.descriptionAr || null,
                  sortOrder: 0,
                },
                actor.id
              );
              importedCount += 1;
            }
          } else if (input.entityType === 'products') {
            // Resolve or auto-create category if provided
            let categoryId: number | null = null;
            if (m.categoryName) {
              const foundCat = this.categoryRepo
                .list({ status: 'all' })
                .find((c) => c.nameAr.trim().toLowerCase() === m.categoryName.toLowerCase());
              if (foundCat) {
                categoryId = foundCat.id;
              } else {
                const createdCat = this.categoryRepo.create(
                  {
                    nameAr: m.categoryName,
                    code: null,
                    parentId: null,
                    descriptionAr: null,
                    sortOrder: 0,
                  },
                  actor.id
                );
                categoryId = createdCat.id;
              }
            }

            const matchedUnit = m.unitName ? this.unitRepo.findByNameOrCode(m.unitName) : null;
            const unitId = matchedUnit?.id ?? defaultUnit?.id ?? 1;
            const costPriceIqd = parseIntegerIqd(m.costPriceIqd ?? '0') ?? 0;
            const salePriceIqd = parseIntegerIqd(m.salePriceIqd ?? '0') ?? 0;
            const wholesalePriceIqd = m.wholesalePriceIqd
              ? parseIntegerIqd(m.wholesalePriceIqd)
              : null;
            const minStockQty = m.minStockQty ? Math.max(0, parseNumberVal(m.minStockQty) ?? 0) : 5;
            const openingQty = m.openingQty ? Math.max(0, parseNumberVal(m.openingQty) ?? 0) : 0;

            const existing =
              (m.barcode ? this.productRepo.findByBarcode(m.barcode) : null) ||
              this.productRepo
                .list({ status: 'all' })
                .find(
                  (p) =>
                    (m.sku && p.sku.toLowerCase() === m.sku.toLowerCase()) ||
                    p.nameAr.trim().toLowerCase() === (m.nameAr ?? '').toLowerCase()
                ) ||
              null;

            if (existing) {
              this.productRepo.update(
                existing.id,
                {
                  nameAr: m.nameAr,
                  sku: m.sku || existing.sku,
                  categoryId: categoryId ?? existing.categoryId,
                  brand: m.brand || existing.brand,
                  manufacturer: existing.manufacturer,
                  descriptionAr: existing.descriptionAr,
                  baseUnitId: unitId,
                  costPriceIqd,
                  salePriceIqd,
                  wholesalePriceIqd,
                  taxRateBps: existing.taxRateBps,
                  isWeighted: existing.isWeighted,
                  trackInventory: existing.trackInventory,
                  trackExpiry: existing.trackExpiry,
                  minStockQty,
                  maxStockQty: existing.maxStockQty,
                  reorderQty: existing.reorderQty,
                },
                actor.id
              );
              updatedCount += 1;
            } else {
              const created = this.productRepo.create(
                {
                  sku: m.sku || undefined,
                  nameAr: m.nameAr,
                  descriptionAr: null,
                  categoryId,
                  brand: m.brand || null,
                  manufacturer: null,
                  baseUnitId: unitId,
                  costPriceIqd,
                  salePriceIqd,
                  wholesalePriceIqd,
                  taxRateBps: 0,
                  isWeighted: matchedUnit?.allowsDecimal ?? false,
                  trackInventory: true,
                  trackExpiry: false,
                  minStockQty,
                  maxStockQty: null,
                  reorderQty: null,
                  barcodes: m.barcode
                    ? [
                        {
                          barcode: m.barcode,
                          unitId,
                          conversionFactor: 1,
                          isPrimary: true,
                          isInternal: false,
                          labelAr: null,
                        },
                      ]
                    : [],
                  unitConversions: [],
                },
                actor.id
              );

              if (openingQty > 0) {
                this.inventoryRepo.applyStockMutation(
                  {
                    productId: created.id,
                    movementType: 'opening',
                    quantity: openingQty,
                    unitCostIqd: costPriceIqd,
                    batchNumber: null,
                    expiryDate: null,
                    reasonAr: 'رصيد افتتاحي من الاستيراد الجماعي',
                    notes: `المصدر: ${input.filename}`,
                  },
                  actor,
                  { referenceType: 'import_opening', referenceId: created.id }
                );
              }
              importedCount += 1;
            }
          } else if (input.entityType === 'suppliers') {
            const openingBalanceIqd = parseIntegerIqd(m.openingBalanceIqd ?? '0') ?? 0;
            const existing = this.supplierRepo
              .list({ status: 'all' })
              .find(
                (s) =>
                  (m.code && s.code.toLowerCase() === m.code.toLowerCase()) ||
                  s.nameAr.trim().toLowerCase() === (m.nameAr ?? '').toLowerCase() ||
                  (m.phone && s.phone === m.phone)
              );

            if (existing) {
              this.supplierRepo.update(
                existing.id,
                {
                  nameAr: m.nameAr,
                  companyName: m.companyName || existing.companyName,
                  contactPerson: m.contactPerson || existing.contactPerson,
                  phone: m.phone || existing.phone,
                  secondaryPhone: existing.secondaryPhone,
                  address: m.address || existing.address,
                  notes: m.notes || existing.notes,
                },
                actor
              );
              updatedCount += 1;
            } else {
              this.supplierRepo.create(
                {
                  code: m.code || undefined,
                  nameAr: m.nameAr,
                  companyName: m.companyName || null,
                  contactPerson: m.contactPerson || null,
                  phone: m.phone || null,
                  secondaryPhone: null,
                  address: m.address || null,
                  notes: m.notes || null,
                  openingBalanceIqd,
                },
                actor
              );
              importedCount += 1;
            }
          } else if (input.entityType === 'customers') {
            const creditLimitIqd = Math.max(0, parseIntegerIqd(m.creditLimitIqd ?? '0') ?? 0);
            const openingBalanceIqd = parseIntegerIqd(m.openingBalanceIqd ?? '0') ?? 0;
            const existing = this.customerRepo
              .listDetailed({ status: 'all' })
              .find(
                (c) =>
                  (m.code && c.code.toLowerCase() === m.code.toLowerCase()) ||
                  c.nameAr.trim().toLowerCase() === (m.nameAr ?? '').toLowerCase() ||
                  (m.phone && c.phone === m.phone)
              );

            if (existing) {
              this.customerRepo.update(
                existing.id,
                {
                  nameAr: m.nameAr,
                  phone: m.phone || existing.phone,
                  address: m.address || existing.address,
                  creditLimitIqd: m.creditLimitIqd ? creditLimitIqd : existing.creditLimitIqd,
                  notes: m.notes || existing.notes,
                },
                actor
              );
              updatedCount += 1;
            } else {
              this.customerRepo.createFull(
                {
                  nameAr: m.nameAr,
                  phone: m.phone || null,
                  address: m.address || null,
                  creditLimitIqd,
                  openingBalanceIqd,
                  notes: m.notes || null,
                },
                actor
              );
              importedCount += 1;
            }
          } else if (input.entityType === 'opening_inventory') {
            const identifier = m.productIdentifier ?? '';
            const prod =
              this.productRepo.findByBarcode(identifier) ||
              this.productRepo
                .list({ status: 'all' })
                .find((p) => p.sku.toLowerCase() === identifier.toLowerCase()) ||
              null;
            if (!prod) {
              throw new Error(`المنتج غير موجود: ${identifier}`);
            }
            const qty = parseNumberVal(m.quantity ?? '0') ?? 0;
            const unitCostIqd = m.unitCostIqd
              ? parseIntegerIqd(m.unitCostIqd) ?? prod.costPriceIqd
              : prod.costPriceIqd;

            this.inventoryRepo.applyStockMutation(
              {
                productId: prod.id,
                movementType: item.status === 'duplicate' ? 'adjustment_in' : 'opening',
                quantity: qty,
                unitCostIqd,
                batchNumber: m.batchNumber || null,
                expiryDate: m.expiryDate || null,
                reasonAr:
                  item.status === 'duplicate'
                    ? 'تعديل رصيد افتتاحي عبر الاستيراد'
                    : 'استيراد رصيد افتتاحي للمخزون',
                notes: m.notes || `المصدر: ${input.filename}`,
              },
              actor,
              { referenceType: 'import_opening', referenceId: prod.id }
            );
            if (item.status === 'duplicate') {
              updatedCount += 1;
            } else {
              importedCount += 1;
            }
          }
        } catch (err) {
          errorReport.push({
            rowNumber: item.rowNumber,
            summaryAr: item.summaryAr,
            errorsAr: [err instanceof Error ? err.message : 'خطأ غير متوقع أثناء حفظ الصف.'],
          });
        }
      }

      const now = new Date().toISOString();
      this.db.run(
        `INSERT INTO data_import_logs (
           entity_type, source_filename, file_format, duplicate_mode,
           total_rows, imported_count, updated_count, skipped_count, error_count,
           created_by, created_by_name, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          input.entityType,
          input.filename,
          parsed.fileFormat,
          input.duplicateMode,
          parsed.rows.length,
          importedCount,
          updatedCount,
          skippedCount,
          errorReport.length,
          actor.id,
          actor.fullName,
          now,
        ]
      );

      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'portability.import',
        actionLabelAr: 'استيراد بيانات',
        moduleCode: 'backup',
        entityType: input.entityType,
        entityId: input.filename,
        summaryAr: `تم استيراد ${IMPORT_ENTITY_LABELS_AR[input.entityType]} من "${input.filename}" (جديد: ${importedCount}، محدّث: ${updatedCount}، متجاهل: ${skippedCount}، أخطاء: ${errorReport.length})`,
        after: {
          entityType: input.entityType,
          importedCount,
          updatedCount,
          skippedCount,
          errorCount: errorReport.length,
        },
      });
    });

    return {
      entityType: input.entityType,
      sourceFilename: input.filename,
      fileFormat: parsed.fileFormat,
      duplicateMode: input.duplicateMode,
      totalRows: parsed.rows.length,
      importedCount,
      updatedCount,
      skippedCount,
      errorCount: errorReport.length,
      errorReport,
    };
  }

  public listImportHistory(actor: UserProfile): DataImportLogRecord[] {
    assertPermission(actor, 'backup.manage', 'ليست لديك صلاحية عرض سجل عمليات الاستيراد.');
    const rows = this.db.all<{
      id: number;
      entity_type: string;
      source_filename: string;
      file_format: string;
      duplicate_mode: string;
      total_rows: number;
      imported_count: number;
      updated_count: number;
      skipped_count: number;
      error_count: number;
      created_by_name: string;
      created_at: string;
    }>(
      `SELECT id, entity_type, source_filename, file_format, duplicate_mode,
              total_rows, imported_count, updated_count, skipped_count, error_count,
              created_by_name, created_at
       FROM data_import_logs
       ORDER BY created_at DESC, id DESC
       LIMIT 30;`
    );

    return rows.map((r) => ({
      id: Number(r.id),
      entityType: r.entity_type as ImportEntityType,
      sourceFilename: r.source_filename,
      fileFormat: r.file_format as PortabilityFileFormat,
      duplicateMode: r.duplicate_mode as ImportDuplicateMode,
      totalRows: Number(r.total_rows),
      importedCount: Number(r.imported_count),
      updatedCount: Number(r.updated_count),
      skippedCount: Number(r.skipped_count),
      errorCount: Number(r.error_count),
      createdByName: r.created_by_name,
      createdAt: r.created_at,
    }));
  }

  public async generateImportTemplate(
    entityType: ImportEntityType,
    format: PortabilityFileFormat,
    actor: UserProfile
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    assertImportPermission(entityType, actor);
    const specs = IMPORT_FIELD_SPECS[entityType];
    const headers = specs.map((f) => f.labelAr);
    const exampleRow = specs.map((f) => f.exampleAr);
    const filename = `market_pro_template_${entityType}.${format}`;

    if (format === 'csv') {
      return {
        buffer: Buffer.from(buildCsvString(headers, [exampleRow]), 'utf8'),
        filename,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    const buffer = await buildXlsxBuffer(
      IMPORT_ENTITY_LABELS_AR[entityType],
      headers,
      [exampleRow]
    );
    return {
      buffer,
      filename,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  public async exportDataset(
    entity: ExportEntityType,
    format: PortabilityFileFormat,
    options: { fromDate?: string; toDate?: string },
    actor: UserProfile
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    assertPermission(actor, 'reports.export', 'ليست لديك صلاحية تصدير البيانات والتقارير.');

    const canViewCost = hasPermission(actor, 'products.view_cost');
    const canViewProfits = hasPermission(actor, 'profits.view');
    const fromDate = options.fromDate?.trim() || undefined;
    const toDate = options.toDate?.trim() || undefined;

    let headers: string[] = [];
    let rows: Array<Array<string | number | boolean | null | undefined>> = [];

    if (entity === 'products') {
      const products = this.productRepo.list({ status: 'all' });
      headers = [
        'الرمز (SKU)',
        'الاسم',
        'الباركود الرئيسي',
        'التصنيف',
        'العلامة التجارية',
        'الوحدة',
        ...(canViewCost ? ['سعر الشراء (د.ع)', 'متوسط التكلفة (د.ع)'] : []),
        'سعر البيع المفرد (د.ع)',
        'سعر الجملة (د.ع)',
        'الرصيد الحالي',
        'الحد الأدنى',
        'الحالة',
      ];
      rows = products.map((p) => [
        p.sku,
        p.nameAr,
        p.primaryBarcode ?? '',
        p.categoryNameAr ?? 'بدون تصنيف',
        p.brand ?? '',
        p.baseUnitNameAr,
        ...(canViewCost ? [p.costPriceIqd, p.weightedAvgCostIqd] : []),
        p.salePriceIqd,
        p.wholesalePriceIqd ?? '',
        p.currentStockQty,
        p.minStockQty,
        p.isActive ? 'نشط' : 'مؤرشف',
      ]);
    } else if (entity === 'inventory') {
      const products = this.productRepo.list({ status: 'active' });
      headers = [
        'الرمز (SKU)',
        'اسم المنتج',
        'التصنيف',
        'الوحدة',
        'الكمية الحالية',
        'الحد الأدنى',
        'الحد الأقصى',
        ...(canViewCost ? ['متوسط التكلفة (د.ع)', 'قيمة المخزون (د.ع)'] : []),
        'حالة المخزون',
      ];
      const statusLabel: Record<string, string> = {
        ok: 'متوفر',
        low: 'منخفض',
        out: 'نافد',
        overstock: 'فائض',
        untracked: 'غير متتبع',
      };
      rows = products.map((p) => [
        p.sku,
        p.nameAr,
        p.categoryNameAr ?? '',
        p.baseUnitNameAr,
        p.currentStockQty,
        p.minStockQty,
        p.maxStockQty ?? '',
        ...(canViewCost ? [p.weightedAvgCostIqd, p.stockValueIqd] : []),
        statusLabel[p.stockStatus] ?? p.stockStatus,
      ]);
    } else if (entity === 'sales') {
      const conditions: string[] = ['si.is_held = 0'];
      const params: (string | number)[] = [];
      if (fromDate) {
        conditions.push("substr(si.invoice_date, 1, 10) >= ?");
        params.push(fromDate);
      }
      if (toDate) {
        conditions.push("substr(si.invoice_date, 1, 10) <= ?");
        params.push(toDate);
      }
      const where = `WHERE ${conditions.join(' AND ')}`;
      const salesRows = this.db.all<{
        invoice_number: string;
        invoice_date: string;
        customer_name: string | null;
        cashier_name: string | null;
        status: string;
        subtotal_iqd: number;
        discount_iqd: number;
        tax_iqd: number;
        total_iqd: number;
        paid_iqd: number;
        balance_due_iqd: number;
        payment_status: string;
      }>(
        `SELECT si.invoice_number, si.invoice_date,
                COALESCE(c.name_ar, si.customer_name_snapshot) AS customer_name,
                COALESCE(u.full_name, si.cashier_name_snapshot) AS cashier_name,
                si.status, si.subtotal_iqd, si.discount_iqd, si.tax_iqd, si.total_iqd,
                si.paid_iqd, si.balance_due_iqd, si.payment_status
         FROM sales_invoices si
         LEFT JOIN customers c ON c.id = si.customer_id
         LEFT JOIN users u ON u.id = si.created_by
         ${where}
         ORDER BY si.invoice_date DESC, si.id DESC;`,
        params
      );
      const saleStatusAr: Record<string, string> = {
        draft: 'مسودة',
        completed: 'مكتملة',
        void: 'ملغاة',
        returned: 'مرتجعة',
      };
      const payStatusAr: Record<string, string> = {
        paid: 'مدفوعة بالكامل',
        partially_paid: 'مدفوعة جزئياً',
        unpaid: 'آجلة / غير مدفوعة',
      };
      headers = [
        'رقم الفاتورة',
        'التاريخ',
        'العميل',
        'الكاشير',
        'الحالة',
        'المجموع الفرعي (د.ع)',
        'الخصم (د.ع)',
        'الضريبة (د.ع)',
        'الإجمالي النهائي (د.ع)',
        'المدفوع (د.ع)',
        'المتبقي (د.ع)',
        'حالة الدفع',
      ];
      rows = salesRows.map((r) => [
        r.invoice_number,
        r.invoice_date,
        r.customer_name ?? 'عميل نقدي',
        r.cashier_name ?? '',
        saleStatusAr[r.status] ?? r.status,
        Number(r.subtotal_iqd),
        Number(r.discount_iqd),
        Number(r.tax_iqd),
        Number(r.total_iqd),
        Number(r.paid_iqd),
        Number(r.balance_due_iqd),
        payStatusAr[r.payment_status] ?? r.payment_status,
      ]);
    } else if (entity === 'purchases') {
      const conditions: string[] = [];
      const params: (string | number)[] = [];
      if (fromDate) {
        conditions.push("substr(pi.invoice_date, 1, 10) >= ?");
        params.push(fromDate);
      }
      if (toDate) {
        conditions.push("substr(pi.invoice_date, 1, 10) <= ?");
        params.push(toDate);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const purchRows = this.db.all<{
        invoice_number: string;
        invoice_date: string;
        supplier_name: string | null;
        supplier_invoice_number: string | null;
        status: string;
        subtotal_iqd: number;
        discount_iqd: number;
        tax_iqd: number;
        additional_costs_iqd: number;
        total_iqd: number;
        paid_iqd: number;
        balance_due_iqd: number;
      }>(
        `SELECT pi.invoice_number, pi.invoice_date, s.name_ar AS supplier_name,
                pi.supplier_invoice_number, pi.status, pi.subtotal_iqd, pi.discount_iqd,
                pi.tax_iqd, COALESCE(pi.additional_costs_iqd, 0) AS additional_costs_iqd,
                pi.total_iqd, pi.paid_iqd, pi.balance_due_iqd
         FROM purchase_invoices pi
         LEFT JOIN suppliers s ON s.id = pi.supplier_id
         ${where}
         ORDER BY pi.invoice_date DESC, pi.id DESC;`,
        params
      );
      const purchaseStatusAr: Record<string, string> = {
        draft: 'مسودة',
        posted: 'مؤكدة',
        void: 'ملغاة',
      };
      headers = [
        'رقم فاتورة الشراء',
        'التاريخ',
        'المورد',
        'رقم فاتورة المورد',
        'الحالة',
        'المجموع الفرعي (د.ع)',
        'الخصم (د.ع)',
        'الضريبة (د.ع)',
        'تكاليف إضافية (د.ع)',
        'الإجمالي (د.ع)',
        'المدفوع (د.ع)',
        'المتبقي (د.ع)',
      ];
      rows = purchRows.map((r) => [
        r.invoice_number,
        r.invoice_date,
        r.supplier_name ?? '',
        r.supplier_invoice_number ?? '',
        purchaseStatusAr[r.status] ?? r.status,
        Number(r.subtotal_iqd),
        Number(r.discount_iqd),
        Number(r.tax_iqd),
        Number(r.additional_costs_iqd),
        Number(r.total_iqd),
        Number(r.paid_iqd),
        Number(r.balance_due_iqd),
      ]);
    } else if (entity === 'customers') {
      const customers = this.customerRepo.listDetailed({ status: 'all' });
      headers = [
        'الرمز',
        'اسم العميل',
        'الهاتف',
        'العنوان',
        'الحد الائتماني (د.ع)',
        'الرصيد الافتتاحي (د.ع)',
        'الرصيد الحالي المستحق (د.ع)',
        'إجمالي المبيعات (د.ع)',
        'إجمالي المقبوضات (د.ع)',
        'الحالة',
      ];
      rows = customers.map((c) => [
        c.code,
        c.nameAr,
        c.phone ?? '',
        c.address ?? '',
        c.creditLimitIqd,
        c.openingBalanceIqd,
        c.currentBalanceIqd,
        c.totalSalesIqd,
        c.totalPaymentsIqd,
        c.isActive ? 'نشط' : 'مؤرشف',
      ]);
    } else if (entity === 'suppliers') {
      const suppliers = this.supplierRepo.list({ status: 'all' });
      headers = [
        'الرمز',
        'اسم المورد',
        'الشركة',
        'الشخص المسؤول',
        'الهاتف',
        'العنوان',
        'الرصيد الافتتاحي (د.ع)',
        'الرصيد الحالي المستحق (د.ع)',
        'إجمالي المشتريات (د.ع)',
        'إجمالي الدفعات (د.ع)',
        'الحالة',
      ];
      rows = suppliers.map((s) => [
        s.code,
        s.nameAr,
        s.companyName ?? '',
        s.contactPerson ?? '',
        s.phone ?? '',
        s.address ?? '',
        s.openingBalanceIqd,
        s.currentBalanceIqd,
        s.totalPurchasesIqd,
        s.totalPaymentsIqd,
        s.isActive ? 'نشط' : 'مؤرشف',
      ]);
    } else if (entity === 'expenses') {
      const conditions: string[] = [];
      const params: (string | number)[] = [];
      if (fromDate) {
        conditions.push("substr(e.expense_date, 1, 10) >= ?");
        params.push(fromDate);
      }
      if (toDate) {
        conditions.push("substr(e.expense_date, 1, 10) <= ?");
        params.push(toDate);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const expRows = this.db.all<{
        expense_number: string;
        expense_date: string;
        category_name_ar: string;
        description_ar: string | null;
        amount_iqd: number;
        payment_method: string;
        reference_number: string | null;
        status: string;
        notes: string | null;
      }>(
        `SELECT e.expense_number, e.expense_date,
                COALESCE(ec.name_ar, e.category_name_ar) AS category_name_ar,
                e.description_ar, e.amount_iqd, e.payment_method, e.reference_number,
                e.status, e.notes
         FROM expenses e
         LEFT JOIN expense_categories ec ON ec.id = e.category_id
         ${where}
         ORDER BY e.expense_date DESC, e.id DESC;`,
        params
      );
      const expMethodAr: Record<string, string> = {
        cash: 'نقدي',
        transfer: 'تحويل مصرفي',
        card: 'بطاقة',
      };
      headers = [
        'رقم السند',
        'التاريخ',
        'تصنيف المصروف',
        'البيان',
        'المبلغ (د.ع)',
        'طريقة الدفع',
        'الرقم المرجعي',
        'الحالة',
        'ملاحظات',
      ];
      rows = expRows.map((r) => [
        r.expense_number,
        r.expense_date,
        r.category_name_ar,
        r.description_ar ?? '',
        Number(r.amount_iqd),
        expMethodAr[r.payment_method] ?? r.payment_method,
        r.reference_number ?? '',
        r.status === 'void' ? 'ملغى' : 'معتمد',
        r.notes ?? '',
      ]);
    } else {
      // Summary executive report
      const report = this.reportsService.getSalesAnalytics({
        fromDate,
        toDate,
        granularity: 'daily',
      });
      const profit = this.reportsService.getProfitReport({ fromDate, toDate });
      headers = ['المؤشر المالي والتشغيلي', 'القيمة', 'الوحدة / الملاحظة'];
      rows = [
        ['إجمالي المبيعات', report.summary.grossSalesAfterDiscountsIqd, 'د.ع'],
        ['مرتجعات المبيعات', report.summary.salesReturnsIqd, 'د.ع'],
        ['صافي المبيعات', report.summary.netSalesIqd, 'د.ع'],
        ['عدد الفواتير المكتملة', report.summary.completedInvoicesCount, 'فاتورة'],
        ['متوسط قيمة الفاتورة', report.summary.averageInvoiceValueIqd, 'د.ع'],
        ['إجمالي الخصومات', report.summary.totalDiscountsIqd, 'د.ع'],
        ...(canViewProfits
          ? [
              ['تكلفة البضاعة المباعة (COGS)', profit.summary.netCostOfGoodsSoldIqd, 'د.ع'],
              ['مجمل الربح', profit.summary.grossProfitIqd, 'د.ع'],
              ['إجمالي المصروفات التشغيلية', profit.summary.operatingExpensesIqd, 'د.ع'],
              ['صافي الربح التشغيلي', profit.summary.operatingProfitIqd, 'د.ع'],
              ['هامش الربح الإجمالي (%)', profit.summary.grossMarginPercent, '%'],
            ]
          : []),
      ];
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `market_pro_${entity}_${stamp}.${format}`;

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'portability.export',
      actionLabelAr: 'تصدير بيانات',
      moduleCode: 'backup',
      entityType: entity,
      entityId: filename,
      summaryAr: `تم تصدير "${EXPORT_ENTITY_LABELS_AR[entity]}" بصيغة ${format.toUpperCase()} (${rows.length} صف)`,
      after: { entity, format, rowsCount: rows.length },
    });

    if (format === 'csv') {
      return {
        buffer: Buffer.from(buildCsvString(headers, rows), 'utf8'),
        filename,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    const buffer = await buildXlsxBuffer(EXPORT_ENTITY_LABELS_AR[entity], headers, rows);
    return {
      buffer,
      filename,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
}
