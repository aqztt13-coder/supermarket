import type { ReceiptPaperWidth } from '../../shared/types/domain';
import type {
  CashDrawerTriggerMode,
  HardwareDeviceType,
  HardwareLogRecord,
  HardwareLogSeverity,
  PrintExecutionMode,
  PrintingSettingsRecord,
  PrintJobRecord,
  PrintJobStatus,
  PrintJobType,
  ReceiptFontSize,
  RetailBarcodeFormat,
  ScannerSuffixKey,
  ThermalCutMode,
} from '../../shared/types/printing';
import type { UpdatePrintingSettingsInput } from '../../shared/validation/printing.schema';
import type { DatabaseAdapter } from '../database/types';

interface PrintingSettingsRow {
  id: number;
  receipt_printer_name: string | null;
  label_printer_name: string | null;
  paper_width: string;
  margin_top_mm: number;
  margin_bottom_mm: number;
  margin_left_mm: number;
  margin_right_mm: number;
  font_size: string;
  auto_print_after_sale: number;
  auto_cut_paper: number;
  cut_mode: string;
  copies_count: number;
  show_logo: number;
  show_store_address: number;
  show_store_phone: number;
  show_cashier: number;
  show_customer: number;
  show_item_discounts: number;
  show_tax_breakdown: number;
  show_invoice_barcode: number;
  duplicate_badge_text_ar: string;
  cash_drawer_enabled: number;
  cash_drawer_trigger: string;
  cash_drawer_pin: number;
  cash_drawer_pulse_ms: number;
  scanner_enabled: number;
  scanner_suffix: string;
  scanner_max_interval_ms: number;
  label_width_mm: number;
  label_height_mm: number;
  label_columns: number;
  label_gap_mm: number;
  label_show_store_name: number;
  label_show_product_name: number;
  label_show_price: number;
  label_show_barcode_number: number;
  default_barcode_format: string;
  internal_barcode_prefix: string;
  updated_at: string;
}

interface PrintJobRow {
  id: number;
  job_type: string;
  reference_type: string | null;
  reference_id: number | null;
  reference_number: string | null;
  printer_name: string | null;
  paper_width: string | null;
  copies: number;
  is_duplicate: number;
  copy_sequence: number;
  mode: string;
  status: string;
  error_code: string | null;
  error_message_ar: string | null;
  created_by: number | null;
  created_by_name: string;
  created_at: string;
}

interface HardwareLogRow {
  id: number;
  device_type: string;
  device_name: string | null;
  severity: string;
  event_code: string;
  message_ar: string;
  details_json: string | null;
  related_invoice_number: string | null;
  created_by: number | null;
  created_by_name: string;
  created_at: string;
}

function mapSettings(row: PrintingSettingsRow): PrintingSettingsRecord {
  return {
    id: Number(row.id),
    receiptPrinterName: row.receipt_printer_name,
    labelPrinterName: row.label_printer_name,
    paperWidth: (row.paper_width as ReceiptPaperWidth) || '80mm',
    marginTopMm: Number(row.margin_top_mm ?? 2),
    marginBottomMm: Number(row.margin_bottom_mm ?? 4),
    marginLeftMm: Number(row.margin_left_mm ?? 2),
    marginRightMm: Number(row.margin_right_mm ?? 2),
    fontSize: (row.font_size as ReceiptFontSize) || 'normal',
    autoPrintAfterSale: Number(row.auto_print_after_sale) === 1,
    autoCutPaper: Number(row.auto_cut_paper) === 1,
    cutMode: (row.cut_mode as ThermalCutMode) || 'partial',
    copiesCount: Number(row.copies_count ?? 1),
    showLogo: Number(row.show_logo) === 1,
    showStoreAddress: Number(row.show_store_address) === 1,
    showStorePhone: Number(row.show_store_phone) === 1,
    showCashier: Number(row.show_cashier) === 1,
    showCustomer: Number(row.show_customer) === 1,
    showItemDiscounts: Number(row.show_item_discounts) === 1,
    showTaxBreakdown: Number(row.show_tax_breakdown) === 1,
    showInvoiceBarcode: Number(row.show_invoice_barcode) === 1,
    duplicateBadgeTextAr: row.duplicate_badge_text_ar || 'نسخة مكررة — إعادة طباعة',
    cashDrawerEnabled: Number(row.cash_drawer_enabled) === 1,
    cashDrawerTrigger: (row.cash_drawer_trigger as CashDrawerTriggerMode) || 'on_cash_sale',
    cashDrawerPin: Number(row.cash_drawer_pin) === 5 ? 5 : 2,
    cashDrawerPulseMs: Number(row.cash_drawer_pulse_ms ?? 100),
    scannerEnabled: Number(row.scanner_enabled) === 1,
    scannerSuffix: (row.scanner_suffix as ScannerSuffixKey) || 'Enter',
    scannerMaxIntervalMs: Number(row.scanner_max_interval_ms ?? 60),
    labelWidthMm: Number(row.label_width_mm ?? 50),
    labelHeightMm: Number(row.label_height_mm ?? 25),
    labelColumns: Number(row.label_columns ?? 2),
    labelGapMm: Number(row.label_gap_mm ?? 3),
    labelShowStoreName: Number(row.label_show_store_name) === 1,
    labelShowProductName: Number(row.label_show_product_name) === 1,
    labelShowPrice: Number(row.label_show_price) === 1,
    labelShowBarcodeNumber: Number(row.label_show_barcode_number) === 1,
    defaultBarcodeFormat: (row.default_barcode_format as RetailBarcodeFormat) || 'EAN13',
    internalBarcodePrefix: row.internal_barcode_prefix || '200',
    updatedAt: row.updated_at,
  };
}

