import type { StoreSettings } from '../../../shared/types/domain';
import type {
  ExportableReportDocument,
  FinancialBIReport,
  InventoryAnalyticsBIReport,
  ProfitBIReport,
  PurchaseBIReport,
  SalesAnalyticsBIReport,
} from '../../../shared/types/reports';
import {
  DEFAULT_TIMEZONE,
  formatArabicDateTime,
  formatIQD,
  formatNumber,
} from '../../../shared/utils/formatters';
import { buildCsvContent, buildExcelHtmlWorkbook } from '../../../shared/utils/reportsMath';

export type InventorySubTab = 'stock' | 'alerts' | 'expiry' | 'velocity' | 'movements';

export interface ExportStoreMeta {
  store: StoreSettings | null;
  filterSummaryAr?: string;
}

function baseMeta(meta: ExportStoreMeta) {
  return {
    storeName: meta.store?.storeName || 'ماركت برو',
    storePhone: meta.store?.phone ?? null,
    storeAddress: meta.store?.address ?? null,
    currencySymbolAr: meta.store?.currencySymbolAr || 'د.ع',
    generatedAtIso: new Date().toISOString(),
    filterSummaryAr: meta.filterSummaryAr || undefined,
  };
}

export function buildSalesExportDoc(
  report: SalesAnalyticsBIReport,
  meta: ExportStoreMeta
): ExportableReportDocument {
  const b = baseMeta(meta);
  const s = report.summary;
  const rows = report.byProduct.map((p) => ({
    sku: p.sku,
    productNameAr: p.productNameAr,
    categoryNameAr: p.categoryNameAr,
    quantitySold: p.quantitySold,
    returnedQty: p.returnedQty,
    netQty: p.netQty,
    grossSalesIqd: p.grossSalesIqd,
    discountsIqd: p.discountsIqd,
    returnsIqd: p.returnsIqd,
    netSalesIqd: p.netSalesIqd,
  }));

  const totals = report.byProduct.reduce(
    (acc, row) => ({
      quantitySold: acc.quantitySold + row.quantitySold,
      returnedQty: acc.returnedQty + row.returnedQty,
      netQty: acc.netQty + row.netQty,
      grossSalesIqd: acc.grossSalesIqd + row.grossSalesIqd,
      discountsIqd: acc.discountsIqd + row.discountsIqd,
      returnsIqd: acc.returnsIqd + row.returnsIqd,
      netSalesIqd: acc.netSalesIqd + row.netSalesIqd,
    }),
    {
      quantitySold: 0,
      returnedQty: 0,
      netQty: 0,
      grossSalesIqd: 0,
      discountsIqd: 0,
      returnsIqd: 0,
      netSalesIqd: 0,
    }
  );

  return {
    ...b,
    reportTitleAr: 'تقرير تحليلات المبيعات التفصيلي',
    fromDate: report.fromDate,
    toDate: report.toDate,
    summaryPairs: [
      { labelAr: 'إجمالي المبيعات قبل الخصم', valueText: formatIQD(s.grossSalesBeforeDiscountsIqd, b.currencySymbolAr) },
      { labelAr: 'إجمالي الخصومات', valueText: formatIQD(s.totalDiscountsIqd, b.currencySymbolAr) },
      { labelAr: 'مرتجعات المبيعات', valueText: formatIQD(s.salesReturnsIqd, b.currencySymbolAr) },
      { labelAr: 'صافي المبيعات', valueText: formatIQD(s.netSalesIqd, b.currencySymbolAr) },
      { labelAr: 'النقد المستلم فعلياً', valueText: formatIQD(s.cashReceivedIqd, b.currencySymbolAr) },
      { labelAr: 'المبيعات الآجلة غير المسددة', valueText: formatIQD(s.unpaidCreditIqd, b.currencySymbolAr) },
      { labelAr: 'عدد الفواتير المكتملة', valueText: formatNumber(s.completedInvoicesCount) },
      { labelAr: 'متوسط قيمة الفاتورة', valueText: formatIQD(s.averageInvoiceValueIqd, b.currencySymbolAr) },
    ],
    columns: [
      { key: 'sku', headerAr: 'الرمز' },
      { key: 'productNameAr', headerAr: 'اسم المنتج' },
      { key: 'categoryNameAr', headerAr: 'التصنيف' },
      { key: 'quantitySold', headerAr: 'الكمية المباعة', isNumeric: true },
      { key: 'returnedQty', headerAr: 'المرتجع', isNumeric: true },
      { key: 'netQty', headerAr: 'صافي الكمية', isNumeric: true },
      { key: 'grossSalesIqd', headerAr: 'إجمالي المبيعات (د.ع)', isNumeric: true },
      { key: 'discountsIqd', headerAr: 'الخصومات (د.ع)', isNumeric: true },
      { key: 'returnsIqd', headerAr: 'المرتجعات (د.ع)', isNumeric: true },
      { key: 'netSalesIqd', headerAr: 'صافي المبيعات (د.ع)', isNumeric: true },
    ],
    rows,
    totalsRow: {
      sku: '',
      productNameAr: 'الإجمالي العام',
      categoryNameAr: '',
      quantitySold: Number(totals.quantitySold.toFixed(3)),
      returnedQty: Number(totals.returnedQty.toFixed(3)),
      netQty: Number(totals.netQty.toFixed(3)),
      grossSalesIqd: totals.grossSalesIqd,
      discountsIqd: totals.discountsIqd,
      returnsIqd: totals.returnsIqd,
      netSalesIqd: totals.netSalesIqd,
    },
  };
}

