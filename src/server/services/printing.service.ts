import type { UserProfile } from '../../shared/types/domain';
import type {
  EscPosReceiptPayloadResponse,
  GeneratedInternalBarcodeResponse,
  HardwareLogRecord,
  PrintingSettingsRecord,
  PrintJobRecord,
  RetailBarcodeFormat,
} from '../../shared/types/printing';
import {
  encodeBarcode,
  formatInternalBarcode,
  isValidCode128B,
  isValidEan13,
  isValidEan8,
} from '../../shared/utils/barcodeEngine';
import { buildEscPosReceiptPayload } from '../../shared/utils/escposBuilder';
import type {
  BuildEscPosReceiptInput,
  GenerateInternalBarcodeInput,
  LogHardwareEventInput,
  RecordPrintJobInput,
  UpdatePrintingSettingsInput,
} from '../../shared/validation/printing.schema';
import type { DatabaseAdapter } from '../database/types';
import { AuditRepository } from '../repositories/audit.repository';
import { PrintingRepository } from '../repositories/printing.repository';
import { ProductRepository } from '../repositories/product.repository';
import { SalesRepository } from '../repositories/sales.repository';
import { SequenceRepository } from '../repositories/sequence.repository';
import { StoreRepository } from '../repositories/store.repository';
import { assertPermission } from '../security/permissions';
import { AuthServiceError } from './auth.service';

