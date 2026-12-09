import { z } from 'zod';
import { evaluatePasswordPolicy } from '../utils/securityPolicy';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل')
  .max(40, 'اسم المستخدم طويل جداً')
  .regex(/^[a-zA-Z0-9._-]+$/, 'اسم المستخدم يقبل أحرفاً إنجليزية وأرقاماً ورموز (. _ -) فقط');

export const strongPasswordSchema = z
  .string()
  .min(8, 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل')
  .max(128, 'كلمة المرور طويلة جداً')
  .superRefine((val, ctx) => {
    const result = evaluatePasswordPolicy(val);
    if (!result.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: result.errors[0] ?? 'كلمة المرور لا تستوفي شروط الأمان.',
      });
    }
  });

const optionalText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `الحد الأقصى هو ${maxLen} حرفاً`)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const createUserSchema = z.object({
  username: usernameSchema,
  fullName: z
    .string()
    .trim()
    .min(2, 'الاسم الكامل يجب أن يكون حرفين على الأقل')
    .max(120, 'الاسم الكامل طويل جداً'),
  email: z
    .string()
    .trim()
    .email('صيغة البريد الإلكتروني غير صحيحة')
    .max(120)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v && v.length > 0 ? v : null)),
  phone: optionalText(30),
  roleId: z.number().int().positive('يرجى اختيار الدور الوظيفي'),
  password: strongPasswordSchema,
  isActive: z.boolean().optional().default(true),
  mustChangePassword: z.boolean().optional().default(false),
});

export const updateUserSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'الاسم الكامل يجب أن يكون حرفين على الأقل')
    .max(120, 'الاسم الكامل طويل جداً'),
  email: z
    .string()
    .trim()
    .email('صيغة البريد الإلكتروني غير صحيحة')
    .max(120)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v && v.length > 0 ? v : null)),
  phone: optionalText(30),
  roleId: z.number().int().positive('يرجى اختيار الدور الوظيفي'),
});

export const setUserStatusSchema = z.object({
  isActive: z.boolean(),
  reasonAr: optionalText(250),
});

export const resetUserPasswordSchema = z.object({
  newPassword: strongPasswordSchema,
  confirmAdminPassword: z.string().min(1).max(128).optional(),
  mustChangePassword: z.boolean().optional().default(false),
});

export const changeOwnPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'يرجى إدخال كلمة المرور الحالية').max(128),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'تأكيد كلمة المرور الجديدة غير مطابق',
    path: ['confirmPassword'],
  });

export const adminRecoverySchema = z
  .object({
    username: z.string().trim().min(1, 'يرجى إدخال اسم مستخدم مدير النظام').max(60),
    recoveryKey: z
      .string()
      .trim()
      .min(8, 'يرجى إدخال مفتاح الاستعادة الصحيح')
      .max(120),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'تأكيد كلمة المرور الجديدة غير مطابق',
    path: ['confirmPassword'],
  });

export const rotateRecoveryKeySchema = z.object({
  currentPassword: z.string().min(1, 'يرجى إدخال كلمة مرور المدير الحالية للتأكيد').max(128),
});

export const createRoleSchema = z.object({
  nameAr: z
    .string()
    .trim()
    .min(2, 'اسم الدور الوظيفي يجب أن يكون حرفين على الأقل')
    .max(80, 'اسم الدور طويل جداً'),
  descriptionAr: optionalText(250),
  permissionCodes: z.array(z.string().trim().min(1)).default([]),
});

export const updateRoleSchema = z.object({
  nameAr: z
    .string()
    .trim()
    .min(2, 'اسم الدور الوظيفي يجب أن يكون حرفين على الأقل')
    .max(80, 'اسم الدور طويل جداً'),
  descriptionAr: optionalText(250),
  permissionCodes: z.array(z.string().trim().min(1)),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type SetUserStatusInput = z.infer<typeof setUserStatusSchema>;
export type ResetUserPasswordInput = z.infer<typeof resetUserPasswordSchema>;
export type ChangeOwnPasswordInput = z.infer<typeof changeOwnPasswordSchema>;
export type AdminRecoveryInput = z.infer<typeof adminRecoverySchema>;
export type RotateRecoveryKeyInput = z.infer<typeof rotateRecoveryKeySchema>;
export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