export function buildInventoryExportDoc(
  report: InventoryAnalyticsBIReport,
  subTab: InventorySubTab,
  meta: ExportStoreMeta
): ExportableReportDocument {
  const b = baseMeta(meta);
  const s = report.summary;
  const tz = meta.store?.timezone || DEFAULT_TIMEZONE;

  const summaryPairs = [
    { labelAr: 'قيمة المخزون الحالي (بالتكلفة)', valueText: formatIQD(s.totalInventoryValuationIqd, b.currencySymbolAr) },
    { labelAr: 'القيمة البيعية المتوقعة', valueText: formatIQD(s.potentialRetailValueIqd, b.currencySymbolAr) },
    { labelAr: 'عدد الأصناف المتابعة', valueText: formatNumber(s.totalTrackedProducts) },
    { labelAr: 'منخفض المخزون / نافذ', valueText: `${formatNumber(s.lowStockCount)} / ${formatNumber(s.outOfStockCount)}` },
    { labelAr: 'دفعات منتهية / قريبة الانتهاء', valueText: `${formatNumber(s.expiredBatchesCount)} / ${formatNumber(s.expiringSoonBatchesCount)}` },
    { labelAr: 'سريع / بطيء / راكد', valueText: `${formatNumber(s.fastMovingCount)} / ${formatNumber(s.slowMovingCount)} / ${formatNumber(s.deadStockCount)}` },
  ];

  if (subTab === 'expiry') {
    const combined = [
      ...report.expiredBatches.map((item) => ({
        statusAr: 'منتهي الصلاحية',
        productNameAr: item.productNameAr,
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
        quantityRemaining: item.quantityRemaining,
        unitCostIqd: item.unitCostIqd,
        valueAtRiskIqd: item.valueAtRiskIqd,
      })),
      ...report.expiringSoonBatches.map((item) => ({
        statusAr: `ينتهي خلال ${item.daysRemaining} يوم`,
        productNameAr: item.productNameAr,
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
        quantityRemaining: item.quantityRemaining,
        unitCostIqd: item.unitCostIqd,
        valueAtRiskIqd: item.valueAtRiskIqd,
      })),
    ];
    const totalRisk = combined.reduce((acc, r) => acc + r.valueAtRiskIqd, 0);
    return {
      ...b,
      reportTitleAr: 'تقرير الصلاحية والدفعات المنتهية وقريبة الانتهاء',
      fromDate: report.fromDate,
      toDate: report.toDate,
      summaryPairs,
      columns: [
        { key: 'statusAr', headerAr: 'الحالة' },
        { key: 'productNameAr', headerAr: 'المنتج' },
        { key: 'batchNumber', headerAr: 'رقم الدفعة' },
        { key: 'expiryDate', headerAr: 'تاريخ الانتهاء' },
        { key: 'quantityRemaining', headerAr: 'الكمية المتبقية', isNumeric: true },
        { key: 'unitCostIqd', headerAr: 'تكلفة الوحدة (د.ع)', isNumeric: true },
        { key: 'valueAtRiskIqd', headerAr: 'القيمة المعرضة للخسارة (د.ع)', isNumeric: true },
      ],
      rows: combined,
      totalsRow: {
        statusAr: 'الإجمالي',
        productNameAr: '',
        batchNumber: '',
        expiryDate: '',
        quantityRemaining: Number(combined.reduce((a, r) => a + r.quantityRemaining, 0).toFixed(3)),
        unitCostIqd: '',
        valueAtRiskIqd: totalRisk,
      },
    };
  }

  if (subTab === 'movements') {
    return {
      ...b,
      reportTitleAr: 'تقرير سجل حركات المخزون',
      fromDate: report.fromDate,
      toDate: report.toDate,
      summaryPairs,
      columns: [
        { key: 'createdAt', headerAr: 'التاريخ والوقت' },
        { key: 'sku', headerAr: 'الرمز' },
        { key: 'productNameAr', headerAr: 'المنتج' },
        { key: 'movementTypeLabelAr', headerAr: 'نوع الحركة' },
        { key: 'quantityDelta', headerAr: 'التغير في الكمية', isNumeric: true },
        { key: 'balanceAfter', headerAr: 'الرصيد بعد الحركة', isNumeric: true },
        { key: 'unitCostIqd', headerAr: 'التكلفة (د.ع)', isNumeric: true },
        { key: 'referenceNumber', headerAr: 'المرجع' },
        { key: 'actorNameAr', headerAr: 'المستخدم' },
      ],
      rows: report.movementHistory.map((m) => ({
        createdAt: formatArabicDateTime(m.createdAt, tz),
        sku: m.sku,
        productNameAr: m.productNameAr,
        movementTypeLabelAr: m.movementTypeLabelAr,
        quantityDelta: m.quantityDelta,
        balanceAfter: m.balanceAfter,
        unitCostIqd: m.unitCostIqd,
        referenceNumber: m.referenceNumber || '—',
        actorNameAr: m.actorNameAr,
      })),
    };
  }

  const rows = report.currentStock.map((item) => ({
    sku: item.sku,
    productNameAr: item.productNameAr,
    categoryNameAr: item.categoryNameAr,
    currentStockQty: item.currentStockQty,
    minStockQty: item.minStockQty,
    costPriceIqd: item.costPriceIqd,
    salePriceIqd: item.salePriceIqd,
    valuationIqd: item.valuationIqd,
    soldQtyInRange: item.soldQtyInRange,
    velocityLabelAr: item.velocityLabelAr,
    stockStatusLabelAr: item.stockStatusLabelAr,
  }));

  return {
    ...b,
    reportTitleAr: 'تقرير المخزون والتقييم وحركة الأصناف',
    fromDate: report.fromDate,
    toDate: report.toDate,
    summaryPairs,
    columns: [
      { key: 'sku', headerAr: 'الرمز' },
      { key: 'productNameAr', headerAr: 'المنتج' },
      { key: 'categoryNameAr', headerAr: 'التصنيف' },
      { key: 'currentStockQty', headerAr: 'الرصيد الحالي', isNumeric: true },
      { key: 'minStockQty', headerAr: 'الحد الأدنى', isNumeric: true },
      { key: 'costPriceIqd', headerAr: 'متوسط التكلفة (د.ع)', isNumeric: true },
      { key: 'salePriceIqd', headerAr: 'سعر البيع (د.ع)', isNumeric: true },
      { key: 'valuationIqd', headerAr: 'قيمة المخزون (د.ع)', isNumeric: true },
      { key: 'soldQtyInRange', headerAr: 'المباع في الفترة', isNumeric: true },
      { key: 'velocityLabelAr', headerAr: 'معدل الحركة' },
      { key: 'stockStatusLabelAr', headerAr: 'حالة المخزون' },
    ],
    rows,
    totalsRow: {
      sku: '',
      productNameAr: 'الإجمالي العام',
      categoryNameAr: '',
      currentStockQty: Number(rows.reduce((a, r) => a + r.currentStockQty, 0).toFixed(3)),
      minStockQty: '',
      costPriceIqd: '',
      salePriceIqd: '',
      valuationIqd: rows.reduce((a, r) => a + r.valuationIqd, 0),
      soldQtyInRange: Number(rows.reduce((a, r) => a + r.soldQtyInRange, 0).toFixed(3)),
      velocityLabelAr: '',
      stockStatusLabelAr: '',
    },
  };
}

