import type {
  DateFormatOption,
  NegativeStockPolicy,
  PaymentMethodKey,
  ReceiptPaperWidth,
  StoreSettings,
  TimeFormatOption,
} from '../../shared/types/domain';
import type { UpdateBackupScheduleInput } from '../../shared/validation/settingsBackup.schema';
import type { UpdateStoreSettingsInput } from '../../shared/validation/store.schema';
import type { DatabaseAdapter } from '../database/types';

interface StoreSettingsRow {
  id: number;
  store_name: string;
  legal_name: string | null;
  commercial_register: string | null;
  tax_number: string | null;
  phone: string | null;
  secondary_phone: string | null;
  email: string | null;
  logo_filename: string | null;
  address: string | null;
  city: string | null;
  currency_code: string;
  currency_symbol_ar: string;
  currency_smallest_unit_factor: number;
  timezone: string;
  calendar_type: 'gregorian';
  date_format: string | null;
  time_format: string | null;
  default_tax_rate_bps: number;
  receipt_header: string | null;
  receipt_footer: string | null;
  low_stock_threshold_default: number;
  negative_stock_policy: string | null;
  expiry_warning_days: number | null;
  expiry_critical_days: number | null;
  max_discount_percent: number | null;
  require_discount_permission: number | null;
  enabled_payment_methods_json: string | null;
  default_payment_method: string | null;
  receipt_paper_width: string | null;
  receipt_show_logo: number | null;
  receipt_show_barcode: number | null;
  receipt_show_cashier: number | null;
  receipt_auto_print: number | null;
  cash_require_open_shift: number | null;
  cash_default_opening_float_iqd: number | null;
  cash_variance_alert_threshold_iqd: number | null;
  default_theme: string | null;
  backup_custom_dir: string | null;
  auto_backup_enabled: number | null;
  auto_backup_interval_minutes: number | null;
  auto_backup_retention_count: number | null;
  last_auto_backup_at: string | null;
  updated_at: string;
}

const VALID_PAYMENT_METHODS: PaymentMethodKey[] = ['cash', 'card', 'wallet', 'credit'];

function parsePaymentMethods(raw: string | null): PaymentMethodKey[] {
  if (!raw) {
    return ['cash', 'card', 'wallet', 'credit'];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(
        (m): m is PaymentMethodKey =>
          typeof m === 'string' && VALID_PAYMENT_METHODS.includes(m as PaymentMethodKey)
      );
      if (valid.length > 0) {
        return Array.from(new Set(valid));
      }
    }
  } catch {
    // Fallback to defaults
  }
  return ['cash', 'card', 'wallet', 'credit'];
}

export class StoreRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public getSettings(): StoreSettings {
    const row = this.db.get<StoreSettingsRow>(
      `SELECT id, store_name, legal_name, commercial_register, tax_number,
              phone, secondary_phone, email, logo_filename, address, city,
              currency_code, currency_symbol_ar, currency_smallest_unit_factor,
              timezone, calendar_type, date_format, time_format, default_tax_rate_bps,
              receipt_header, receipt_footer, low_stock_threshold_default,
              negative_stock_policy, expiry_warning_days, expiry_critical_days,
              max_discount_percent, require_discount_permission,
              enabled_payment_methods_json, default_payment_method,
              receipt_paper_width, receipt_show_logo, receipt_show_barcode,
              receipt_show_cashier, receipt_auto_print,
              cash_require_open_shift, cash_default_opening_float_iqd,
              cash_variance_alert_threshold_iqd, default_theme,
              backup_custom_dir, auto_backup_enabled, auto_backup_interval_minutes,
              auto_backup_retention_count, last_auto_backup_at, updated_at
       FROM store_settings
       WHERE id = 1
       LIMIT 1;`
    );

    if (!row) {
      throw new Error('لم يتم العثور على إعدادات المتجر في قاعدة البيانات');
    }

    const enabledMethods = parsePaymentMethods(row.enabled_payment_methods_json);
    const defaultMethod = VALID_PAYMENT_METHODS.includes(row.default_payment_method as PaymentMethodKey)
      ? (row.default_payment_method as PaymentMethodKey)
      : enabledMethods[0];

    const logoFilename = row.logo_filename ?? null;

