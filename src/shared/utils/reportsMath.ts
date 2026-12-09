import type { ExportableReportDocument, ReportDatePreset } from '../types/reports';
import { DEFAULT_TIMEZONE, formatArabicDateTime } from './formatters';

function baghdadParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  return {
    year: Number(parts.find((p) => p.type === 'year')?.value ?? 2026),
    month: Number(parts.find((p) => p.type === 'month')?.value ?? 1),
    day: Number(parts.find((p) => p.type === 'day')?.value ?? 1),
  };
}

function toIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(year: number, month: number, day: number, deltaDays: number): string {
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return toIsoDate(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/**
 * Resolves a BI date range preset into concrete YYYY-MM-DD bounds using Asia/Baghdad calendar date.
 * Week starts on Saturday (Iraqi/Arab commercial standard).
 */
export function resolveDateRangePreset(
  preset: ReportDatePreset,
  options?: { customFrom?: string; customTo?: string; now?: Date }
): { fromDate: string; toDate: string } {
  const now = options?.now ?? new Date();
  const { year, month, day } = baghdadParts(now);
  const today = toIsoDate(year, month, day);

  switch (preset) {
    case 'today':
      return { fromDate: today, toDate: today };

    case 'yesterday': {
      const yest = addDays(year, month, day, -1);
      return { fromDate: yest, toDate: yest };
    }

    case 'this_week': {
      // Saturday = 6 in JS getUTCDay()
      const utcToday = new Date(Date.UTC(year, month - 1, day));
      const dow = utcToday.getUTCDay(); // 0=Sun..6=Sat
      const daysSinceSaturday = (dow + 1) % 7;
      return {
        fromDate: addDays(year, month, day, -daysSinceSaturday),
        toDate: today,
      };
    }

    case 'this_month':
      return {
        fromDate: toIsoDate(year, month, 1),
        toDate: today,
      };

    case 'prev_month': {
      const firstOfPrev = new Date(Date.UTC(year, month - 2, 1));
      const lastOfPrev = new Date(Date.UTC(year, month - 1, 0));
      return {
        fromDate: toIsoDate(
          firstOfPrev.getUTCFullYear(),
          firstOfPrev.getUTCMonth() + 1,
          firstOfPrev.getUTCDate()
        ),
        toDate: toIsoDate(
          lastOfPrev.getUTCFullYear(),
          lastOfPrev.getUTCMonth() + 1,
          lastOfPrev.getUTCDate()
        ),
      };
    }

    case 'this_year':
      return {
        fromDate: toIsoDate(year, 1, 1),
        toDate: today,
      };

    case 'custom':
    default: {
      const from = options?.customFrom?.trim() || toIsoDate(year, month, 1);
      const to = options?.customTo?.trim() || today;
      return from <= to ? { fromDate: from, toDate: to } : { fromDate: to, toDate: from };
    }
  }
}

export function computeAverageInvoiceValue(
  netSalesIqd: number,
  completedInvoicesCount: number
): number {
  if (!Number.isFinite(completedInvoicesCount) || completedInvoicesCount <= 0) {
    return 0;
  }
  return Math.round(netSalesIqd / completedInvoicesCount);
}

/**
 * Classifies product movement velocity during a reporting period:
 * - dead: stock on hand > 0 and 0 units sold in period
 * - fast: >= 10 units sold (or turnover >= 0.5x current stock when sold >= 5)
 * - slow: > 0 sold, < 3 units sold and stock on hand > 0
 * - normal: everything else
 */
export function classifyInventoryVelocity(
  soldQty: number,
  currentStockQty: number
): { status: 'fast' | 'normal' | 'slow' | 'dead'; labelAr: string } {
  const sold = Math.max(0, Number(soldQty || 0));
  const stock = Math.max(0, Number(currentStockQty || 0));

  if (sold === 0 && stock > 0) {
    return { status: 'dead', labelAr: 'راكد (بدون حركة بيع)' };
  }
  if (sold >= 10 || (sold >= 5 && stock > 0 && sold / stock >= 0.5)) {
    return { status: 'fast', labelAr: 'سريع الحركة' };
  }
  if (sold > 0 && sold < 3 && stock > 0) {
    return { status: 'slow', labelAr: 'بطيء الحركة' };
  }
  return { status: 'normal', labelAr: 'متوسط الحركة' };
}

/**
 * Prevents spreadsheet formula injection (CSV/Excel DDE attacks) by neutralizing leading
 * formula characters (=, +, -, @, tab, CR) on non-numeric strings.
 */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvField(raw: string | number | null | undefined): string {
  const safe = sanitizeSpreadsheetCell(raw);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function escapeHtml(raw: string | number | null | undefined): string {
  return sanitizeSpreadsheetCell(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a UTF-8 BOM CSV string with store header, report metadata, date range,
 * generation timestamp, table columns/rows, and totals row — compatible with Arabic Excel.
 */
export function buildCsvContent(doc: ExportableReportDocument): string {
  const lines: string[] = [];
  const generatedLabel = formatArabicDateTime(doc.generatedAtIso, DEFAULT_TIMEZONE);

  lines.push([escapeCsvField('اسم المتجر'), escapeCsvField(doc.storeName)].join(','));
  if (doc.storePhone) {
    lines.push([escapeCsvField('هاتف المتجر'), escapeCsvField(doc.storePhone)].join(','));
  }
  if (doc.storeAddress) {
    lines.push([escapeCsvField('عنوان المتجر'), escapeCsvField(doc.storeAddress)].join(','));
  }
  lines.push([escapeCsvField('عنوان التقرير'), escapeCsvField(doc.reportTitleAr)].join(','));
  lines.push(
    [escapeCsvField('الفترة الزمنية'), escapeCsvField(`من ${doc.fromDate} إلى ${doc.toDate}`)].join(
      ','
    )
  );
  if (doc.filterSummaryAr) {
    lines.push([escapeCsvField('الفلاتر المطبقة'), escapeCsvField(doc.filterSummaryAr)].join(','));
  }
  lines.push([escapeCsvField('تاريخ ووقت الإصدار'), escapeCsvField(generatedLabel)].join(','));
  lines.push('');

  if (doc.summaryPairs.length > 0) {
    lines.push([escapeCsvField('ملخص المؤشرات'), escapeCsvField('القيمة')].join(','));
    for (const pair of doc.summaryPairs) {
      lines.push([escapeCsvField(pair.labelAr), escapeCsvField(pair.valueText)].join(','));
    }
    lines.push('');
  }

  lines.push(doc.columns.map((c) => escapeCsvField(c.headerAr)).join(','));
  for (const row of doc.rows) {
    lines.push(doc.columns.map((c) => escapeCsvField(row[c.key] ?? '')).join(','));
  }
  if (doc.totalsRow) {
    lines.push(doc.columns.map((c) => escapeCsvField(doc.totalsRow?.[c.key] ?? '')).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * Generates a self-contained RTL Arabic Excel-compatible workbook (.xls) with
 * store info, report title, date range, timestamp, KPI summary, data table, and totals.
 */
export function buildExcelHtmlWorkbook(doc: ExportableReportDocument): string {
  const generatedLabel = formatArabicDateTime(doc.generatedAtIso, DEFAULT_TIMEZONE);
  const colSpan = Math.max(2, doc.columns.length);

  const summaryRowsHtml = doc.summaryPairs
    .map(
      (p) =>
        `<tr><th style="background:#F1F5F9;text-align:right;padding:6px;border:1px solid #CBD5E1;">${escapeHtml(
          p.labelAr
        )}</th><td colspan="${colSpan - 1}" style="text-align:right;padding:6px;border:1px solid #CBD5E1;font-weight:bold;">${escapeHtml(
          p.valueText
        )}</td></tr>`
    )
    .join('');

  const headersHtml = doc.columns
    .map(
      (c) =>
        `<th style="background:#0B1F3A;color:#FFFFFF;text-align:right;padding:8px;border:1px solid #0B1F3A;">${escapeHtml(
          c.headerAr
        )}</th>`
    )
    .join('');

  const dataRowsHtml = doc.rows
    .map(
      (row, idx) =>
        `<tr style="background:${idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'};">${doc.columns
          .map(
            (c) =>
              `<td style="text-align:${c.isNumeric ? 'left' : 'right'};padding:6px;border:1px solid #CBD5E1;">${escapeHtml(
                row[c.key] ?? ''
              )}</td>`
          )
          .join('')}</tr>`
    )
    .join('');

  const totalsHtml = doc.totalsRow
    ? `<tr style="background:#E6F7F5;font-weight:bold;">${doc.columns
        .map(
          (c) =>
            `<td style="text-align:${c.isNumeric ? 'left' : 'right'};padding:8px;border:1px solid #0D9488;">${escapeHtml(
              doc.totalsRow?.[c.key] ?? ''
            )}</td>`
        )
        .join('')}</tr>`
    : '';

  return `\uFEFF<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" dir="rtl" lang="ar">
<head>
<meta charset="UTF-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>تقرير ماركت برو</x:Name><x:WorksheetOptions><x:DisplayRightToLeft/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>body{font-family:Tahoma,Arial,sans-serif;direction:rtl;} table{border-collapse:collapse;width:100%;}</style>
</head>
<body>
<table>
  <tr><th colspan="${colSpan}" style="background:#0B1F3A;color:#FFFFFF;font-size:16px;padding:10px;text-align:right;">${escapeHtml(
    doc.storeName
  )} — ${escapeHtml(doc.reportTitleAr)}</th></tr>
  <tr><td colspan="${colSpan}" style="padding:6px;border:1px solid #CBD5E1;text-align:right;">الفترة: من ${escapeHtml(
    doc.fromDate
  )} إلى ${escapeHtml(doc.toDate)} | تاريخ الإصدار: ${escapeHtml(generatedLabel)}${
    doc.storePhone ? ` | الهاتف: ${escapeHtml(doc.storePhone)}` : ''
  }${doc.storeAddress ? ` | العنوان: ${escapeHtml(doc.storeAddress)}` : ''}</td></tr>
  ${
    doc.filterSummaryAr
      ? `<tr><td colspan="${colSpan}" style="padding:6px;border:1px solid #CBD5E1;text-align:right;">الفلاتر المطبقة: ${escapeHtml(
          doc.filterSummaryAr
        )}</td></tr>`
      : ''
  }
  ${summaryRowsHtml}
  <tr><td colspan="${colSpan}" style="height:10px;"></td></tr>
  <tr>${headersHtml}</tr>
  ${dataRowsHtml}
  ${totalsHtml}
</table>
</body>
</html>`;
}