export function buildProfitExportDoc(
  report: ProfitBIReport,
  meta: ExportStoreMeta
): ExportableReportDocument {
  const b = baseMeta(meta);
  const s = report.summary;
  const rows = report.byProduct.map((p) => ({
    sku: p.sku,
    productNameAr: p.productNameAr,
    categoryNameAr: p.categoryNameAr,
    netQtySold: p.netQtySold,
    netSalesIqd: p.netSalesIqd,
    historicalCogsIqd: p.historicalCogsIqd,
    grossProfitIqd: p.grossProfitIqd,
    marginPercent: `${p.marginPercent.toFixed(1)}%`,
  }));

  return {
    ...b,
    reportTitleAr: 'تقرير الأرباح وهوامش الربح بالتكلفة التاريخية',
    fromDate: report.fromDate,
    toDate: report.toDate,
    summaryPairs: [
      { labelAr: 'صافي المبيعات', valueText: formatIQD(s.netSalesIqd, b.currencySymbolAr) },
      { labelAr: 'صافي تكلفة البضاعة المباعة (تاريخية)', valueText: formatIQD(s.netCostOfGoodsSoldIqd, b.currencySymbolAr) },
      { labelAr: 'مجمل الربح', valueText: `${formatIQD(s.grossProfitIqd, b.currencySymbolAr)} (${s.grossMarginPercent.toFixed(1)}%)` },
      { labelAr: 'المصروفات التشغيلية', valueText: formatIQD(s.operatingExpensesIqd, b.currencySymbolAr) },
      { labelAr: 'الربح التشغيلي الصافي', valueText: `${formatIQD(s.operatingProfitIqd, b.currencySymbolAr)} (${s.operatingMarginPercent.toFixed(1)}%)` },
    ],
    columns: [
      { key: 'sku', headerAr: 'الرمز' },
      { key: 'productNameAr', headerAr: 'المنتج' },
      { key: 'categoryNameAr', headerAr: 'التصنيف' },
      { key: 'netQtySold', headerAr: 'صافي الكمية المباعة', isNumeric: true },
      { key: 'netSalesIqd', headerAr: 'صافي المبيعات (د.ع)', isNumeric: true },
      { key: 'historicalCogsIqd', headerAr: 'التكلفة التاريخية (د.ع)', isNumeric: true },
      { key: 'grossProfitIqd', headerAr: 'مجمل الربح (د.ع)', isNumeric: true },
      { key: 'marginPercent', headerAr: 'هامش الربح', isNumeric: true },
    ],
    rows,
    totalsRow: {
      sku: '',
      productNameAr: 'الإجمالي العام',
      categoryNameAr: '',
      netQtySold: Number(report.byProduct.reduce((a, r) => a + r.netQtySold, 0).toFixed(3)),
      netSalesIqd: s.netSalesIqd,
      historicalCogsIqd: s.netCostOfGoodsSoldIqd,
      grossProfitIqd: s.grossProfitIqd,
      marginPercent: `${s.grossMarginPercent.toFixed(1)}%`,
    },
  };
}

