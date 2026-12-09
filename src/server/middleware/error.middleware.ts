import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AuthServiceError } from '../services/auth.service';

export function errorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AuthServiceError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  if (err instanceof ZodError) {
    const details: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || 'general';
      if (!details[key]) {
        details[key] = issue.message;
      }
    }
    res.status(400).json({
      error: err.issues[0]?.message || 'يرجى التحقق من صحة البيانات المدخلة.',
      code: 'VALIDATION_ERROR',
      details,
    });
    return;
  }

  const safeMessage =
    err instanceof Error
      ? err.message.replace(/(password|token|secret|authorization)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
      : 'Unexpected server error';
  console.error('[MarketPro Server Error]:', err instanceof Error ? err.name : 'Error', safeMessage);
  res.status(500).json({
    error: 'حدث خطأ داخلي غير متوقع في الخادم المحلي.',
    code: 'INTERNAL_SERVER_ERROR',
  });
}
