import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Barcode,
  Monitor,
  Printer,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type {
  HardwareLogRecord,
  PrintingSettingsRecord,
  PrintJobRecord,
  SystemPrinterInfo,
} from '../../../shared/types/printing';
import { formatArabicDateTime } from '../../../shared/utils/formatters';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import {
  executeSafeDocumentPrint,
  triggerCashDrawerKick,
} from '../../services/hardwarePrintClient';

interface HardwareDiagnosticsTabProps {
  settings: PrintingSettingsRecord;
  isDesktop: boolean;
  escPosReady: boolean;
  printers: SystemPrinterInfo[];
  bridgeNoteAr: string;
  printJobs: PrintJobRecord[];
  hardwareLogs: HardwareLogRecord[];
  saving: boolean;
  onChange: (next: PrintingSettingsRecord) => void;
  onSave: () => Promise<void>;
  onRefreshHardware: () => Promise<void>;
}

const DEVICE_LABELS_AR: Record<HardwareLogRecord['deviceType'], string> = {
  receipt_printer: 'طابعة الإيصالات',
  label_printer: 'طابعة الملصقات',
  barcode_scanner: 'قارئ الباركود USB',
  cash_drawer: 'درج النقد',
  electron_bridge: 'جسر سطح المكتب',
};

const JOB_TYPE_LABELS_AR: Record<PrintJobRecord['jobType'], string> = {
  receipt: 'إيصال مبيعات',
  return_receipt: 'إشعار مرتجع',
  barcode_label: 'ملصقات باركود',
  test_page: 'صفحة اختبار',
  cash_drawer: 'فتح درج النقد',
};

