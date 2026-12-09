export const DEFAULT_CURRENCY_CODE = 'IQD';
export const DEFAULT_CURRENCY_SYMBOL_AR = 'د.ع';
export const DEFAULT_TIMEZONE = 'Asia/Baghdad';

/**
 * Formats an integer monetary amount (in smallest Iraqi Dinar unit, where 1 IQD = 1 unit).
 * Uses Latin digits with clean grouping for fast commercial cashier scanning.
 */
export function formatIQD(
  amountInteger: number,
  options?: { showSymbol?: boolean; symbol?: string } | string
): string {
  const safeInt = Number.isFinite(amountInteger) ? Math.trunc(amountInteger) : 0;
  const formatted = new Intl.NumberFormat('ar-IQ', {
    numberingSystem: 'latn',
    maximumFractionDigits: 0,
  }).format(safeInt);

  const opts = typeof options === 'string' ? { symbol: options } : options;
  const showSymbol = opts?.showSymbol ?? true;
  if (!showSymbol) {
    return formatted;
  }
  const symbol = opts?.symbol ?? DEFAULT_CURRENCY_SYMBOL_AR;
  return `${formatted} ${symbol}`;
}

/**
 * Formats integer or decimal numbers using Latin digits with clean grouping.
 */
export function formatNumber(value: number, maxFractionDigits = 3): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('ar-IQ', {
    numberingSystem: 'latn',
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  }).format(safe);
}

/**
 * Parses a numeric currency input string into a safe integer smallest unit.
 * Rejects fractional/invalid amounts for integer-stored IQD values.
 */
export function parseIQDToInteger(raw: string): number | null {
  const cleaned = raw.trim().replace(/[,\s٬،]/g, '');
  if (!/^-?\d+$/.test(cleaned)) {
    return null;
  }
  const value = Number.parseInt(cleaned, 10);
  if (!Number.isSafeInteger(value)) {
    return null;
  }
  return value;
}

/**
 * Formats integer or decimal quantities (e.g. weighted produce like 0.750 kg).
 */
export function formatQuantity(quantity: number, unitLabelAr?: string): string {
  const safeQty = Number.isFinite(quantity) ? quantity : 0;
  const isWhole = Math.abs(safeQty - Math.trunc(safeQty)) < 1e-9;
  const formatted = new Intl.NumberFormat('ar-IQ', {
    numberingSystem: 'latn',
    minimumFractionDigits: isWhole ? 0 : 1,
    maximumFractionDigits: 3,
  }).format(safeQty);
  return unitLabelAr ? `${formatted} ${unitLabelAr}` : formatted;
}

/**
 * Formats basis points (e.g. 0 -> "0%", 500 -> "5%", 1250 -> "12.5%").
 */
export function formatTaxRateBps(bps: number): string {
  const safeBps = Number.isFinite(bps) ? Math.max(0, Math.min(10000, Math.trunc(bps))) : 0;
  const percent = safeBps / 100;
  const formatted = new Intl.NumberFormat('ar-IQ', {
    numberingSystem: 'latn',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(percent);
  return `${formatted}%`;
}

/**
 * Formats a date using Gregorian calendar localized in Arabic for Asia/Baghdad.
 */
export function formatArabicGregorianDate(
  input: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('ar-IQ', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

/**
 * Formats short Gregorian date (DD/MM/YYYY) localized in Arabic for tables.
 */
export function formatArabicShortDate(
  input: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const date =
    typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())
      ? new Date(`${input.trim()}T12:00:00Z`)
      : typeof input === 'string'
        ? new Date(input)
        : input;
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('ar-IQ', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatArabicDate(
  input: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  return formatArabicShortDate(input, timeZone);
}

/**
 * Formats Baghdad local time in Arabic 12-hour format with clear صباحاً/مساءً indicator.
 */
export function formatBaghdadTime(
  input: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('ar-IQ', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatArabicDateTime(
  input: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('ar-IQ', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function normalizeSearchQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 80);
}
