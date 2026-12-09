import type {
  BackupTriggerType,
  ImportEntityType,
  ImportFieldSpec,
} from '../types/settingsBackup';

export const IMPORT_FIELD_SPECS: Record<ImportEntityType, ImportFieldSpec[]> = {
  categories: [
    {
      key: 'nameAr',
      labelAr: 'اسم التصنيف',
      required: true,
      exampleAr: 'المشروبات الباردة',
      aliases: ['اسم التصنيف', 'التصنيف', 'الاسم', 'category', 'name', 'name_ar', 'category_name'],
    },
    {
      key: 'code',
      labelAr: 'الرمز (اختياري)',
      required: false,
      exampleAr: 'CAT-DRINK',
      aliases: ['الرمز', 'رمز التصنيف', 'الكود', 'code', 'category_code'],
    },
    {
      key: 'parentNameAr',
      labelAr: 'التصنيف الأب (اختياري)',
      required: false,
      exampleAr: 'المشروبات',
      aliases: ['التصنيف الأب', 'الأب', 'التصنيف الرئيسي', 'parent', 'parent_name', 'parent_category'],
    },
    {
      key: 'descriptionAr',
      labelAr: 'الوصف',
      required: false,
      exampleAr: 'عصائر ومياه غازية ومعدنية',
      aliases: ['الوصف', 'ملاحظات', 'description', 'description_ar', 'notes'],
    },
  ],
  products: [
    {
      key: 'nameAr',
      labelAr: 'اسم المنتج',
      required: true,
      exampleAr: 'حليب المراعي كامل الدسم 1 لتر',
      aliases: ['اسم المنتج', 'المنتج', 'اسم الصنف', 'الصنف', 'الاسم', 'product', 'name', 'name_ar', 'product_name'],
    },
    {
      key: 'sku',
      labelAr: 'رمز المنتج (SKU)',
      required: false,
      exampleAr: 'PRD-1001',
      aliases: ['رمز المنتج', 'الرمز', 'الكود', 'sku', 'product_code', 'code'],
    },
    {
      key: 'barcode',
      labelAr: 'الباركود',
      required: false,
      exampleAr: '6281007001234',
      aliases: ['الباركود', 'باركود', 'barcode', 'ean', 'upc'],
    },
    {
      key: 'categoryName',
      labelAr: 'التصنيف',
      required: false,
      exampleAr: 'الألبان والأجبان',
      aliases: ['التصنيف', 'القسم', 'الفئة', 'category', 'category_name'],
    },
    {
      key: 'unitName',
      labelAr: 'وحدة القياس',
      required: false,
      exampleAr: 'قطعة',
      aliases: ['الوحدة', 'وحدة القياس', 'unit', 'unit_name', 'uom'],
    },
    {
      key: 'brand',
      labelAr: 'العلامة التجارية',
      required: false,
      exampleAr: 'المراعي',
      aliases: ['العلامة التجارية', 'الماركة', 'brand'],
    },
    {
      key: 'costPriceIqd',
      labelAr: 'سعر الشراء (د.ع)',
      required: true,
      exampleAr: '1500',
      aliases: ['سعر الشراء', 'التكلفة', 'سعر التكلفة', 'cost', 'cost_price', 'purchase_price', 'cost_price_iqd'],
    },
    {
      key: 'salePriceIqd',
      labelAr: 'سعر البيع المفرد (د.ع)',
      required: true,
      exampleAr: '2000',
      aliases: ['سعر البيع', 'سعر المفرد', 'السعر', 'price', 'sale_price', 'retail_price', 'sale_price_iqd'],
    },
    {
      key: 'wholesalePriceIqd',
      labelAr: 'سعر الجملة (د.ع)',
      required: false,
      exampleAr: '1850',
      aliases: ['سعر الجملة', 'الجملة', 'wholesale', 'wholesale_price', 'wholesale_price_iqd'],
    },
    {
      key: 'minStockQty',
      labelAr: 'الحد الأدنى للمخزون',
      required: false,
      exampleAr: '10',
      aliases: ['الحد الأدنى', 'حد الطلب', 'min_stock', 'min_stock_qty', 'reorder_level'],
    },
    {
      key: 'openingQty',
      labelAr: 'الرصيد الافتتاحي',
      required: false,
      exampleAr: '24',
      aliases: ['الرصيد الافتتاحي', 'الكمية', 'المخزون', 'opening_qty', 'quantity', 'stock'],
    },
  ],
  suppliers: [
    {
      key: 'nameAr',
      labelAr: 'اسم المورد',
      required: true,
      exampleAr: 'شركة دجلة للتوزيع الغذائي',
      aliases: ['اسم المورد', 'المورد', 'الاسم', 'supplier', 'name', 'name_ar', 'supplier_name'],
    },
    {
      key: 'code',
      labelAr: 'رمز المورد (اختياري)',
      required: false,
      exampleAr: 'SUP-001',
      aliases: ['رمز المورد', 'الرمز', 'الكود', 'code', 'supplier_code'],
    },
    {
      key: 'companyName',
      labelAr: 'اسم الشركة',
      required: false,
      exampleAr: 'دجلة للتجارة العامة',
      aliases: ['الشركة', 'اسم الشركة', 'company', 'company_name'],
    },
    {
      key: 'contactPerson',
      labelAr: 'الشخص المسؤول',
      required: false,
      exampleAr: 'أحمد العزاوي',
      aliases: ['الشخص المسؤول', 'جهة الاتصال', 'المندوب', 'contact', 'contact_person'],
    },
    {
      key: 'phone',
      labelAr: 'رقم الهاتف',
      required: false,
      exampleAr: '07701234567',
      aliases: ['الهاتف', 'رقم الهاتف', 'الموبايل', 'phone', 'mobile', 'tel'],
    },
    {
      key: 'address',
      labelAr: 'العنوان',
      required: false,
      exampleAr: 'بغداد - جميلة التجارية',
      aliases: ['العنوان', 'address', 'location'],
    },
    {
      key: 'openingBalanceIqd',
      labelAr: 'الرصيد الافتتاحي (د.ع)',
      required: false,
      exampleAr: '0',
      aliases: ['الرصيد الافتتاحي', 'الرصيد', 'opening_balance', 'balance', 'opening_balance_iqd'],
    },
    {
      key: 'notes',
      labelAr: 'ملاحظات',
      required: false,
      exampleAr: 'توريد أسبوعي كل أحد',
      aliases: ['ملاحظات', 'notes'],
    },
  ],
  customers: [
    {
      key: 'nameAr',
      labelAr: 'اسم العميل',
      required: true,
      exampleAr: 'مصطفى الكاظمي',
      aliases: ['اسم العميل', 'العميل', 'الزبون', 'الاسم', 'customer', 'name', 'name_ar', 'customer_name'],
    },
    {
      key: 'code',
      labelAr: 'رمز العميل (اختياري)',
      required: false,
      exampleAr: 'CUS-001',
      aliases: ['رمز العميل', 'الرمز', 'الكود', 'code', 'customer_code'],
    },
    {
      key: 'phone',
      labelAr: 'رقم الهاتف',
      required: false,
      exampleAr: '07801234567',
      aliases: ['الهاتف', 'رقم الهاتف', 'الموبايل', 'phone', 'mobile', 'tel'],
    },
    {
      key: 'address',
      labelAr: 'العنوان',
      required: false,
      exampleAr: 'بغداد - المنصور',
      aliases: ['العنوان', 'address', 'location'],
    },
    {
      key: 'creditLimitIqd',
      labelAr: 'الحد الائتماني (د.ع)',
      required: false,
      exampleAr: '500000',
      aliases: ['الحد الائتماني', 'سقف الآجل', 'credit_limit', 'credit_limit_iqd'],
    },
    {
      key: 'openingBalanceIqd',
      labelAr: 'الرصيد الافتتاحي (د.ع)',
      required: false,
      exampleAr: '0',
      aliases: ['الرصيد الافتتاحي', 'الرصيد', 'opening_balance', 'balance', 'opening_balance_iqd'],
    },
    {
      key: 'notes',
      labelAr: 'ملاحظات',
      required: false,
      exampleAr: 'عميل آجل شهري',
      aliases: ['ملاحظات', 'notes'],
    },
  ],
  opening_inventory: [
    {
      key: 'productIdentifier',
      labelAr: 'الباركود أو رمز المنتج (SKU)',
      required: true,
      exampleAr: 'PRD-1001',
      aliases: [
        'الباركود',
        'رمز المنتج',
        'الباركود أو رمز المنتج',
        'الباركود أو رمز المنتج (sku)',
        'الكود',
        'sku',
        'barcode',
        'product_code',
        'identifier',
      ],
    },
    {
      key: 'quantity',
      labelAr: 'الكمية الافتتاحية',
      required: true,
      exampleAr: '50',
      aliases: ['الكمية', 'الكمية الافتتاحية', 'الرصيد', 'الرصيد الافتتاحي', 'qty', 'quantity', 'opening_qty', 'stock'],
    },
    {
      key: 'unitCostIqd',
      labelAr: 'تكلفة الوحدة (د.ع)',
      required: false,
      exampleAr: '1500',
      aliases: ['التكلفة', 'تكلفة الوحدة', 'سعر الشراء', 'unit_cost', 'cost', 'cost_price', 'unit_cost_iqd'],
    },
    {
      key: 'batchNumber',
      labelAr: 'رقم الدفعة (اختياري)',
      required: false,
      exampleAr: 'BATCH-2026-01',
      aliases: ['رقم الدفعة', 'الدفعة', 'batch', 'batch_number', 'lot'],
    },
    {
      key: 'expiryDate',
      labelAr: 'تاريخ الانتهاء (YYYY-MM-DD)',
      required: false,
      exampleAr: '2027-06-30',
      aliases: ['تاريخ الانتهاء', 'الصلاحية', 'تاريخ الصلاحية', 'expiry', 'expiry_date', 'exp'],
    },
    {
      key: 'notes',
      labelAr: 'ملاحظات',
      required: false,
      exampleAr: 'جرد افتتاحي أول المدة',
      aliases: ['ملاحظات', 'السبب', 'notes', 'reason'],
    },
  ],
};

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

