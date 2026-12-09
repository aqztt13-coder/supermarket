import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  Clock,
  KeyRound,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
  User,
  X,
} from 'lucide-react';
import { MODULE_BY_ID } from '../../../shared/constants/modules';
import type {
  ModuleId,
  NotificationItem,
  SearchResultItem,
  UserProfile,
} from '../../../shared/types/domain';
import {
  DEFAULT_TIMEZONE,
  formatArabicGregorianDate,
  formatBaghdadTime,
} from '../../../shared/utils/formatters';
import { hasAnyPermission } from '../../../shared/utils/securityPolicy';
import { apiRequest } from '../../api/httpClient';
import { useTheme } from '../../context/ThemeContext';

interface TopBarProps {
  activeModule: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  onOpenMobileMenu: () => void;
  user: UserProfile;
  timezone: string;
  onLogout: () => Promise<void>;
  onOpenChangePassword: () => void;
  onOpenMySessions: () => void;
  notifications: NotificationItem[];
  onRefreshNotifications: () => void;
}

export function TopBar({
  activeModule,
  onSelectModule,
  onOpenMobileMenu,
  user,
  timezone,
  onLogout,
  onOpenChangePassword,
  onOpenMySessions,
  notifications,
  onRefreshNotifications,
}: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const [now, setNow] = useState<Date>(() => new Date());

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Dropdown menus state
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const effectiveTz = timezone || DEFAULT_TIMEZONE;
  const activeDef = MODULE_BY_ID[activeModule];

  // Live Baghdad clock updated every second
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Debounced global search against real backend /api/search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const handle = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiRequest<{ items: SearchResultItem[] }>(
          `/api/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        setSearchResults(res.items);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setSearchResults([]);
        }
      } finally {
        setSearching(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [searchQuery]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleChooseSearchResult = (item: SearchResultItem) => {
    onSelectModule(item.targetModule);
    setSearchOpen(false);
    setSearchQuery('');
  };

  const warningCount = notifications.filter((n) => n.severity === 'warning').length;

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6 dark:border-slate-800 dark:bg-slate-900">
      {/* Start Zone: Mobile Menu Trigger + Active Module Title */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="فتح القائمة الجانبية"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="min-w-0">
          <h1 className="font-display text-base font-bold text-slate-900 truncate whitespace-nowrap dark:text-slate-100">
            {activeDef.titleAr}
          </h1>
          <p className="hidden text-xs text-slate-500 xl:block dark:text-slate-400 whitespace-nowrap">
            ماركت برو · {activeDef.shortTitleAr}
          </p>
        </div>
      </div>

      {/* Center Zone: Global Search */}
      <div ref={searchContainerRef} className="relative flex-1 max-w-md">
        <label htmlFor="global-search-input" className="sr-only">
          البحث الشامل في النظام
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute inset-y-0 right-3 my-auto h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="global-search-input"
            type="search"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            placeholder="بحث شامل في الوحدات، المنتجات، العملاء، الفواتير..."
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pr-9 pl-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0D9488] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-950"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults([]);
              }}
              aria-label="مسح البحث"
              className="absolute inset-y-0 left-2.5 my-auto flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Search Dropdown */}
        {searchOpen && searchQuery.trim().length > 0 ? (
          <div
            role="listbox"
            aria-label="نتائج البحث الشامل"
            className="absolute left-0 right-0 top-12 z-40 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
          >
            {searching ? (
              <p className="px-4 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                جارٍ البحث في قاعدة البيانات المحلية...
              </p>
            ) : searchResults.length === 0 ? (
              <p className="px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد نتائج مطابقة لعبارة «{searchQuery}»
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleChooseSearchResult(item)}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3 text-right transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate dark:text-slate-100">
                          {item.titleAr}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 truncate dark:text-slate-400">
                          {item.subtitleAr}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-[#0F766E] dark:text-[#14B8A6]">
                        {item.categoryLabelAr}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      {/* End Zone: Date/Time, Theme Switcher, Notifications, Profile Menu */}
      <div className="flex shrink-0 items-center gap-2 lg:gap-3">
        {/* Live Gregorian Date & Baghdad Time */}
        <div
          className="hidden items-center gap-3 border-l border-slate-200 pl-3 text-xs text-slate-600 md:flex dark:border-slate-800 dark:text-slate-300"
          aria-label="التاريخ والوقت المحلي بتوقيت بغداد"
        >
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
            <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>{formatArabicGregorianDate(now, effectiveTz)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 whitespace-nowrap tabular-nums dark:text-slate-100">
            <Clock className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
            <span>{formatBaghdadTime(now, effectiveTz)}</span>
          </span>
        </div>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'التبديل إلى المظهر الفاتح' : 'التبديل إلى المظهر الداكن'}
          title={theme === 'dark' ? 'المظهر الفاتح' : 'المظهر الداكن'}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {/* Notifications Area */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => {
              const next = !notifOpen;
              setNotifOpen(next);
              setProfileOpen(false);
              if (next) {
                onRefreshNotifications();
              }
            }}
            aria-expanded={notifOpen}
            aria-label="الإشعارات والتنبيهات"
            className="relative flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {notifications.length > 0 ? (
              <span
                className={`text-xs font-semibold tabular-nums ${
                  warningCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {notifications.length}
              </span>
            ) : null}
          </button>

          {notifOpen ? (
            <div className="absolute left-0 top-12 z-40 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  الإشعارات والتنبيهات
                </h2>
                <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {notifications.length} إشعار
                </span>
              </div>

              {notifications.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد إشعارات جديدة حالياً.
                </p>
              ) : (
                <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {notifications.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.targetModule) {
                            onSelectModule(item.targetModule);
                          }
                          setNotifOpen(false);
                        }}
                        className="block w-full px-4 py-3 text-right transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {item.titleAr}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              item.severity === 'warning'
                                ? 'text-amber-700 dark:text-amber-400'
                                : item.severity === 'success'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {item.severity === 'warning'
                              ? 'تنبيه'
                              : item.severity === 'success'
                                ? 'سليم'
                                : 'معلومة'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {item.messageAr}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        {/* User Profile Menu */}
        <div ref={profileRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setNotifOpen(false);
            }}
            aria-expanded={profileOpen}
            aria-label="قائمة حساب المستخدم"
            className="flex h-10 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 text-right transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 cursor-pointer"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0B1F3A] text-white dark:bg-[#0D9488] dark:text-slate-950">
              <User className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="hidden text-right sm:block">
              <p className="text-xs font-semibold leading-tight text-slate-900 whitespace-nowrap dark:text-slate-100">
                {user.fullName}
              </p>
              <p className="text-[11px] leading-tight text-slate-500 whitespace-nowrap dark:text-slate-400">
                {user.roleNameAr}
              </p>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          {profileOpen ? (
            <div className="absolute left-0 top-12 z-40 w-64 rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
              <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {user.fullName}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {user.roleNameAr} · {user.username}
                </p>
              </div>
              <div className="p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    onOpenChangePassword();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <KeyRound className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <span>تغيير كلمة المرور</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    onOpenMySessions();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Monitor className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <span>جلساتي النشطة</span>
                </button>
                {hasAnyPermission(user, 'settings.manage') ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectModule('settings');
                      setProfileOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Settings className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>إعدادات المتجر</span>
                  </button>
                ) : null}
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    void onLogout();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-rose-700 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
