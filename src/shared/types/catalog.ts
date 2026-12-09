import type { ExpiryClassification } from '../utils/inventoryMath';

export interface UnitRecord {
  id: number;
  code: string;
  nameAr: string;
  symbolAr: string;
  allowsDecimal: boolean;
  isActive: boolean;
}

export interface CategoryRecord {
  id: number;
  parentId: number | null;
  parentNameAr: string | null;
  code: string | null;
  nameAr: string;
  descriptionAr: string | null;
  sortOrder: number;
  isActive: boolean;
  archivedAt: string | null;
  productsCount: number;
  childrenCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductBarcodeRecord {
  id: number;
  productId: number;
  barcode: string;
  unitId: number | null;
  unitNameAr: string | null;
  unitSymbolAr: string | null;
  conversionFactor: number;
  labelAr: string | null;
  isPrimary: boolean;
  isInternal: boolean;
  createdAt: string;
}

export interface ProductUnitConversionRecord {
  id: number;
  productId: number;
  unitId: number;
  unitCode: string;
  unitNameAr: string;
  unitSymbolAr: string;
  allowsDecimal: boolean;
  factorToBase: number;
  salePriceIqd: number | null;
  wholesalePriceIqd: number | null;
  isDefaultSale: boolean;
}

export type StockHealthStatus = 'ok' | 'low' | 'out' | 'overstock' | 'untracked';

export interface ProductListItem {
  id: number;
  sku: string;
  nameAr: string;
  descriptionAr: string | null;
  categoryId: number | null;
  categoryNameAr: string | null;
  brand: string | null;
  manufacturer: string | null;
  baseUnitId: number;
  baseUnitNameAr: string;
  baseUnitSymbolAr: string;
  baseUnitAllowsDecimal: boolean;
  costPriceIqd: number;
  weightedAvgCostIqd: number;
  salePriceIqd: number;
  wholesalePriceIqd: number | null;
  taxRateBps: number;
  profitIqd: number;
  profitMarginPercent: number;
  isWeighted: boolean;
  trackInventory: boolean;
  trackExpiry: boolean;
  currentStockQty: number;
  minStockQty: number;
  maxStockQty: number | null;
  reorderQty: number | null;
  stockValueIqd: number;
  stockStatus: StockHealthStatus;
  imageUrl: string | null;
  primaryBarcode: string | null;
  barcodesCount: number;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductBatchRecord {
  id: number;
  productId: number;
  productNameAr: string;
  productSku: string;
  baseUnitSymbolAr: string;
  batchNumber: string;
  purchaseDate: string;
  expiryDate: string | null;
  unitCostIqd: number;
  initialQty: number;
  remainingQty: number;
  remainingValueIqd: number;
  status: 'active' | 'depleted' | 'expired' | 'damaged';
  expiryStatus: ExpiryClassification;
  daysRemaining: number | null;
  notes: string | null;
  createdAt: string;
}

export type StockMovementType =
  | 'opening'
  | 'purchase'
  | 'inflow'
  | 'sale'
  | 'outflow'
  | 'return'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'count_variance'
  | 'damaged'
  | 'expired';

export interface StockMovementRecord {
  id: number;
  productId: number;
  productNameAr: string;
  productSku: string;
  baseUnitSymbolAr: string;
  batchId: number | null;
  batchNumber: string | null;
  movementType: StockMovementType;
  movementLabelAr: string;
  unitId: number | null;
  unitSymbolAr: string | null;
  conversionFactor: number;
  enteredQuantity: number;
  quantityDelta: number;
  quantityAfter: number;
  unitCostIqd: number;
  totalCostIqd: number;
  adminOverride: boolean;
  reasonAr: string | null;
  notes: string | null;
  actorName: string;
  createdAt: string;
}

export interface ProductDetailRecord extends ProductListItem {
  barcodes: ProductBarcodeRecord[];
  unitConversions: ProductUnitConversionRecord[];
  batches: ProductBatchRecord[];
  recentMovements: StockMovementRecord[];
}

export interface CategoryValuationItem {
  categoryId: number | null;
  categoryNameAr: string;
  productsCount: number;
  totalUnits: number;
  costValuationIqd: number;
  retailValuationIqd: number;
}

export interface InventoryOverviewResponse {
  totalActiveProducts: number;
  trackedProductsCount: number;
  totalStockUnits: number;
  totalCostValuationIqd: number;
  totalRetailValuationIqd: number;
  estimatedProfitPotentialIqd: number;
  lowStockCount: number;
  outOfStockCount: number;
  overstockCount: number;
  expiredBatchesCount: number;
  expiringSoonBatchesCount: number;
  expiryAlertDays: number;
  valuationByCategory: CategoryValuationItem[];
  lowStockProducts: ProductListItem[];
}

export interface InventoryAlertsResponse {
  expiryAlertDays: number;
  expiredBatches: ProductBatchRecord[];
  expiringSoonBatches: ProductBatchRecord[];
  lowStockProducts: ProductListItem[];
  overstockProducts: ProductListItem[];
}

export interface StockCountItemRecord {
  id: number;
  productId: number;
  productSku: string;
  productNameAr: string;
  baseUnitSymbolAr: string;
  isWeighted: boolean;
  systemQty: number;
  countedQty: number;
  varianceQty: number;
  unitCostIqd: number;
  varianceValueIqd: number;
  notes: string | null;
}

export interface StockCountRecord {
  id: number;
  countNumber: string;
  countDate: string;
  categoryId: number | null;
  categoryNameAr: string | null;
  status: 'draft' | 'completed' | 'cancelled';
  notes: string | null;
  createdByName: string;
  approvedByName: string | null;
  itemsCount: number;
  varianceItemsCount: number;
  totalVarianceValueIqd: number;
  createdAt: string;
  completedAt: string | null;
}

export interface StockCountDetailRecord extends StockCountRecord {
  items: StockCountItemRecord[];
}

export const MOVEMENT_TYPE_LABELS_AR: Record<StockMovementType, string> = {
  opening: 'رصيد افتتاحي',
  purchase: 'مشتريات',
  inflow: 'توريد / إدخال مخزني',
  sale: 'مبيعات',
  outflow: 'صرف / إخراج مخزني',
  return: 'مرتجع مبيعات',
  adjustment_in: 'تعديل مخزني (زيادة)',
  adjustment_out: 'تعديل مخزني (نقص)',
  count_variance: 'تسوية فروقات جرد',
  damaged: 'بضاعة تالفة',
  expired: 'بضاعة منتهية الصلاحية',
};
