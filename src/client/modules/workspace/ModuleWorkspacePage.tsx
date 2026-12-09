import { ArrowRight, CheckCircle2, Database, Settings } from 'lucide-react';
import { MODULE_BY_ID, TABLE_LABELS_AR } from '../../../shared/constants/modules';
import type { DashboardSummaryResponse, ModuleId } from '../../../shared/types/domain';
import { ModuleIcon } from '../../components/layout/ModuleIcon';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';

interface ModuleWorkspacePageProps {
  moduleId: ModuleId;
  summary: DashboardSummaryResponse | null;
  onSelectModule: (id: ModuleId) => void;
}

export function ModuleWorkspacePage({
  moduleId,
  summary,
  onSelectModule,
}: ModuleWorkspacePageProps) {
  const definition = MODULE_BY_ID[moduleId];
  const tableCountMap = new Map(
    (summary?.systemHealth.tableCounts ?? []).map((entry) => [entry.tableName, entry.rowCount])
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#0D9488] dark:border-slate-800 dark:bg-slate-900">
            <ModuleIcon moduleId={moduleId} className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {definition.titleAr}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {definition.descriptionAr}
            </p>
          </div>
        </div>

        <Button
          variant="secondary"
          size="md"
          onClick={() => onSelectModule('dashboard')}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          العودة إلى لوحة التحكم
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Honest Foundation Status Card */}
        <Card className="xl:col-span-8">
          <CardHeader
            title="حالة الوحدة التشغيلية"
            subtitle="تم تجهيز البنية المعمارية وجداول قاعدة البيانات المحلية لهذه الوحدة"
          />
          <CardBody>
            <EmptyState
              className="py-12"
              icon={<Database className="h-6 w-6 text-[#0D9488]" aria-hidden="true" />}
              title={`البنية الأساسية لوحدة «${definition.titleAr}» جاهزة ومرتبطة بقاعدة البيانات`}
              description="في مرحلة التأسيس الحالية، تم إنشاء الجداول والعلاقات والفهارس والصلاحيات الخاصة بهذه الوحدة داخل قاعدة البيانات المحلية. سيتم تفعيل شاشات الإدخال والعمليات الكاملة لهذه الوحدة في المرحلة التطويرية المخصصة لها دون التأثير على بياناتك."
              action={
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onSelectModule('dashboard')}
                  >
                    استعراض لوحة التحكم
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onSelectModule('settings')}
                    icon={<Settings className="h-4 w-4" aria-hidden="true" />}
                  >
                    ضبط إعدادات المتجر
                  </Button>
                </div>
              }
            />
          </CardBody>
        </Card>

        {/* Connected Migrated SQLite Tables */}
        <Card className="xl:col-span-4">
          <CardHeader
            title="جداول البيانات المرتبطة"
            subtitle="عدد السجلات الفعلية الحالية في قاعدة البيانات المحلية"
          />
          <CardBody>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {definition.relatedTables.map((tableName) => {
                const count = tableCountMap.get(tableName) ?? 0;
                const labelAr = TABLE_LABELS_AR[tableName] ?? tableName;
                return (
                  <li
                    key={tableName}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-800 truncate dark:text-slate-200">
                        {labelAr}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-600 tabular-nums dark:text-slate-300">
                      {count} سجل
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
