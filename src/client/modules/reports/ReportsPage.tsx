import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Calendar,
  Download,
  FileSpreadsheet,
  Filter,
  Landmark,
  Printer,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  REPORT_DATE_PRESET_LABELS_AR,
  SALES_GRANULARITY_LABELS_AR,
  type ExportableReportDocument,
  type FinancialBIReport,
  type InventoryAnalyticsBIReport,
  type ProfitBIReport,
  type PurchaseBIReport,
  type ReportDatePreset,
  type ReportFilterOptionsResponse,
  type ReportTabId,
  type SalesAnalyticsBIReport,
  type SalesGranularity,
} from '../../../shared/types/reports';
import {
  DEFAULT_TIMEZONE,
  formatArabicDate,
  formatArabicDateTime,
  formatIQD,
  formatNumber,
} from '../../../shared/utils/formatters';
import { resolveDateRangePreset } from '../../../shared/utils/reportsMath';
import { hasAnyPermission } from '../../../shared/utils/securityPolicy';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { DataTable, type TableColumn } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import {
  buildFinancialExportDoc,
  buildInventoryExportDoc,
  buildProfitExportDoc,
  buildPurchasesExportDoc,
  buildSalesExportDoc,
  downloadCsvReport,
  downloadExcelReport,
  type InventorySubTab,
} from './reportExport';

const PRESET_ORDER: ReportDatePreset[] = [
  'today',
  'yesterday',
  'this_week',
  'this_month',
  'prev_month',
  'this_year',
  'custom',
];

const CHART_COLORS = ['#0D9488', '#0B1F3A', '#D97706', '#2563EB', '#DC2626', '#7C3AED'];

const TABS: Array<{ id: ReportTabId; labelAr: string; icon: typeof BarChart3 }> = [
  { id: 'sales', labelAr: 'تحليلات المبيعات', icon: BarChart3 },
  { id: 'inventory', labelAr: 'تحليلات المخزون', icon: Boxes },
  { id: 'profit', labelAr: 'تقارير الأرباح', icon: TrendingUp },
  { id: 'purchases', labelAr: 'تقارير المشتريات', icon: ShoppingCart },
  { id: 'financial', labelAr: 'التقارير المالية', icon: Landmark },
];