export function buildPurchasesExportDoc(
  report: PurchaseBIReport,
  meta: ExportStoreMeta
): ExportableReportDocument {
  const b = baseMeta(meta);
  const s = report.summary;
  const rows = report.bySupplier.map((sup) => ({
    supplierCode: sup.supplierCode,
    supplierNameAr: sup.supplierNameAr,
    invoicesCount: sup.invoicesCount,
    purchasesTotalIqd: sup.purchasesTotalIqd,
    returnsTotalIqd: sup.returnsTotalIqd,
    netPurchasesIqd: sup.netPurchasesIqd,
    paymentsInRangeIqd: sup.paymentsInRangeIqd,
    currentBalanceIqd: sup.currentBalanceIqd,
  }));

  return {
    ...b,
    reportTitleAr: 'تقرير المشتريات والموردين والمدفوعات',
    fromDate: report.fromDate,
    toDate: report.toDate,
    summaryPairs: [
      { labelAr: 'إجمالي المشتريات المؤكدة', valueText: formatIQD(s.totalPurchasesIqd, b.currencySymbolAr) },
      { labelAr: 'التكاليف الإضافية للشراء', valueText: formatIQD(s.additionalCostsIqd, b.currencySymbolAr) },
      { labelAr: 'مرتجعات المشتريات', valueText: formatIQD(s.purchaseReturnsIqd, b.currencySymbolAr) },
      { labelAr: 'صافي المشتريات', valueText: formatIQD(s.netPurchasesIqd, b.currencySymbolAr) },
      { labelAr: 'إجمالي مدفوعات الموردين في الفترة', valueText: formatIQD(s.supplierPaymentsTotalIqd, b.currencySymbolAr) },
      { labelAr: 'المتبقي على فواتير الفترة', valueText: formatIQD(s.outstandingPurchasesDueIqd, b.currencySymbolAr) },
    ],
    columns: [
      { key: 'supplierCode', headerAr: 'رمز المورد' },
      { key: 'supplierNameAr', headerAr: 'اسم المورد' },
      { key: 'invoicesCount', headerAr: 'عدد الفواتير', isNumeric: true },
      { key: 'purchasesTotalIqd', headerAr: 'إجمالي المشتريات (د.ع)', isNumeric: true },
      { key: 'returnsTotalIqd', headerAr: 'المرتجعات (د.ع)', isNumeric: true },
      { key: 'netPurchasesIqd', headerAr: 'صافي المشتريات (د.ع)', isNumeric: true },
      { key: 'paymentsInRangeIqd', headerAr: 'المدفوعات بالفترة (د.ع)', isNumeric: true },
      { key: 'currentBalanceIqd', headerAr: 'الرصيد الحالي المستحق (د.ع)', isNumeric: true },
    ],
    rows,
    totalsRow: {
      supplierCode: '',
      supplierNameAr: 'الإجمالي العام',
      invoicesCount: rows.reduce((a, r) => a + r.invoicesCount, 0),
      purchasesTotalIqd: s.totalPurchasesIqd,
      returnsTotalIqd: s.purchaseReturnsIqd,
      netPurchasesIqd: s.netPurchasesIqd,
      paymentsInRangeIqd: s.supplierPaymentsTotalIqd,
      currentBalanceIqd: rows.reduce((a, r) => a + r.currentBalanceIqd, 0),
    },
  };
}

