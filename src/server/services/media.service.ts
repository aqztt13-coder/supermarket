import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UploadProductImageInput } from '../../shared/validation/catalog.schema';
import { assertConfinedPath, type DataPaths } from '../config/paths';
import { AuthServiceError } from './auth.service';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

const EXT_BY_MIME: Record<UploadProductImageInput['mimeType'], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

function verifyMagicBytes(buffer: Buffer, mimeType: UploadProductImageInput['mimeType']): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export class LocalMediaService {
  constructor(private readonly paths: DataPaths) {}

  public saveProductImage(input: UploadProductImageInput): string {
    const cleanedBase64 = input.dataBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
    const buffer = Buffer.from(cleanedBase64, 'base64');

    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new AuthServiceError(
        'حجم الصورة يجب ألا يتجاوز 2 ميغابايت.',
        400,
        'IMAGE_TOO_LARGE'
      );
    }

    if (!verifyMagicBytes(buffer, input.mimeType)) {
      throw new AuthServiceError(
        'محتوى ملف الصورة غير مطابق للصيغة المسموح بها (PNG أو JPG أو WEBP).',
        400,
        'INVALID_IMAGE_CONTENT'
      );
    }

    fs.mkdirSync(this.paths.mediaProductsDir, { recursive: true });
    const ext = EXT_BY_MIME[input.mimeType];
    const filename = `${crypto.randomUUID()}.${ext}`;
    const fullPath = assertConfinedPath(this.paths.mediaProductsDir, filename);

    fs.writeFileSync(fullPath, buffer);
    return filename;
  }

  public resolveProductImageFile(filename: string): { fullPath: string; contentType: string } | null {
    if (!/^[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename)) {
      return null;
    }
    const ext = path.extname(filename).slice(1).toLowerCase();
    const contentType = MIME_BY_EXT[ext];
    if (!contentType) {
      return null;
    }
    const fullPath = assertConfinedPath(this.paths.mediaProductsDir, filename);
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return { fullPath, contentType };
  }

  public deleteProductImage(filename: string | null | undefined): void {
    if (!filename || !/^[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename)) {
      return;
    }
    try {
      const fullPath = assertConfinedPath(this.paths.mediaProductsDir, filename);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Ignore cleanup errors for already-removed local media files
    }
  }

  public saveExpenseAttachment(input: {
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
    dataBase64: string;
    originalName?: string | null;
  }): { filename: string; originalName: string; mimeType: string } {
    const maxBytes = 4 * 1024 * 1024; // 4 MB
    const cleanedBase64 = input.dataBase64.replace(
      /^data:(?:image\/[a-z+]+|application\/pdf);base64,/i,
      ''
    );
    const buffer = Buffer.from(cleanedBase64, 'base64');

    if (buffer.length === 0 || buffer.length > maxBytes) {
      throw new AuthServiceError(
        'حجم مرفق المصروف يجب ألا يتجاوز 4 ميغابايت.',
        400,
        'ATTACHMENT_TOO_LARGE'
      );
    }

    const isPdf =
      input.mimeType === 'application/pdf' &&
      buffer.length >= 4 &&
      buffer.subarray(0, 4).toString('ascii') === '%PDF';
    const isImage =
      input.mimeType !== 'application/pdf' && verifyMagicBytes(buffer, input.mimeType);

    if (!isPdf && !isImage) {
      throw new AuthServiceError(
        'محتوى المرفق غير مطابق للصيغ المسموح بها (PDF أو PNG أو JPG أو WEBP).',
        400,
        'INVALID_ATTACHMENT_CONTENT'
      );
    }

    const extMap: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
    };
    const ext = extMap[input.mimeType];
    fs.mkdirSync(this.paths.mediaExpensesDir, { recursive: true });
    const filename = `${crypto.randomUUID()}.${ext}`;
    const fullPath = assertConfinedPath(this.paths.mediaExpensesDir, filename);

    fs.writeFileSync(fullPath, buffer);
    const safeOriginal =
      input.originalName?.trim().replace(/[^\u0600-\u06FFa-zA-Z0-9._\-\s]/g, '').slice(0, 120) ||
      filename;

    return {
      filename,
      originalName: safeOriginal,
      mimeType: input.mimeType,
    };
  }

  public resolveExpenseAttachmentFile(
    filename: string
  ): { fullPath: string; contentType: string } | null {
    if (!/^[a-f0-9-]+\.(png|jpg|webp|pdf)$/i.test(filename)) {
      return null;
    }
    const ext = path.extname(filename).slice(1).toLowerCase();
    const contentType = ext === 'pdf' ? 'application/pdf' : MIME_BY_EXT[ext];
    if (!contentType) {
      return null;
    }
    const fullPath = assertConfinedPath(this.paths.mediaExpensesDir, filename);
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return { fullPath, contentType };
  }

  public deleteExpenseAttachment(filename: string | null | undefined): void {
    if (!filename || !/^[a-f0-9-]+\.(png|jpg|webp|pdf)$/i.test(filename)) {
      return;
    }
    try {
      const fullPath = assertConfinedPath(this.paths.mediaExpensesDir, filename);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  public saveStoreLogo(input: {
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    dataBase64: string;
  }): string {
    const cleanedBase64 = input.dataBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
    const buffer = Buffer.from(cleanedBase64, 'base64');

    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new AuthServiceError(
        'حجم شعار المتجر يجب ألا يتجاوز 2 ميغابايت.',
        400,
        'LOGO_TOO_LARGE'
      );
    }

    if (!verifyMagicBytes(buffer, input.mimeType)) {
      throw new AuthServiceError(
        'محتوى ملف الشعار غير مطابق للصيغ المسموح بها (PNG أو JPG أو WEBP).',
        400,
        'INVALID_LOGO_CONTENT'
      );
    }

    fs.mkdirSync(this.paths.mediaStoreDir, { recursive: true });
    const ext = EXT_BY_MIME[input.mimeType];
    const filename = `${crypto.randomUUID()}.${ext}`;
    const fullPath = assertConfinedPath(this.paths.mediaStoreDir, filename);

    fs.writeFileSync(fullPath, buffer);
    return filename;
  }

  public resolveStoreLogoFile(filename: string): { fullPath: string; contentType: string } | null {
    if (!/^[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename)) {
      return null;
    }
    const ext = path.extname(filename).slice(1).toLowerCase();
    const contentType = MIME_BY_EXT[ext];
    if (!contentType) {
      return null;
    }
    const fullPath = assertConfinedPath(this.paths.mediaStoreDir, filename);
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return { fullPath, contentType };
  }

  public deleteStoreLogo(filename: string | null | undefined): void {
    if (!filename || !/^[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename)) {
      return;
    }
    try {
      const fullPath = assertConfinedPath(this.paths.mediaStoreDir, filename);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}
