import { z } from 'zod';

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `الحد الأقصى هو ${maxLen} حرفاً`)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

// ============================================================================
// 1. Cash Register Schemas
// ============================================================================
export const openCashSessionSchema = z.object({
  openingBalanceIqd: z
    .number({ error: 'يجب إدخال الرصيد الافتتاحي كرقم صحيح' })
    .int('الرصيد الافتتاحي يجب أن يكون رقماً صحيحاً بالدينار العراقي')
    .min(0, 'الرصيد الافتتاحي لا يمكن أن يكون سالباً'),
  notes: optionalTrimmedText(300),
});

export const createCashMovementSchema = z.object({
  movementType: z.enum(['in', 'out'], {
    error: 'نوع الحركة يجب أن يكون إيداعاً أو سحباً نقدياً',
  }),
  amountIqd: z
    .number({ error: 'يجب إدخال مبلغ الحركة كرقم صحيح' })
    .int('المبلغ يجب أن يكون رقماً صحيحاً بالدينار العراقي')
    .positive('المبلغ يجب أن يكون أكبر من صفر'),
  referenceNumber: optionalTrimmedText(60),
  notes: z
    .string({ error: 'يرجى إدخال سبب أو بيان الحركة النقدية' })
    .trim()
    .min(3, 'يرجى كتابة بيان واضح للحركة (3 أحرف على الأقل)')
    .max(300, 'البيان طويل جداً'),
});

export const closeCashSessionSchema = z.object({
  actualClosingIqd: z
    .number({ error: 'يجب إدخال المبلغ النقدي الفعلي المعدود' })
    .int('المبلغ الفعلي يجب أن يكون رقماً صحيحاً بالدينار العراقي')
    .min(0, 'المبلغ الفعلي لا يمكن أن يكون سالباً'),
  closingNotes: optionalTrimmedText(400),
});

export const reopenCashSessionSchema = z.object({
  reasonAr: z
    .string({ error: 'سبب إعادة فتح الوردية مطلوب' })
    .trim()
    .min(4, 'يرجى كتابة سبب واضح لإعادة فتح الوردية (4 أحرف على الأقل)')
    .max(300, 'سبب إعادة الفتح طويل جداً'),
});

// ============================================================================
// 2. Customer Management & Receipts Schemas
// ============================================================================
export const createCustomerSchema = z.object({
  nameAr: z
    .string({ error: 'اسم العميل مطلوب' })
    .trim()
    .min(2, 'اسم العميل يجب أن يكون حرفين على الأقل')
    .max(120, 'اسم العميل طويل جداً'),
  phone: optionalTrimmedText(30),
  address: optionalTrimmedText(200),
  notes: optionalTrimmedText(400),
  creditLimitIqd: z
    .number({ error: 'الحد الائتماني يجب أن يكون رقماً صحيحاً' })
    .int('الحد الائتماني يجب أن يكون رقماً صحيحاً')
    .min(0, 'الحد الائتماني لا يمكن أن يكون سالباً')
    .default(0),
  openingBalanceIqd: z
    .number({ error: 'الرصيد الافتتاحي يجب أن يكون رقماً صحيحاً' })
    .int('الرصيد الافتتاحي يجب أن يكون رقماً صحيحاً')
    .default(0),
});

export const updateCustomerSchema = z.object({
  nameAr: z
    .string({ error: 'اسم العميل مطلوب' })
    .trim()
    .min(2, 'اسم العميل يجب أن يكون حرفين على الأقل')
    .max(120, 'اسم العميل طويل جداً'),
  phone: optionalTrimmedText(30),
  address: optionalTrimmedText(200),
  notes: optionalTrimmedText(400),
  creditLimitIqd: z
    .number({ error: 'الحد الائتماني يجب أن يكون رقماً صحيحاً' })
    .int('الحد الائتماني يجب أن يكون رقماً صحيحاً')
    .min(0, 'الحد الائتماني لا يمكن أن يكون سالباً'),
});

