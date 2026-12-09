import type { ReceiptPaperWidth } from './domain';

export type ReceiptFontSize = 'small' | 'normal' | 'large';
export type ThermalCutMode = 'partial' | 'full';
export type CashDrawerTriggerMode = 'on_cash_sale' | 'manual_only' | 'disabled';
export type ScannerSuffixKey = 'Enter' | 'Tab';
export type RetailBarcodeFormat = 'EAN13' | 'EAN8' | 'CODE128';

export type PrintJobType =
  | 'receipt'
  | 'return_receipt'
  | 'barcode_label'
  | 'test_page'
  | 'cash_drawer';

export type PrintExecutionMode =
  | 'electron_silent'
  | 'electron_escpos'
  | 'browser_print'
  | 'browser_preview';

export type PrintJobStatus = 'completed' | 'previewed' | 'failed';

export type HardwareDeviceType =
  | 'receipt_printer'
  | 'label_printer'
  | 'barcode_scanner'
  | 'cash_drawer'
  | 'electron_bridge';

export type HardwareLogSeverity = 'info' | 'warning' | 'error';

export interface PrintingSettingsRecord {
  id: number;
  receiptPrinterName: string | null;
  labelPrinterName: string | null;
  paperWidth: ReceiptPaperWidth;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  fontSize: ReceiptFontSize;
  autoPrintAfterSale: boolean;
  autoCutPaper: boolean;
  cutMode: ThermalCutMode;
  copiesCount: number;
  showLogo: boolean;
  showStoreAddress: boolean;
  showStorePhone: boolean;
  showCashier: boolean;
  showCustomer: boolean;
  showItemDiscounts: boolean;
  showTaxBreakdown: boolean;
  showInvoiceBarcode: boolean;
  duplicateBadgeTextAr: string;
  cashDrawerEnabled: boolean;
  cashDrawerTrigger: CashDrawerTriggerMode;
  cashDrawerPin: 2 | 5;
  cashDrawerPulseMs: number;
  scannerEnabled: boolean;
  scannerSuffix: ScannerSuffixKey;
  scannerMaxIntervalMs: number;
  labelWidthMm: number;
  labelHeightMm: number;
  labelColumns: number;
  labelGapMm: number;
  labelShowStoreName: boolean;
  labelShowProductName: boolean;
  labelShowPrice: boolean;
  labelShowBarcodeNumber: boolean;
  defaultBarcodeFormat: RetailBarcodeFormat;
  internalBarcodePrefix: string;
  updatedAt: string;
}

export interface PrintJobRecord {
  id: number;
  jobType: PrintJobType;
  referenceType: string | null;
  referenceId: number | null;
  referenceNumber: string | null;
  printerName: string | null;
  paperWidth: string | null;
  copies: number;
  isDuplicate: boolean;
  copySequence: number;
  mode: PrintExecutionMode;
  status: PrintJobStatus;
  errorCode: string | null;
  errorMessageAr: string | null;
  createdBy: number | null;
  createdByName: string;
  createdAt: string;
}

export interface HardwareLogRecord {
  id: number;
  deviceType: HardwareDeviceType;
  deviceName: string | null;
  severity: HardwareLogSeverity;
  eventCode: string;
  messageAr: string;
  details: Record<string, unknown> | null;
  relatedInvoiceNumber: string | null;
  createdBy: number | null;
  createdByName: string;
  createdAt: string;
}

export interface GeneratedInternalBarcodeResponse {
  barcode: string;
  format: RetailBarcodeFormat;
  isUnique: boolean;
  attachedToProductId: number | null;
  attachedProductNameAr: string | null;
  preservedManufacturerBarcodesCount: number;
}

export interface EscPosReceiptPayloadResponse {
  invoiceNumber: string;
  paperWidth: '58mm' | '80mm';
  columnsPerLine: number;
  isDuplicate: boolean;
  includesCutCommand: boolean;
  includesDrawerKick: boolean;
  byteLength: number;
  payloadBase64: string;
  previewText: string;
}

export interface LabelPrintQueueItem {
  id: string;
  productId: number;
  productNameAr: string;
  sku: string;
  barcode: string;
  format: RetailBarcodeFormat;
  salePriceIqd: number;
  unitSymbolAr: string;
  quantity: number;
}

export interface SystemPrinterInfo {
  name: string;
  displayName: string;
  description: string;
  status: number;
  isDefault: boolean;
}

export interface DesktopBridgeResult<T = undefined> {
  ok: boolean;
  mode: PrintExecutionMode;
  data?: T;
  errorCode?: string;
  errorMessageAr?: string;
}

export interface MarketProDesktopBridge {
  getRuntimeInfo: () => Promise<{
    isDesktop: boolean;
    platform: string;
    appVersion: string;
    dataDirectory: string;
    bridgeVersion?: string;
    capabilities?: {
      silentPrint: boolean;
      rawEscPos: boolean;
      cashDrawer: boolean;
      printerEnumeration: boolean;
    };
  }>;
  listPrinters?: () => Promise<DesktopBridgeResult<SystemPrinterInfo[]>>;
  printHtml?: (payload: {
    html: string;
    printerName?: string | null;
    paperWidthMm: number;
    paperHeightMm?: number;
    silent?: boolean;
    copies?: number;
  }) => Promise<DesktopBridgeResult>;
  printRawEscPos?: (payload: {
    printerName: string;
    payloadBase64: string;
    jobTitle: string;
  }) => Promise<DesktopBridgeResult>;
  openCashDrawer?: (payload: {
    printerName: string;
    pin: 2 | 5;
    pulseMs: number;
  }) => Promise<DesktopBridgeResult>;
  getHardwareStatus?: () => Promise<
    DesktopBridgeResult<{
      isDesktop: boolean;
      platform: string;
      printersCount: number;
      printers: SystemPrinterInfo[];
      escPosServiceReady: boolean;
    }>
  >;
}

declare global {
  interface Window {
    marketProDesktop?: MarketProDesktopBridge;
  }
}
