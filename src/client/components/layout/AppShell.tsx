import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ModuleId, NotificationItem } from '../../../shared/types/domain';
import { apiRequest } from '../../api/httpClient';
import { useAuth } from '../../context/AuthContext';
import {
  ChangePasswordDialog,
  MySessionsDialog,
  OneTimeRecoveryKeyDialog,
} from '../../modules/employees/AccountSecurityDialogs';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

interface AppShellProps {
  activeModule: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  children: ReactNode;
}

export function AppShell({ activeModule, onSelectModule, children }: AppShellProps) {
  const { user, store, logout, pendingRecoveryKey, clearPendingRecoveryKey, refreshMe } = useAuth();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [mySessionsOpen, setMySessionsOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: NotificationItem[] }>('/api/notifications');
      setNotifications(res.items);
    } catch {
      // Keep existing notifications if transient failure occurs
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications, store?.updatedAt]);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTo({ top: 0 });
    }
  }, [activeModule]);

  if (!user || !store) {
    return null;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#F4F6F9] text-slate-900 dark:bg-[#0B1120] dark:text-slate-100 print:block print:h-auto print:overflow-visible print:bg-white">
      <div className="no-print flex shrink-0">
        <Sidebar
          activeModule={activeModule}
          onSelectModule={onSelectModule}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          storeName={store.storeName}
          storeLogoUrl={store.logoUrl}
          user={user}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden print:block print:overflow-visible">
        <div className="no-print">
          <TopBar
            activeModule={activeModule}
            onSelectModule={onSelectModule}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            user={user}
            timezone={store.timezone}
            onLogout={logout}
            onOpenChangePassword={() => setChangePasswordOpen(true)}
            onOpenMySessions={() => setMySessionsOpen(true)}
            notifications={notifications}
            onRefreshNotifications={() => {
              void fetchNotifications();
            }}
          />
        </div>

        <main
          ref={mainRef}
          className="flex-1 overflow-y-auto p-4 lg:p-6 print:overflow-visible print:p-0"
        >
          <div className="mx-auto max-w-[1600px] print:max-w-none">{children}</div>
        </main>
      </div>

      <ChangePasswordDialog
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        onSuccess={() => {
          void refreshMe();
        }}
      />

      <MySessionsDialog
        open={mySessionsOpen}
        onClose={() => setMySessionsOpen(false)}
        timezone={store.timezone}
      />

      <OneTimeRecoveryKeyDialog
        recoveryKey={pendingRecoveryKey}
        onClose={clearPendingRecoveryKey}
      />
    </div>
  );
}