export function ReportsPage() {
  const { store, user } = useAuth();
  const sym = store?.currencySymbolAr || 'د.ع';
  const tz = store?.timezone || DEFAULT_TIMEZONE;

  const canViewProfits = hasAnyPermission(user, 'profits.view', 'accounting.view');
  const canExportReports = hasAnyPermission(user, 'reports.export');
  const visibleTabs = useMemo(
    () => TABS.filter((t) => (t.id === 'profit' || t.id === 'financial' ? canViewProfits : true)),
    [canViewProfits]
  );

  const initialDates = useMemo(() => resolveDateRangePreset('this_month'), []);

  const [activeTab, setActiveTab] = useState<ReportTabId>('sales');
  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab('sales');
    }
  }, [activeTab, visibleTabs]);
  const [inventorySubTab, setInventorySubTab] = useState<InventorySubTab>('stock');
  const [preset, setPreset] = useState<ReportDatePreset>('this_month');
  const [fromDate, setFromDate] = useState(initialDates.fromDate);
  const [toDate, setToDate] = useState(initialDates.toDate);
  const [granularity, setGranularity] = useState<SalesGranularity>('daily');

  const [productId, setProductId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [cashierId, setCashierId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');

  const [filterOptions, setFilterOptions] = useState<ReportFilterOptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [salesReport, setSalesReport] = useState<SalesAnalyticsBIReport | null>(null);
  const [inventoryReport, setInventoryReport] = useState<InventoryAnalyticsBIReport | null>(null);
  const [profitReport, setProfitReport] = useState<ProfitBIReport | null>(null);
  const [purchaseReport, setPurchaseReport] = useState<PurchaseBIReport | null>(null);
  const [financialReport, setFinancialReport] = useState<FinancialBIReport | null>(null);

  const [printDoc, setPrintDoc] = useState<ExportableReportDocument | null>(null);

  // Load filter dropdown options once
  useEffect(() => {
    let mounted = true;
    void apiRequest<ReportFilterOptionsResponse>('/api/reports/filters')
      .then((res) => {
        if (mounted) setFilterOptions(res);
      })
      .catch(() => {
        // Non-fatal; dropdowns will stay empty if fetch fails
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSelectPreset = (nextPreset: ReportDatePreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') {
      const resolved = resolveDateRangePreset(nextPreset);
      setFromDate(resolved.fromDate);
      setToDate(resolved.toDate);
    }
  };

  const handleResetEntityFilters = () => {
    setProductId('');
    setCategoryId('');
    setSupplierId('');
    setCustomerId('');
    setCashierId('');
    setPaymentMethod('');
  };

  const hasEntityFilters = Boolean(
    productId || categoryId || supplierId || customerId || cashierId || paymentMethod
  );

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    qs.set('preset', preset);
    if (fromDate) qs.set('fromDate', fromDate);
    if (toDate) qs.set('toDate', toDate);
    qs.set('granularity', granularity);
    if (productId) qs.set('productId', productId);
    if (categoryId) qs.set('categoryId', categoryId);
    if (supplierId) qs.set('supplierId', supplierId);
    if (customerId) qs.set('customerId', customerId);
    if (cashierId) qs.set('cashierId', cashierId);
    if (paymentMethod) qs.set('paymentMethod', paymentMethod);
    return qs.toString();
  }, [
    preset,
    fromDate,
    toDate,
    granularity,
    productId,
    categoryId,
    supplierId,
    customerId,
    cashierId,
    paymentMethod,
  ]);

  const loadActiveReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = buildQueryString();
    try {
      if (activeTab === 'sales') {
        const data = await apiRequest<SalesAnalyticsBIReport>(`/api/reports/sales?${qs}`);
        setSalesReport(data);
      } else if (activeTab === 'inventory') {
        const data = await apiRequest<InventoryAnalyticsBIReport>(`/api/reports/inventory?${qs}`);
        setInventoryReport(data);
      } else if (activeTab === 'profit') {
        const data = await apiRequest<ProfitBIReport>(`/api/reports/profit?${qs}`);
        setProfitReport(data);
      } else if (activeTab === 'purchases') {
        const data = await apiRequest<PurchaseBIReport>(`/api/reports/purchases?${qs}`);
        setPurchaseReport(data);
      } else {
        const data = await apiRequest<FinancialBIReport>(`/api/reports/financial?${qs}`);
        setFinancialReport(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات التقرير من قاعدة البيانات.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, buildQueryString]);

  useEffect(() => {
    void loadActiveReport();
  }, [loadActiveReport]);

  const filterSummaryAr = useMemo(() => {
    const parts: string[] = [];
    if (productId && filterOptions) {
      const p = filterOptions.products.find((x) => String(x.id) === productId);
      if (p) parts.push(`المنتج: ${p.nameAr}`);
    }
    if (categoryId && filterOptions) {
      const c = filterOptions.categories.find((x) => String(x.id) === categoryId);
      if (c) parts.push(`التصنيف: ${c.nameAr}`);
    }
    if (supplierId && filterOptions) {
      const s = filterOptions.suppliers.find((x) => String(x.id) === supplierId);
      if (s) parts.push(`المورد: ${s.nameAr}`);
    }
    if (customerId && filterOptions) {
      const cu = filterOptions.customers.find((x) => String(x.id) === customerId);
      if (cu) parts.push(`العميل: ${cu.nameAr}`);
    }
    if (cashierId && filterOptions) {
      const ca = filterOptions.cashiers.find((x) => String(x.id) === cashierId);
      if (ca) parts.push(`الكاشير: ${ca.fullName}`);
    }
    if (paymentMethod && filterOptions) {
      const pm = filterOptions.paymentMethods.find((x) => x.value === paymentMethod);
      if (pm) parts.push(`الدفع: ${pm.labelAr}`);
    }
    return parts.join(' | ');
  }, [productId, categoryId, supplierId, customerId, cashierId, paymentMethod, filterOptions]);

  const buildCurrentExportDoc = useCallback((): ExportableReportDocument | null => {
    const meta = { store, filterSummaryAr: filterSummaryAr || undefined };
    if (activeTab === 'sales' && salesReport) return buildSalesExportDoc(salesReport, meta);
    if (activeTab === 'inventory' && inventoryReport) {
      return buildInventoryExportDoc(inventoryReport, inventorySubTab, meta);
    }
    if (activeTab === 'profit' && profitReport) return buildProfitExportDoc(profitReport, meta);
    if (activeTab === 'purchases' && purchaseReport) {
      return buildPurchasesExportDoc(purchaseReport, meta);
    }
    if (activeTab === 'financial' && financialReport) {
      return buildFinancialExportDoc(financialReport, meta);
    }
    return null;
  }, [
    activeTab,
    salesReport,
    inventoryReport,
    inventorySubTab,
    profitReport,
    purchaseReport,
    financialReport,
    store,
    filterSummaryAr,
  ]);

  const logReportExport = (format: string) => {
    if (!canExportReports) return;
    void apiRequest('/api/reports/export-log', {
      method: 'POST',
      body: { reportType: activeTab, format },
    }).catch(() => {
      // Non-blocking audit call
    });
  };

  const handleExportCsv = () => {
    if (!canExportReports) return;
    const doc = buildCurrentExportDoc();
    if (!doc) return;
    downloadCsvReport(doc, activeTab);
    logReportExport('csv');
    setExportNotice('تم تصدير التقرير بصيغة CSV متوافقة مع اللغة العربية بنجاح.');
  };

  const handleExportExcel = () => {
    if (!canExportReports) return;
    const doc = buildCurrentExportDoc();
    if (!doc) return;
    downloadExcelReport(doc, activeTab);
    logReportExport('excel');
    setExportNotice('تم تصدير التقرير بصيغة Excel بنجاح.');
  };

  const handleOpenPrintPreview = () => {
    if (!canExportReports) return;
    const doc = buildCurrentExportDoc();
    if (!doc) return;
    logReportExport('pdf');
    setPrintDoc(doc);
  };

  const canExport = canExportReports && Boolean(buildCurrentExportDoc()) && !loading;

  return (
    <div className="space-y-6">
      {/* Header & Export Toolbar */}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A] dark:text-slate-100">
            التقارير والتحليلات وذكاء الأعمال
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            تقارير تشغيلية ومالية دقيقة مستخرجة مباشرة من سجلات قاعدة البيانات المحلية بدون أي بيانات تقديرية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExportReports ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleExportCsv}
                disabled={!canExport}
                icon={<Download className="h-4 w-4" aria-hidden="true" />}
              >
                تصدير CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleExportExcel}
                disabled={!canExport}
                icon={<FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
              >
                تصدير Excel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleOpenPrintPreview}
                disabled={!canExport}
                icon={<Printer className="h-4 w-4" aria-hidden="true" />}
              >
                معاينة وطباعة PDF
              </Button>
            </>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadActiveReport()}
            disabled={loading}
            icon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />}
          >
            تحديث
          </Button>
        </div>
      </div>

      {/* Main BI Report Tabs */}
      <div
        role="tablist"
        aria-label="أقسام التقارير والتحليلات"
        className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3 dark:border-slate-800 print:hidden"
      >
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-md border px-3.5 py-2 text-sm font-semibold transition-colors ${
                active
                  ? 'border-[#0D9488] bg-[#0B1F3A] text-white dark:bg-[#0D9488] dark:text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{t.labelAr}</span>
            </button>
          );
        })}
      </div>

      {/* Filters Card */}
      <Card className="print:hidden">
        <CardBody className="space-y-4">
          {/* Date Presets + Custom Range */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="ml-1 inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                الفترة:
              </span>
              {PRESET_ORDER.map((key) => {
                const active = preset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectPreset(key)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#0D9488] bg-[#0D9488]/10 text-[#0D9488] dark:bg-[#0D9488]/20 dark:text-teal-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {REPORT_DATE_PRESET_LABELS_AR[key]}
                  </button>
                );
              })}
            </div>

            {activeTab === 'sales' ? (
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">التجميع:</span>
                {(['daily', 'weekly', 'monthly', 'yearly'] as SalesGranularity[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      granularity === g
                        ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white dark:border-teal-500 dark:bg-teal-600'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {SALES_GRANULARITY_LABELS_AR[g]}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Date Pickers & Entity Filters */}
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 dark:border-slate-800">
            <Input
              label="من تاريخ"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPreset('custom');
                setFromDate(e.target.value);
              }}
            />
            <Input
              label="إلى تاريخ"
              type="date"
              value={toDate}
              onChange={(e) => {
                setPreset('custom');
                setToDate(e.target.value);
              }}
            />
            <Select
              label="المنتج"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              options={[
                { value: '', label: 'كل المنتجات' },
                ...(filterOptions?.products.map((p) => ({
                  value: String(p.id),
                  label: `${p.nameAr} (${p.sku})`,
                })) ?? []),
              ]}
            />
            <Select
              label="التصنيف"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              options={[
                { value: '', label: 'كل التصنيفات' },
                ...(filterOptions?.categories.map((c) => ({
                  value: String(c.id),
                  label: c.nameAr,
                })) ?? []),
              ]}
            />
            <Select
              label="المورد"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              options={[
                { value: '', label: 'كل الموردين' },
                ...(filterOptions?.suppliers.map((s) => ({
                  value: String(s.id),
                  label: s.nameAr,
                })) ?? []),
              ]}
            />
            <Select
              label="العميل"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              options={[
                { value: '', label: 'كل العملاء' },
                ...(filterOptions?.customers.map((c) => ({
                  value: String(c.id),
                  label: c.nameAr,
                })) ?? []),
              ]}
            />
            <Select
              label="الكاشير"
              value={cashierId}
              onChange={(e) => setCashierId(e.target.value)}
              options={[
                { value: '', label: 'كل الكاشيرات' },
                ...(filterOptions?.cashiers.map((ca) => ({
                  value: String(ca.id),
                  label: ca.fullName,
                })) ?? []),
              ]}
            />
            <Select
              label="طريقة الدفع"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              options={[
                { value: '', label: 'كل الطرق' },
                ...(filterOptions?.paymentMethods.map((pm) => ({
                  value: pm.value,
                  label: pm.labelAr,
                })) ?? []),
              ]}
            />
          </div>

          {hasEntityFilters ? (
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Filter className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                <span>الفلاتر النشطة: {filterSummaryAr}</span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetEntityFilters}
                icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                مسح الفلاتر
              </Button>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {exportNotice ? (
        <Alert variant="success" title="تم التصدير">
          <div className="flex items-center justify-between gap-2">
            <span>{exportNotice}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-xs font-semibold underline"
            >
              إغلاق
            </button>
          </div>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="تعذر تحميل التقرير">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-80" />
        </div>
      ) : null}

      {/* TAB 1: SALES ANALYTICS */}
      {!loading && activeTab === 'sales' && salesReport ? (
        <SalesAnalyticsSection report={salesReport} sym={sym} />
      ) : null}

      {/* TAB 2: INVENTORY ANALYTICS */}
      {!loading && activeTab === 'inventory' && inventoryReport ? (
        <InventoryAnalyticsSection
          report={inventoryReport}
          subTab={inventorySubTab}
          onChangeSubTab={setInventorySubTab}
          sym={sym}
          tz={tz}
        />
      ) : null}

      {/* TAB 3: PROFIT REPORTS */}
      {!loading && activeTab === 'profit' && profitReport ? (
        <ProfitReportSection report={profitReport} sym={sym} />
      ) : null}

      {/* TAB 4: PURCHASE REPORTS */}
      {!loading && activeTab === 'purchases' && purchaseReport ? (
        <PurchaseReportSection report={purchaseReport} sym={sym} />
      ) : null}

      {/* TAB 5: FINANCIAL REPORTS */}
      {!loading && activeTab === 'financial' && financialReport ? (
        <FinancialReportSection report={financialReport} sym={sym} tz={tz} />
      ) : null}

      {/* Printable PDF Preview Dialog */}
      <Dialog
        open={Boolean(printDoc)}
        onClose={() => setPrintDoc(null)}
        title="معاينة التقرير للطباعة أو الحفظ كـ PDF"
        subtitle="تأكد من صحة البيانات والفترة الزمنية ثم اضغط على زر الطباعة واختر حفظ كـ PDF."
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPrintDoc(null)}>
              إغلاق
            </Button>
            <Button
              variant="primary"
              onClick={() => window.print()}
              icon={<Printer className="h-4 w-4" aria-hidden="true" />}
            >
              طباعة / حفظ كـ PDF
            </Button>
          </>
        }
      >
        {printDoc ? (
          <div className="space-y-5 text-slate-900 dark:text-slate-100">
            {/* Print Document Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#0B1F3A] pb-4 dark:border-slate-700">
              <div>
                <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
                  {printDoc.storeName}
                </h3>
                <p className="text-sm font-semibold text-[#0D9488]">{printDoc.reportTitleAr}</p>
                {printDoc.storeAddress || printDoc.storePhone ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {[printDoc.storeAddress, printDoc.storePhone].filter(Boolean).join(' — ')}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1 text-left text-xs text-slate-600 dark:text-slate-300">
                <div>
                  الفترة:{' '}
                  <span dir="ltr" className="font-semibold tabular-nums">
                    {printDoc.fromDate} → {printDoc.toDate}
                  </span>
                </div>
                <div>تاريخ الإصدار: {formatArabicDateTime(printDoc.generatedAtIso, tz)}</div>
                {printDoc.filterSummaryAr ? (
                  <div>الفلاتر: {printDoc.filterSummaryAr}</div>
                ) : null}
              </div>
            </div>

            {/* Summary KPIs */}
            {printDoc.summaryPairs.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {printDoc.summaryPairs.map((pair) => (
                  <div
                    key={pair.labelAr}
                    className="rounded-md border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/60"
                  >
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {pair.labelAr}
                    </p>
                    <p className="mt-1 text-sm font-bold tabular-nums text-[#0B1F3A] dark:text-white">
                      {pair.valueText}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Printable Data Table */}
            <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="bg-[#0B1F3A] text-white">
                    {printDoc.columns.map((col) => (
                      <th
                        key={col.key}
                        className={`px-3 py-2 font-semibold ${col.isNumeric ? 'text-left' : 'text-right'}`}
                      >
                        {col.headerAr}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {printDoc.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={printDoc.columns.length}
                        className="px-3 py-6 text-center text-slate-500"
                      >
                        لا توجد سجلات مطابقة في الفترة المحددة.
                      </td>
                    </tr>
                  ) : (
                    printDoc.rows.map((row, idx) => (
                      <tr key={idx} className="even:bg-slate-50/70 dark:even:bg-slate-800/40">
                        {printDoc.columns.map((col) => {
                          const val = row[col.key] ?? '';
                          return (
                            <td
                              key={col.key}
                              className={`px-3 py-2 ${col.isNumeric ? 'text-left tabular-nums' : 'text-right'}`}
                            >
                              {typeof val === 'number' ? formatNumber(val) : String(val)}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
                {printDoc.totalsRow ? (
                  <tfoot>
                    <tr className="border-t-2 border-[#0D9488] bg-teal-50/80 font-bold dark:bg-teal-950/40">
                      {printDoc.columns.map((col) => {
                        const val = printDoc.totalsRow?.[col.key] ?? '';
                        return (
                          <td
                            key={col.key}
                            className={`px-3 py-2 ${col.isNumeric ? 'text-left tabular-nums' : 'text-right'}`}
                          >
                            {typeof val === 'number' ? formatNumber(val) : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

/* ============================================================================
   Metric Strip Helper
============================================================================ */

function KpiCard({
  label,
  value,
  subText,
  tone = 'default',
}: {
  label: string;
  value: string;
  subText?: string;
  tone?: 'default' | 'teal' | 'amber' | 'red';
}) {
  const valueClass =
    tone === 'teal'
      ? 'text-[#0D9488] dark:text-teal-400'
      : tone === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'red'
          ? 'text-red-700 dark:text-red-400'
          : 'text-[#0B1F3A] dark:text-slate-100';

  return (
    <Card>
      <CardBody className="p-4">
        <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400" title={label}>{label}</p>
        <p className={`mt-1.5 text-lg font-bold tabular-nums ${valueClass}`}>{value}</p>
        {subText ? (
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{subText}</p>
        ) : null}
      </CardBody>
    </Card>
  );
}

function ReportTable<T>({
  columns,
  rows,
  rowKey,
  emptyTitle,
  emptyDescription,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  emptyTitle: string;
  emptyDescription: string;
}) {
  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={rowKey}
      emptyState={
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title={emptyTitle}
          description={emptyDescription}
        />
      }
    />
  );
}

/* ============================================================================
   TAB 1 — SALES ANALYTICS
============================================================================ */

function SalesAnalyticsSection({
  report,
  sym,
}: {
  report: SalesAnalyticsBIReport;
  sym: string;
}) {
  const s = report.summary;

  const productCols: TableColumn<SalesAnalyticsBIReport['byProduct'][number]>[] = [
    {
      key: 'sku',
      header: 'الرمز',
      render: (r) => (
        <span dir="ltr" className="text-xs text-slate-500">
          {r.sku}
        </span>
      ),
    },
    { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
    { key: 'categoryNameAr', header: 'التصنيف', render: (r) => r.categoryNameAr },
    { key: 'quantitySold', header: 'المباع', render: (r) => <span className="tabular-nums">{formatNumber(r.quantitySold)}</span> },
    { key: 'returnedQty', header: 'المرتجع', render: (r) => <span className="tabular-nums text-amber-700 dark:text-amber-400">{formatNumber(r.returnedQty)}</span> },
    { key: 'netQty', header: 'الصافي', render: (r) => <span className="font-semibold tabular-nums">{formatNumber(r.netQty)}</span> },
    { key: 'discountsIqd', header: 'الخصومات', render: (r) => <span className="tabular-nums">{formatIQD(r.discountsIqd, sym)}</span> },
    { key: 'netSalesIqd', header: 'صافي المبيعات', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatIQD(r.netSalesIqd, sym)}</span> },
  ];

  const cashierCols: TableColumn<SalesAnalyticsBIReport['byCashier'][number]>[] = [
    { key: 'cashierNameAr', header: 'الكاشير', render: (r) => <span className="font-semibold">{r.cashierNameAr}</span> },
    { key: 'invoicesCount', header: 'الفواتير', render: (r) => <span className="tabular-nums">{formatNumber(r.invoicesCount)}</span> },
    { key: 'grossSalesIqd', header: 'الإجمالي', render: (r) => <span className="tabular-nums">{formatIQD(r.grossSalesIqd, sym)}</span> },
    { key: 'discountsIqd', header: 'الخصومات', render: (r) => <span className="tabular-nums">{formatIQD(r.discountsIqd, sym)}</span> },
    { key: 'returnsIqd', header: 'المرتجعات', render: (r) => <span className="tabular-nums text-amber-700 dark:text-amber-400">{formatIQD(r.returnsIqd, sym)}</span> },
    { key: 'netSalesIqd', header: 'صافي المبيعات', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatIQD(r.netSalesIqd, sym)}</span> },
    { key: 'averageInvoiceIqd', header: 'متوسط الفاتورة', render: (r) => <span className="tabular-nums">{formatIQD(r.averageInvoiceIqd, sym)}</span> },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="إجمالي المبيعات"
          value={formatIQD(s.grossSalesBeforeDiscountsIqd, sym)}
          subText={`قبل الخصم · خصومات: ${formatIQD(s.totalDiscountsIqd, sym)}`}
        />
        <KpiCard
          label="مرتجعات المبيعات"
          value={formatIQD(s.salesReturnsIqd, sym)}
          subText={`عدد سندات الإرجاع: ${formatNumber(s.returnsCount)}`}
          tone={s.salesReturnsIqd > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="صافي المبيعات"
          value={formatIQD(s.netSalesIqd, sym)}
          subText={`مطابق مع الفواتير: ${formatIQD(s.reconciledInvoiceTotalIqd, sym)}`}
          tone="teal"
        />
        <KpiCard
          label="النقد المستلم فعلياً"
          value={formatIQD(s.cashReceivedIqd, sym)}
          subText={`بطاقة وتحويل: ${formatIQD(s.nonCashReceivedIqd, sym)}`}
        />
        <KpiCard
          label="الآجل غير المسدد"
          value={formatIQD(s.unpaidCreditIqd, sym)}
          subText="مستبعد من المقبوضات النقدية"
          tone={s.unpaidCreditIqd > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="متوسط قيمة الفاتورة"
          value={formatIQD(s.averageInvoiceValueIqd, sym)}
          subText={`${formatNumber(s.completedInvoicesCount)} مكتملة | ${formatNumber(s.cancelledInvoicesCount)} ملغاة مستبعدة`}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title={`حركة المبيعات (${SALES_GRANULARITY_LABELS_AR[report.granularity]})`}
            subtitle="مقارنة إجمالي المبيعات، صافي المبيعات، والمرتجعات خلال الفترة المختارة."
          />
          <CardBody>
            {report.timeSeries.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" />}
                title="لا توجد مبيعات في هذه الفترة"
                description="جرّب توسيع الفترة الزمنية أو إزالة بعض الفلاتر."
              />
            ) : (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={report.timeSeries} margin={{ top: 10, right: 16, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="labelAr" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(val, name) => [formatIQD(Number(val ?? 0), sym), String(name ?? '')]}
                    />
                    <Legend />
                    <Line type="monotone" dataKey="netSalesIqd" name="صافي المبيعات" stroke="#0D9488" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="grossSalesIqd" name="الإجمالي بعد الخصم" stroke="#0B1F3A" strokeWidth={2} dot={{ r: 2 }} />
                    <Line type="monotone" dataKey="returnsIqd" name="المرتجعات" stroke="#D97706" strokeWidth={2} dot={{ r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="المبيعات حسب طريقة الدفع"
            subtitle="توزيع التحصيل والآجل مع استبعاد الفواتير الملغاة."
          />
          <CardBody>
            {report.byPaymentMethod.length === 0 ? (
              <EmptyState
                icon={<Landmark className="h-5 w-5" />}
                title="لا توجد مدفوعات"
                description="ستظهر طرق الدفع فور تسجيل أول فاتورة بيع."
              />
            ) : (
              <div className="space-y-4">
                <div className="h-52 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={report.byPaymentMethod}
                        dataKey="amountIqd"
                        nameKey="labelAr"
                        cx="50%"
                        cy="50%"
                        outerRadius={74}
                        innerRadius={40}
                      >
                        {report.byPaymentMethod.map((entry, idx) => (
                          <Cell key={entry.method} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatIQD(Number(val ?? 0), sym)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  {report.byPaymentMethod.map((pm, idx) => (
                    <div key={pm.method} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-xs"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="font-medium text-slate-700 dark:text-slate-200">{pm.labelAr}</span>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIQD(pm.amountIqd, sym)} ({pm.sharePercent.toFixed(1)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Category Chart + Cashier Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="المبيعات حسب التصنيف" subtitle="صافي المبيعات لكل تصنيف خلال الفترة." />
          <CardBody>
            {report.byCategory.length === 0 ? (
              <EmptyState icon={<Boxes className="h-5 w-5" />} title="لا توجد بيانات تصنيفات" description="لا توجد مبيعات مصنفة في هذه الفترة." />
            ) : (
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byCategory.slice(0, 8)} margin={{ top: 8, right: 16, left: 10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="categoryNameAr" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => [formatIQD(Number(val ?? 0), sym), 'صافي المبيعات']} />
                    <Bar dataKey="netSalesIqd" name="صافي المبيعات" fill="#0D9488" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="أداء الكاشيرات" subtitle="إجمالي الفواتير وصافي المبيعات ومتوسط الفاتورة لكل كاشير." />
          <CardBody className="p-0">
            <ReportTable
              columns={cashierCols}
              rows={report.byCashier}
              rowKey={(r) => String(r.cashierId ?? r.cashierNameAr)}
              emptyTitle="لا توجد مبيعات مسجلة للكاشيرات"
              emptyDescription="ستظهر مقارنة الكاشيرات هنا عند إتمام فواتير البيع."
            />
          </CardBody>
        </Card>
      </div>

      {/* Sales By Product Table */}
      <Card>
        <CardHeader
          title="تفاصيل المبيعات حسب المنتج"
          subtitle="الكميات المباعة والمرتجعة والخصومات وصافي المبيعات لكل صنف."
        />
        <CardBody className="p-0">
          <ReportTable
            columns={productCols}
            rows={report.byProduct}
            rowKey={(r) => String(r.productId)}
            emptyTitle="لا توجد مبيعات منتجات في الفترة المحددة"
            emptyDescription="لم يتم تسجيل أي أصناف مباعة وفق الفلاتر الحالية."
          />
        </CardBody>
      </Card>
    </div>
  );
}

/* ============================================================================
   TAB 2 — INVENTORY ANALYTICS
============================================================================ */

function InventoryAnalyticsSection({
  report,
  subTab,
  onChangeSubTab,
  sym,
  tz,
}: {
  report: InventoryAnalyticsBIReport;
  subTab: InventorySubTab;
  onChangeSubTab: (t: InventorySubTab) => void;
  sym: string;
  tz: string;
}) {
  const s = report.summary;

  const subTabs: Array<{ id: InventorySubTab; label: string }> = [
    { id: 'stock', label: `المخزون والتقييم (${formatNumber(report.currentStock.length)})` },
    { id: 'alerts', label: `منخفض ونافذ (${formatNumber(s.lowStockCount + s.outOfStockCount)})` },
    { id: 'expiry', label: `الصلاحية والدفعات (${formatNumber(s.expiredBatchesCount + s.expiringSoonBatchesCount)})` },
    { id: 'velocity', label: `سرعة الحركة والراكد (${formatNumber(s.fastMovingCount + s.slowMovingCount + s.deadStockCount)})` },
    { id: 'movements', label: `سجل الحركات (${formatNumber(report.movementHistory.length)})` },
  ];

  const topValuationChart = report.currentStock.slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="قيمة المخزون (بالتكلفة المرجحة)"
          value={formatIQD(s.totalInventoryValuationIqd, sym)}
          subText={`القيمة البيعية: ${formatIQD(s.potentialRetailValueIqd, sym)}`}
          tone="teal"
        />
        <KpiCard
          label="الأصناف المتابعة"
          value={formatNumber(s.totalTrackedProducts)}
          subText={`إجمالي الوحدات: ${formatNumber(s.totalStockUnits)}`}
        />
        <KpiCard
          label="منخفض المخزون"
          value={formatNumber(s.lowStockCount)}
          subText={`نافذ المخزون: ${formatNumber(s.outOfStockCount)}`}
          tone={s.lowStockCount + s.outOfStockCount > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="دفعات منتهية الصلاحية"
          value={formatNumber(s.expiredBatchesCount)}
          subText={`تنتهي خلال 30 يوماً: ${formatNumber(s.expiringSoonBatchesCount)}`}
          tone={s.expiredBatchesCount > 0 ? 'red' : s.expiringSoonBatchesCount > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="أصناف سريعة الحركة"
          value={formatNumber(s.fastMovingCount)}
          subText="الأعلى دوراناً خلال الفترة"
        />
        <KpiCard
          label="مخزون راكد / بطيء"
          value={`${formatNumber(s.deadStockCount)} / ${formatNumber(s.slowMovingCount)}`}
          subText="متوفر بالمخزن بمبيعات صفر أو منخفضة"
          tone={s.deadStockCount > 0 ? 'amber' : 'default'}
        />
      </div>

      {/* Top Valuation Bar Chart */}
      {topValuationChart.length > 0 ? (
        <Card>
          <CardHeader
            title="أعلى الأصناف من حيث قيمة المخزون الحالي"
            subtitle="تقييم المخزون محسوب بالتكلفة المرجحة المعتمدة لكل منتج."
          />
          <CardBody>
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topValuationChart} margin={{ top: 8, right: 16, left: 10, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="productNameAr" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => [formatIQD(Number(val ?? 0), sym), 'قيمة المخزون']} />
                  <Bar dataKey="valuationIqd" name="قيمة المخزون" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* Inventory Sub-View Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeSubTab(t.id)}
            className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
              subTab === t.id
                ? 'border-[#0D9488] bg-[#0D9488] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'stock' ? (
        <Card>
          <CardHeader title="المخزون والتقييم الحالي لكل صنف" />
          <CardBody className="p-0">
            <ReportTable
              columns={[
                { key: 'sku', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.sku}</span> },
                { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                { key: 'categoryNameAr', header: 'التصنيف', render: (r) => r.categoryNameAr },
                { key: 'currentStockQty', header: 'الرصيد', render: (r) => <span className="font-semibold tabular-nums">{formatNumber(r.currentStockQty)} {r.unitSymbolAr}</span> },
                { key: 'costPriceIqd', header: 'التكلفة المرجحة', render: (r) => <span className="tabular-nums">{formatIQD(r.costPriceIqd, sym)}</span> },
                { key: 'valuationIqd', header: 'قيمة المخزون', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatIQD(r.valuationIqd, sym)}</span> },
                { key: 'soldQtyInRange', header: 'المباع بالفترة', render: (r) => <span className="tabular-nums">{formatNumber(r.soldQtyInRange)}</span> },
                { key: 'velocityLabelAr', header: 'معدل الحركة', render: (r) => <span className="text-xs font-medium">{r.velocityLabelAr}</span> },
                {
                  key: 'stockStatusLabelAr',
                  header: 'الحالة',
                  render: (r) => (
                    <span
                      className={`text-xs font-semibold ${
                        r.stockStatus === 'out'
                          ? 'text-red-700 dark:text-red-400'
                          : r.stockStatus === 'low'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {r.stockStatusLabelAr}
                    </span>
                  ),
                },
              ]}
              rows={report.currentStock}
              rowKey={(r) => String(r.productId)}
              emptyTitle="لا توجد منتجات متابعة في المخزون"
              emptyDescription="أضف منتجات مفعّلة بتتبع المخزون لعرض تقييمها."
            />
          </CardBody>
        </Card>
      ) : null}

      {subTab === 'alerts' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="الأصناف منخفضة المخزون" subtitle="أصناف وصلت أو قلت عن الحد الأدنى لإعادة الطلب." />
            <CardBody className="p-0">
              <ReportTable
                columns={[
                  { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                  { key: 'categoryNameAr', header: 'التصنيف', render: (r) => r.categoryNameAr },
                  { key: 'currentStockQty', header: 'المتوفر', render: (r) => <span className="tabular-nums text-amber-700 dark:text-amber-400">{formatNumber(r.currentStockQty)} {r.unitSymbolAr}</span> },
                  { key: 'minStockQty', header: 'الحد الأدنى', render: (r) => <span className="tabular-nums">{formatNumber(r.minStockQty)}</span> },
                  { key: 'shortageQty', header: 'النقص', render: (r) => <span className="font-bold tabular-nums text-red-700 dark:text-red-400">{formatNumber(r.shortageQty)}</span> },
                ]}
                rows={report.lowStockProducts}
                rowKey={(r) => String(r.productId)}
                emptyTitle="لا توجد أصناف منخفضة المخزون"
                emptyDescription="جميع الأصناف المتوفرة أعلى من الحد الأدنى المحدد."
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="الأصناف النافذة (رصيد صفر)" subtitle="أصناف تحتاج توريد فوري لتجنب فقدان المبيعات." />
            <CardBody className="p-0">
              <ReportTable
                columns={[
                  { key: 'sku', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.sku}</span> },
                  { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold text-red-700 dark:text-red-400">{r.productNameAr}</span> },
                  { key: 'categoryNameAr', header: 'التصنيف', render: (r) => r.categoryNameAr },
                  { key: 'minStockQty', header: 'الحد الأدنى المطلوب', render: (r) => <span className="tabular-nums">{formatNumber(r.minStockQty)} {r.unitSymbolAr}</span> },
                ]}
                rows={report.outOfStockProducts}
                rowKey={(r) => String(r.productId)}
                emptyTitle="لا توجد أصناف نافذة"
                emptyDescription="لا يوجد أي صنف برصيد صفر حالياً."
              />
            </CardBody>
          </Card>
        </div>
      ) : null}

      {subTab === 'expiry' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="دفعات منتهية الصلاحية" subtitle="دفعات تجاوزت تاريخ انتهاء الصلاحية ولا يزال بها رصيد." />
            <CardBody className="p-0">
              <ReportTable
                columns={[
                  { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                  { key: 'batchNumber', header: 'الدفعة', render: (r) => <span dir="ltr" className="text-xs">{r.batchNumber}</span> },
                  { key: 'expiryDate', header: 'الانتهاء', render: (r) => <span className="font-semibold text-red-700 dark:text-red-400">{formatArabicDate(r.expiryDate)}</span> },
                  { key: 'quantityRemaining', header: 'المتبقي', render: (r) => <span className="tabular-nums">{formatNumber(r.quantityRemaining)}</span> },
                  { key: 'valueAtRiskIqd', header: 'القيمة المعرضة', render: (r) => <span className="font-bold tabular-nums text-red-700 dark:text-red-400">{formatIQD(r.valueAtRiskIqd, sym)}</span> },
                ]}
                rows={report.expiredBatches}
                rowKey={(r) => String(r.batchId)}
                emptyTitle="لا توجد دفعات منتهية الصلاحية"
                emptyDescription="المخزون خالٍ من الدفعات المنتهية حالياً."
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="دفعات تقترب من انتهاء الصلاحية (خلال 30 يوماً)" />
            <CardBody className="p-0">
              <ReportTable
                columns={[
                  { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                  { key: 'batchNumber', header: 'الدفعة', render: (r) => <span dir="ltr" className="text-xs">{r.batchNumber}</span> },
                  { key: 'expiryDate', header: 'الانتهاء', render: (r) => formatArabicDate(r.expiryDate) },
                  { key: 'daysRemaining', header: 'المتبقي (أيام)', render: (r) => <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatNumber(r.daysRemaining)} يوم</span> },
                  { key: 'valueAtRiskIqd', header: 'القيمة', render: (r) => <span className="tabular-nums">{formatIQD(r.valueAtRiskIqd, sym)}</span> },
                ]}
                rows={report.expiringSoonBatches}
                rowKey={(r) => String(r.batchId)}
                emptyTitle="لا توجد دفعات قريبة الانتهاء"
                emptyDescription="لا توجد دفعات تنتهي خلال الثلاثين يوماً القادمة."
              />
            </CardBody>
          </Card>
        </div>
      ) : null}

      {subTab === 'velocity' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="الأصناف سريعة الحركة" subtitle="الأعلى مبيعاً ودوراناً خلال الفترة المحددة." />
              <CardBody className="p-0">
                <ReportTable
                  columns={[
                    { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                    { key: 'soldQty', header: 'الكمية المباعة', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatNumber(r.soldQty)}</span> },
                    { key: 'netSalesIqd', header: 'صافي المبيعات', render: (r) => <span className="tabular-nums">{formatIQD(r.netSalesIqd, sym)}</span> },
                    { key: 'currentStockQty', header: 'الرصيد الحالي', render: (r) => <span className="tabular-nums">{formatNumber(r.currentStockQty)}</span> },
                  ]}
                  rows={report.fastMovingProducts}
                  rowKey={(r) => String(r.productId)}
                  emptyTitle="لا توجد أصناف سريعة الحركة في الفترة"
                  emptyDescription="تظهر هنا الأصناف الأعلى دوراناً وفق المبيعات الفعلية."
                />
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="الأصناف بطيئة الحركة" subtitle="أصناف حققت مبيعات محدودة مقارنة بالرصيد المتوفر." />
              <CardBody className="p-0">
                <ReportTable
                  columns={[
                    { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                    { key: 'soldQty', header: 'المباع', render: (r) => <span className="tabular-nums">{formatNumber(r.soldQty)}</span> },
                    { key: 'currentStockQty', header: 'الرصيد', render: (r) => <span className="tabular-nums">{formatNumber(r.currentStockQty)}</span> },
                    { key: 'valuationIqd', header: 'قيمة المخزون', render: (r) => <span className="tabular-nums text-amber-700 dark:text-amber-400">{formatIQD(r.valuationIqd, sym)}</span> },
                  ]}
                  rows={report.slowMovingProducts}
                  rowKey={(r) => String(r.productId)}
                  emptyTitle="لا توجد أصناف بطيئة الحركة"
                  emptyDescription="جميع الأصناف المباعة تتحرك بوتيرة جيدة."
                />
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="المخزون الراكد (بدون أي مبيعات خلال الفترة)" subtitle="أصناف لها رصيد متوفر ولم تُسجَّل عليها أي حركة بيع خلال الفترة المختارة." />
            <CardBody className="p-0">
              <ReportTable
                columns={[
                  { key: 'sku', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.sku}</span> },
                  { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                  { key: 'categoryNameAr', header: 'التصنيف', render: (r) => r.categoryNameAr },
                  { key: 'currentStockQty', header: 'الرصيد الراكد', render: (r) => <span className="tabular-nums">{formatNumber(r.currentStockQty)}</span> },
                  { key: 'valuationIqd', header: 'القيمة المجمدة', render: (r) => <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">{formatIQD(r.valuationIqd, sym)}</span> },
                  { key: 'lastMovementAt', header: 'آخر حركة مخزنية', render: (r) => (r.lastMovementAt ? formatArabicDateTime(r.lastMovementAt, tz) : '—') },
                ]}
                rows={report.deadStockProducts}
                rowKey={(r) => String(r.productId)}
                emptyTitle="لا يوجد مخزون راكد"
                emptyDescription="جميع الأصناف المتوفرة شهدت مبيعات خلال الفترة."
              />
            </CardBody>
          </Card>
        </div>
      ) : null}

      {subTab === 'movements' ? (
        <Card>
          <CardHeader title="سجل حركات المخزون التفصيلي" subtitle="كل حركات الإدخال والإخراج والتعديل والإرجاع خلال الفترة." />
          <CardBody className="p-0">
            <ReportTable
              columns={[
                { key: 'createdAt', header: 'التاريخ والوقت', render: (r) => <span className="text-xs">{formatArabicDateTime(r.createdAt, tz)}</span> },
                { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
                { key: 'movementTypeLabelAr', header: 'النوع', render: (r) => r.movementTypeLabelAr },
                {
                  key: 'quantityDelta',
                  header: 'التغير',
                  render: (r) => (
                    <span
                      dir="ltr"
                      className={`font-bold tabular-nums ${
                        r.quantityDelta >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {r.quantityDelta > 0 ? `+${r.quantityDelta}` : r.quantityDelta}
                    </span>
                  ),
                },
                { key: 'balanceAfter', header: 'الرصيد بعد', render: (r) => <span className="tabular-nums">{formatNumber(r.balanceAfter)}</span> },
                { key: 'unitCostIqd', header: 'التكلفة', render: (r) => <span className="tabular-nums">{formatIQD(r.unitCostIqd, sym)}</span> },
                { key: 'referenceNumber', header: 'المرجع', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.referenceNumber || '—'}</span> },
                { key: 'actorNameAr', header: 'المستخدم', render: (r) => r.actorNameAr },
              ]}
              rows={report.movementHistory}
              rowKey={(r) => String(r.id)}
              emptyTitle="لا توجد حركات مخزنية في الفترة المحددة"
              emptyDescription="ستظهر حركات الشراء والبيع والمرتجعات والتسويات هنا."
            />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/* ============================================================================
   TAB 3 — PROFIT REPORTS
============================================================================ */

function ProfitReportSection({ report, sym }: { report: ProfitBIReport; sym: string }) {
  const s = report.summary;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          label="صافي المبيعات"
          value={formatIQD(s.netSalesIqd, sym)}
          subText={`بعد الخصم (${formatIQD(s.salesDiscountsIqd, sym)}) والمرتجعات`}
        />
        <KpiCard
          label="التكلفة التاريخية للبضاعة المباعة"
          value={formatIQD(s.netCostOfGoodsSoldIqd, sym)}
          subText={`مسترد صالح: ${formatIQD(s.resalableReturnedCogsIqd, sym)} | تالف: ${formatIQD(s.damagedReturnedCogsIqd, sym)}`}
        />
        <KpiCard
          label="مجمل الربح"
          value={formatIQD(s.grossProfitIqd, sym)}
          subText={`هامش مجمل الربح: ${s.grossMarginPercent.toFixed(1)}%`}
          tone={s.grossProfitIqd >= 0 ? 'teal' : 'red'}
        />
        <KpiCard
          label="المصروفات التشغيلية"
          value={formatIQD(s.operatingExpensesIqd, sym)}
          subText="المصروفات المرحلة فقط (بدون الملغاة)"
          tone={s.operatingExpensesIqd > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="الربح التشغيلي الصافي"
          value={formatIQD(s.operatingProfitIqd, sym)}
          subText={`هامش الربح التشغيلي: ${s.operatingMarginPercent.toFixed(1)}%`}
          tone={s.operatingProfitIqd >= 0 ? 'teal' : 'red'}
        />
      </div>

      {/* Profit Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="مقارنة الأرباح حسب التاريخ"
            subtitle="صافي المبيعات مقابل مجمل الربح والربح التشغيلي يومياً."
          />
          <CardBody>
            {report.byDate.length === 0 ? (
              <EmptyState icon={<TrendingUp className="h-5 w-5" />} title="لا توجد بيانات أرباح" description="لم يتم تسجيل مبيعات أو مصروفات في هذه الفترة." />
            ) : (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byDate} margin={{ top: 10, right: 16, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val, name) => [formatIQD(Number(val ?? 0), sym), String(name ?? '')]} />
                    <Legend />
                    <Bar dataKey="netSalesIqd" name="صافي المبيعات" fill="#0B1F3A" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="grossProfitIqd" name="مجمل الربح" fill="#0D9488" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="operatingProfitIqd" name="الربح التشغيلي" fill="#D97706" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="مجمل الربح حسب التصنيف"
            subtitle="تعتمد الأرباح على التكلفة التاريخية الثابتة وقت كل عملية بيع."
          />
          <CardBody>
            {report.byCategory.length === 0 ? (
              <EmptyState icon={<Boxes className="h-5 w-5" />} title="لا توجد بيانات أرباح للتصنيفات" description="تظهر مساهمة كل تصنيف في الأرباح بعد إتمام المبيعات." />
            ) : (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byCategory.slice(0, 8)} margin={{ top: 10, right: 16, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="categoryNameAr" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val, name) => [formatIQD(Number(val ?? 0), sym), String(name ?? '')]} />
                    <Legend />
                    <Bar dataKey="grossProfitIqd" name="مجمل الربح" fill="#0D9488" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="historicalCogsIqd" name="التكلفة التاريخية" fill="#64748B" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Profit By Product */}
      <Card>
        <CardHeader
          title="تقرير الأرباح حسب المنتج"
          subtitle="محسوب بدقة وفق تكلفة البضاعة التاريخية وقت البيع مع تسوية المرتجعات الصالحة والتالفة."
        />
        <CardBody className="p-0">
          <ReportTable
            columns={[
              { key: 'sku', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.sku}</span> },
              { key: 'productNameAr', header: 'المنتج', render: (r) => <span className="font-semibold">{r.productNameAr}</span> },
              { key: 'categoryNameAr', header: 'التصنيف', render: (r) => r.categoryNameAr },
              { key: 'netQtySold', header: 'صافي الكمية', render: (r) => <span className="tabular-nums">{formatNumber(r.netQtySold)}</span> },
              { key: 'netSalesIqd', header: 'صافي المبيعات', render: (r) => <span className="tabular-nums">{formatIQD(r.netSalesIqd, sym)}</span> },
              { key: 'historicalCogsIqd', header: 'التكلفة التاريخية', render: (r) => <span className="tabular-nums">{formatIQD(r.historicalCogsIqd, sym)}</span> },
              {
                key: 'grossProfitIqd',
                header: 'مجمل الربح',
                render: (r) => (
                  <span className={`font-bold tabular-nums ${r.grossProfitIqd >= 0 ? 'text-[#0D9488]' : 'text-red-700 dark:text-red-400'}`}>
                    {formatIQD(r.grossProfitIqd, sym)}
                  </span>
                ),
              },
              { key: 'marginPercent', header: 'الهامش', render: (r) => <span className="font-semibold tabular-nums">{r.marginPercent.toFixed(1)}%</span> },
            ]}
            rows={report.byProduct}
            rowKey={(r) => String(r.productId)}
            emptyTitle="لا توجد أرباح مسجلة في هذه الفترة"
            emptyDescription="لم تتم عمليات بيع مكتملة خلال الفترة الزمنية المختارة."
          />
        </CardBody>
      </Card>

      {/* Profit By Category Table */}
      <Card>
        <CardHeader title="تقرير الأرباح حسب التصنيف" />
        <CardBody className="p-0">
          <ReportTable
            columns={[
              { key: 'categoryNameAr', header: 'التصنيف', render: (r) => <span className="font-semibold">{r.categoryNameAr}</span> },
              { key: 'netSalesIqd', header: 'صافي المبيعات', render: (r) => <span className="tabular-nums">{formatIQD(r.netSalesIqd, sym)}</span> },
              { key: 'historicalCogsIqd', header: 'التكلفة التاريخية', render: (r) => <span className="tabular-nums">{formatIQD(r.historicalCogsIqd, sym)}</span> },
              { key: 'grossProfitIqd', header: 'مجمل الربح', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatIQD(r.grossProfitIqd, sym)}</span> },
              { key: 'marginPercent', header: 'هامش الربح', render: (r) => <span className="tabular-nums">{r.marginPercent.toFixed(1)}%</span> },
              { key: 'shareOfProfitPercent', header: 'الحصة من الأرباح', render: (r) => <span className="tabular-nums">{r.shareOfProfitPercent.toFixed(1)}%</span> },
            ]}
            rows={report.byCategory}
            rowKey={(r) => String(r.categoryId ?? r.categoryNameAr)}
            emptyTitle="لا توجد بيانات تصنيفات"
            emptyDescription="ستظهر أرباح التصنيفات هنا عند إتمام المبيعات."
          />
        </CardBody>
      </Card>
    </div>
  );
}

/* ============================================================================
   TAB 4 — PURCHASE REPORTS
============================================================================ */

function PurchaseReportSection({ report, sym }: { report: PurchaseBIReport; sym: string }) {
  const s = report.summary;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="إجمالي المشتريات المؤكدة"
          value={formatIQD(s.totalPurchasesIqd, sym)}
          subText={`${formatNumber(s.postedInvoicesCount)} فاتورة | ${formatNumber(s.cancelledInvoicesCount)} ملغاة مستبعدة`}
        />
        <KpiCard
          label="التكاليف الإضافية للشراء"
          value={formatIQD(s.additionalCostsIqd, sym)}
          subText={`الخصومات: ${formatIQD(s.discountsIqd, sym)}`}
        />
        <KpiCard
          label="مرتجعات المشتريات"
          value={formatIQD(s.purchaseReturnsIqd, sym)}
          subText={`عدد السندات: ${formatNumber(s.returnsCount)}`}
          tone={s.purchaseReturnsIqd > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="صافي المشتريات"
          value={formatIQD(s.netPurchasesIqd, sym)}
          tone="teal"
        />
        <KpiCard
          label="مدفوعات الموردين بالفترة"
          value={formatIQD(s.supplierPaymentsTotalIqd, sym)}
        />
        <KpiCard
          label="المتبقي على فواتير الفترة"
          value={formatIQD(s.outstandingPurchasesDueIqd, sym)}
          tone={s.outstandingPurchasesDueIqd > 0 ? 'amber' : 'default'}
        />
      </div>

      {/* Purchases by Date Chart */}
      <Card>
        <CardHeader
          title="حركة المشتريات ومدفوعات الموردين حسب التاريخ"
          subtitle="مقارنة إجمالي المشتريات والمرتجعات والمدفوعات المسجلة."
        />
        <CardBody>
          {report.byDate.length === 0 ? (
            <EmptyState icon={<ShoppingCart className="h-5 w-5" />} title="لا توجد مشتريات في الفترة" description="لم يتم تسجيل فواتير شراء أو دفعات موردين خلال الفترة." />
          ) : (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.byDate} margin={{ top: 10, right: 16, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val, name) => [formatIQD(Number(val ?? 0), sym), String(name ?? '')]} />
                  <Legend />
                  <Bar dataKey="purchasesTotalIqd" name="المشتريات" fill="#0B1F3A" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="paymentsTotalIqd" name="المدفوعات" fill="#0D9488" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="returnsTotalIqd" name="المرتجعات" fill="#D97706" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardBody>
      </Card>

      {/* By Supplier */}
      <Card>
        <CardHeader title="المشتريات حسب المورد" subtitle="ملخص التوريد والمرتجعات والمدفوعات والرصيد المستحق لكل مورد." />
        <CardBody className="p-0">
          <ReportTable
            columns={[
              { key: 'supplierCode', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.supplierCode}</span> },
              { key: 'supplierNameAr', header: 'المورد', render: (r) => <span className="font-semibold">{r.supplierNameAr}</span> },
              { key: 'invoicesCount', header: 'الفواتير', render: (r) => <span className="tabular-nums">{formatNumber(r.invoicesCount)}</span> },
              { key: 'purchasesTotalIqd', header: 'المشتريات', render: (r) => <span className="tabular-nums">{formatIQD(r.purchasesTotalIqd, sym)}</span> },
              { key: 'returnsTotalIqd', header: 'المرتجعات', render: (r) => <span className="tabular-nums text-amber-700 dark:text-amber-400">{formatIQD(r.returnsTotalIqd, sym)}</span> },
              { key: 'netPurchasesIqd', header: 'صافي المشتريات', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatIQD(r.netPurchasesIqd, sym)}</span> },
              { key: 'paymentsInRangeIqd', header: 'المدفوعات بالفترة', render: (r) => <span className="tabular-nums">{formatIQD(r.paymentsInRangeIqd, sym)}</span> },
              { key: 'currentBalanceIqd', header: 'الرصيد المستحق الحالي', render: (r) => <span className="font-semibold tabular-nums">{formatIQD(r.currentBalanceIqd, sym)}</span> },
            ]}
            rows={report.bySupplier}
            rowKey={(r) => String(r.supplierId)}
            emptyTitle="لا توجد مشتريات للموردين في هذه الفترة"
            emptyDescription="ستظهر أرصدة ومشتريات كل مورد هنا بمجرد تأكيد فواتير الشراء."
          />
        </CardBody>
      </Card>

      {/* Purchase Returns + Supplier Payments */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="مرتجعات المشتريات" />
          <CardBody className="p-0">
            <ReportTable
              columns={[
                { key: 'returnNumber', header: 'رقم السند', render: (r) => <span dir="ltr" className="text-xs font-semibold">{r.returnNumber}</span> },
                { key: 'returnDate', header: 'التاريخ', render: (r) => formatArabicDate(r.returnDate) },
                { key: 'supplierNameAr', header: 'المورد', render: (r) => r.supplierNameAr },
                { key: 'totalIqd', header: 'القيمة', render: (r) => <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">{formatIQD(r.totalIqd, sym)}</span> },
                { key: 'settlementTypeLabelAr', header: 'التسوية', render: (r) => r.settlementTypeLabelAr },
              ]}
              rows={report.purchaseReturns}
              rowKey={(r) => String(r.id)}
              emptyTitle="لا توجد مرتجعات مشتريات"
              emptyDescription="لم تُسجّل مرتجعات مشتريات خلال الفترة المحددة."
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="سجل مدفوعات الموردين" />
          <CardBody className="p-0">
            <ReportTable
              columns={[
                { key: 'paymentNumber', header: 'رقم السند', render: (r) => <span dir="ltr" className="text-xs font-semibold">{r.paymentNumber}</span> },
                { key: 'paymentDate', header: 'التاريخ', render: (r) => formatArabicDate(r.paymentDate) },
                { key: 'supplierNameAr', header: 'المورد', render: (r) => r.supplierNameAr },
                { key: 'paymentMethodLabelAr', header: 'الطريقة', render: (r) => r.paymentMethodLabelAr },
                { key: 'amountIqd', header: 'المبلغ', render: (r) => <span className="font-bold tabular-nums text-[#0D9488]">{formatIQD(r.amountIqd, sym)}</span> },
              ]}
              rows={report.supplierPayments}
              rowKey={(r) => String(r.id)}
              emptyTitle="لا توجد مدفوعات موردين"
              emptyDescription="ستظهر الدفعات المسجلة للموردين هنا."
            />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* ============================================================================
   TAB 5 — FINANCIAL REPORTS
============================================================================ */

function FinancialReportSection({
  report,
  sym,
  tz,
}: {
  report: FinancialBIReport;
  sym: string;
  tz: string;
}) {
  const p = report.profitAndLoss;
  const cf = report.cashFlowSummary;
  const bal = report.balancesSummary;

  const summaryComparison = [
    { name: 'صافي المبيعات', value: p.netSalesIqd },
    { name: 'التكلفة التاريخية', value: p.netCostOfGoodsSoldIqd },
    { name: 'مجمل الربح', value: p.grossProfitIqd },
    { name: 'المصروفات', value: p.operatingExpensesIqd },
    { name: 'الربح التشغيلي', value: p.operatingProfitIqd },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard label="صافي الإيرادات (المبيعات)" value={formatIQD(p.netSalesIqd, sym)} />
        <KpiCard
          label="إجمالي المصروفات التشغيلية"
          value={formatIQD(p.operatingExpensesIqd, sym)}
          tone={p.operatingExpensesIqd > 0 ? 'amber' : 'default'}
        />
        <KpiCard
          label="الربح التشغيلي الصافي"
          value={formatIQD(p.operatingProfitIqd, sym)}
          subText={`الهامش: ${p.operatingMarginPercent.toFixed(1)}%`}
          tone={p.operatingProfitIqd >= 0 ? 'teal' : 'red'}
        />
        <KpiCard
          label="صافي التدفق النقدي الفعلي"
          value={formatIQD(cf.netPhysicalCashFlowIqd, sym)}
          subText={`وارد: ${formatIQD(cf.physicalCashInflowsIqd, sym)} | صادر: ${formatIQD(cf.physicalCashOutflowsIqd, sym)}`}
          tone={cf.netPhysicalCashFlowIqd >= 0 ? 'teal' : 'amber'}
        />
        <KpiCard
          label="ذمم العملاء / ذمم الموردين"
          value={formatIQD(bal.totalCustomerReceivablesIqd, sym)}
          subText={`المستحق للموردين: ${formatIQD(bal.totalSupplierPayablesIqd, sym)}`}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="ملخص الأداء المالي (الإيرادات، التكاليف، المصروفات، الربح)" />
          <CardBody>
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summaryComparison} margin={{ top: 10, right: 16, left: 10, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} tickMargin={8} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => [formatIQD(Number(val ?? 0), sym), 'القيمة']} />
                  <Bar dataKey="value" name="القيمة" radius={[4, 4, 0, 0]}>
                    {summaryComparison.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="توزيع التحصيلات حسب طريقة الدفع" subtitle="إجمالي المبيعات المسددة وتحصيلات العملاء." />
          <CardBody>
            {report.paymentMethodDistribution.length === 0 ? (
              <EmptyState icon={<Landmark className="h-5 w-5" />} title="لا توجد تحصيلات مسجلة" description="ستظهر نسب الدفع فور استلام المبالغ." />
            ) : (
              <div className="space-y-4">
                <div className="h-48 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={report.paymentMethodDistribution}
                        dataKey="inflowIqd"
                        nameKey="labelAr"
                        cx="50%"
                        cy="50%"
                        outerRadius={70}
                        innerRadius={36}
                      >
                        {report.paymentMethodDistribution.map((entry, idx) => (
                          <Cell key={entry.method} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatIQD(Number(val ?? 0), sym)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                  {report.paymentMethodDistribution.map((item, idx) => (
                    <div key={item.method} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-xs"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span>{item.labelAr}</span>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {formatIQD(item.inflowIqd, sym)} ({item.sharePercent.toFixed(1)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Customer & Supplier Balances */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="أرصدة العملاء المستحقة" subtitle={`الإجمالي المستحق للمتجر: ${formatIQD(bal.totalCustomerReceivablesIqd, sym)}`} />
          <CardBody className="p-0">
            <ReportTable
              columns={[
                { key: 'code', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.code}</span> },
                { key: 'nameAr', header: 'العميل', render: (r) => <span className="font-semibold">{r.nameAr}</span> },
                { key: 'phone', header: 'الهاتف', render: (r) => <span dir="ltr" className="text-xs">{r.phone || '—'}</span> },
                { key: 'currentBalanceIqd', header: 'الرصيد المستحق', render: (r) => <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">{formatIQD(r.currentBalanceIqd, sym)}</span> },
              ]}
              rows={report.customerBalances}
              rowKey={(r) => String(r.id)}
              emptyTitle="لا توجد أرصدة مستحقة على العملاء"
              emptyDescription="جميع حسابات العملاء مسددة بالكامل."
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="أرصدة الموردين المستحقة" subtitle={`الإجمالي المستحق على المتجر: ${formatIQD(bal.totalSupplierPayablesIqd, sym)}`} />
          <CardBody className="p-0">
            <ReportTable
              columns={[
                { key: 'code', header: 'الرمز', render: (r) => <span dir="ltr" className="text-xs text-slate-500">{r.code}</span> },
                { key: 'nameAr', header: 'المورد', render: (r) => <span className="font-semibold">{r.nameAr}</span> },
                { key: 'phone', header: 'الهاتف', render: (r) => <span dir="ltr" className="text-xs">{r.phone || '—'}</span> },
                { key: 'currentBalanceIqd', header: 'الرصيد المستحق', render: (r) => <span className="font-bold tabular-nums text-red-700 dark:text-red-400">{formatIQD(r.currentBalanceIqd, sym)}</span> },
              ]}
              rows={report.supplierBalances}
              rowKey={(r) => String(r.id)}
              emptyTitle="لا توجد أرصدة مستحقة للموردين"
              emptyDescription="جميع مستحقات الموردين مسددة بالكامل."
            />
          </CardBody>
        </Card>
      </div>

      {/* Cash Register Reconciliation Table */}
      <Card>
        <CardHeader
          title="تقرير مطابقة وتسوية جلسات الصندوق النقدي"
          subtitle="يقارن الرصيد النقدي المتوقع بالفعلي المعدود (المدفوعات الإلكترونية مستبعدة من الدرج النقدي)."
        />
        <CardBody className="p-0">
          <ReportTable
            columns={[
              { key: 'sessionNumber', header: 'رمز الجلسة', render: (r) => <span dir="ltr" className="text-xs font-semibold">{r.sessionNumber}</span> },
              { key: 'openedByNameAr', header: 'الكاشير', render: (r) => r.openedByNameAr },
              { key: 'openedAt', header: 'الفتح', render: (r) => <span className="text-xs">{formatArabicDateTime(r.openedAt, tz)}</span> },
              { key: 'openingBalanceIqd', header: 'الافتتاحي', render: (r) => <span className="tabular-nums">{formatIQD(r.breakdown.openingBalanceIqd, sym)}</span> },
              { key: 'expectedClosingIqd', header: 'المتوقع', render: (r) => <span className="font-semibold tabular-nums">{formatIQD(r.breakdown.expectedClosingIqd, sym)}</span> },
              { key: 'actualClosingIqd', header: 'الفعلي', render: (r) => (r.breakdown.actualClosingIqd !== null ? <span className="tabular-nums">{formatIQD(r.breakdown.actualClosingIqd, sym)}</span> : 'مفتوحة') },
              {
                key: 'varianceIqd',
                header: 'الفرق / المطابقة',
                render: (r) =>
                  r.status === 'open' ? (
                    <span className="text-xs font-semibold text-[#0D9488]">جلسة نشطة</span>
                  ) : (r.breakdown.varianceIqd ?? 0) === 0 ? (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">مطابق (0)</span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                        (r.breakdown.varianceIqd ?? 0) > 0 ? 'text-teal-700 dark:text-teal-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      {(r.breakdown.varianceIqd ?? 0) > 0
                        ? `زيادة ${formatIQD(r.breakdown.varianceIqd ?? 0, sym)}`
                        : `عجز ${formatIQD(Math.abs(r.breakdown.varianceIqd ?? 0), sym)}`}
                    </span>
                  ),
              },
            ]}
            rows={report.cashRegisterSessions}
            rowKey={(r) => String(r.id)}
            emptyTitle="لا توجد جلسات صندوق خلال هذه الفترة"
            emptyDescription="افتح جلسة صندوق من شاشة الصندوق النقدي لبدء التتبع والمطابقة."
          />
        </CardBody>
      </Card>
    </div>
  );
}
