import type { StoreSettings } from '../types/domain';
import type { PrintingSettingsRecord } from '../types/printing';
import type { SaleInvoiceDetail } from '../types/sales';
import { formatArabicDateTime, formatIQD, formatQuantity, formatTaxRateBps } from './formatters';

// ============================================================================
// Pure ESC/POS Thermal Command & Receipt Layout Engine
// Produces standards-compliant ESC/POS command buffers isolated from React UI.
// Supports 58mm (32 cols) and 80mm (48 cols), partial/full cut, cash drawer pulse,
// duplicate indicator, discounts, tax, split payments, and large invoices.
// ============================================================================

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export interface EscPosBuildOptions {
  paperWidth: '58mm' | '80mm';
  isDuplicate: boolean;
  includeCut: boolean;
  cutMode: 'partial' | 'full';
  includeDrawerKick: boolean;
  drawerPin: 2 | 5;
  drawerPulseMs: number;
  duplicateBadgeTextAr: string;
}

export interface EscPosBuildOutput {
  bytes: Uint8Array;
  payloadBase64: string;
  columnsPerLine: number;
  previewText: string;
  includesCutCommand: boolean;
  includesDrawerKick: boolean;
}

export function getColumnsForThermalWidth(width: '58mm' | '80mm'): number {
  return width === '58mm' ? 32 : 48;
}

/** Builds standard ESC/POS cash drawer kick pulse: ESC p m t1 t2 */
export function buildCashDrawerKickBytes(pin: 2 | 5 = 2, pulseMs = 100): Uint8Array {
  const m = pin === 5 ? 1 : 0;
  const clampedMs = Math.max(20, Math.min(500, Math.round(pulseMs)));
  const t1 = Math.max(10, Math.min(255, Math.round(clampedMs / 2)));
  const t2 = Math.min(255, Math.round(t1 * 2));
  return new Uint8Array([ESC, 0x70, m, t1, t2]);
}

/** Builds ESC/POS paper cut command: GS V 66 0 (partial) or GS V 65 0 (full) */
export function buildPaperCutBytes(mode: 'partial' | 'full' = 'partial'): Uint8Array {
  return new Uint8Array([GS, 0x56, mode === 'full' ? 65 : 66, 0x00]);
}

function padKeyValueLine(rightLabel: string, leftValue: string, cols: number): string {
  const cleanRight = rightLabel.trim();
  const cleanLeft = leftValue.trim();
  const totalLen = cleanRight.length + cleanLeft.length;
  if (totalLen + 1 >= cols) {
    return `${cleanRight}: ${cleanLeft}`;
  }
  const spaces = ' '.repeat(cols - totalLen);
  return `${cleanRight}${spaces}${cleanLeft}`;
}

