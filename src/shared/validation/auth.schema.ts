import { z } from 'zod';
import { evaluatePasswordPolicy } from '../utils/securityPolicy';

export const initialAdminSetupSchema = z
  .object({
    storeName: z
      .string()
      .trim()
      .min(2, 'يرجى إدخال اسم المتجر (حرفان على الأقل)')
      .max(120, 'اسم المتجر طويل جداً'),
    fullName: z
      .string()
      .trim()
      .min(2, 'يرجى إدخال الاسم الكامل للمدير')
      .max(120, 'الاسم الكامل طويل جداً'),
    username: z
      .string()
      .trim()
      .min(3, 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل')
      .max(40, 'اسم المستخدم طويل جداً')
      .regex(/^[a-zA-Z0-9._-]+$/, 'اسم المستخدم يقبل أحرفاً إنجليزية وأرقاماً ورموز (. _ -) فقط'),
    password: z
      .string()
      .min(8, 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل')
      .max(128, 'كلمة المرور طويلة جداً')
      .superRefine((val, ctx) => {
        const check = evaluatePasswordPolicy(val);
        if (!check.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: check.errors[0] ?? 'كلمة المرور لا تستوفي شروط الأمان.',
          });
        }
      }),
    confirmPassword: z.string(),
    phone: z
      .string()
      .trim()
      .max(30, 'رقم الهاتف طويل جداً')
      .optional()
      .or(z.literal('')),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'تأكيد كلمة المرور غير مطابق',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'يرجى إدخال اسم المستخدم').max(60),
  password: z.string().min(1, 'يرجى إدخال كلمة المرور').max(128),
});

export type InitialAdminSetupInput = z.infer<typeof initialAdminSetupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