export function HardwareDiagnosticsTab({
  settings,
  isDesktop,
  escPosReady,
  printers,
  bridgeNoteAr,
  printJobs,
  hardwareLogs,
  saving,
  onChange,
  onSave,
  onRefreshHardware,
}: HardwareDiagnosticsTabProps) {
  const [scannerValue, setScannerValue] = useState('');
  const [scannerStatus, setScannerStatus] = useState<string | null>(null);
  const lastKeystrokeAt = useRef<number>(0);
  const intervalsRef = useRef<number[]>([]);

  const [actionAlert, setActionAlert] = useState<{
    variant: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [testingDrawer, setTestingDrawer] = useState(false);
  const [simulatingFailure, setSimulatingFailure] = useState(false);

  const handleScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const now = performance.now();
    if (lastKeystrokeAt.current > 0) {
      const delta = now - lastKeystrokeAt.current;
      if (delta < 500) {
        intervalsRef.current.push(delta);
      }
    }
    lastKeystrokeAt.current = now;

    if (e.key === settings.scannerSuffix) {
      e.preventDefault();
      const scanned = scannerValue.trim();
      const intervals = intervalsRef.current;
      const avgMs =
        intervals.length > 0
          ? Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length)
          : 0;
      const looksLikeHardwareScanner =
        intervals.length >= 3 && avgMs <= settings.scannerMaxIntervalMs;

      if (scanned) {
        setScannerStatus(
          looksLikeHardwareScanner
            ? `تم استقبال مسح سريع عبر قارئ USB: "${scanned}" (متوسط الفاصل ${avgMs} مللي ثانية).`
            : `تم إدخال الرمز "${scanned}" بنجاح (إدخال لوحة مفاتيح · متوسط الفاصل ${avgMs || '—'} مللي ثانية).`
        );
      }
      setScannerValue('');
      lastKeystrokeAt.current = 0;
      intervalsRef.current = [];
    }
  };

  const handleTestCashDrawer = async () => {
    setTestingDrawer(true);
    setActionAlert(null);
    const res = await triggerCashDrawerKick(settings);
    setTestingDrawer(false);
    setActionAlert({
      variant: res.ok ? 'success' : 'warning',
      text: res.ok
        ? 'تم إرسال نبضة فتح درج النقد بنجاح عبر الطابعة الحرارية.'
        : res.errorMessageAr || 'تعذر فتح درج النقد.',
    });
    await onRefreshHardware();
  };

  const handleSimulatePrinterDisconnect = async () => {
    setSimulatingFailure(true);
    setActionAlert(null);
    const outcome = await executeSafeDocumentPrint({
      element: null,
      title: 'اختبار انقطاع الطابعة',
      jobType: 'receipt',
      referenceType: 'failure_drill',
      referenceNumber: 'SAL-TEST-OFFLINE',
      printerName: settings.receiptPrinterName || 'Thermal-POS-80',
      paperWidthLabel: settings.paperWidth,
      paperWidthMm: settings.paperWidth === '58mm' ? 58 : 80,
      simulateDisconnectFailure: true,
    });
    setSimulatingFailure(false);
    setActionAlert({
      variant: 'error',
      text:
        outcome.errorMessageAr ||
        'الطابعة غير متصلة — تم تسجيل العطل في السجل مع الحفاظ الكامل على الفاتورة.',
    });
    await onRefreshHardware();
  };

  return (
    <div className="space-y-6">
      {/* Runtime & Electron Security Bridge Summary */}
      <Card>
        <CardHeader
          title="حالة بيئة التشغيل وجسر الأجهزة (Electron)"
          subtitle="فصل كامل للاتصال بالطابعات ودرج النقد خلف جسر IPC آمن بدون منح الواجهة صلاحيات نظام الملفات"
          action={
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void onRefreshHardware()}
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              تحديث حالة الأجهزة
            </Button>
          }
        />
        <CardBody className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Monitor className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                  بيئة التشغيل الحالية
                </span>
                <Badge variant={isDesktop ? 'success' : 'neutral'}>
                  {isDesktop ? 'تطبيق Electron مكتبي' : 'وضع المتصفح (معاينة وطباعة نظامية)'}
                </Badge>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {bridgeNoteAr}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                  عزل جسر Electron الأمني
                </span>
                <Badge variant="success">مُعدّ ومؤمّن</Badge>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                عزل السياق مفعّل (contextIsolation)، ودمج Node معطّل، مع قنوات IPC مقيدة لطباعة
                الإيصالات والملصقات ودرج النقد فقط.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Printer className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                  الطابعات المكتشفة محلياً
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {printers.length}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {isDesktop
                  ? escPosReady
                    ? 'خدمة إرسال ESC/POS المباشرة جاهزة مع الطابعات المكتشفة.'
                    : 'الطباعة النظامية الصامتة جاهزة عبر طابعات ويندوز المثبتة.'
                  : 'لم يتم اختبار أجهزة مادية في وضع المتصفح — استخدم المعاينة أو شغّل الحزمة المكتبية على ويندوز.'}
              </p>
            </div>
          </div>

          {actionAlert ? <Alert variant={actionAlert.variant}>{actionAlert.text}</Alert> : null}
        </CardBody>
      </Card>

      {/* Printers, Cash Drawer & USB Scanner Settings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            title="تعيين الطابعات ودرج النقد"
            subtitle="اختيار طابعة الإيصالات الحرارية، طابعة ملصقات الباركود، وإعدادات نبضة درج النقد (RJ11)"
            action={
              <Button
                type="button"
                loading={saving}
                onClick={() => void onSave()}
                icon={<Save className="h-4 w-4" aria-hidden="true" />}
              >
                حفظ إعدادات الأجهزة
              </Button>
            }
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  طابعة الإيصالات الحرارية (58 / 80 ملم)
                </label>
                {printers.length > 0 ? (
                  <select
                    value={settings.receiptPrinterName || ''}
                    onChange={(e) =>
                      onChange({ ...settings, receiptPrinterName: e.target.value || null })
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">الطابعة الافتراضية في ويندوز</option>
                    {printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName} {p.isDefault ? '(افتراضية)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    label=""
                    dir="ltr"
                    className="text-left"
                    value={settings.receiptPrinterName || ''}
                    onChange={(e) =>
                      onChange({ ...settings, receiptPrinterName: e.target.value || null })
                    }
                    placeholder="مثال: EPSON TM-T20III / XP-80C"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  طابعة ملصقات الباركود
                </label>
                {printers.length > 0 ? (
                  <select
                    value={settings.labelPrinterName || ''}
                    onChange={(e) =>
                      onChange({ ...settings, labelPrinterName: e.target.value || null })
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">الطابعة الافتراضية في ويندوز</option>
                    {printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName} {p.isDefault ? '(افتراضية)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    label=""
                    dir="ltr"
                    className="text-left"
                    value={settings.labelPrinterName || ''}
                    onChange={(e) =>
                      onChange({ ...settings, labelPrinterName: e.target.value || null })
                    }
                    placeholder="مثال: Xprinter XP-365B / Zebra ZD220"
                  />
                )}
              </div>
            </div>

            {/* Cash Drawer Configuration */}
            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <input
                  type="checkbox"
                  checked={settings.cashDrawerEnabled}
                  onChange={(e) => onChange({ ...settings, cashDrawerEnabled: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                />
                <span>تفعيل درج النقد المتصل عبر طابعة الإيصالات الحرارية (منفذ RJ11)</span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    سياسة الفتح التلقائي
                  </label>
                  <select
                    value={settings.cashDrawerTrigger}
                    disabled={!settings.cashDrawerEnabled}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        cashDrawerTrigger: e.target.value as PrintingSettingsRecord['cashDrawerTrigger'],
                      })
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="on_cash_sale">عند البيع النقدي فقط</option>
                    <option value="manual_only">يدوياً فقط بزر الفتح</option>
                    <option value="disabled">معطّل</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    منفذ النبضة (ESC/POS Pin)
                  </label>
                  <select
                    value={String(settings.cashDrawerPin)}
                    disabled={!settings.cashDrawerEnabled}
                    onChange={(e) =>
                      onChange({ ...settings, cashDrawerPin: Number(e.target.value) === 5 ? 5 : 2 })
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="2">المنفذ 2 (القياسي — أغلب الطابعات)</option>
                    <option value="5">المنفذ 5 (بديل)</option>
                  </select>
                </div>

                <Input
                  label="مدة النبضة (مللي ثانية)"
                  type="number"
                  min="20"
                  max="500"
                  dir="ltr"
                  disabled={!settings.cashDrawerEnabled}
                  className="text-left tabular-nums"
                  value={String(settings.cashDrawerPulseMs)}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      cashDrawerPulseMs: Math.max(20, Math.min(500, Number(e.target.value) || 100)),
                    })
                  }
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={testingDrawer}
                  disabled={!settings.cashDrawerEnabled}
                  onClick={() => void handleTestCashDrawer()}
                  icon={<Banknote className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  اختبار نبضة درج النقد
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  loading={simulatingFailure}
                  onClick={() => void handleSimulatePrinterDisconnect()}
                  icon={<AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />}
                >
                  اختبار انقطاع الطابعة وتسجيل العطل
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>

        {/* USB Barcode Scanner Live Test & Settings */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="قارئ الباركود (USB Keyboard-Wedge)"
            subtitle="التحقق من استجابة القارئ وسرعة الإدخال ولاحقة الإنهاء"
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  مفتاح إنهاء المسح
                </label>
                <select
                  value={settings.scannerSuffix}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      scannerSuffix: e.target.value === 'Tab' ? 'Tab' : 'Enter',
                    })
                  }
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="Enter">مفتاح Enter (قياسي)</option>
                  <option value="Tab">مفتاح Tab</option>
                </select>
              </div>

              <Input
                label="حد الفاصل الزمني (ملي ثانية)"
                type="number"
                min="15"
                max="250"
                dir="ltr"
                className="text-left tabular-nums"
                value={String(settings.scannerMaxIntervalMs)}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    scannerMaxIntervalMs: Math.max(15, Math.min(250, Number(e.target.value) || 60)),
                  })
                }
              />
            </div>

            <div className="space-y-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-950/40">
              <label
                htmlFor="scanner-live-test"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <Barcode className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                حقل اختبار قارئ الباركود الفوري
              </label>
              <input
                id="scanner-live-test"
                type="text"
                dir="ltr"
                value={scannerValue}
                onChange={(e) => setScannerValue(e.target.value)}
                onKeyDown={handleScannerKeyDown}
                placeholder="ضع المؤشر هنا وامسح أي منتج ثم اضغط Enter..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {scannerStatus ? (
                <p className="text-xs font-medium text-teal-700 dark:text-teal-300">
                  {scannerStatus}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500">
                  يتعرف النظام تلقائياً على قارئات USB السريعة ويعمل بنفس الآلية في شاشة نقطة البيع.
                </p>
              )}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Print Jobs & Hardware Error Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="سجل عمليات الطباعة وإعادة الطباعة"
            subtitle="توثيق كل عملية طباعة أصلية أو نسخة مكررة دون إنشاء فواتير إضافية"
          />
          <CardBody>
            {printJobs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                لم تُسجّل عمليات طباعة بعد.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                      <th className="py-2 text-right font-semibold">النوع / المستند</th>
                      <th className="py-2 text-center font-semibold">النسخة</th>
                      <th className="py-2 text-center font-semibold">الحالة</th>
                      <th className="py-2 text-left font-semibold">الوقت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {printJobs.slice(0, 12).map((job) => (
                      <tr key={job.id}>
                        <td className="py-2">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {JOB_TYPE_LABELS_AR[job.jobType]}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500" dir="ltr">
                            {job.referenceNumber || '—'} · {job.paperWidth || '80mm'}
                          </div>
                        </td>
                        <td className="py-2 text-center">
                          {job.isDuplicate ? (
                            <Badge variant="warning">مكررة #{job.copySequence}</Badge>
                          ) : (
                            <Badge variant="neutral">أصلية</Badge>
                          )}
                        </td>
                        <td className="py-2 text-center">
                          {job.status === 'failed' ? (
                            <Badge variant="danger">فشلت</Badge>
                          ) : (
                            <Badge variant="success">مكتملة</Badge>
                          )}
                        </td>
                        <td className="py-2 text-left tabular-nums text-slate-500">
                          {formatArabicDateTime(job.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="سجل أعطال وتنبيهات الأجهزة"
            subtitle="توثيق انقطاع الطابعات أو فشل درج النقد مع الحفاظ الكامل على الفواتير"
          />
          <CardBody>
            {hardwareLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                لا توجد أعطال أو تنبيهات أجهزة مسجّلة حتى الآن.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto">
                {hardwareLogs.slice(0, 15).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            log.severity === 'error'
                              ? 'danger'
                              : log.severity === 'warning'
                                ? 'warning'
                                : 'info'
                          }
                        >
                          {DEVICE_LABELS_AR[log.deviceType]}
                        </Badge>
                        {log.relatedInvoiceNumber ? (
                          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                            {log.relatedInvoiceNumber}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-500">
                        {formatArabicDateTime(log.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-800 dark:text-slate-200">
                      {log.messageAr}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
