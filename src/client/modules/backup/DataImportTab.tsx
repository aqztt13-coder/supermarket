import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  Upload,
} from 'lucide-react';
import {
  IMPORT_ENTITY_LABELS_AR,
  type DataImportLogRecord,
  type ImportCommitResponse,
  type ImportDuplicateMode,
  type ImportEntityType,
  type ImportPreviewResponse,
  type ParsedImportFileResponse,
} from '../../../shared/types/settingsBackup';
import { formatArabicDateTime } from '../../../shared/utils/formatters';
import { buildCsvString } from '../../../shared/utils/portabilityUtils';
import {
  apiDownloadBlob,
  apiRequest,
  triggerBrowserDownload,
} from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';

interface DataImportTabProps {
  canViewHistory: boolean;
  onDataChanged: () => void;
}

const IMPORT_ENTITIES: ImportEntityType[] = [
  'categories',
  'products',
  'suppliers',
  'customers',
  'opening_inventory',
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المختار.'));
    reader.readAsDataURL(file);
  });
}

export function DataImportTab({ canViewHistory, onDataChanged }: DataImportTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [entityType, setEntityType] = useState<ImportEntityType>('products');
  const [duplicateMode, setDuplicateMode] = useState<ImportDuplicateMode>('skip');
  const [filePayload, setFilePayload] = useState<{ filename: string; dataBase64: string } | null>(
    null
  );
  const [parsed, setParsed] = useState<ParsedImportFileResponse | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [history, setHistory] = useState<DataImportLogRecord[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadHistory = async () => {
    if (!canViewHistory) return;
    try {
      const res = await apiRequest<{ items: DataImportLogRecord[] }>(
        '/api/portability/import/history'
      );
      setHistory(res.items);
    } catch {
      // Ignore if caller lacks backup.manage
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [canViewHistory]);

  const resetWizard = (nextEntity?: ImportEntityType) => {
    if (nextEntity) setEntityType(nextEntity);
    setFilePayload(null);
    setParsed(null);
    setColumnMapping({});
    setPreview(null);
    setCommitResult(null);
    setError(null);
    setSuccess(null);
  };

  const handleDownloadTemplate = async (format: 'xlsx' | 'csv') => {
    setError(null);
    try {
      const { blob, filename } = await apiDownloadBlob(
        `/api/portability/templates/${entityType}?format=${format}`,
        `market_pro_template_${entityType}.${format}`
      );
      triggerBrowserDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنزيل نموذج الاستيراد.');
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setSuccess(null);
    setPreview(null);
    setCommitResult(null);
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await apiRequest<ParsedImportFileResponse>('/api/portability/import/parse', {
        method: 'POST',
        body: {
          entityType,
          filename: file.name,
          dataBase64,
        },
      });
      setFilePayload({ filename: file.name, dataBase64 });
      setParsed(res);
      setColumnMapping(res.suggestedMapping);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل ملف الاستيراد.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!filePayload) return;
    setError(null);
    setSuccess(null);
    setCommitResult(null);
    setBusy(true);
    try {
      const res = await apiRequest<ImportPreviewResponse>('/api/portability/import/preview', {
        method: 'POST',
        body: {
          entityType,
          filename: filePayload.filename,
          dataBase64: filePayload.dataBase64,
          columnMapping,
          duplicateMode,
        },
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التحقق من بيانات الملف.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!filePayload) return;
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await apiRequest<ImportCommitResponse>('/api/portability/import/commit', {
        method: 'POST',
        body: {
          entityType,
          filename: filePayload.filename,
          dataBase64: filePayload.dataBase64,
          columnMapping,
          duplicateMode,
        },
      });
      setCommitResult(res);
      setSuccess(
        `اكتمل استيراد ${IMPORT_ENTITY_LABELS_AR[entityType]}: تمت إضافة ${res.importedCount}، تحديث ${res.updatedCount}، تجاهل ${res.skippedCount}، أخطاء ${res.errorCount}.`
      );
      onDataChanged();
      void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام عملية الاستيراد.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadErrorReport = () => {
    if (!commitResult || commitResult.errorReport.length === 0) return;
    const csv = buildCsvString(
      ['رقم الصف', 'البيان', 'أسباب الرفض'],
      commitResult.errorReport.map((item) => [
        item.rowNumber,
        item.summaryAr,
        item.errorsAr.join(' | '),
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerBrowserDownload(blob, `import_errors_${commitResult.entityType}.csv`);
  };

  return (
    <div className="space-y-6">
      {error ? <Alert variant="error">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      {/* Step 1: Entity, Template & Upload */}
      <Card>
        <CardHeader
          title="الخطوة الأولى: اختيار نوع البيانات ورفع الملف"
          subtitle="يدعم ملفات Excel (.xlsx) وملفات CSV باللغة العربية مع اكتشاف التكرار والتدقيق المسبق"
        />
        <CardBody className="space-y-5">
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
            {IMPORT_ENTITIES.map((ent) => (
              <button
                key={ent}
                type="button"
                onClick={() => resetWizard(ent)}
                className={`rounded-lg border px-3 py-2.5 text-center text-xs font-semibold transition-colors cursor-pointer ${
                  entityType === ent
                    ? 'border-[#0D9488] bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {IMPORT_ENTITY_LABELS_AR[ent]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-900/40">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                رفع ملف استيراد ({IMPORT_ENTITY_LABELS_AR[entityType]})
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يمكنك تنزيل القالب الجاهز بصيغة Excel أو CSV وتعبئته ثم رفعه هنا
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleDownloadTemplate('xlsx')}
                icon={<FileSpreadsheet className="h-4 w-4 text-emerald-600" aria-hidden="true" />}
              >
                قالب Excel
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleDownloadTemplate('csv')}
                icon={<Download className="h-4 w-4" aria-hidden="true" />}
              >
                قالب CSV
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />
              <Button
                type="button"
                loading={busy && !parsed}
                onClick={() => fileInputRef.current?.click()}
                icon={<Upload className="h-4 w-4" aria-hidden="true" />}
              >
                اختيار ملف (.xlsx / .csv)
              </Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Step 2: Column Mapping & Duplicate Policy */}
      {parsed ? (
        <Card>
          <CardHeader
            title="الخطوة الثانية: مطابقة الأعمدة وسياسة التكرار"
            subtitle={`الملف: ${parsed.filename} — عدد الصفوف المكتشفة: ${parsed.totalRows} صف`}
            action={
              <Button
                type="button"
                loading={busy}
                onClick={() => void handlePreview()}
                icon={<Play className="h-4 w-4" aria-hidden="true" />}
              >
                معاينة وفحص البيانات
              </Button>
            }
          />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                عند اكتشاف سجل مكرر:
              </span>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="duplicateMode"
                  checked={duplicateMode === 'skip'}
                  onChange={() => setDuplicateMode('skip')}
                />
                <span>تجاهل السجل المكرر والإبقاء على البيانات الحالية</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="duplicateMode"
                  checked={duplicateMode === 'update'}
                  onChange={() => setDuplicateMode('update')}
                />
                <span>تحديث السجل القائم بالبيانات الجديدة</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {parsed.fields.map((field) => (
                <div
                  key={field.key}
                  className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {field.labelAr}
                    </span>
                    {field.required ? <Badge variant="danger">مطلوب</Badge> : null}
                  </div>
                  <select
                    value={columnMapping[field.key] ?? ''}
                    onChange={(e) =>
                      setColumnMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">— غير مربوط —</option>
                    {parsed.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* Step 3: Dry-run Preview & Validation */}
      {preview ? (
        <Card>
          <CardHeader
            title="الخطوة الثالثة: نتائج التدقيق والمعاينة قبل التنفيذ"
            subtitle="لن يتم إدخال أي صف يحتوي على أخطاء، ويمكنك اعتماد الصفوف الصالحة داخل معاملة واحدة آمنة"
            action={
              <Button
                type="button"
                loading={busy}
                disabled={
                  preview.validCount === 0 &&
                  !(duplicateMode === 'update' && preview.duplicateCount > 0)
                }
                onClick={() => void handleCommit()}
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              >
                اعتماد وتنفيذ الاستيراد
              </Button>
            }
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">إجمالي الصفوف</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {preview.totalRows}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <p className="text-xs text-emerald-700 dark:text-emerald-300">صفوف جديدة صالحة</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {preview.validCount}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
                <p className="text-xs text-amber-700 dark:text-amber-300">سجلات مكررة</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
                  {preview.duplicateCount}
                </p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
                <p className="text-xs text-rose-700 dark:text-rose-300">صفوف بها أخطاء</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
                  {preview.errorCount}
                </p>
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-right text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">الصف</th>
                    <th className="px-3 py-2">البيان</th>
                    <th className="px-3 py-2">الحالة</th>
                    <th className="px-3 py-2">الإجراء المتوقع</th>
                    <th className="px-3 py-2">الملاحظات / الأخطاء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preview.rows.map((row) => (
                    <tr key={row.rowNumber}>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-500">
                        #{row.rowNumber}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {row.summaryAr}
                      </td>
                      <td className="px-3 py-2">
                        {row.status === 'valid' ? (
                          <Badge variant="success">صالح</Badge>
                        ) : row.status === 'duplicate' ? (
                          <Badge variant="warning">مكرر</Badge>
                        ) : (
                          <Badge variant="danger">خطأ</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {row.actionAr}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {row.errorsAr.length > 0
                          ? row.errorsAr.join(' — ')
                          : row.duplicateReasonAr || 'جاهز للاستيراد'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* Step 4: Error Report Download if any errors existed on commit */}
      {commitResult && commitResult.errorReport.length > 0 ? (
        <Card>
          <CardHeader
            title="تقرير الصفوف المرفوضة أثناء الاستيراد"
            subtitle={`تم رفض ${commitResult.errorReport.length} صف لوجود أخطاء في البيانات`}
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleDownloadErrorReport}
                icon={<Download className="h-4 w-4" aria-hidden="true" />}
              >
                تنزيل تقرير الأخطاء (CSV)
              </Button>
            }
          />
          <CardBody className="space-y-2">
            {commitResult.errorReport.slice(0, 20).map((err) => (
              <div
                key={err.rowNumber}
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong>صف #{err.rowNumber} ({err.summaryAr}):</strong> {err.errorsAr.join(' — ')}
                </span>
              </div>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {/* Import History */}
      {canViewHistory && history.length > 0 ? (
        <Card>
          <CardHeader title="سجل عمليات الاستيراد السابقة" />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">النوع</th>
                    <th className="px-4 py-2.5">اسم الملف</th>
                    <th className="px-4 py-2.5">جديد</th>
                    <th className="px-4 py-2.5">محدّث</th>
                    <th className="px-4 py-2.5">متجاهل</th>
                    <th className="px-4 py-2.5">أخطاء</th>
                    <th className="px-4 py-2.5">بواسطة</th>
                    <th className="px-4 py-2.5">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                        {IMPORT_ENTITY_LABELS_AR[item.entityType]}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                        {item.sourceFilename}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-emerald-700 dark:text-emerald-300">
                        {item.importedCount}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-sky-700 dark:text-sky-300">
                        {item.updatedCount}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-amber-700 dark:text-amber-300">
                        {item.skippedCount}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-rose-700 dark:text-rose-300">
                        {item.errorCount}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {item.createdByName}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-slate-500">
                        {formatArabicDateTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