    return {
      id: Number(row.id),
      storeName: row.store_name,
      legalName: row.legal_name,
      commercialRegister: row.commercial_register,
      taxNumber: row.tax_number,
      phone: row.phone,
      secondaryPhone: row.secondary_phone,
      email: row.email ?? null,
      logoFilename,
      logoUrl: logoFilename ? `/api/media/store/${logoFilename}` : null,
      address: row.address,
      city: row.city,
      currencyCode: row.currency_code || 'IQD',
      currencySymbolAr: row.currency_symbol_ar || 'د.ع',
      currencySmallestUnitFactor: Number(row.currency_smallest_unit_factor || 1),
      timezone: row.timezone || 'Asia/Baghdad',
      calendarType: row.calendar_type || 'gregorian',
      dateFormat: (['DD/MM/YYYY', 'YYYY-MM-DD', 'DD-MM-YYYY'].includes(String(row.date_format))
        ? row.date_format
        : 'DD/MM/YYYY') as DateFormatOption,
      timeFormat: (row.time_format === '24h' ? '24h' : '12h') as TimeFormatOption,
      defaultTaxRateBps: Number(row.default_tax_rate_bps ?? 0),
      receiptHeader: row.receipt_header,
      receiptFooter: row.receipt_footer,
      lowStockThresholdDefault: Number(row.low_stock_threshold_default ?? 5),
      negativeStockPolicy: (['block', 'warn_override', 'allow'].includes(String(row.negative_stock_policy))
        ? row.negative_stock_policy
        : 'block') as NegativeStockPolicy,
      expiryWarningDays: Number(row.expiry_warning_days ?? 30),
      expiryCriticalDays: Number(row.expiry_critical_days ?? 7),
      maxDiscountPercent: Number(row.max_discount_percent ?? 25),
      requireDiscountPermission: Number(row.require_discount_permission ?? 1) === 1,
      enabledPaymentMethods: enabledMethods,
      defaultPaymentMethod: enabledMethods.includes(defaultMethod) ? defaultMethod : enabledMethods[0],
      receiptPaperWidth: (['80mm', '58mm', 'a4'].includes(String(row.receipt_paper_width))
        ? row.receipt_paper_width
        : '80mm') as ReceiptPaperWidth,
      receiptShowLogo: Number(row.receipt_show_logo ?? 1) === 1,
      receiptShowBarcode: Number(row.receipt_show_barcode ?? 1) === 1,
      receiptShowCashier: Number(row.receipt_show_cashier ?? 1) === 1,
      receiptAutoPrint: Number(row.receipt_auto_print ?? 0) === 1,
      cashRequireOpenShift: Number(row.cash_require_open_shift ?? 1) === 1,
      cashDefaultOpeningFloatIqd: Number(row.cash_default_opening_float_iqd ?? 0),
      cashVarianceAlertThresholdIqd: Number(row.cash_variance_alert_threshold_iqd ?? 5000),
      defaultTheme: row.default_theme === 'dark' ? 'dark' : 'light',
      backupCustomDir: row.backup_custom_dir ?? null,
      autoBackupEnabled: Number(row.auto_backup_enabled ?? 1) === 1,
      autoBackupIntervalMinutes: Number(row.auto_backup_interval_minutes ?? 360),
      autoBackupRetentionCount: Number(row.auto_backup_retention_count ?? 15),
      lastAutoBackupAt: row.last_auto_backup_at ?? null,
      updatedAt: row.updated_at,
    };
  }

  public updateSettings(input: UpdateStoreSettingsInput, userId: number): StoreSettings {
    const current = this.getSettings();
    const now = new Date().toISOString();

    const enabledMethods =
      input.enabledPaymentMethods && input.enabledPaymentMethods.length > 0
        ? Array.from(new Set(input.enabledPaymentMethods))
        : current.enabledPaymentMethods;
    const requestedDefault = input.defaultPaymentMethod ?? current.defaultPaymentMethod;
    const finalDefaultMethod = enabledMethods.includes(requestedDefault)
      ? requestedDefault
      : enabledMethods[0];

    this.db.run(
      `UPDATE store_settings
       SET store_name = ?,
           legal_name = ?,
           commercial_register = ?,
           tax_number = ?,
           phone = ?,
           secondary_phone = ?,
           email = ?,
           address = ?,
           city = ?,
           currency_code = ?,
           currency_symbol_ar = ?,
           timezone = ?,
           date_format = ?,
           time_format = ?,
           default_tax_rate_bps = ?,
           receipt_header = ?,
           receipt_footer = ?,
           low_stock_threshold_default = ?,
           negative_stock_policy = ?,
           expiry_warning_days = ?,
           expiry_critical_days = ?,
           max_discount_percent = ?,
           require_discount_permission = ?,
           enabled_payment_methods_json = ?,
           default_payment_method = ?,
           receipt_paper_width = ?,
           receipt_show_logo = ?,
           receipt_show_barcode = ?,
           receipt_show_cashier = ?,
           receipt_auto_print = ?,
           cash_require_open_shift = ?,
           cash_default_opening_float_iqd = ?,
           cash_variance_alert_threshold_iqd = ?,
           default_theme = ?,
           backup_custom_dir = ?,
           auto_backup_enabled = ?,
           auto_backup_interval_minutes = ?,
           auto_backup_retention_count = ?,
           updated_by = ?,
           updated_at = ?
       WHERE id = 1;`,
      [
        input.storeName,
        input.legalName !== undefined ? input.legalName || null : current.legalName,
        input.commercialRegister !== undefined ? input.commercialRegister || null : current.commercialRegister,
        input.taxNumber !== undefined ? input.taxNumber || null : current.taxNumber,
        input.phone !== undefined ? input.phone || null : current.phone,
        input.secondaryPhone !== undefined ? input.secondaryPhone || null : current.secondaryPhone,
        input.email !== undefined ? input.email || null : current.email,
        input.address !== undefined ? input.address || null : current.address,
        input.city !== undefined ? input.city || null : current.city,
        input.currencyCode ?? current.currencyCode,
        input.currencySymbolAr ?? current.currencySymbolAr,
        input.timezone ?? current.timezone,
        input.dateFormat ?? current.dateFormat,
        input.timeFormat ?? current.timeFormat,
        input.defaultTaxRateBps,
        input.receiptHeader !== undefined ? input.receiptHeader || null : current.receiptHeader,
        input.receiptFooter !== undefined ? input.receiptFooter || null : current.receiptFooter,
        input.lowStockThresholdDefault,
        input.negativeStockPolicy ?? current.negativeStockPolicy,
        input.expiryWarningDays ?? current.expiryWarningDays,
        input.expiryCriticalDays ?? current.expiryCriticalDays,
        input.maxDiscountPercent ?? current.maxDiscountPercent,
        (input.requireDiscountPermission ?? current.requireDiscountPermission) ? 1 : 0,
        JSON.stringify(enabledMethods),
        finalDefaultMethod,
        input.receiptPaperWidth ?? current.receiptPaperWidth,
        (input.receiptShowLogo ?? current.receiptShowLogo) ? 1 : 0,
        (input.receiptShowBarcode ?? current.receiptShowBarcode) ? 1 : 0,
        (input.receiptShowCashier ?? current.receiptShowCashier) ? 1 : 0,
        (input.receiptAutoPrint ?? current.receiptAutoPrint) ? 1 : 0,
        (input.cashRequireOpenShift ?? current.cashRequireOpenShift) ? 1 : 0,
        input.cashDefaultOpeningFloatIqd ?? current.cashDefaultOpeningFloatIqd,
        input.cashVarianceAlertThresholdIqd ?? current.cashVarianceAlertThresholdIqd,
        input.defaultTheme ?? current.defaultTheme,
        input.backupCustomDir !== undefined ? input.backupCustomDir || null : current.backupCustomDir,
        (input.autoBackupEnabled ?? current.autoBackupEnabled) ? 1 : 0,
        input.autoBackupIntervalMinutes ?? current.autoBackupIntervalMinutes,
        input.autoBackupRetentionCount ?? current.autoBackupRetentionCount,
        userId,
        now,
      ]
    );

    return this.getSettings();
  }

  public setLogoFilename(filename: string | null, userId: number): StoreSettings {
    const now = new Date().toISOString();
    this.db.run(
      'UPDATE store_settings SET logo_filename = ?, updated_by = ?, updated_at = ? WHERE id = 1;',
      [filename, userId, now]
    );
    return this.getSettings();
  }

  public updateBackupSchedule(input: UpdateBackupScheduleInput, userId: number): StoreSettings {
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE store_settings
       SET backup_custom_dir = ?,
           auto_backup_enabled = ?,
           auto_backup_interval_minutes = ?,
           auto_backup_retention_count = ?,
           updated_by = ?,
           updated_at = ?
       WHERE id = 1;`,
      [
        input.backupCustomDir || null,
        input.autoBackupEnabled ? 1 : 0,
        input.autoBackupIntervalMinutes,
        input.autoBackupRetentionCount,
        userId,
        now,
      ]
    );
    return this.getSettings();
  }

  public touchLastAutoBackup(timestampIso: string): void {
    this.db.run('UPDATE store_settings SET last_auto_backup_at = ? WHERE id = 1;', [timestampIso]);
  }
}
