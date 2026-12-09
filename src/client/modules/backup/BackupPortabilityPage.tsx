import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BACKUP_TRIGGER_LABELS_AR,
  EXPORT_ENTITY_LABELS_AR,
  type BackupInspectionSummary,
  type BackupOverviewResponse,
  type BackupRecord,
  type ExportEntityType,
  type RestoreBackupResult,
} from '../../../shared/types/settingsBackup';
import { formatArabicDateTime } from '../../../shared/utils/formatters';
import { formatBytesAr } from '../../../shared/utils/portabilityUtils';
import { hasAnyPermission } from '../../../shared/utils/securityPolicy';
import {
  apiDownloadBlob,
  apiRequest,
  triggerBrowserDownload,
} from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { DataImportTab } from './DataImportTab';

interface BackupPortabilityPageProps {
  onDataChanged: () => void;
}

type ActiveTab = 'backup' | 'import' | 'export';

const EXPORT_ITEMS: Array<{
  entity: ExportEntityType;
  descriptionAr: string;
  supportsDateRange: boolean;
}> = [
  {
    entity: 'products',
    descriptionAr: 'بطاقات الأصناف، الباركود، التصنيفات، الوحدات، وأسعار الشراء والبيع',
    supportsDateRange: false,
  },
  {
    entity: 'inventory',
    descriptionAr: 'الكميات الحالية، الحدود الدنيا والعليا، التقييم المالي وحالة التوفر',
    supportsDateRange: false,
  },
  {
    entity: 'sales',
    descriptionAr: 'سجل فواتير المبيعات، الكاشير، العملاء، الخصومات، والمدفوعات',
    supportsDateRange: true,
  },
  {
    entity: 'purchases',
    descriptionAr: 'فواتير المشتريات، الموردون، التكاليف الإضافية، والأرصدة المتبقية',
    supportsDateRange: true,
  },
  {
    entity: 'customers',
    descriptionAr: 'ملفات العملاء، الحدود الائتمانية، إجمالي المبيعات والأرصدة المستحقة',
    supportsDateRange: false,
  },
  {
    entity: 'suppliers',
    descriptionAr: 'ملفات الموردين، إجمالي المشتريات والدفعات والأرصدة المستحقة',
    supportsDateRange: false,
  },
  {
    entity: 'expenses',
    descriptionAr: 'سجل المصروفات التشغيلية وتصنيفاتها وطرق الدفع والجهات المستفيدة',
    supportsDateRange: true,
  },
  {
    entity: 'reports',
    descriptionAr: 'ملخص المؤشرات التنفيذية لصافي المبيعات والتكاليف ومجمل وصافي الربح',
    supportsDateRange: true,
  },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف النسخة الاحتياطية.'));
    reader.readAsDataURL(file);
  });
}

