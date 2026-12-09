import type { ApiErrorPayload } from '../../shared/types/domain';

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly details?: Record<string, string>
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export async function apiRequest<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
  }
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options?.method ?? 'GET',
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options?.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiClientError('تعذر الاتصال بالخادم المحلي. يرجى التأكد من تشغيل التطبيق.', 0, 'NETWORK_ERROR');
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? ((await response.json()) as unknown) : null;

  if (!response.ok) {
    const errPayload = (payload ?? {}) as Partial<ApiErrorPayload>;
    throw new ApiClientError(
      errPayload.error || 'تعذر تنفيذ الطلب. يرجى المحاولة مرة أخرى.',
      response.status,
      errPayload.code,
      errPayload.details
    );
  }

  return payload as T;
}

export async function apiDownloadBlob(
  path: string,
  fallbackFilename: string
): Promise<{ blob: Blob; filename: string }> {
  const headers: Record<string, string> = {};
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: 'GET',
      headers,
    });
  } catch {
    throw new ApiClientError('تعذر تنزيل الملف من الخادم المحلي.', 0, 'NETWORK_ERROR');
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const errPayload = (await response.json()) as Partial<ApiErrorPayload>;
      throw new ApiClientError(
        errPayload.error || 'تعذر تنزيل الملف المطلوب.',
        response.status,
        errPayload.code
      );
    }
    throw new ApiClientError('تعذر تنزيل الملف المطلوب.', response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;

  return { blob, filename };
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
