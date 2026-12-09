import { PanelRightClose, PanelRightOpen, Store, X } from 'lucide-react';
import { APP_MODULES, MODULE_GROUPS } from '../../../shared/constants/modules';
import type { ModuleId, UserProfile } from '../../../shared/types/domain';
import { hasAnyPermission } from '../../../shared/utils/securityPolicy';
import { ModuleIcon } from './ModuleIcon';

interface SidebarProps {
  activeModule: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  storeName: string;
  storeLogoUrl?: string | null;
  user: UserProfile;
}

export function Sidebar({
  activeModule,
  onSelectModule,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  storeName,
  storeLogoUrl,
  user,
}: SidebarProps) {
  const handleSelect = (id: ModuleId) => {
    onSelectModule(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full flex-col bg-[#0B1F3A] text-slate-100 dark:bg-[#061326]">
      {/* Brand Header */}
      <div
        className={`flex h-16 shrink-0 items-center border-b border-white/10 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#0D9488] text-white">
            {storeLogoUrl ? (
              <img
                src={storeLogoUrl}
                alt={storeName}
                className="h-full w-full bg-white object-contain p-0.5"
              />
            ) : (
              <Store className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          {!collapsed ? (
            <div className="min-w-0">
              <p className="font-display text-base font-bold leading-tight text-white whitespace-nowrap truncate">
                ماركت برو
              </p>
              <p className="mt-0.5 text-[11px] text-slate-300/80 truncate" title={storeName}>
                {storeName}
              </p>
            </div>
          ) : null}
        </div>

        {/* Mobile close button */}
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة الجانبية"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="القائمة الرئيسية للنظام"
        className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3.5"
      >
        {MODULE_GROUPS.map((group) => {
          const items = APP_MODULES.filter((m) => {
            if (m.groupId !== group.id) return false;
            return hasAnyPermission(user, m.requiredAnyPermissions ?? m.requiredPermission);
          });
          if (items.length === 0) return null;
          return (
            <div key={group.id}>
              {!collapsed ? (
                <p className="mb-1 px-2.5 text-[11px] font-semibold text-slate-400/90">
                  {group.labelAr}
                </p>
              ) : (
                <div className="mx-auto mb-1.5 h-px w-7 bg-white/10" aria-hidden="true" />
              )}

              <ul className="space-y-0.5">
                {items.map((mod) => {
                  const isActive = activeModule === mod.id;
                  return (
                    <li key={mod.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(mod.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? mod.titleAr : undefined}
                        className={`group flex w-full items-center rounded-lg text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6] cursor-pointer ${
                          collapsed
                            ? 'justify-center px-2 py-2'
                            : 'gap-2.5 px-3 py-1.5 text-right'
                        } ${
                          isActive
                            ? 'bg-[#0D9488] text-white'
                            : 'text-slate-300 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <ModuleIcon
                          moduleId={mod.id}
                          className={`h-4 w-4 shrink-0 ${
                            isActive
                              ? 'text-white'
                              : 'text-slate-400 group-hover:text-slate-100'
                          }`}
                        />
                        {!collapsed ? (
                          <span className="min-w-0 flex-1 truncate whitespace-nowrap">
                            {mod.shortTitleAr}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Desktop Collapse Footer */}
      <div className="hidden shrink-0 border-t border-white/10 p-2.5 lg:block">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
          className={`flex w-full items-center rounded-lg py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/8 hover:text-white cursor-pointer ${
            collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
          }`}
        >
          {collapsed ? (
            <PanelRightOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <>
              <PanelRightClose className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">طي القائمة الجانبية</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed-Width RTL Sidebar */}
      <aside
        className={`hidden h-full shrink-0 overflow-hidden border-l border-slate-800/80 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[74px]' : 'w-[256px]'
        }`}
      >
        {navContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[272px] max-w-[82vw] shrink-0 shadow-2xl">{navContent}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            onClick={onCloseMobile}
            className="flex-1 bg-slate-950/60"
          />
        </div>
      ) : null}
    </>
  );
}