export function BackupPortabilityPage({ onDataChanged }: BackupPortabilityPageProps) {
  const { user, refreshMe } = useAuth();
  const uploadBackupRef = useRef<HTMLInputElement>(null);

  const canManageBackup = hasAnyPermission(user, 'backup.manage');
  const canRestoreBackup = hasAnyPermission(user, 'backup.restore');
  const canExport = hasAnyPermission(user, 'reports.export');

  const defaultTab: ActiveTab =
    canManageBackup || canRestoreBackup ? 'backup' : canExport ? 'export' : 'import';
  const [activeTab, setActiveTab] = useState<ActiveTab>(defaultTab);

  // Backup state
  const [overview, setOverview] = useState<BackupOverviewResponse | null>(null);
  const [loading, setLoading] = useState(canManageBackup || canRestoreBackup);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Manual backup note & schedule form
  const [backupNotes, setBackupNotes] = useState('');
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [autoIntervalMinutes, setAutoIntervalMinutes] = useState('360');
  const [autoRetentionCount, setAutoRetentionCount] = useState('15');
  const [customBackupDir, setCustomBackupDir] = useState('');

  // Inspection / Restore Modal state
  const [inspectionModal, setInspectionModal] = useState<{
    inspection: BackupInspectionSummary;
    backupId?: number;
    uploadedFilename?: string;
    uploadedDataBase64?: string;
  } | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Export state
  const [exportFromDate, setExportFromDate] = useState('');
  const [exportToDate, setExportToDate] = useState('');
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!canManageBackup && !canRestoreBackup) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<BackupOverviewResponse>('/api/backups/overview');
      setOverview(data);
      setAutoEnabled(data.autoBackupEnabled);
      setAutoIntervalMinutes(String(data.autoBackupIntervalMinutes));
      setAutoRetentionCount(String(data.autoBackupRetentionCount));
      setCustomBackupDir(
        data.activeBackupsDir === data.defaultBackupsDir ? '' : data.activeBackupsDir
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات النسخ الاحتياطي.');
    } finally {
      setLoading(false);
    }
  }, [canManageBackup, canRestoreBackup]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleCreateManualBackup = async () => {
    setError(null);
    setSuccess(null);
    setBusyAction('create');
    try {
      const created = await apiRequest<BackupRecord>('/api/backups', {
        method: 'POST',
        body: { notesAr: backupNotes.trim() || null },
      });
      setBackupNotes('');
      setSuccess(
        `تم إنشاء النسخة الاحتياطية "${created.filename}" والتحقق من سلامتها (${formatBytesAr(created.sizeBytes)}).`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء النسخة الاحتياطية.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusyAction('schedule');
    try {
      const updated = await apiRequest<BackupOverviewResponse>('/api/backups/schedule', {
        method: 'PUT',
        body: {
          backupCustomDir: customBackupDir.trim() || null,
          autoBackupEnabled: autoEnabled,
          autoBackupIntervalMinutes: Number(autoIntervalMinutes),
          autoBackupRetentionCount: Number(autoRetentionCount),
        },
      });
      setOverview(updated);
      setSuccess('تم حفظ إعدادات الجدولة ومجلد النسخ الاحتياطي بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات الجدولة.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyBackup = async (backup: BackupRecord) => {
    setError(null);
    setSuccess(null);
    setBusyAction(`verify-${backup.id}`);
    try {
      const res = await apiRequest<{
        record: BackupRecord;
        inspection: BackupInspectionSummary;
      }>(`/api/backups/${backup.id}/verify`, { method: 'POST' });
      setRestorePassword('');
      setRestoreError(null);
      setInspectionModal({
        inspection: res.inspection,
        backupId: backup.id,
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فحص ملف النسخة الاحتياطية.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadBackup = async (backup: BackupRecord) => {
    setError(null);
    setBusyAction(`download-${backup.id}`);
    try {
      const { blob, filename } = await apiDownloadBlob(
        `/api/backups/${backup.id}/download`,
        backup.filename
      );
      triggerBrowserDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنزيل ملف النسخة الاحتياطية.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteBackup = async (backup: BackupRecord) => {
    setError(null);
    setSuccess(null);
    setBusyAction(`delete-${backup.id}`);
    try {
      await apiRequest(`/api/backups/${backup.id}`, { method: 'DELETE' });
      setSuccess(`تم حذف النسخة الاحتياطية "${backup.filename}".`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف النسخة الاحتياطية.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadBackupForInspection = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setSuccess(null);
    setBusyAction('inspect-upload');
    try {
      const dataBase64 = await fileToBase64(file);
      const inspection = await apiRequest<BackupInspectionSummary>('/api/backups/inspect-upload', {
        method: 'POST',
        body: {
          filename: file.name,
          dataBase64,
        },
      });
      setRestorePassword('');
      setRestoreError(null);
      setInspectionModal({
        inspection,
        uploadedFilename: file.name,
        uploadedDataBase64: dataBase64,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فحص ملف النسخة الاحتياطية المختار.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteRestore = async (e: FormEvent) => {
    e.preventDefault();
    if (!inspectionModal || !inspectionModal.inspection.valid) return;
    if (!restorePassword.trim()) {
      setRestoreError('يرجى إدخال كلمة مرور المدير لتأكيد الاستعادة.');
      return;
    }

    setRestoreBusy(true);
    setRestoreError(null);
    try {
      const result = await apiRequest<RestoreBackupResult>('/api/backups/restore', {
        method: 'POST',
        body: {
          backupId: inspectionModal.backupId,
          uploadedFilename: inspectionModal.uploadedFilename,
          uploadedDataBase64: inspectionModal.uploadedDataBase64,
          confirmAdminPassword: restorePassword,
        },
      });
      setInspectionModal(null);
      setRestorePassword('');
      setSuccess(
        `تمت استعادة قاعدة البيانات بنجاح من "${result.restoredFromFilename}" وتم حفظ نسخة أمان تلقائية (${result.safetyBackup.filename}).`
      );
      await refreshMe();
      onDataChanged();
      await loadOverview();
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'تعذرت استعادة قاعدة البيانات.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleExport = async (entity: ExportEntityType, format: 'xlsx' | 'csv') => {
    setError(null);
    setSuccess(null);
    const key = `${entity}-${format}`;
    setExportingKey(key);
    try {
      const params = new URLSearchParams({ format });
      if (exportFromDate) params.set('fromDate', exportFromDate);
      if (exportToDate) params.set('toDate', exportToDate);
      const { blob, filename } = await apiDownloadBlob(
        `/api/portability/export/${entity}?${params.toString()}`,
        `market_pro_${entity}.${format}`
      );
      triggerBrowserDownload(blob, filename);
      setSuccess(`تم تصدير "${EXPORT_ENTITY_LABELS_AR[entity]}" بصيغة ${format.toUpperCase()} بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير البيانات.');
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            النسخ الاحتياطي ونقل البيانات
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            حماية بيانات المتجر محلياً دون إنترنت، الاستعادة الآمنة، واستيراد وتصدير ملفات Excel و CSV
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {canManageBackup || canRestoreBackup ? (
          <button
            type="button"
            onClick={() => {
              setActiveTab('backup');
              setError(null);
              setSuccess(null);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'backup'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <DatabaseBackup className="h-4 w-4" aria-hidden="true" />
            <span>النسخ الاحتياطي والاستعادة</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => {
            setActiveTab('import');
            setError(null);
            setSuccess(null);
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'import'
              ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>استيراد البيانات (Excel / CSV)</span>
        </button>

        {canExport ? (
          <button
            type="button"
            onClick={() => {
              setActiveTab('export');
              setError(null);
              setSuccess(null);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'export'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>تصدير البيانات الشامل</span>
          </button>
        ) : null}
      </div>

      {success ? <Alert variant="success">{success}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* TAB 1: BACKUP & RESTORE */}
      {activeTab === 'backup' ? (
        loading ? (
          <div className="space-y-4">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : overview ? (
          <div className="space-y-6">
            {/* Local Data Protection Summary */}
            <Card>
              <CardHeader
                title="حماية البيانات المحلية ومسار التخزين"
                subtitle="تُحفظ قاعدة البيانات خارج مجلد التثبيت لضمان عدم فقدانها عند التحديث أو إعادة التثبيت — بدون أي اعتماد سحابي"
              />
              <CardBody className="grid grid-cols-1 gap-4 md:grid-cols-4">
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <HardDrive className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                    <span>حجم قاعدة البيانات</span>
                  </div>
                  <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBytesAr(overview.storageInfo.databaseSizeBytes)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    المخطط v{overview.storageInfo.schemaVersion} • نمط {overview.storageInfo.journalMode}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span>سلامة القاعدة الحالية</span>
                  </div>
                  <div className="mt-1.5">
                    {overview.storageInfo.integrityOk ? (
                      <Badge variant="success">سليمة ومطابقة</Badge>
                    ) : (
                      <Badge variant="danger">تتطلب فحصاً</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    النسخ المحفوظة: {overview.backups.length} نسخة
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 p-3 md:col-span-2 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <FolderOpen className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                    <span>مجلد النسخ الاحتياطي النشط (محلي أو قرص USB خارجي)</span>
                  </div>
                  <code
                    dir="ltr"
                    className="mt-1.5 block truncate rounded bg-slate-100 px-2 py-1 font-mono text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                    title={overview.activeBackupsDir}
                  >
                    {overview.activeBackupsDir}
                  </code>
                  <p className="mt-1 text-[11px] text-slate-500">
                    مسار ويندوز القياسي:{' '}
                    <span dir="ltr" className="font-mono">
                      {overview.storageInfo.windowsProductionTemplate}
                    </span>
                  </p>
                </div>
              </CardBody>
            </Card>

            {/* Manual Backup + Scheduled Auto-Backup */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {canManageBackup ? (
                <Card className="lg:col-span-5">
                  <CardHeader
                    title="إنشاء نسخة احتياطية فورية"
                    subtitle="يستخدم آلية لقطة SQLite المتسقة مع تفريغ WAL وفحص SHA-256"
                  />
                  <CardBody className="space-y-4">
                    <Input
                      label="ملاحظة اختيارية للنسخة"
                      value={backupNotes}
                      onChange={(e) => setBackupNotes(e.target.value)}
                      placeholder="مثال: قبل جرد نهاية الشهر"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        loading={busyAction === 'create'}
                        onClick={() => void handleCreateManualBackup()}
                        icon={<DatabaseBackup className="h-4 w-4" aria-hidden="true" />}
                      >
                        إنشاء نسخة احتياطية الآن
                      </Button>

                      {canRestoreBackup ? (
                        <>
                          <input
                            ref={uploadBackupRef}
                            type="file"
                            accept=".sqlite,.db,.sqlite3"
                            className="hidden"
                            onChange={(e) => void handleUploadBackupForInspection(e)}
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            loading={busyAction === 'inspect-upload'}
                            onClick={() => uploadBackupRef.current?.click()}
                            icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                          >
                            استعادة من ملف خارجي
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </CardBody>
                </Card>
              ) : null}

              {canManageBackup ? (
                <Card className="lg:col-span-7">
                  <CardHeader
                    title="النسخ الاحتياطي التلقائي المجدول"
                    subtitle="يعمل تلقائياً أثناء تشغيل التطبيق مع تدوير النسخ القديمة"
                  />
                  <CardBody>
                    <form onSubmit={handleSaveSchedule} className="space-y-4">
                      <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoEnabled}
                          onChange={(e) => setAutoEnabled(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                        />
                        <span>تفعيل النسخ الاحتياطي التلقائي أثناء تشغيل النظام</span>
                      </label>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            تكرار النسخ التلقائي
                          </label>
                          <select
                            value={autoIntervalMinutes}
                            onChange={(e) => setAutoIntervalMinutes(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="30">كل 30 دقيقة</option>
                            <option value="60">كل ساعة</option>
                            <option value="180">كل 3 ساعات</option>
                            <option value="360">كل 6 ساعات (موصى به)</option>
                            <option value="720">كل 12 ساعة</option>
                            <option value="1440">مرة يومياً (كل 24 ساعة)</option>
                          </select>
                        </div>

                        <Input
                          label="عدد الأجيال التلقائية المحفوظة"
                          type="number"
                          min="1"
                          max="200"
                          dir="ltr"
                          className="text-left tabular-nums"
                          value={autoRetentionCount}
                          onChange={(e) => setAutoRetentionCount(e.target.value)}
                        />
                      </div>

                      <Input
                        label="مسار مجلد حفظ مخصص (اختياري — مثل قرص USB خارجي)"
                        dir="ltr"
                        className="text-left font-mono text-xs"
                        value={customBackupDir}
                        onChange={(e) => setCustomBackupDir(e.target.value)}
                        placeholder={overview.defaultBackupsDir}
                        helperText="اتركه فارغاً لاستخدام مجلد النسخ الاحتياطي الافتراضي المحلي"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-slate-500 tabular-nums">
                          {overview.lastAutoBackupAt
                            ? `آخر نسخة تلقائية: ${formatArabicDateTime(overview.lastAutoBackupAt)}`
                            : 'لم تُنفذ نسخة تلقائية مجدولة بعد'}
                        </p>
                        <Button
                          type="submit"
                          variant="secondary"
                          loading={busyAction === 'schedule'}
                        >
                          حفظ إعدادات الجدولة
                        </Button>
                      </div>
                    </form>
                  </CardBody>
                </Card>
              ) : null}
            </div>

            {/* Backup History Table */}
            <Card>
              <CardHeader
                title="سجل النسخ الاحتياطية المحلية"
                subtitle="يمكنك فحص سلامة أي نسخة، تنزيلها إلى وحدة تخزين خارجية، أو استعادتها بأمان"
              />
              <CardBody className="p-0">
                {overview.backups.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500">
                    لا توجد نسخ احتياطية مسجلة بعد. اضغط «إنشاء نسخة احتياطية الآن» لحفظ أول نسخة.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-3">اسم الملف</th>
                          <th className="px-4 py-3">النوع</th>
                          <th className="px-4 py-3">الحجم</th>
                          <th className="px-4 py-3">الحالة</th>
                          <th className="px-4 py-3">التاريخ والمنشئ</th>
                          <th className="px-4 py-3 text-left">الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overview.backups.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                            <td className="px-4 py-3">
                              <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100" dir="ltr">
                                {b.filename}
                              </p>
                              {b.notesAr ? (
                                <p className="mt-0.5 text-[11px] text-slate-500">{b.notesAr}</p>
                              ) : null}
                            </td>
                            <td className="px-4 py-3">
                              <Badge
                                variant={
                                  b.triggerType === 'pre_restore'
                                    ? 'info'
                                    : b.triggerType === 'scheduled'
                                      ? 'neutral'
                                      : 'success'
                                }
                              >
                                {BACKUP_TRIGGER_LABELS_AR[b.triggerType]}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 tabular-nums text-slate-700 dark:text-slate-300">
                              {formatBytesAr(b.sizeBytes)}
                            </td>
                            <td className="px-4 py-3">
                              {b.status === 'verified' && b.fileExists ? (
                                <Badge variant="success">موثّقة وسليمة</Badge>
                              ) : b.status === 'missing' || !b.fileExists ? (
                                <Badge variant="warning">الملف مفقود</Badge>
                              ) : (
                                <Badge variant="danger">تالفة</Badge>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <p className="tabular-nums text-slate-700 dark:text-slate-300">
                                {formatArabicDateTime(b.createdAt)}
                              </p>
                              <p className="text-[11px] text-slate-500">{b.createdByName}</p>
                            </td>
                            <td className="px-4 py-3 text-left">
                              <div className="inline-flex flex-wrap items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  disabled={!b.fileExists}
                                  loading={busyAction === `verify-${b.id}`}
                                  onClick={() => void handleVerifyBackup(b)}
                                  icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                                >
                                  فحص / استعادة
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={!b.fileExists}
                                  loading={busyAction === `download-${b.id}`}
                                  onClick={() => void handleDownloadBackup(b)}
                                  icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                                >
                                  تنزيل
                                </Button>
                                {canManageBackup ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    loading={busyAction === `delete-${b.id}`}
                                    onClick={() => void handleDeleteBackup(b)}
                                    icon={<Trash2 className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />}
                                  >
                                    حذف
                                  </Button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        ) : null
      ) : null}

      {/* TAB 2: DATA IMPORT */}
      {activeTab === 'import' ? (
        <DataImportTab canViewHistory={canManageBackup} onDataChanged={onDataChanged} />
      ) : null}

      {/* TAB 3: DATA EXPORT */}
      {activeTab === 'export' && canExport ? (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="نطاق التاريخ للتقارير والعمليات (اختياري)"
              subtitle="يُطبق على تصدير المبيعات والمشتريات والمصروفات والتقارير التنفيذية"
            />
            <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Input
                label="من تاريخ"
                type="date"
                dir="ltr"
                value={exportFromDate}
                onChange={(e) => setExportFromDate(e.target.value)}
              />
              <Input
                label="إلى تاريخ"
                type="date"
                dir="ltr"
                value={exportToDate}
                onChange={(e) => setExportToDate(e.target.value)}
              />
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setExportFromDate('');
                    setExportToDate('');
                  }}
                >
                  تصدير جميع الفترات
                </Button>
              </div>
            </CardBody>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {EXPORT_ITEMS.map((item) => (
              <Card key={item.entity}>
                <CardBody className="flex h-full flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        {EXPORT_ENTITY_LABELS_AR[item.entity]}
                      </h3>
                      {item.supportsDateRange ? <Badge variant="neutral">يدعم التاريخ</Badge> : null}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {item.descriptionAr}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1"
                      loading={exportingKey === `${item.entity}-xlsx`}
                      onClick={() => void handleExport(item.entity, 'xlsx')}
                      icon={<FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Excel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      loading={exportingKey === `${item.entity}-csv`}
                      onClick={() => void handleExport(item.entity, 'csv')}
                      icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      CSV
                    </Button>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {/* SAFE RESTORE & INSPECTION MODAL */}
      {inspectionModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  فحص واستعادة النسخة الاحتياطية
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500" dir="ltr">
                  {inspectionModal.inspection.filename}
                </p>
              </div>
              {inspectionModal.inspection.valid ? (
                <Badge variant="success">نسخة صالحة وسليمة</Badge>
              ) : (
                <Badge variant="danger">نسخة غير صالحة</Badge>
              )}
            </div>

            <div className="mt-4 space-y-4">
              {!inspectionModal.inspection.valid ? (
                <Alert variant="error" title="تم رفض الملف لحماية قاعدة البيانات الحالية">
                  {inspectionModal.inspection.errorAr ||
                    'هذا الملف تالف أو لا يطابق هيكل قاعدة بيانات ماركت برو.'}
                </Alert>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/40">
                    <div>
                      <span className="text-slate-500">المتجر</span>
                      <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                        {inspectionModal.inspection.storeName || '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">الحجم والمخطط</span>
                      <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatBytesAr(inspectionModal.inspection.sizeBytes)} (v
                        {inspectionModal.inspection.schemaVersion})
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">المنتجات / التصنيفات</span>
                      <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {inspectionModal.inspection.counts.products} /{' '}
                        {inspectionModal.inspection.counts.categories}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">فواتير المبيعات</span>
                      <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {inspectionModal.inspection.counts.salesInvoices}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">فواتير المشتريات</span>
                      <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {inspectionModal.inspection.counts.purchaseInvoices}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">العملاء / الموردون</span>
                      <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {inspectionModal.inspection.counts.customers} /{' '}
                        {inspectionModal.inspection.counts.suppliers}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/40 px-3 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/30">
                    <span className="block font-semibold text-slate-600 dark:text-slate-300">
                      بصمة التحقق الأمنية (SHA-256)
                    </span>
                    <code
                      dir="ltr"
                      className="mt-1 block break-all text-left font-mono text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      {inspectionModal.inspection.sha256}
                    </code>
                  </div>

                  {canRestoreBackup ? (
                    <form onSubmit={handleExecuteRestore} className="space-y-4">
                      <Alert variant="warning" title="تنبيه قبل الاستعادة">
                        سيقوم النظام تلقائياً بإنشاء <strong>نسخة أمان فورية</strong> لقاعدة البيانات
                        الحالية قبل الاستبدال، وإعادة الفحص بعد الاستعادة لضمان سلامة البيانات.
                      </Alert>

                      {restoreError ? <Alert variant="error">{restoreError}</Alert> : null}

                      <Input
                        label="أدخل كلمة مرور المدير الحالية لتأكيد الاستعادة"
                        type="password"
                        required
                        value={restorePassword}
                        onChange={(e) => setRestorePassword(e.target.value)}
                        placeholder="كلمة مرور حسابك الحالي"
                      />

                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={restoreBusy}
                          onClick={() => setInspectionModal(null)}
                        >
                          إغلاق
                        </Button>
                        <Button
                          type="submit"
                          variant="danger"
                          loading={restoreBusy}
                          icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                        >
                          تأكيد واستعادة قاعدة البيانات
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex items-center justify-between pt-2">
                      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        تم التحقق من سلامة النسخة بنجاح
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setInspectionModal(null)}
                      >
                        إغلاق
                      </Button>
                    </div>
                  )}
                </>
              )}

              {!inspectionModal.inspection.valid ? (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setInspectionModal(null)}
                  >
                    إغلاق
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
