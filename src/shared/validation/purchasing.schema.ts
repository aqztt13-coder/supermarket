import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createSupplierSchema = z.object({
  code: z.string().trim().max(40, 'رمز المورد طويل جداً').optional().nullable(),
  nameAr: z
    .string()
    .trim()
    .min(2, 'اسم المورد مطلوب (حرفان على الأقل)')
    .max(140, 'اسم المورد طويل جداً'),
  companyName: z.string().trim().max(140, 'اسم الشركة طويل جداً').optional().nullable(),
  contactPerson: z.string().trim().max(120, 'اسم جهة الاتصال طويل جداً').optional().nullable(),
  phone: z.string().trim().max(30, 'رقم الهاتف طويل جداً').optional().nullable(),
  secondaryPhone: z.string().trim().max(30, 'رقم الهاتف الإضافي طويل جداً').optional().nullable(),
  address: z.string().trim().max(260, 'العنوان طويل جداً').optional().nullable(),
  taxNumber: z.string().trim().max(60, 'الرقم الضريبي طويل جداً').optional().nullable(),
  notes: z.string().trim().max(500, 'الملاحظات طويلة جداً').optional().nullable(),
  openingBalanceIqd: z
    .number()
    .int('الرصيد الافتتاحي يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(-1_000_000_000, 'الرصيد الافتتاحي خارج النطاق المسموح')
    .max(1_000_000_000, 'الرصيد الافتتاحي خارج النطاق المسموح')
    .optional(),
});

export const updateSupplierSchema = createSupplierSchema.omit({ openingBalanceIqd: true }).extend({
  isActive: z.boolean().optional(),
});

export const purchaseInvoiceItemInputSchema = z.object({
  productId: z.number().int().positive('يرجى اختيار المنتج'),
  unitId: z.number().int().positive('يرجى اختيار وحدة القياس').optional().nullable(),
  quantity: z
    .number()
    .positive('الكمية يجب أن تكون أكبر من صفر')
    .max(1_000_000, 'الكمية كبيرة جداً'),
  unitCostIqd: z
    .number()
    .int('سعر الشراء يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'سعر الشراء لا يمكن أن يكون سالباً'),
  discountIqd: z
    .number()
    .int('الخصم يجب أن يكون عدداً صحيحاً')
    .min(0, 'الخصم لا يمكن أن يكون سالباً')
    .optional(),
  batchNumber: z.string().trim().max(60, 'رقم الدفعة طويل جداً').optional().nullable(),
  expiryDate: z
    .string()
    .regex(isoDateRegex, 'صيغة تاريخ الصلاحية غير صحيحة')
    .optional()
    .nullable(),
});

export const savePurchaseInvoiceSchema = z.object({
  supplierId: z.number().int().positive('يرجى اختيار المورد'),
  invoiceDate: z.string().regex(isoDateRegex, 'صيغة تاريخ الفاتورة غير صحيحة'),
  supplierInvoiceNumber: z
    .string()
    .trim()
    .max(80, 'رقم فاتورة المورد طويل جداً')
    .optional()
    .nullable(),
  discountIqd: z
    .number()
    .int('خصم الفاتورة يجب أن يكون عدداً صحيحاً')
    .min(0, 'خصم الفاتورة لا يمكن أن يكون سالباً')
    .optional(),
  taxRateBps: z
    .number()
    .int('نسبة الضريبة غير صالحة')
    .min(0, 'نسبة الضريبة لا يمكن أن تكون سالبة')
    .max(5000, 'نسبة الضريبة تتجاوز الحد الأقصى')
    .optional(),
  additionalCostsIqd: z
    .number()
    .int('التكاليف الإضافية يجب أن تكون عدداً صحيحاً')
    .min(0, 'التكاليف الإضافية لا يمكن أن تكون سالبة')
    .optional(),
  paymentMethod: z.enum(['cash', 'transfer', 'card', 'credit']).optional(),
  initialPaidIqd: z
    .number()
    .int('المبلغ المدفوع يجب أن يكون عدداً صحيحاً')
    .min(0, 'المبلغ المدفوع لا يمكن أن يكون سالباً')
    .optional(),
  paymentReferenceNumber: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(500, 'الملاحظات طويلة جداً').optional().nullable(),
  confirmImmediately: z.boolean().optional(),
  items: z
    .array(purchaseInvoiceItemInputSchema)
    .min(1, 'يجب إضافة صنف واحد على الأقل إلى فاتورة المشتريات')
    .max(200, 'عدد الأصناف يتجاوز الحد المسموح للفاتورة'),
});

export const confirmPurchaseInvoiceSchema = z.object({
  initialPaidIqd: z
    .number()
    .int('المبلغ المدفوع يجب أن يكون عدداً صحيحاً')
    .min(0, 'المبلغ المدفوع لا يمكن أن يكون سالباً')
    .optional(),
  paymentMethod: z.enum(['cash', 'transfer', 'card', 'credit']).optional(),
  paymentReferenceNumber: z.string().trim().max(80).optional().nullable(),
  paymentNotes: z.string().trim().max(300).optional().nullable(),
});

export const cancelPurchaseInvoiceSchema = z.object({
  reasonAr: z
    .string()
    .trim()
    .min(3, 'يرجى كتابة سبب إلغاء وعكس الفاتورة (3 أحرف على الأقل)')
    .max(300, 'سبب الإلغاء طويل جداً'),
});

export const createPurchaseReturnSchema = z.object({
  purchaseInvoiceId: z.number().int().positive('يرجى تحديد فاتورة المشتريات الأصلية'),
  returnDate: z.string().regex(isoDateRegex, 'صيغة تاريخ المرتجع غير صحيحة'),
  settlementType: z.enum(['credit_balance', 'cash_refund', 'transfer_refund']),
  reasonAr: z
    .string()
    .trim()
    .min(3, 'يرجى كتابة سبب المرتجع (3 أحرف على الأقل)')
    .max(300, 'سبب المرتجع طويل جداً'),
  notes: z.string().trim().max(400).optional().nullable(),
  items: z
    .array(
      z.object({
        purchaseItemId: z.number().int().positive('معرّف بند الفاتورة غير صالح'),
        quantity: z.number().positive('الكمية المرتجعة يجب أن تكون أكبر من صفر').max(1_000_000),
      })
    )
    .min(1, 'يجب اختيار صنف واحد على الأقل للإرجاع'),
});

export const createSupplierPaymentSchema = z.object({
  supplierId: z.number().int().positive('يرجى اختيار المورد'),
  purchaseInvoiceId: z.number().int().positive().optional().nullable(),
  amountIqd: z
    .number()
    .int('مبلغ الدفعة يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .positive('مبلغ الدفعة يجب أن يكون أكبر من صفر')
    .max(1_000_000_000, 'مبلغ الدفعة خارج النطاق المسموح'),
  paymentDate: z.string().regex(isoDateRegex, 'صيغة تاريخ الدفع غير صحيحة'),
  paymentMethod: z.enum(['cash', 'transfer', 'card']),
  referenceNumber: z.string().trim().max(80, 'رقم المرجع طويل جداً').optional().nullable(),
  notes: z.string().trim().max(400, 'الملاحظات طويلة جداً').optional().nullable(),
  idempotencyKey: z.string().trim().max(80).optional().nullable(),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type SavePurchaseInvoiceInput = z.infer<typeof savePurchaseInvoiceSchema>;
export type ConfirmPurchaseInvoiceInput = z.infer<typeof confirmPurchaseInvoiceSchema>;
export type CancelPurchaseInvoiceInput = z.infer<typeof cancelPurchaseInvoiceSchema>;
export type CreatePurchaseReturnInput = z.infer<typeof createPurchaseReturnSchema>;
export type CreateSupplierPaymentInput = z.infer<typeof createSupplierPaymentSchema>;