export const createCustomerReceiptSchema = z.object({
  customerId: z.number().int().positive('يرجى اختيار العميل'),
  salesInvoiceId: z.number().int().positive().optional().nullable(),
  amountIqd: z
    .number({ error: 'يجب إدخال مبلغ الدفعة كرقم صحيح' })
    .int('مبلغ الدفعة يجب أن يكون رقماً صحيحاً بالدينار العراقي')
    .positive('مبلغ الدفعة يجب أن يكون أكبر من صفر'),
  receiptDate: z
    .string()
    .regex(isoDatePattern, 'تاريخ الدفعة غير صالح (YYYY-MM-DD)')
    .optional(),
  paymentMethod: z.enum(['cash', 'card', 'wallet', 'transfer'], {
    error: 'طريقة الدفع غير صالحة',
  }),
  referenceNumber: optionalTrimmedText(80),
  notes: optionalTrimmedText(300),
  idempotencyKey: optionalTrimmedText(100),
});

// ============================================================================
// 3. Expense Management Schemas
// ============================================================================
export const createExpenseCategorySchema = z.object({
  nameAr: z
    .string({ error: 'اسم تصنيف المصروف مطلوب' })
    .trim()
    .min(2, 'اسم التصنيف يجب أن يكون حرفين على الأقل')
    .max(80, 'اسم التصنيف طويل جداً'),
  descriptionAr: optionalTrimmedText(200),
});

export const updateExpenseCategorySchema = z.object({
  nameAr: z
    .string({ error: 'اسم تصنيف المصروف مطلوب' })
    .trim()
    .min(2, 'اسم التصنيف يجب أن يكون حرفين على الأقل')
    .max(80, 'اسم التصنيف طويل جداً'),
  descriptionAr: optionalTrimmedText(200),
  isActive: z.boolean().optional(),
});

export const expenseAttachmentUploadSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf'], {
    error: 'صيغة المرفق المسموح بها هي PDF أو PNG أو JPG أو WEBP فقط',
  }),
  dataBase64: z.string().min(10, 'بيانات المرفق غير صالحة'),
  originalName: optionalTrimmedText(120),
});

export const createExpenseSchema = z.object({
  categoryId: z.number().int().positive('يرجى اختيار تصنيف المصروف'),
  descriptionAr: z
    .string({ error: 'وصف المصروف مطلوب' })
    .trim()
    .min(2, 'يرجى إدخال وصف واضح للمصروف')
    .max(250, 'وصف المصروف طويل جداً'),
  amountIqd: z
    .number({ error: 'يجب إدخال مبلغ المصروف كرقم صحيح' })
    .int('مبلغ المصروف يجب أن يكون رقماً صحيحاً بالدينار العراقي')
    .positive('مبلغ المصروف يجب أن يكون أكبر من صفر'),
  expenseDate: z
    .string()
    .regex(isoDatePattern, 'تاريخ المصروف غير صالح (YYYY-MM-DD)')
    .optional(),
  paymentMethod: z.enum(['cash', 'transfer', 'card'], {
    error: 'طريقة دفع المصروف غير صالحة',
  }),
  referenceNumber: optionalTrimmedText(80),
  notes: optionalTrimmedText(400),
  attachment: expenseAttachmentUploadSchema.optional().nullable(),
});

export const voidExpenseSchema = z.object({
  reasonAr: z
    .string({ error: 'سبب إلغاء المصروف مطلوب' })
    .trim()
    .min(3, 'يرجى إدخال سبب الإلغاء (3 أحرف على الأقل)')
    .max(250, 'سبب الإلغاء طويل جداً'),
});

export type OpenCashSessionInput = z.infer<typeof openCashSessionSchema>;
export type CreateCashMovementInput = z.infer<typeof createCashMovementSchema>;
export type CloseCashSessionInput = z.infer<typeof closeCashSessionSchema>;
export type ReopenCashSessionInput = z.infer<typeof reopenCashSessionSchema>;
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type CreateCustomerReceiptInput = z.infer<typeof createCustomerReceiptSchema>;
export type CreateExpenseCategoryInput = z.infer<typeof createExpenseCategorySchema>;
export type UpdateExpenseCategoryInput = z.infer<typeof updateExpenseCategorySchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type VoidExpenseInput = z.infer<typeof voidExpenseSchema>;