function centerLine(text: string, cols: number): string {
  const clean = text.trim();
  if (clean.length >= cols) return clean;
  const pad = Math.floor((cols - clean.length) / 2);
  return `${' '.repeat(pad)}${clean}`;
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildEscPosReceiptPayload(
  invoice: SaleInvoiceDetail,
  store: Pick<
    StoreSettings,
    'storeName' | 'address' | 'phone' | 'receiptHeader' | 'receiptFooter'
  >,
  printing: Pick<
    PrintingSettingsRecord,
    | 'paperWidth'
    | 'autoCutPaper'
    | 'cutMode'
    | 'showStoreAddress'
    | 'showStorePhone'
    | 'showCashier'
    | 'showCustomer'
    | 'showItemDiscounts'
    | 'showTaxBreakdown'
    | 'duplicateBadgeTextAr'
    | 'cashDrawerPin'
    | 'cashDrawerPulseMs'
  >,
  overrides?: Partial<EscPosBuildOptions>
): EscPosBuildOutput {
  const thermalWidth: '58mm' | '80mm' =
    overrides?.paperWidth ?? (printing.paperWidth === '58mm' ? '58mm' : '80mm');
  const cols = getColumnsForThermalWidth(thermalWidth);
  const isDuplicate = overrides?.isDuplicate ?? false;
  const includeCut = overrides?.includeCut ?? printing.autoCutPaper;
  const cutMode = overrides?.cutMode ?? printing.cutMode;
  const includeDrawerKick = overrides?.includeDrawerKick ?? false;
  const drawerPin = overrides?.drawerPin ?? printing.cashDrawerPin;
  const drawerPulseMs = overrides?.drawerPulseMs ?? printing.cashDrawerPulseMs;
  const duplicateLabel = overrides?.duplicateBadgeTextAr ?? printing.duplicateBadgeTextAr;

  const divider = '-'.repeat(cols);
  const thickDivider = '='.repeat(cols);

  const chunks: Uint8Array[] = [];
  const previewLines: string[] = [];

  const pushCmd = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const pushTextLine = (line: string) => {
    previewLines.push(line);
    chunks.push(utf8Bytes(line));
    chunks.push(new Uint8Array([LF]));
  };

  // Initialize printer (ESC @) + UTF-8/Arabic codepage hint
  pushCmd(ESC, 0x40);
  // Center alignment for store header
  pushCmd(ESC, 0x61, 0x01);

  if (isDuplicate) {
    pushCmd(ESC, 0x45, 0x01);
    pushTextLine(centerLine(`[ ${duplicateLabel} ]`, cols));
    pushCmd(ESC, 0x45, 0x00);
  }

  // Double-height bold store name
  pushCmd(ESC, 0x45, 0x01);
  pushCmd(GS, 0x21, 0x01);
  pushTextLine(centerLine(store.storeName || 'ماركت برو', cols));
  pushCmd(GS, 0x21, 0x00);
  pushCmd(ESC, 0x45, 0x00);

  if (store.receiptHeader) {
    pushTextLine(centerLine(store.receiptHeader, cols));
  }
  if (printing.showStoreAddress && store.address) {
    pushTextLine(centerLine(store.address, cols));
  }
  if (printing.showStorePhone && store.phone) {
    pushTextLine(centerLine(`هاتف: ${store.phone}`, cols));
  }

  // Switch to right-aligned RTL metadata block
  pushCmd(ESC, 0x61, 0x02);
  pushTextLine(thickDivider);
  pushTextLine(padKeyValueLine('رقم الفاتورة', invoice.invoiceNumber, cols));
  pushTextLine(
    padKeyValueLine('التاريخ', formatArabicDateTime(invoice.completedAt || invoice.createdAt), cols)
  );
  if (printing.showCashier) {
    pushTextLine(padKeyValueLine('الكاشير', invoice.cashierNameAr || '—', cols));
  }
  if (printing.showCustomer) {
    pushTextLine(padKeyValueLine('العميل', invoice.customerNameAr || 'عميل نقدي', cols));
  }
  pushTextLine(divider);

  // Items
  for (const item of invoice.items) {
    pushTextLine(item.productNameAr);
    const qtyPrice = `${formatQuantity(item.quantity, item.unitSymbolAr)} x ${formatIQD(item.unitPriceIqd, { showSymbol: false })}`;
    const lineTotal = formatIQD(item.lineTotalIqd);
    pushTextLine(padKeyValueLine(qtyPrice, lineTotal, cols));
    if (printing.showItemDiscounts && item.discountIqd > 0) {
      pushTextLine(padKeyValueLine('  خصم الصنف', `- ${formatIQD(item.discountIqd)}`, cols));
    }
  }

  pushTextLine(divider);
  pushTextLine(padKeyValueLine('المجموع الفرعي', formatIQD(invoice.subtotalIqd), cols));

  const totalDiscount = invoice.lineDiscountTotalIqd + invoice.discountIqd;
  if (totalDiscount > 0) {
    pushTextLine(padKeyValueLine('إجمالي الخصم', `- ${formatIQD(totalDiscount)}`, cols));
  }

  if (printing.showTaxBreakdown && invoice.taxIqd > 0) {
    pushTextLine(
      padKeyValueLine(`الضريبة (${formatTaxRateBps(invoice.taxRateBps)})`, formatIQD(invoice.taxIqd), cols)
    );
  }

  pushCmd(ESC, 0x45, 0x01);
  pushTextLine(thickDivider);
  pushTextLine(padKeyValueLine('الإجمالي النهائي', formatIQD(invoice.totalIqd), cols));
  pushTextLine(thickDivider);
  pushCmd(ESC, 0x45, 0x00);

  // Payment breakdown
  for (const payment of invoice.payments) {
    pushTextLine(padKeyValueLine(payment.paymentMethodLabelAr, formatIQD(payment.amountIqd), cols));
  }
  pushTextLine(padKeyValueLine('المبلغ المستلم', formatIQD(invoice.tenderedIqd), cols));
  if (invoice.changeIqd > 0) {
    pushTextLine(padKeyValueLine('الباقي للعميل', formatIQD(invoice.changeIqd), cols));
  }
  if (invoice.balanceDueIqd > 0) {
    pushTextLine(padKeyValueLine('المتبقي (آجل)', formatIQD(invoice.balanceDueIqd), cols));
  }

  // Footer
  pushCmd(ESC, 0x61, 0x01);
  pushTextLine(divider);
  pushTextLine(centerLine(store.receiptFooter || 'شكراً لتسوقكم معنا', cols));

  // Feed 3 lines before cut
  pushCmd(ESC, 0x64, 0x03);

  if (includeDrawerKick) {
    chunks.push(buildCashDrawerKickBytes(drawerPin, drawerPulseMs));
  }

  if (includeCut) {
    chunks.push(buildPaperCutBytes(cutMode));
  }

  const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
  const bytes = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  return {
    bytes,
    payloadBase64: toBase64(bytes),
    columnsPerLine: cols,
    previewText: previewLines.join('\n'),
    includesCutCommand: includeCut,
    includesDrawerKick: includeDrawerKick,
  };
}
