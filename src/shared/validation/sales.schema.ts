import { z } from 'zod';

export const salePaymentMethodSchema = z.enum(['cash', 'card', 'wallet', 'credit']);
export const saleRefundMethodSchema = z.enum(['cash', 'card', 'wallet', 'customer_credit']);
export const saleReturnConditionSchema = z.enum(['resalable', 'damaged']);

export const quickCustomerCreateSchema = z.object({
  nameAr: z
    .string()
    .trim()
    .min(2, 'اسم العميل مطلوب ويجب أن لا يقل عن حرفين.')
    .max(120, 'اسم العميل طويل جداً.'),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(200).optional().nullable(),
  creditLimitIqd: z.number().int().min(0, 'الحد الائتماني لا يمكن أن يكون سالباً.').default(0),
  notes: z.string().trim().max(300).optional().nullable(),
});

export type QuickCustomerCreateInput = z.infer<typeof quickCustomerCreateSchema>;

export const saleLineInputSchema = z.object({
  productId: z.number().int().positive('المنتج المحدد غير صالح.'),
  unitId: z.number().int().positive().optional().nullable(),
  barcodeSnapshot: z.string().trim().max(80).optional().nullable(),
  quantity: z.number().positive('الكمية يجب أن تكون أكبر من صفر.'),
  unitPriceIqd: z.number().int().min(0, 'سعر البيع لا يمكن أن يكون سالباً.'),
  discountIqd: z.number().int().min(0, 'خصم الصنف لا يمكن أن يكون سالباً.').default(0),
});

export type SaleLineInput = z.infer<typeof saleLineInputSchema>;

export const salePaymentInputSchema = z.object({
  paymentMethod: salePaymentMethodSchema,
  amountIqd: z.number().int().min(0, 'مبلغ الدفع لا يمكن أن يكون سالباً.'),
  referenceNumber: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(200).optional().nullable(),
});

export type SalePaymentInput = z.infer<typeof salePaymentInputSchema>;

export const saveDraftSaleSchema = z.object({
  customerId: z.number().int().positive().optional().nullable(),
  isHeld: z.boolean().default(false),
  holdLabel: z.string().trim().max(80).optional().nullable(),
  invoiceDiscountIqd: z.number().int().min(0, 'الخصم لا يمكن أن يكون سالباً.').default(0),
  taxRateBps: z
    .number()
    .int()
    .min(0, 'نسبة الضريبة لا يمكن أن تكون سالبة.')
    .max(10000, 'نسبة الضريبة لا تتجاوز 100%.')
    .default(0),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z.array(saleLineInputSchema).min(1, 'يجب إضافة منتج واحد على الأقل للفاتورة.'),
});

export type SaveDraftSaleInput = z.infer<typeof saveDraftSaleSchema>;

export const completeSaleSchema = z.object({
  draftInvoiceId: z.number().int().positive().optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(120).optional().nullable(),
  customerId: z.number().int().positive().optional().nullable(),
  invoiceDate: z.string().trim().min(10).max(32).optional(),
  invoiceDiscountIqd: z.number().int().min(0, 'الخصم لا يمكن أن يكون سالباً.').default(0),
  taxRateBps: z
    .number()
    .int()
    .min(0, 'نسبة الضريبة لا يمكن أن تكون سالبة.')
    .max(10000, 'نسبة الضريبة لا تتجاوز 100%.')
    .default(0),
  notes: z.string().trim().max(500).optional().nullable(),
  allowNegativeOverride: z.boolean().default(false),
  items: z.array(saleLineInputSchema).min(1, 'يجب إضافة منتج واحد على الأقل لإتمام البيع.'),
  payments: z.array(salePaymentInputSchema).min(1, 'يرجى تحديد طريقة دفع واحدة على الأقل.'),
});

export type CompleteSaleInput = z.infer<typeof completeSaleSchema>;

export const cancelSaleSchema = z.object({
  reasonAr: z
    .string()
    .trim()
    .min(3, 'يرجى إدخال سبب واضح لإلغاء وعكس الفاتورة (3 أحرف على الأقل).')
    .max(300, 'سبب الإلغاء طويل جداً.'),
});

export type CancelSaleInput = z.infer<typeof cancelSaleSchema>;

export const createSalesReturnItemSchema = z.object({
  salesItemId: z.number().int().positive('بند الفاتورة الأصلية غير صالح.'),
  quantity: z.number().positive('الكمية المرتجعة يجب أن تكون أكبر من صفر.'),
  itemCondition: saleReturnConditionSchema.default('resalable'),
});

export const createSalesReturnSchema = z.object({
  salesInvoiceId: z.number().int().positive('يرجى تحديد فاتورة المبيعات الأصلية.'),
  returnDate: z.string().trim().min(10).max(32).optional(),
  refundMethod: saleRefundMethodSchema.default('cash'),
  reason: z
    .string()
    .trim()
    .min(3, 'يرجى كتابة سبب المرتجع (3 أحرف على الأقل).')
    .max(300, 'سبب المرتجع طويل جداً.'),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(createSalesReturnItemSchema)
    .min(1, 'يجب تحديد صنف واحد على الأقل للمرتجع.'),
});

export type CreateSalesReturnInput = z.infer<typeof createSalesReturnSchema>;
