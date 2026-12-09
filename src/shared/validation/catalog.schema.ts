import { z } from 'zod';

export const createCategorySchema = z.object({
  nameAr: z
    .string()
    .trim()
    .min(2, 'اسم التصنيف يجب أن يتكون من حرفين على الأقل')
    .max(100, 'اسم التصنيف طويل جداً'),
  code: z.string().trim().max(40, 'رمز التصنيف طويل جداً').optional().nullable(),
  parentId: z.number().int().positive().optional().nullable(),
  descriptionAr: z.string().trim().max(300, 'الوصف طويل جداً').optional().nullable(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

export const updateCategorySchema = createCategorySchema.extend({
  isActive: z.boolean().optional(),
});

export const productBarcodeInputSchema = z.object({
  barcode: z
    .string()
    .trim()
    .min(3, 'الباركود يجب أن يكون 3 أحرف أو أرقام على الأقل')
    .max(64, 'الباركود طويل جداً')
    .regex(/^[^\s]+$/, 'الباركود لا يمكن أن يحتوي على مسافات'),
  unitId: z.number().int().positive().optional().nullable(),
  conversionFactor: z
    .number()
    .positive('معامل التحويل يجب أن يكون أكبر من صفر')
    .max(100000)
    .optional(),
  labelAr: z.string().trim().max(80).optional().nullable(),
  isPrimary: z.boolean().optional(),
  isInternal: z.boolean().optional(),
});

export const productUnitConversionInputSchema = z.object({
  unitId: z.number().int().positive('يرجى اختيار وحدة القياس'),
  factorToBase: z
    .number()
    .positive('معامل التحويل إلى الوحدة الأساسية يجب أن يكون أكبر من صفر')
    .max(1000000, 'قيمة معامل التحويل كبيرة جداً'),
  salePriceIqd: z
    .number()
    .int('سعر البيع يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'السعر لا يمكن أن يكون سالباً')
    .optional()
    .nullable(),
  wholesalePriceIqd: z
    .number()
    .int('سعر الجملة يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'السعر لا يمكن أن يكون سالباً')
    .optional()
    .nullable(),
  isDefaultSale: z.boolean().optional(),
});

export const createProductSchema = z.object({
  sku: z.string().trim().max(60, 'رمز المنتج طويل جداً').optional().nullable(),
  nameAr: z
    .string()
    .trim()
    .min(2, 'اسم المنتج مطلوب (حرفان على الأقل)')
    .max(160, 'اسم المنتج طويل جداً'),
  descriptionAr: z.string().trim().max(500, 'وصف المنتج طويل جداً').optional().nullable(),
  categoryId: z.number().int().positive().optional().nullable(),
  brand: z.string().trim().max(100, 'اسم العلامة التجارية طويل جداً').optional().nullable(),
  manufacturer: z.string().trim().max(120, 'اسم الشركة المصنعة طويل جداً').optional().nullable(),
  baseUnitId: z.number().int().positive('يرجى اختيار وحدة القياس الأساسية'),
  costPriceIqd: z
    .number()
    .int('سعر الشراء يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'سعر الشراء لا يمكن أن يكون سالباً'),
  salePriceIqd: z
    .number()
    .int('سعر البيع يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'سعر البيع لا يمكن أن يكون سالباً'),
  wholesalePriceIqd: z
    .number()
    .int('سعر الجملة يجب أن يكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'سعر الجملة لا يمكن أن يكون سالباً')
    .optional()
    .nullable(),
  taxRateBps: z.number().int().min(0).max(5000).optional(),
  isWeighted: z.boolean().optional(),
  trackInventory: z.boolean().optional(),
  trackExpiry: z.boolean().optional(),
  minStockQty: z.number().min(0, 'الحد الأدنى لا يمكن أن يكون سالباً').max(1000000).optional(),
  maxStockQty: z
    .number()
    .min(0, 'الحد الأقصى لا يمكن أن يكون سالباً')
    .max(1000000)
    .optional()
    .nullable(),
  reorderQty: z
    .number()
    .min(0, 'كمية إعادة الطلب لا يمكن أن تكون سالبة')
    .max(1000000)
    .optional()
    .nullable(),
  isActive: z.boolean().optional(),
  barcodes: z.array(productBarcodeInputSchema).max(20).optional(),
  unitConversions: z.array(productUnitConversionInputSchema).max(12).optional(),
  openingStock: z
    .object({
      quantity: z.number().positive('الكمية الافتتاحية يجب أن تكون أكبر من صفر'),
      unitCostIqd: z.number().int().min(0).optional(),
      batchNumber: z.string().trim().max(60).optional().nullable(),
      expiryDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'صيغة تاريخ الصلاحية غير صحيحة')
        .optional()
        .nullable(),
      notes: z.string().trim().max(240).optional().nullable(),
    })
    .optional()
    .nullable(),
});

export const updateProductSchema = createProductSchema.omit({ openingStock: true });

export const uploadProductImageSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp'], {
    message: 'يُسمح فقط بصور بصيغة PNG أو JPG أو WEBP',
  }),
  dataBase64: z.string().min(16, 'بيانات الصورة غير صالحة').max(3_000_000, 'حجم الصورة يتجاوز الحد المسموح (2 ميغابايت)'),
});

export const stockMovementInputSchema = z.object({
  productId: z.number().int().positive('يرجى اختيار المنتج'),
  movementType: z.enum([
    'opening',
    'inflow',
    'outflow',
    'adjustment_in',
    'adjustment_out',
    'damaged',
    'expired',
  ]),
  quantity: z.number().positive('الكمية يجب أن تكون أكبر من صفر').max(1_000_000),
  unitId: z.number().int().positive().optional().nullable(),
  unitCostIqd: z
    .number()
    .int('التكلفة يجب أن تكون عدداً صحيحاً بالدينار العراقي')
    .min(0, 'التكلفة لا يمكن أن تكون سالبة')
    .optional(),
  batchId: z.number().int().positive().optional().nullable(),
  batchNumber: z.string().trim().max(60).optional().nullable(),
  purchaseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'صيغة تاريخ الشراء غير صحيحة')
    .optional()
    .nullable(),
  expiryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'صيغة تاريخ الصلاحية غير صحيحة')
    .optional()
    .nullable(),
  reasonAr: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
  allowNegativeOverride: z.boolean().optional(),
});

export const createStockCountSchema = z.object({
  categoryId: z.number().int().positive().optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const updateStockCountItemsSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        countedQty: z.number().min(0, 'الكمية المجرودة لا يمكن أن تكون سالبة').max(1_000_000),
        notes: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(1, 'يجب تضمين صنف واحد على الأقل'),
});

export const approveStockCountSchema = z.object({
  allowNegativeOverride: z.boolean().optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ProductBarcodeInput = z.infer<typeof productBarcodeInputSchema>;
export type ProductUnitConversionInput = z.infer<typeof productUnitConversionInputSchema>;
export type UploadProductImageInput = z.infer<typeof uploadProductImageSchema>;
export type StockMovementInput = z.infer<typeof stockMovementInputSchema>;
export type CreateStockCountInput = z.infer<typeof createStockCountSchema>;
export type UpdateStockCountItemsInput = z.infer<typeof updateStockCountItemsSchema>;
export type ApproveStockCountInput = z.infer<typeof approveStockCountSchema>;