function mapPrintJob(row: PrintJobRow): PrintJobRecord {
  return {
    id: Number(row.id),
    jobType: row.job_type as PrintJobType,
    referenceType: row.reference_type,
    referenceId: row.reference_id === null ? null : Number(row.reference_id),
    referenceNumber: row.reference_number,
    printerName: row.printer_name,
    paperWidth: row.paper_width,
    copies: Number(row.copies),
    isDuplicate: Number(row.is_duplicate) === 1,
    copySequence: Number(row.copy_sequence),
    mode: row.mode as PrintExecutionMode,
    status: row.status as PrintJobStatus,
    errorCode: row.error_code,
    errorMessageAr: row.error_message_ar,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdByName: row.created_by_name,
    createdAt: row.created_at,
  };
}

function mapHardwareLog(row: HardwareLogRow): HardwareLogRecord {
  let details: Record<string, unknown> | null = null;
  if (row.details_json) {
    try {
      details = JSON.parse(row.details_json) as Record<string, unknown>;
    } catch {
      details = null;
    }
  }
  return {
    id: Number(row.id),
    deviceType: row.device_type as HardwareDeviceType,
    deviceName: row.device_name,
    severity: row.severity as HardwareLogSeverity,
    eventCode: row.event_code,
    messageAr: row.message_ar,
    details,
    relatedInvoiceNumber: row.related_invoice_number,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdByName: row.created_by_name,
    createdAt: row.created_at,
  };
}

