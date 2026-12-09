import { useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { APP_MODULES, MODULE_BY_ID } from './shared/constants/modules';
import type { ModuleId } from './shared/types/domain';
import { hasAnyPermission } from './shared/utils/securityPolicy';
import { AppShell } from './client/components/layout/AppShell';
import { Alert } from './client/components/ui/Alert';
import { Button } from './client/components/ui/Button';
import { Card, CardBody } from './client/components/ui/Card';
import { AuthProvider, useAuth } from './client/context/AuthContext';
import { ThemeProvider } from './client/context/ThemeContext';
import { AccountingPage } from './client/modules/accounting/AccountingPage';
import { LoginPage } from './client/modules/auth/LoginPage';
import { BackupPortabilityPage } from './client/modules/backup/BackupPortabilityPage';
import { CashRegisterPage } from './client/modules/cash-register/CashRegisterPage';
import { CategoriesPage } from './client/modules/categories/CategoriesPage';
import { CustomersPage } from './client/modules/customers/CustomersPage';
import { DashboardPage, useDashboardData } from './client/modules/dashboard/DashboardPage';
import { EmployeesPage } from './client/modules/employees/EmployeesPage';
import { ExpensesPage } from './client/modules/expenses/ExpensesPage';
import { InventoryPage } from './client/modules/inventory/InventoryPage';
import { PosPage } from './client/modules/pos/PosPage';
import { PrintingHardwarePage } from './client/modules/printing/PrintingHardwarePage';
import { ProductsPage } from './client/modules/products/ProductsPage';
import { PurchasesPage } from './client/modules/purchases/PurchasesPage';
import { ReportsPage } from './client/modules/reports/ReportsPage';
import { ReturnsPage } from './client/modules/returns/ReturnsPage';
import { SalesPage } from './client/modules/sales/SalesPage';
import { StoreSettingsPage } from './client/modules/settings/StoreSettingsPage';
import { SuppliersPage } from './client/modules/suppliers/SuppliersPage';
import { ModuleWorkspacePage } from './client/modules/workspace/ModuleWorkspacePage';

function AuthenticatedWorkspace() {
  const { user } = useAuth();

  const firstAllowedModule = useMemo<ModuleId>(() => {
    const found = APP_MODULES.find((m) =>
      hasAnyPermission(user, m.requiredAnyPermissions ?? m.requiredPermission)
    );
    return found?.id ?? 'dashboard';
  }, [user]);

  const [activeModule, setActiveModule] = useState<ModuleId>(firstAllowedModule);
  const [resumeDraftId, setResumeDraftId] = useState<number | null>(null);
  const { summary, loading, error, reload } = useDashboardData();

  useEffect(() => {
    const def = MODULE_BY_ID[activeModule];
    if (def && !hasAnyPermission(user, def.requiredAnyPermissions ?? def.requiredPermission)) {
      setActiveModule(firstAllowedModule);
    }
  }, [activeModule, firstAllowedModule, user]);

  const handleDataChanged = () => {
    void reload();
  };

  const handleResumeDraftInPos = (invoiceId: number) => {
    setResumeDraftId(invoiceId);
    setActiveModule('pos');
  };

  const activeDef = MODULE_BY_ID[activeModule];
  const isModuleAllowed =
    activeDef && hasAnyPermission(user, activeDef.requiredAnyPermissions ?? activeDef.requiredPermission);

  return (
    <AppShell activeModule={activeModule} onSelectModule={setActiveModule}>
      {!isModuleAllowed ? (
        <Card className="mx-auto max-w-lg">
          <CardBody className="flex flex-col items-center py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              ليست لديك الصلاحية للوصول إلى هذه الوحدة
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              حسابك الحالي ({user?.roleNameAr}) لا يمتلك صلاحية فتح «{activeDef?.titleAr}».
            </p>
            <Button
              className="mt-5"
              onClick={() => setActiveModule(firstAllowedModule)}
            >
              العودة إلى الصفحة المتاحة
            </Button>
          </CardBody>
        </Card>
      ) : activeModule === 'dashboard' ? (
        <DashboardPage
          onSelectModule={setActiveModule}
          summary={summary}
          loading={loading}
          error={error}
          onRefresh={handleDataChanged}
        />
      ) : activeModule === 'pos' ? (
        <PosPage
          resumeDraftId={resumeDraftId}
          onDraftConsumed={() => setResumeDraftId(null)}
          onDataChanged={handleDataChanged}
        />
      ) : activeModule === 'sales' ? (
        <SalesPage
          onOpenPos={() => setActiveModule('pos')}
          onResumeDraftInPos={handleResumeDraftInPos}
          onDataChanged={handleDataChanged}
        />
      ) : activeModule === 'returns' ? (
        <ReturnsPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'categories' ? (
        <CategoriesPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'products' ? (
        <ProductsPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'inventory' ? (
        <InventoryPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'suppliers' ? (
        <SuppliersPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'purchases' ? (
        <PurchasesPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'customers' ? (
        <CustomersPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'cash_register' ? (
        <CashRegisterPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'expenses' ? (
        <ExpensesPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'accounting' ? (
        <AccountingPage />
      ) : activeModule === 'reports' ? (
        <ReportsPage />
      ) : activeModule === 'employees' ? (
        <EmployeesPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'printing' ? (
        <PrintingHardwarePage onDataChanged={handleDataChanged} />
      ) : activeModule === 'backup' ? (
        <BackupPortabilityPage onDataChanged={handleDataChanged} />
      ) : activeModule === 'settings' ? (
        <StoreSettingsPage onSettingsSaved={handleDataChanged} />
      ) : (
        <ModuleWorkspacePage
          moduleId={activeModule}
          summary={summary}
          onSelectModule={setActiveModule}
        />
      )}
    </AppShell>
  );
}

function MarketProRoot() {
  const { bootstrapping, bootstrapError, user, refreshStatus } = useAuth();

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F4F6F9] text-slate-700 dark:bg-[#0B1120] dark:text-slate-200">
        <Loader2 className="h-7 w-7 animate-spin text-[#0D9488]" aria-hidden="true" />
        <p className="text-sm font-medium">جارٍ تشغيل ماركت برو والتحقق من قاعدة البيانات المحلية...</p>
      </div>
    );
  }

  if (bootstrapError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] p-6 dark:bg-[#0B1120]">
        <div className="w-full max-w-md space-y-4">
          <Alert variant="error" title="تعذر الاتصال بالخادم المحلي">
            {bootstrapError}
          </Alert>
          <Button
            variant="primary"
            className="w-full"
            onClick={() => {
              void refreshStatus();
            }}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            إعادة المحاولة
          </Button>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return <AuthenticatedWorkspace />;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MarketProRoot />
      </AuthProvider>
    </ThemeProvider>
  );
}
