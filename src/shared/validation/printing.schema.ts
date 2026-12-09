import { z } from 'zod';

export const updatePrintingSettingsSchema = z.object({
  receiptPrinterName: z.string().trim().max(160).nullable().optional(),
  labelPrinterName: z.string().trim().max(160).nullable().optional(),
  paperWidth: z.enum(['58mm', '80mm', 'a4']),
  marginTopMm: z.number().min(0, 'الهامش العلوي لا يقبل قيماً سالبة.').max(25, 'الهامش العلوي لا يتجاوز 25 ملم.'),
  marginBottomMm: z.number().min(0, 'الهامش السفلي لا يقبل قيماً سالبة.').max(25, 'الهامش السفلي لا يتجاوز 25 ملم.'),
  marginLeftMm: z.number().min(0, 'الهامش الأيسر لا يقبل قيماً سالبة.').max(25, 'الهامش الأيسر لا يتجاوز 25 ملم.'),
  marginRightMm: z.number().min(0, 'الهامش الأيمن لا يقبل قيماً سالبة.').max(25, 'الهامش الأيمن لا يتجاوز 25 ملم.'),
  fontSize: z.enum(['small', 'normal', 'large']),
  autoPrintAfterSale: z.boolean(),
  autoCutPaper: z.boolean(),
  cutMode: z.enum(['partial', 'full']),
  copiesCount: z.number().int().min(1, 'عدد النسخ يجب أن يكون 1 على الأقل.').max(5, 'الحد الأقصى 5 نسخ.'),
  showLogo: z.boolean(),
  showStoreAddress: z.boolean(),
  showStorePhone: z.boolean(),
  showCashier: z.boolean(),
  showCustomer: z.boolean(),
  showItemDiscounts: z.boolean(),
  showTaxBreakdown: z.boolean(),
  showInvoiceBarcode: z.boolean(),
  duplicateBadgeTextAr: z
    .string()
    .trim()
    .min(2, 'نص إشارة النسخة المكررة قصير جداً.')
    .max(80, 'نص إشارة النسخة المكررة طويل جداً.'),
  cashDrawerEnabled: z.boolean(),
  cashDrawerTrigger: z.enum(['on_cash_sale', 'manual_only', 'disabled']),
  cashDrawerPin: z.union([z.literal(2), z.literal(5)]),
  cashDrawerPulseMs: z.number().int().min(20).max(500),
  scannerEnabled: z.boolean(),
  scannerSuffix: z.enum(['Enter', 'Tab']),
  scannerMaxIntervalMs: z.number().int().min(15).max(250),
  labelWidthMm: z.number().min(20, 'عرض الملصق لا يقل عن 20 ملم.').max(120, 'عرض الملصق لا يتجاوز 120 ملم.'),
  labelHeightMm: z.number().min(12, 'ارتفاع الملصق لا يقل عن 12 ملم.').max(100, 'ارتفاع الملصق لا يتجاوز 100 ملم.'),
  labelColumns: z.number().int().min(1).max(6),
  labelGapMm: z.number().min(0).max(15),
  labelShowStoreName: z.boolean(),
  labelShowProductName: z.boolean(),
  labelShowPrice: z.boolean(),
  labelShowBarcodeNumber: z.boolean(),
  defaultBarcodeFormat: z.enum(['EAN13', 'EAN8', 'CODE128']),
  internalBarcodePrefix: z
    .string()
    .trim()
    .regex(/^2\d{2}$/, 'بادئة الباركود الداخلي يجب أن تكون 3 أرقام تبدأ بالرقم 2 (مثل 200 إلى 299).'),
});

export type UpdatePrintingSettingsInput = z.infer<typeof updatePrintingSettingsSchema>;

export const generateInternalBarcodeSchema = z.object({
  format: z.enum(['EAN13', 'EAN8', 'CODE128']).default('EAN13'),
  prefix: z
    .string()
    .trim()
    .regex(/^2\d{2}$/, 'بادئة الباركود الداخلي يجب أن تكون 3 أرقام تبدأ بالرقم 2.')
    .optional(),
  attachToProductId: z.number().int().positive().nullable().optional(),
  labelAr: z.string().trim().max(80).nullable().optional(),
});

export type GenerateInternalBarcodeInput = z.infer<typeof generateInternalBarcodeSchema>;

export const validateBarcodeSchema = z.object({
  barcode: z.string().trim().min(3, 'الباركود قصير جداً.').max(64, 'الباركود طويل جداً.'),
  format: z.enum(['EAN13', 'EAN8', 'CODE128']).optional(),
  excludeProductId: z.number().int().positive().optional(),
});

export const recordPrintJobSchema = z.object({
  jobType: z.enum(['receipt', 'return_receipt', 'barcode_label', 'test_page', 'cash_drawer']),
  referenceType: z.string().trim().max(40).nullable().optional(),
  referenceId: z.number().int().positive().nullable().optional(),
  referenceNumber: z.string().trim().max(80).nullable().optional(),
  printerName: z.string().trim().max(160).nullable().optional(),
  paperWidth: z.string().trim().max(24).nullable().optional(),
  copies: z.number().int().min(1).max(500).default(1),
  forceDuplicate: z.boolean().optional(),
  mode: z
    .enum(['electron_silent', 'electron_escpos', 'browser_print', 'browser_preview'])
    .default('browser_preview'),
  status: z.enum(['completed', 'previewed', 'failed']).default('completed'),
  errorCode: z.string().trim().max(64).nullable().optional(),
  errorMessageAr: z.string().trim().max(400).nullable().optional(),
});

export type RecordPrintJobInput = z.infer<typeof recordPrintJobSchema>;

export const logHardwareEventSchema = z.object({
  deviceType: z.enum([
    'receipt_printer',
    'label_printer',
    'barcode_scanner',
    'cash_drawer',
    'electron_bridge',
  ]),
  deviceName: z.string().trim().max(160).nullable().optional(),
  severity: z.enum(['info', 'warning', 'error']).default('error'),
  eventCode: z.string().trim().min(2).max(64),
  messageAr: z.string().trim().min(3).max(400),
  details: z.record(z.string(), z.unknown()).nullable().optional(),
  relatedInvoiceNumber: z.string().trim().max(80).nullable().optional(),
});

export type LogHardwareEventInput = z.infer<typeof logHardwareEventSchema>;

export const buildEscPosReceiptSchema = z.object({
  invoiceId: z.number().int().positive(),
  paperWidth: z.enum(['58mm', '80mm']).optional(),
  isDuplicate: z.boolean().optional(),
  includeDrawerKick: z.boolean().optional(),
});

export type BuildEscPosReceiptInput = z.infer<typeof buildEscPosReceiptSchema>;
