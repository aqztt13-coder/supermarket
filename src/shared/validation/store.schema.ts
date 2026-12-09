import { z } from 'zod';

const paymentMethodEnum = z.enum(['cash', 'card', 'wallet', 'credit']);

export const updateStoreSettingsSchema = z
  .object({
    storeName: z
      .string()
      .trim()
      .min(2, 'اسم المتجر مطلوب (حرفان على الأقل)')
      .max(120, 'اسم المتجر طويل جداً'),
    legalName: z.string().trim().max(160, 'الاسم القانوني طويل جداً').optional().nullable(),
    commercialRegister: z.string().trim().max(80, 'رقم السجل التجاري طويل جداً').optional().nullable(),
    taxNumber: z.string().trim().max(80, 'الرقم الضريبي طويل جداً').optional().nullable(),
    phone: z.string().trim().max(30, 'رقم الهاتف طويل جداً').optional().nullable(),
    secondaryPhone: z.string().trim().max(30, 'رقم الهاتف البديل طويل جداً').optional().nullable(),
    email: z
      .string()
      .trim()
      .max(120, 'البريد الإلكتروني طويل جداً')
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'صيغة البريد الإلكتروني غير صحيحة')
      .optional()
      .nullable(),
    address: z.string().trim().max(240, 'العنوان طويل جداً').optional().nullable(),
    city: z.string().trim().max(80, 'اسم المدينة طويل جداً').optional().nullable(),
    currencyCode: z.string().trim().min(3).max(8).optional(),
    currencySymbolAr: z.string().trim().min(1).max(16).optional(),
    timezone: z.string().trim().min(3).max(60).optional(),
    dateFormat: z.enum(['DD/MM/YYYY', 'YYYY-MM-DD', 'DD-MM-YYYY']).optional(),
    timeFormat: z.enum(['12h', '24h']).optional(),
    defaultTaxRateBps: z
      .number()
      .int('نسبة الضريبة يجب أن تكون قيمة صحيحة')
      .min(0, 'نسبة الضريبة لا يمكن أن تكون سالبة')
      .max(5000, 'نسبة الضريبة يجب ألا تتجاوز 50%'),
    receiptHeader: z.string().trim().max(240, 'ترويسة الفاتورة طويلة جداً').optional().nullable(),
    receiptFooter: z.string().trim().max(240, 'تذييل الفاتورة طويل جداً').optional().nullable(),
    lowStockThresholdDefault: z
      .number()
      .min(0, 'حد التنبيه لا يمكن أن يكون سالباً')
      .max(100000, 'قيمة حد التنبيه كبيرة جداً'),
    negativeStockPolicy: z.enum(['block', 'warn_override', 'allow']).optional(),
    expiryWarningDays: z
      .number()
      .int('أيام تنبيه الصلاحية يجب أن تكون عدداً صحيحاً')
      .min(1, 'أيام تنبيه الصلاحية يجب أن تكون يوماً واحداً على الأقل')
      .max(365, 'أيام تنبيه الصلاحية يجب ألا تتجاوز 365 يوماً')
      .optional(),
    expiryCriticalDays: z
      .number()
      .int('أيام التنبيه الحرج يجب أن تكون عدداً صحيحاً')
      .min(1, 'أيام التنبيه الحرج يجب أن تكون يوماً واحداً على الأقل')
      .max(180, 'أيام التنبيه الحرج يجب ألا تتجاوز 180 يوماً')
      .optional(),
    maxDiscountPercent: z
      .number()
      .min(0, 'نسبة الخصم القصوى لا يمكن أن تكون سالبة')
      .max(100, 'نسبة الخصم القصوى لا تتجاوز 100%')
      .optional(),
    requireDiscountPermission: z.boolean().optional(),
    enabledPaymentMethods: z
      .array(paymentMethodEnum)
      .min(1, 'يجب تفعيل طريقة دفع واحدة على الأقل')
      .optional(),
    defaultPaymentMethod: paymentMethodEnum.optional(),
    receiptPaperWidth: z.enum(['80mm', '58mm', 'a4']).optional(),
    receiptShowLogo: z.boolean().optional(),
    receiptShowBarcode: z.boolean().optional(),
    receiptShowCashier: z.boolean().optional(),
    receiptAutoPrint: z.boolean().optional(),
    cashRequireOpenShift: z.boolean().optional(),
    cashDefaultOpeningFloatIqd: z
      .number()
      .int('العهدة الافتتاحية يجب أن تكون عدداً صحيحاً')
      .min(0, 'العهدة الافتتاحية لا يمكن أن تكون سالبة')
      .max(1_000_000_000, 'قيمة العهدة الافتتاحية مرتفعة جداً')
      .optional(),
    cashVarianceAlertThresholdIqd: z
      .number()
      .int('حد تنبيه فارق الصندوق يجب أن يكون عدداً صحيحاً')
      .min(0, 'حد تنبيه الفارق لا يمكن أن يكون سالباً')
      .max(1_000_000_000, 'القيمة مرتفعة جداً')
      .optional(),
    defaultTheme: z.enum(['light', 'dark']).optional(),
    backupCustomDir: z.string().trim().max(260, 'مسار النسخ الاحتياطي طويل جداً').optional().nullable(),
    autoBackupEnabled: z.boolean().optional(),
    autoBackupIntervalMinutes: z
      .number()
      .int('فترة النسخ التلقائي يجب أن تكون عدداً صحيحاً')
      .min(15, 'أقل فترة للنسخ التلقائي هي 15 دقيقة')
      .max(10080, 'أقصى فترة للنسخ التلقائي هي أسبوع واحد')
      .optional(),
    autoBackupRetentionCount: z
      .number()
      .int('عدد النسخ المحفوظة يجب أن يكون عدداً صحيحاً')
      .min(1, 'يجب الاحتفاظ بنسخة واحدة على الأقل')
      .max(200, 'الحد الأقصى للنسخ التلقائية هو 200 نسخة')
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.expiryWarningDays !== undefined &&
      val.expiryCriticalDays !== undefined &&
      val.expiryCriticalDays > val.expiryWarningDays
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiryCriticalDays'],
        message: 'أيام التنبيه الحرج يجب أن تكون أقل من أو تساوي أيام التنبيه المبكر',
      });
    }
    if (
      val.enabledPaymentMethods &&
      val.defaultPaymentMethod &&
      !val.enabledPaymentMethods.includes(val.defaultPaymentMethod)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultPaymentMethod'],
        message: 'طريقة الدفع الافتراضية يجب أن تكون ضمن الطرق المفعّلة',
      });
    }
  });

export type UpdateStoreSettingsInput = z.infer<typeof updateStoreSettingsSchema>;