/**
 * Automatically maps source spreadsheet column headers (Arabic or English)
 * to Market Pro field keys for the selected entity.
 */
export function autoMapColumns(
  entityType: ImportEntityType,
  headers: string[]
): Record<string, string> {
  const specs = IMPORT_FIELD_SPECS[entityType];
  const mapping: Record<string, string> = {};
  const usedHeaders = new Set<string>();

  for (const field of specs) {
    const normalizedAliases = [field.key, field.labelAr, ...field.aliases].map(normalizeHeader);
    let matchedHeader: string | null = null;

    // Exact normalized match first
    for (const header of headers) {
      if (usedHeaders.has(header)) continue;
      const nh = normalizeHeader(header);
      if (normalizedAliases.includes(nh)) {
        matchedHeader = header;
        break;
      }
    }

    // Partial contains fallback
    if (!matchedHeader) {
      for (const header of headers) {
        if (usedHeaders.has(header)) continue;
        const nh = normalizeHeader(header);
        if (normalizedAliases.some((alias) => alias.length >= 3 && (nh.includes(alias) || alias.includes(nh)))) {
          matchedHeader = header;
          break;
        }
      }
    }

    if (matchedHeader) {
      mapping[field.key] = matchedHeader;
      usedHeaders.add(matchedHeader);
    }
  }

  return mapping;
}