export class PrintingRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  public getSettings(): PrintingSettingsRecord {
    this.db.run('INSERT OR IGNORE INTO printing_settings (id) VALUES (1);');
    const row = this.db.get<PrintingSettingsRow>(
      'SELECT * FROM printing_settings WHERE id = 1 LIMIT 1;'
    );
    if (!row) {
      throw new Error('تعذر تحميل إعدادات الطباعة والأجهزة.');
    }
    return mapSettings(row);
  }

  public updateSettings(
    input: UpdatePrintingSettingsInput,
    userId: number
  ): PrintingSettingsRecord {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.run('INSERT OR IGNORE INTO printing_settings (id) VALUES (1);');
      this.db.run(
        `UPDATE printing_settings SET
          receipt_printer_name = ?,
          label_printer_name = ?,
          paper_width = ?,
          margin_top_mm = ?,
          margin_bottom_mm = ?,
          margin_left_mm = ?,
          margin_right_mm = ?,
          font_size = ?,
          auto_print_after_sale = ?,
          auto_cut_paper = ?,
          cut_mode = ?,
          copies_count = ?,
          show_logo = ?,
          show_store_address = ?,
          show_store_phone = ?,
          show_cashier = ?,
          show_customer = ?,
          show_item_discounts = ?,
          show_tax_breakdown = ?,
          show_invoice_barcode = ?,
          duplicate_badge_text_ar = ?,
          cash_drawer_enabled = ?,
          cash_drawer_trigger = ?,
          cash_drawer_pin = ?,
          cash_drawer_pulse_ms = ?,
          scanner_enabled = ?,
          scanner_suffix = ?,
          scanner_max_interval_ms = ?,
          label_width_mm = ?,
          label_height_mm = ?,
          label_columns = ?,
          label_gap_mm = ?,
          label_show_store_name = ?,
          label_show_product_name = ?,
          label_show_price = ?,
          label_show_barcode_number = ?,
          default_barcode_format = ?,
          internal_barcode_prefix = ?,
          updated_by = ?,
          updated_at = ?
         WHERE id = 1;`,
        [
          input.receiptPrinterName?.trim() || null,
          input.labelPrinterName?.trim() || null,
          input.paperWidth,
          input.marginTopMm,
          input.marginBottomMm,
          input.marginLeftMm,
          input.marginRightMm,
          input.fontSize,
          input.autoPrintAfterSale ? 1 : 0,
          input.autoCutPaper ? 1 : 0,
          input.cutMode,
          input.copiesCount,
          input.showLogo ? 1 : 0,
          input.showStoreAddress ? 1 : 0,
          input.showStorePhone ? 1 : 0,
          input.showCashier ? 1 : 0,
          input.showCustomer ? 1 : 0,
          input.showItemDiscounts ? 1 : 0,
          input.showTaxBreakdown ? 1 : 0,
          input.showInvoiceBarcode ? 1 : 0,
          input.duplicateBadgeTextAr.trim(),
          input.cashDrawerEnabled ? 1 : 0,
          input.cashDrawerTrigger,
          input.cashDrawerPin,
          input.cashDrawerPulseMs,
          input.scannerEnabled ? 1 : 0,
          input.scannerSuffix,
          input.scannerMaxIntervalMs,
          input.labelWidthMm,
          input.labelHeightMm,
          input.labelColumns,
          input.labelGapMm,
          input.labelShowStoreName ? 1 : 0,
          input.labelShowProductName ? 1 : 0,
          input.labelShowPrice ? 1 : 0,
          input.labelShowBarcodeNumber ? 1 : 0,
          input.defaultBarcodeFormat,
          input.internalBarcodePrefix,
          userId,
          now,
        ]
      );

      // Keep overlapping receipt flags on store_settings synchronized
      this.db.run(
        `UPDATE store_settings SET
          receipt_paper_width = ?,
          receipt_show_logo = ?,
          receipt_show_barcode = ?,
          receipt_show_cashier = ?,
          receipt_auto_print = ?,
          updated_by = ?,
          updated_at = ?
         WHERE id = 1;`,
        [
          input.paperWidth,
          input.showLogo ? 1 : 0,
          input.showInvoiceBarcode ? 1 : 0,
          input.showCashier ? 1 : 0,
          input.autoPrintAfterSale ? 1 : 0,
          userId,
          now,
        ]
      );
    });

    return this.getSettings();
  }

  public countCompletedPrintsForReference(referenceType: string, referenceId: number): number {
    const row = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM print_jobs
       WHERE reference_type = ? AND reference_id = ? AND status IN ('completed', 'previewed');`,
      [referenceType, referenceId]
    );
    return Number(row?.cnt ?? 0);
  }

  public insertPrintJob(entry: {
    jobType: PrintJobType;
    referenceType: string | null;
    referenceId: number | null;
    referenceNumber: string | null;
    printerName: string | null;
    paperWidth: string | null;
    copies: number;
    isDuplicate: boolean;
    copySequence: number;
    mode: PrintExecutionMode;
    status: PrintJobStatus;
    errorCode: string | null;
    errorMessageAr: string | null;
    createdBy: number | null;
    createdByName: string;
  }): PrintJobRecord {
    const now = new Date().toISOString();
    const res = this.db.run(
      `INSERT INTO print_jobs (
        job_type, reference_type, reference_id, reference_number,
        printer_name, paper_width, copies, is_duplicate, copy_sequence,
        mode, status, error_code, error_message_ar,
        created_by, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        entry.jobType,
        entry.referenceType,
        entry.referenceId,
        entry.referenceNumber,
        entry.printerName,
        entry.paperWidth,
        entry.copies,
        entry.isDuplicate ? 1 : 0,
        entry.copySequence,
        entry.mode,
        entry.status,
        entry.errorCode,
        entry.errorMessageAr,
        entry.createdBy,
        entry.createdByName,
        now,
      ]
    );

    const row = this.db.get<PrintJobRow>('SELECT * FROM print_jobs WHERE id = ?;', [
      Number(res.lastInsertRowid),
    ]);
    return mapPrintJob(row!);
  }

  public listPrintJobs(limit = 40): PrintJobRecord[] {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    const rows = this.db.all<PrintJobRow>(
      `SELECT * FROM print_jobs ORDER BY created_at DESC, id DESC LIMIT ?;`,
      [safeLimit]
    );
    return rows.map(mapPrintJob);
  }

  public insertHardwareLog(entry: {
    deviceType: HardwareDeviceType;
    deviceName: string | null;
    severity: HardwareLogSeverity;
    eventCode: string;
    messageAr: string;
    details: Record<string, unknown> | null;
    relatedInvoiceNumber: string | null;
    createdBy: number | null;
    createdByName: string;
  }): HardwareLogRecord {
    const now = new Date().toISOString();
    const res = this.db.run(
      `INSERT INTO hardware_logs (
        device_type, device_name, severity, event_code, message_ar,
        details_json, related_invoice_number, created_by, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        entry.deviceType,
        entry.deviceName,
        entry.severity,
        entry.eventCode,
        entry.messageAr,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.relatedInvoiceNumber,
        entry.createdBy,
        entry.createdByName,
        now,
      ]
    );

    const row = this.db.get<HardwareLogRow>('SELECT * FROM hardware_logs WHERE id = ?;', [
      Number(res.lastInsertRowid),
    ]);
    return mapHardwareLog(row!);
  }

  public listHardwareLogs(limit = 50): HardwareLogRecord[] {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    const rows = this.db.all<HardwareLogRow>(
      `SELECT * FROM hardware_logs ORDER BY created_at DESC, id DESC LIMIT ?;`,
      [safeLimit]
    );
    return rows.map(mapHardwareLog);
  }
}
