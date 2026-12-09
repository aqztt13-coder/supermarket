import { z } from 'zod';

export const uploadStoreLogoSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp'], {
    message: 'صيغة الشعار يجب أن تكون PNG أو JPG أو WEBP',
  }),
  dataBase64: z.string().min(20, 'بيانات ملف الشعار غير مكتملة'),
});

export const updateDocumentSequenceSchema = z.object({
  prefix: z
    .string()
    .trim()
    .min(1, 'البادئة مطلوبة')
    .max(12, 'البادئة طويلة جداً')
    .regex(/^[A-Za-z0-9_-]+$/, 'البادئة يجب أن تحتوي على أحرف إنجليزية وأرقام فقط'),
  paddingLength: z
    .number()
    .int('طول الترقيم يجب أن يكون عدداً صحيحاً')
    .min(2, 'طول الترقيم يجب أن يكون رقمين على الأقل')
    .max(10, 'طول الترقيم يجب ألا يتجاوز 10 أرقام'),
  currentNumber: z
    .number()
    .int('الرقم الحالي يجب أن يكون عدداً صحيحاً')
    .min(0, 'الرقم الحالي لا يمكن أن يكون سالباً')
    .max(999_999_999, 'الرقم الحالي كبير جداً'),
  resetPolicy: z.enum(['never', 'yearly', 'monthly']),
});

export const createUnitSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'الرمز البرمجي للوحدة مطلوب')
    .max(24, 'الرمز طويل جداً')
    .regex(/^[a-z0-9_]+$/i, 'الرمز يجب أن يحتوي على أحرف إنجليزية وأرقام فقط'),
  nameAr: z.string().trim().min(1, 'اسم الوحدة بالعربية مطلوب').max(60, 'اسم الوحدة طويل جداً'),
  symbolAr: z.string().trim().min(1, 'اختصار الوحدة مطلوب').max(16, 'اختصار الوحدة طويل جداً'),
  allowsDecimal: z.boolean().default(false),
});

export const updateUnitSchema = z.object({
  nameAr: z.string().trim().min(1, 'اسم الوحدة بالعربية مطلوب').max(60, 'اسم الوحدة طويل جداً'),
  symbolAr: z.string().trim().min(1, 'اختصار الوحدة مطلوب').max(16, 'اختصار الوحدة طويل جداً'),
  allowsDecimal: z.boolean(),
  isActive: z.boolean(),
});

export const createBackupSchema = z.object({
  notesAr: z.string().trim().max(240, 'الملاحظات طويلة جداً').optional().nullable(),
});

export const updateBackupScheduleSchema = z.object({
  backupCustomDir: z.string().trim().max(260, 'مسار النسخ الاحتياطي طويل جداً').optional().nullable(),
  autoBackupEnabled: z.boolean(),
  autoBackupIntervalMinutes: z
    .number()
    .int('الفترة يجب أن تكون عدداً صحيحاً')
    .min(15, 'أقل فترة مسموح بها هي 15 دقيقة')
    .max(10080, 'أقصى فترة مسموح بها هي أسبوع واحد'),
  autoBackupRetentionCount: z
    .number()
    .int('عدد النسخ يجب أن يكون عدداً صحيحاً')
    .min(1, 'يجب الاحتفاظ بنسخة واحدة على الأقل')
    .max(200, 'الحد الأقصى للنسخ هو 200 نسخة'),
});

export const inspectUploadedBackupSchema = z.object({
  filename: z.string().trim().min(3, 'اسم الملف مطلوب').max(180),
  dataBase64: z.string().min(20, 'محتوى ملف النسخة الاحتياطية غير صالح'),
});

export const restoreBackupSchema = z
  .object({
    backupId: z.number().int().positive().optional(),
    uploadedFilename: z.string().trim().min(3).max(180).optional(),
    uploadedDataBase64: z.string().min(20).optional(),
    confirmAdminPassword: z.string().min(1, 'يرجى إدخال كلمة مرور المدير لتأكيد الاستعادة'),
  })
  .refine(
    (v) => Boolean(v.backupId) || Boolean(v.uploadedDataBase64 && v.uploadedFilename),
    {
      message: 'يجب اختيار نسخة من السجل أو رفع ملف نسخة احتياطية للاستعادة',
    }
  );

export const importEntityEnum = z.enum([
  'categories',
  'products',
  'suppliers',
  'customers',
  'opening_inventory',
]);

export const exportEntityEnum = z.enum([
  'products',
  'inventory',
  'sales',
  'purchases',
  'customers',
  'suppliers',
  'expenses',
  'reports',
]);

export const parseImportFileSchema = z.object({
  entityType: importEntityEnum,
  filename: z.string().trim().min(1, 'اسم الملف مطلوب').max(200),
  dataBase64: z.string().min(4, 'الملف فارغ أو غير صالح'),
});

export const previewImportSchema = z.object({
  entityType: importEntityEnum,
  filename: z.string().trim().min(1).max(200),
  dataBase64: z.string().min(4),
  columnMapping: z.record(z.string(), z.string()),
  duplicateMode: z.enum(['skip', 'update']).default('skip'),
});

export const commitImportSchema = previewImportSchema;

export type UploadStoreLogoInput = z.infer<typeof uploadStoreLogoSchema>;
export type UpdateDocumentSequenceInput = z.infer<typeof updateDocumentSequenceSchema>;
export type CreateUnitInput = z.infer<typeof createUnitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
export type CreateBackupInput = z.infer<typeof createBackupSchema>;
export type UpdateBackupScheduleInput = z.infer<typeof updateBackupScheduleSchema>;
export type InspectUploadedBackupInput = z.infer<typeof inspectUploadedBackupSchema>;
export type RestoreBackupInput = z.infer<typeof restoreBackupSchema>;
export type ParseImportFileInput = z.infer<typeof parseImportFileSchema>;
export type PreviewImportInput = z.infer<typeof previewImportSchema>;
export type CommitImportInput = z.infer<typeof commitImportSchema>;