export function buildFinancialExportDoc(
  report: FinancialBIReport,
  meta: ExportStoreMeta
): ExportableReportDocument {
  const b = baseMeta(meta);
  const p = report.profitAndLoss;
  const cf = report.cashFlowSummary;
  const bal = report.balancesSummary;

  const rows = [
    { section: 'قائمة الدخل', item: 'إجمالي المبيعات (قبل الخصم)', amountIqd: p.grossSalesBeforeDiscountsIqd },
    { section: 'قائمة الدخل', item: 'خصومات المبيعات', amountIqd: -p.salesDiscountsIqd },
    { section: 'قائمة الدخل', item: 'مرتجعات المبيعات', amountIqd: -p.salesReturnsIqd },
    { section: 'قائمة الدخل', item: 'صافي المبيعات', amountIqd: p.netSalesIqd },
    { section: 'قائمة الدخل', item: 'صافي تكلفة البضاعة المباعة (تاريخية)', amountIqd: -p.netCostOfGoodsSoldIqd },
    { section: 'قائمة الدخل', item: 'مجمل الربح', amountIqd: p.grossProfitIqd },
    { section: 'قائمة الدخل', item: 'المصروفات التشغيلية', amountIqd: -p.operatingExpensesIqd },
    { section: 'قائمة الدخل', item: 'الربح التشغيلي الصافي', amountIqd: p.operatingProfitIqd },
    { section: 'التدفق النقدي الفعلي', item: 'إجمالي التدفقات النقدية الواردة للصندوق', amountIqd: cf.physicalCashInflowsIqd },
    { section: 'التدفق النقدي الفعلي', item: 'إجمالي التدفقات النقدية الصادرة من الصندوق', amountIqd: -cf.physicalCashOutflowsIqd },
    { section: 'التدفق النقدي الفعلي', item: 'صافي التدفق النقدي الفعلي للصندوق', amountIqd: cf.netPhysicalCashFlowIqd },
    { section: 'التدفق البنكي والإلكتروني', item: 'التدفقات الإلكترونية والبنكية الواردة', amountIqd: cf.bankAndElectronicInflowsIqd },
    { section: 'التدفق البنكي والإلكتروني', item: 'التدفقات الإلكترونية والبنكية الصادرة', amountIqd: -cf.bankAndElectronicOutflowsIqd },
    { section: 'التدفق البنكي والإلكتروني', item: 'صافي التدفق البنكي والإلكتروني', amountIqd: cf.netBankAndElectronicFlowIqd },
    { section: 'الأرصدة الحالية', item: 'إجمالي ذمم العملاء (للمتجر)', amountIqd: bal.totalCustomerReceivablesIqd },
    { section: 'الأرصدة الحالية', item: 'إجمالي ذمم الموردين (على المتجر)', amountIqd: bal.totalSupplierPayablesIqd },
  ];

  return {
    ...b,
    reportTitleAr: 'التقرير المالي الشامل وملخص التدفق النقدي',
    fromDate: report.fromDate,
    toDate: report.toDate,
    summaryPairs: [
      { labelAr: 'صافي المبيعات', valueText: formatIQD(p.netSalesIqd, b.currencySymbolAr) },
      { labelAr: 'مجمل الربح', valueText: formatIQD(p.grossProfitIqd, b.currencySymbolAr) },
      { labelAr: 'المصروفات التشغيلية', valueText: formatIQD(p.operatingExpensesIqd, b.currencySymbolAr) },
      { labelAr: 'الربح التشغيلي الصافي', valueText: formatIQD(p.operatingProfitIqd, b.currencySymbolAr) },
      { labelAr: 'صافي التدفق النقدي الفعلي', valueText: formatIQD(cf.netPhysicalCashFlowIqd, b.currencySymbolAr) },
      { labelAr: 'ذمم العملاء / ذمم الموردين', valueText: `${formatIQD(bal.totalCustomerReceivablesIqd, b.currencySymbolAr)} / ${formatIQD(bal.totalSupplierPayablesIqd, b.currencySymbolAr)}` },
    ],
    columns: [
      { key: 'section', headerAr: 'القسم المالي' },
      { key: 'item', headerAr: 'البند' },
      { key: 'amountIqd', headerAr: 'المبلغ (د.ع)', isNumeric: true },
    ],
    rows,
    totalsRow: {
      section: 'الخلاصة',
      item: 'الربح التشغيلي الصافي',
      amountIqd: p.operatingProfitIqd,
    },
  };
}

function triggerFileDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsvReport(doc: ExportableReportDocument, slug: string) {
  const csv = buildCsvContent(doc);
  triggerFileDownload(
    csv,
    'text/csv;charset=utf-8',
    `marketpro-${slug}-${doc.fromDate}_${doc.toDate}.csv`
  );
}

export function downloadExcelReport(doc: ExportableReportDocument, slug: string) {
  const xlsHtml = buildExcelHtmlWorkbook(doc);
  triggerFileDownload(
    xlsHtml,
    'application/vnd.ms-excel;charset=utf-8',
    `marketpro-${slug}-${doc.fromDate}_${doc.toDate}.xls`
  );
}