export class PrintingService {
  private readonly printingRepo: PrintingRepository;
  private readonly storeRepo: StoreRepository;
  private readonly productRepo: ProductRepository;
  private readonly salesRepo: SalesRepository;
  private readonly sequenceRepo: SequenceRepository;
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: DatabaseAdapter) {
    this.printingRepo = new PrintingRepository(db);
    this.storeRepo = new StoreRepository(db);
    this.productRepo = new ProductRepository(db);
    this.salesRepo = new SalesRepository(db);
    this.sequenceRepo = new SequenceRepository(db);
    this.auditRepo = new AuditRepository(db);
  }

  public getSettings(actor: UserProfile): PrintingSettingsRecord {
    assertPermission(
      actor,
      ['printing.manage', 'pos.operate', 'sales.view', 'settings.manage', 'products.view'],
      'ليست لديك صلاحية عرض إعدادات الطباعة.'
    );
    return this.printingRepo.getSettings();
  }

  public updateSettings(
    input: UpdatePrintingSettingsInput,
    actor: UserProfile
  ): PrintingSettingsRecord {
    assertPermission(
      actor,
      ['printing.manage', 'settings.manage'],
      'ليست لديك صلاحية تعديل إعدادات الطباعة والأجهزة.'
    );
    const before = this.printingRepo.getSettings();
    const updated = this.printingRepo.updateSettings(input, actor.id);

    this.auditRepo.record({
      userId: actor.id,
      actorName: actor.fullName,
      actionCode: 'printing.settings_updated',
      actionLabelAr: 'تحديث إعدادات الطباعة والأجهزة',
      moduleCode: 'printing',
      entityType: 'printing_settings',
      entityId: '1',
      summaryAr: `تم تحديث إعدادات الطباعة (${updated.paperWidth} · خط ${updated.fontSize} · قص تلقائي: ${updated.autoCutPaper ? 'نعم' : 'لا'})`,
      before: {
        paperWidth: before.paperWidth,
        receiptPrinterName: before.receiptPrinterName,
        labelPrinterName: before.labelPrinterName,
        autoPrintAfterSale: before.autoPrintAfterSale,
        cashDrawerEnabled: before.cashDrawerEnabled,
      },
      after: {
        paperWidth: updated.paperWidth,
        receiptPrinterName: updated.receiptPrinterName,
        labelPrinterName: updated.labelPrinterName,
        autoPrintAfterSale: updated.autoPrintAfterSale,
        cashDrawerEnabled: updated.cashDrawerEnabled,
      },
    });

    return updated;
  }

  /**
   * Generates a strictly unique internal store barcode (EAN-13, EAN-8, or Code 128).
   * If attachToProductId is supplied, attaches it as a NEW barcode row with isInternal=true
   * and NEVER overwrites or deletes existing manufacturer barcodes.
   */
  public generateInternalBarcode(
    input: GenerateInternalBarcodeInput,
    actor: UserProfile
  ): GeneratedInternalBarcodeResponse {
    assertPermission(
      actor,
      ['printing.manage', 'products.edit', 'products.create'],
      'ليست لديك صلاحية توليد باركودات داخلية.'
    );

    const settings = this.printingRepo.getSettings();
    const format: RetailBarcodeFormat = input.format ?? settings.defaultBarcodeFormat;
    const prefix = input.prefix ?? settings.internalBarcodePrefix ?? '200';
    const sequenceKey =
      format === 'EAN13'
        ? 'internal_barcode'
        : format === 'EAN8'
          ? 'internal_barcode_ean8'
          : 'internal_barcode_c128';

    return this.db.transaction(() => {
      let candidate = '';
      let isUnique = false;

      for (let attempt = 0; attempt < 50; attempt += 1) {
        const seq = this.sequenceRepo.next(sequenceKey, prefix, 6);
        candidate = formatInternalBarcode(seq.number, format, prefix);
        const collision = this.db.get<{ id: number }>(
          'SELECT id FROM product_barcodes WHERE LOWER(barcode) = LOWER(?) LIMIT 1;',
          [candidate]
        );
        if (!collision) {
          isUnique = true;
          break;
        }
      }

      if (!isUnique || !candidate) {
        throw new AuthServiceError(
          'تعذر توليد باركود داخلي فريد بعد عدة محاولات. يرجى مراجعة البادئة الرقمية.',
          409,
          'BARCODE_GENERATION_EXHAUSTED'
        );
      }

      let attachedProductNameAr: string | null = null;
      let preservedManufacturerBarcodesCount = 0;

      if (input.attachToProductId) {
        assertPermission(
          actor,
          ['products.edit', 'printing.manage'],
          'ليست لديك صلاحية ربط باركود جديد ببطاقة المنتج.'
        );
        const product = this.productRepo.findById(input.attachToProductId);
        if (!product) {
          throw new AuthServiceError('المنتج المحدد غير موجود.', 404, 'PRODUCT_NOT_FOUND');
        }

        const existingBarcodes = this.productRepo.getBarcodes(product.id);
        preservedManufacturerBarcodesCount = existingBarcodes.filter((b) => !b.isInternal).length;
        const hasAnyPrimary = existingBarcodes.some((b) => b.isPrimary);

        // Append only: never overwrite or demote an existing manufacturer primary barcode
        this.productRepo.addBarcode(
          product.id,
          {
            barcode: candidate,
            unitId: product.baseUnitId,
            conversionFactor: 1,
            labelAr: input.labelAr?.trim() || `باركود داخلي (${format})`,
            isPrimary: !hasAnyPrimary,
            isInternal: true,
          },
          actor.id
        );

        attachedProductNameAr = product.nameAr;

        this.auditRepo.record({
          userId: actor.id,
          actorName: actor.fullName,
          actionCode: 'printing.internal_barcode_attached',
          actionLabelAr: 'توليد وربط باركود داخلي',
          moduleCode: 'printing',
          entityType: 'products',
          entityId: String(product.id),
          summaryAr: `تم توليد الباركود الداخلي ${candidate} (${format}) وربطه بالمنتج "${product.nameAr}" مع الحفاظ على ${preservedManufacturerBarcodesCount} باركود مصنع`,
          after: {
            barcode: candidate,
            format,
            preservedManufacturerBarcodesCount,
          },
        });
      }

      return {
        barcode: candidate,
        format,
        isUnique: true,
        attachedToProductId: input.attachToProductId ?? null,
        attachedProductNameAr,
        preservedManufacturerBarcodesCount,
      };
    });
  }

  public validateBarcode(
    barcode: string,
    format: RetailBarcodeFormat | undefined,
    excludeProductId: number | undefined,
    actor: UserProfile
  ): {
    validFormat: boolean;
    isUnique: boolean;
    duplicateProductNameAr: string | null;
    errorAr: string | null;
  } {
    assertPermission(
      actor,
      ['printing.manage', 'products.view', 'products.edit', 'products.create'],
      'ليست لديك صلاحية التحقق من الباركود.'
    );
    const clean = barcode.trim();
    const encoded = encodeBarcode(clean, format);
    let validFormat = encoded.valid;
    if (format === 'EAN13') validFormat = isValidEan13(clean);
    else if (format === 'EAN8') validFormat = isValidEan8(clean);
    else if (format === 'CODE128') validFormat = isValidCode128B(clean);

    const existing = excludeProductId
      ? this.db.get<{ name_ar: string }>(
          `SELECT p.name_ar
           FROM product_barcodes pb
           INNER JOIN products p ON p.id = pb.product_id
           WHERE LOWER(pb.barcode) = LOWER(?) AND pb.product_id != ?
           LIMIT 1;`,
          [clean, excludeProductId]
        )
      : this.db.get<{ name_ar: string }>(
          `SELECT p.name_ar
           FROM product_barcodes pb
           INNER JOIN products p ON p.id = pb.product_id
           WHERE LOWER(pb.barcode) = LOWER(?)
           LIMIT 1;`,
          [clean]
        );

    const isUnique = !existing;
    let errorAr: string | null = null;
    if (!validFormat) {
      errorAr = encoded.errorAr ?? 'صيغة الباركود غير صالحة.';
    } else if (!isUnique) {
      errorAr = `الباركود "${clean}" مستخدم مسبقاً للمنتج "${existing!.name_ar}".`;
    }

    return {
      validFormat,
      isUnique,
      duplicateProductNameAr: existing?.name_ar ?? null,
      errorAr,
    };
  }

  public getInvoicePrintCount(
    referenceType: string,
    referenceId: number,
    actor: UserProfile
  ): { count: number; nextIsDuplicate: boolean } {
    assertPermission(
      actor,
      ['pos.operate', 'sales.view', 'printing.manage', 'returns.view', 'returns.manage'],
      'ليست لديك صلاحية فحص حالة طباعة الفاتورة.'
    );
    const count = this.printingRepo.countCompletedPrintsForReference(referenceType, referenceId);
    return { count, nextIsDuplicate: count > 0 };
  }

  /**
   * Records a print job, reprint, duplicate copy, or printing failure.
   * Crucially: never creates or modifies sales invoices!
   */
  public recordPrintJob(input: RecordPrintJobInput, actor: UserProfile): PrintJobRecord {
    assertPermission(
      actor,
      ['pos.operate', 'sales.view', 'printing.manage', 'returns.manage', 'cash.manage'],
      'ليست لديك صلاحية تنفيذ أو تسجيل عمليات الطباعة.'
    );

    const previousPrints =
      input.referenceType && input.referenceId
        ? this.printingRepo.countCompletedPrintsForReference(input.referenceType, input.referenceId)
        : 0;

    const isDuplicate = Boolean(input.forceDuplicate || previousPrints > 0);
    const copySequence = previousPrints + 1;

    const job = this.printingRepo.insertPrintJob({
      jobType: input.jobType,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      referenceNumber: input.referenceNumber ?? null,
      printerName: input.printerName ?? null,
      paperWidth: input.paperWidth ?? null,
      copies: input.copies ?? 1,
      isDuplicate,
      copySequence,
      mode: input.mode ?? 'browser_preview',
      status: input.status ?? 'completed',
      errorCode: input.errorCode ?? null,
      errorMessageAr: input.errorMessageAr ?? null,
      createdBy: actor.id,
      createdByName: actor.fullName,
    });

    if (job.status === 'failed') {
      this.printingRepo.insertHardwareLog({
        deviceType:
          job.jobType === 'barcode_label'
            ? 'label_printer'
            : job.jobType === 'cash_drawer'
              ? 'cash_drawer'
              : 'receipt_printer',
        deviceName: job.printerName,
        severity: 'error',
        eventCode: job.errorCode || 'PRINT_FAILED',
        messageAr:
          job.errorMessageAr ||
          'تعذر إتمام الطباعة بسبب انقطاع الطابعة أو عدم استجابتها — تم حفظ بيانات الفاتورة بأمان.',
        details: {
          jobId: job.id,
          jobType: job.jobType,
          mode: job.mode,
          isDuplicate: job.isDuplicate,
        },
        relatedInvoiceNumber: job.referenceNumber,
        createdBy: actor.id,
        createdByName: actor.fullName,
      });
    }

    if (job.jobType === 'receipt' || job.jobType === 'return_receipt') {
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode:
          job.status === 'failed'
            ? 'printing.receipt_failed'
            : job.isDuplicate
              ? 'printing.receipt_reprinted'
              : 'printing.receipt_printed',
        actionLabelAr:
          job.status === 'failed'
            ? 'فشل طباعة إيصال'
            : job.isDuplicate
              ? 'إعادة طباعة إيصال (نسخة مكررة)'
              : 'طباعة إيصال مبيعات',
        moduleCode: 'printing',
        entityType: job.referenceType || 'sales_invoices',
        entityId: job.referenceId ? String(job.referenceId) : job.referenceNumber || String(job.id),
        summaryAr:
          job.status === 'failed'
            ? `فشل طباعة ${job.referenceNumber || 'الإيصال'}: ${job.errorMessageAr || 'طابعة غير متصلة'} (الفاتورة محفوظة)`
            : `${job.isDuplicate ? 'إعادة طباعة نسخة مكررة' : 'طباعة أصلية'} للمستند ${job.referenceNumber || ''} (${job.paperWidth || '80mm'})`,
        after: {
          printJobId: job.id,
          copySequence: job.copySequence,
          isDuplicate: job.isDuplicate,
          status: job.status,
          mode: job.mode,
        },
      });
    }

    return job;
  }

  public buildReceiptEscPos(
    input: BuildEscPosReceiptInput,
    actor: UserProfile
  ): EscPosReceiptPayloadResponse {
    assertPermission(
      actor,
      ['pos.operate', 'sales.view', 'printing.manage'],
      'ليست لديك صلاحية تجهيز أوامر الطباعة الحرارية.'
    );

    const invoice = this.salesRepo.getInvoiceDetail(input.invoiceId);
    if (!invoice) {
      throw new AuthServiceError('فاتورة المبيعات المطلوبة غير موجودة.', 404, 'INVOICE_NOT_FOUND');
    }

    const store = this.storeRepo.getSettings();
    const printing = this.printingRepo.getSettings();
    const priorPrints = this.printingRepo.countCompletedPrintsForReference(
      'sales_invoice',
      invoice.id
    );
    const isDuplicate = input.isDuplicate ?? priorPrints > 0;
    const paperWidth: '58mm' | '80mm' =
      input.paperWidth ?? (printing.paperWidth === '58mm' ? '58mm' : '80mm');

    const hasCashPayment = invoice.payments.some((p) => p.paymentMethod === 'cash');
    const shouldKickDrawer =
      input.includeDrawerKick ??
      (printing.cashDrawerEnabled &&
        printing.cashDrawerTrigger === 'on_cash_sale' &&
        hasCashPayment &&
        !isDuplicate);

    const built = buildEscPosReceiptPayload(invoice, store, printing, {
      paperWidth,
      isDuplicate,
      includeDrawerKick: shouldKickDrawer,
    });

    return {
      invoiceNumber: invoice.invoiceNumber,
      paperWidth,
      columnsPerLine: built.columnsPerLine,
      isDuplicate,
      includesCutCommand: built.includesCutCommand,
      includesDrawerKick: built.includesDrawerKick,
      byteLength: built.bytes.length,
      payloadBase64: built.payloadBase64,
      previewText: built.previewText,
    };
  }

  public logHardwareEvent(input: LogHardwareEventInput, actor: UserProfile): HardwareLogRecord {
    assertPermission(
      actor,
      ['printing.manage', 'pos.operate', 'sales.view', 'cash.manage'],
      'ليست لديك صلاحية تسجيل أحداث الأجهزة.'
    );

    const record = this.printingRepo.insertHardwareLog({
      deviceType: input.deviceType,
      deviceName: input.deviceName ?? null,
      severity: input.severity,
      eventCode: input.eventCode,
      messageAr: input.messageAr,
      details: input.details ?? null,
      relatedInvoiceNumber: input.relatedInvoiceNumber ?? null,
      createdBy: actor.id,
      createdByName: actor.fullName,
    });

    if (input.deviceType === 'cash_drawer' && input.eventCode === 'CASH_DRAWER_OPENED') {
      this.auditRepo.record({
        userId: actor.id,
        actorName: actor.fullName,
        actionCode: 'hardware.cash_drawer_opened',
        actionLabelAr: 'فتح درج النقد',
        moduleCode: 'cash_register',
        entityType: 'hardware_logs',
        entityId: String(record.id),
        summaryAr: input.messageAr,
      });
    }

    return record;
  }

  public listPrintJobs(actor: UserProfile, limit = 40): PrintJobRecord[] {
    assertPermission(
      actor,
      ['printing.manage', 'sales.view', 'audit.view'],
      'ليست لديك صلاحية عرض سجل الطباعة.'
    );
    return this.printingRepo.listPrintJobs(limit);
  }

  public listHardwareLogs(actor: UserProfile, limit = 50): HardwareLogRecord[] {
    assertPermission(
      actor,
      ['printing.manage', 'audit.view', 'settings.manage'],
      'ليست لديك صلاحية عرض سجل أعطال الأجهزة.'
    );
    return this.printingRepo.listHardwareLogs(limit);
  }
}