/**
 * RFC-4180 compliant CSV parser handling UTF-8 BOM, quoted fields, embedded commas,
 * escaped quotes (""), and CRLF/LF line endings.
 */
export function parseCsvText(rawText: string): { headers: string[]; rows: string[][] } {
  const text = rawText.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let currentField = '';
  let currentRow: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        records.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        records.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    records.push(currentRow);
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].map((h, idx) => h || `عمود_${idx + 1}`);
  const rows = records.slice(1).map((row) =>
    headers.map((_, colIdx) => (row[colIdx] ?? '').trim())
  );

  return { headers, rows };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on string cells
 * while preserving numeric types cleanly.
 */
export function sanitizeSpreadsheetCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'نعم' : 'لا';
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Builds an Excel-compatible UTF-8 BOM CSV string with formula-injection protection.
 */
export function buildCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const escapeCsv = (val: string | number | boolean | null | undefined): string => {
    const safe = sanitizeSpreadsheetCell(val);
    if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const lines: string[] = [headers.map(escapeCsv).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsv).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Generates a timestamped, filesystem-safe SQLite backup filename.
 */
export function generateBackupFilename(triggerType: BackupTriggerType, date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    '_',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');

  if (triggerType === 'pre_restore') {
    return `market_pro_pre_restore_${stamp}.sqlite`;
  }
  if (triggerType === 'scheduled') {
    return `market_pro_auto_${stamp}.sqlite`;
  }
  return `market_pro_manual_${stamp}.sqlite`;
}

export function validateBackupFileExtension(filename: string): boolean {
  return /\.(sqlite|db|sqlite3)$/i.test(filename.trim());
}

export function formatBytesAr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 بايت';
  }
  if (bytes < 1024) {
    return `${bytes} بايت`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} ميغابايت`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} غيغابايت`;
}

export function formatSequencePreview(
  prefix: string,
  currentNumber: number,
  paddingLength: number
): string {
  return `${prefix}-${String(currentNumber + 1).padStart(paddingLength, '0')}`;
}
