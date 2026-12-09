import { useCallback, useEffect, useState } from 'react';
import { Barcode, Cpu, Printer } from 'lucide-react';
import type {
  HardwareLogRecord,
  PrintingSettingsRecord,
  PrintJobRecord,
  SystemPrinterInfo,
} from '../../../shared/types/printing';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Card, CardBody } from '../../components/ui/Card';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { fetchAvailablePrinters } from '../../services/hardwarePrintClient';
import { BarcodeLabelsTab } from './BarcodeLabelsTab';
import { HardwareDiagnosticsTab } from './HardwareDiagnosticsTab';
import { ReceiptTemplateTab } from './ReceiptTemplateTab';

type PrintingTab = 'receipt' | 'barcodes' | 'hardware';

interface PrintingHardwarePageProps {
  onDataChanged?: () => void;
}

export function PrintingHardwarePage({ onDataChanged }: PrintingHardwarePageProps) {
  const { store, refreshStatus } = useAuth();
  const [activeTab, setActiveTab] = useState<PrintingTab>('receipt');
  const [settings, setSettings] = useState<PrintingSettingsRecord | null>(null);
  const [printJobs, setPrintJobs] = useState<PrintJobRecord[]>([]);
  const [hardwareLogs, setHardwareLogs] = useState<HardwareLogRecord[]>([]);
  const [printers, setPrinters] = useState<SystemPrinterInfo[]>([]);
  const [isDesktop, setIsDesktop] = useState(false);
  const [escPosReady, setEscPosReady] = useState(false);
  const [bridgeNoteAr, setBridgeNoteAr] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadLogsAndHardware = useCallback(async () => {
    const [jobsRes, logsRes, hw] = await Promise.all([
      apiRequest<{ items: PrintJobRecord[] }>('/api/printing/jobs?limit=40').catch(() => ({
        items: [],
      })),
      apiRequest<{ items: HardwareLogRecord[] }>('/api/printing/hardware-logs?limit=50').catch(
        () => ({ items: [] })
      ),
      fetchAvailablePrinters(),
    ]);
    setPrintJobs(jobsRes.items);
    setHardwareLogs(logsRes.items);
    setPrinters(hw.printers);
    setIsDesktop(hw.isDesktop);
    setEscPosReady(hw.escPosReady);
    setBridgeNoteAr(hw.noteAr);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cfg = await apiRequest<PrintingSettingsRecord>('/api/printing/settings');
      setSettings(cfg);
      await loadLogsAndHardware();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات الطباعة والأجهزة.');
    } finally {
      setLoading(false);
    }
  }, [loadLogsAndHardware]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await apiRequest<PrintingSettingsRecord>('/api/printing/settings', {
        method: 'PUT',
        body: {
          receiptPrinterName: settings.receiptPrinterName,
          labelPrinterName: settings.labelPrinterName,
          paperWidth: settings.paperWidth,
          marginTopMm: settings.marginTopMm,
          marginBottomMm: settings.marginBottomMm,
          marginLeftMm: settings.marginLeftMm,
          marginRightMm: settings.marginRightMm,
          fontSize: settings.fontSize,
          autoPrintAfterSale: settings.autoPrintAfterSale,
          autoCutPaper: settings.autoCutPaper,
          cutMode: settings.cutMode,
          copiesCount: settings.copiesCount,
          showLogo: settings.showLogo,
          showStoreAddress: settings.showStoreAddress,
          showStorePhone: settings.showStorePhone,
          showCashier: settings.showCashier,
          showCustomer: settings.showCustomer,
          showItemDiscounts: settings.showItemDiscounts,
          showTaxBreakdown: settings.showTaxBreakdown,
          showInvoiceBarcode: settings.showInvoiceBarcode,
          duplicateBadgeTextAr: settings.duplicateBadgeTextAr,
          cashDrawerEnabled: settings.cashDrawerEnabled,
          cashDrawerTrigger: settings.cashDrawerTrigger,
          cashDrawerPin: settings.cashDrawerPin,
          cashDrawerPulseMs: settings.cashDrawerPulseMs,
          scannerEnabled: settings.scannerEnabled,
          scannerSuffix: settings.scannerSuffix,
          scannerMaxIntervalMs: settings.scannerMaxIntervalMs,
          labelWidthMm: settings.labelWidthMm,
          labelHeightMm: settings.labelHeightMm,
          labelColumns: settings.labelColumns,
          labelGapMm: settings.labelGapMm,
          labelShowStoreName: settings.labelShowStoreName,
          labelShowProductName: settings.labelShowProductName,
          labelShowPrice: settings.labelShowPrice,
          labelShowBarcodeNumber: settings.labelShowBarcodeNumber,
          defaultBarcodeFormat: settings.defaultBarcodeFormat,
          internalBarcodePrefix: settings.internalBarcodePrefix,
        },
      });
      setSettings(updated);
      setSuccess('تم حفظ إعدادات الطباعة والأجهزة وتطبيقها بنجاح.');
      await refreshStatus();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات الطباعة.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardBody className="space-y-4">
          <Skeleton className="h-8 w-64" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        </CardBody>
      </Card>
    );
  }

  if (!settings) {
    return (
      <Alert variant="error" title="تعذر تحميل وحدة الطباعة والباركود">
        {error || 'حدث خطأ غير متوقع أثناء قراءة الإعدادات.'}
      </Alert>
    );
  }

  const tabs: Array<{ id: PrintingTab; label: string; icon: typeof Printer }> = [
    { id: 'receipt', label: 'الإيصال الحراري والمعاينة', icon: Printer },
    { id: 'barcodes', label: 'ملصقات وتوليد الباركود', icon: Barcode },
    { id: 'hardware', label: 'الأجهزة والطابعات وسجل الأعطال', icon: Cpu },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            الطباعة والإيصالات والباركود والأجهزة
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            تخصيص الإيصالات الحرارية (58 و 80 ملم)، طباعة ملصقات الباركود، توليد الرموز الداخلية، وإدارة الطابعات ودرج النقد
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setError(null);
                setSuccess(null);
              }}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      {activeTab === 'receipt' ? (
        <ReceiptTemplateTab
          settings={settings}
          store={store}
          saving={saving}
          onChange={setSettings}
          onSave={handleSaveSettings}
          onPrintRecorded={() => void loadLogsAndHardware()}
        />
      ) : activeTab === 'barcodes' ? (
        <BarcodeLabelsTab
          settings={settings}
          storeName={store?.storeName || 'ماركت برو'}
          saving={saving}
          onChange={setSettings}
          onSave={handleSaveSettings}
          onPrintRecorded={() => void loadLogsAndHardware()}
        />
      ) : (
        <HardwareDiagnosticsTab
          settings={settings}
          isDesktop={isDesktop}
          escPosReady={escPosReady}
          printers={printers}
          bridgeNoteAr={bridgeNoteAr}
          printJobs={printJobs}
          hardwareLogs={hardwareLogs}
          saving={saving}
          onChange={setSettings}
          onSave={handleSaveSettings}
          onRefreshHardware={loadLogsAndHardware}
        />
      )}
    </div>
  );
}
