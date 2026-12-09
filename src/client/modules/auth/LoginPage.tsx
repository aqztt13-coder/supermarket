import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Store,
  Sun,
  User,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  formatArabicGregorianDate,
} from '../../../shared/utils/formatters';
import {
  initialAdminSetupSchema,
  loginSchema,
} from '../../../shared/validation/auth.schema';
import { adminRecoverySchema } from '../../../shared/validation/security.schema';
import { ApiClientError, apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { PasswordStrengthIndicator } from '../employees/AccountSecurityDialogs';

export function LoginPage() {
  const { status, setupInitialAdmin, login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isInitialSetup = Boolean(status?.needsInitialSetup);

  // Setup state
  const [storeName, setStoreName] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Offline Admin Recovery state
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recUsername, setRecUsername] = useState('');
  const [recKey, setRecKey] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recConfirmPassword, setRecConfirmPassword] = useState('');
  const [recoveryResult, setRecoveryResult] = useState<{
    username: string;
    newRecoveryKey: string;
  } | null>(null);
  const [copiedRecKey, setCopiedRecKey] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const clearErrors = () => {
    setFormError(null);
    setFieldErrors({});
  };

  const handleSetupSubmit = async (event: FormEvent) => {
    event.preventDefault();
    clearErrors();

    const parsed = initialAdminSetupSchema.safeParse({
      storeName,
      fullName,
      username: setupUsername,
      password: setupPassword,
      confirmPassword,
      phone,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'general');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFormError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة الحقول المطلوبة.');
      return;
    }

    setSubmitting(true);
    try {
      await setupInitialAdmin(parsed.data);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setFormError(error.message);
        if (error.details) {
          setFieldErrors(error.details);
        }
      } else {
        setFormError('تعذر إكمال التهيئة الأولية. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    clearErrors();

    const parsed = loginSchema.safeParse({ username, password });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'general');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFormError(parsed.error.issues[0]?.message ?? 'يرجى إدخال بيانات الدخول.');
      return;
    }

    setSubmitting(true);
    try {
      await login(parsed.data);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setFormError(error.message);
      } else {
        setFormError('تعذر تسجيل الدخول حالياً. يرجى المحاولة مرة أخرى.');
      }
      } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (event: FormEvent) => {
    event.preventDefault();
    clearErrors();

    const parsed = adminRecoverySchema.safeParse({
      username: recUsername,
      recoveryKey: recKey,
      newPassword: recNewPassword,
      confirmPassword: recConfirmPassword,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'general');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFormError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة حقول الاستعادة.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{
        ok: true;
        username: string;
        newRecoveryKey: string;
      }>('/api/auth/recover-admin', {
        method: 'POST',
        body: parsed.data,
      });
      setRecoveryResult({ username: res.username, newRecoveryKey: res.newRecoveryKey });
      setUsername(res.username);
      setPassword('');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setFormError(error.message);
      } else {
        setFormError('تعذر تنفيذ عملية الاستعادة حالياً.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const todayFormatted = formatArabicGregorianDate(new Date(), DEFAULT_TIMEZONE);

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0B1120] lg:grid lg:grid-cols-12">
      {/* Right Showcase Panel (Brand & Operational Guarantees) */}
      <aside className="relative flex flex-col justify-between bg-[#0B1F3A] px-8 py-10 text-white lg:col-span-5 xl:col-span-5 dark:bg-[#061326]">
        {/* Subtle geometric architectural grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              'linear-gradient(to left, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />

        <div className="relative">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0D9488] text-white">
              <Store className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-xl font-bold tracking-tight text-white">
                ماركت برو
              </p>
              <p className="text-xs text-slate-300">نظام إدارة السوبرماركت ونقاط البيع</p>
            </div>
          </div>

          <div className="mt-12 max-w-md">
            <h1 className="font-display text-2xl font-bold leading-snug text-white lg:text-3xl">
              إدارة تجارية دقيقة ومستقرة لمتجرك في كل لحظة
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              بيئة عمل متكاملة لإدارة المبيعات والمخزون والصندوق والمحاسبة، صُممت للعمل بكفاءة عالية على حاسوب المتجر دون الحاجة إلى اتصال بالإنترنت.
            </p>
          </div>

          <dl className="mt-10 space-y-5 border-t border-white/10 pt-8">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#14B8A6]">
                <WifiOff className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <dt className="text-sm font-semibold text-white">تشغيل محلي كامل دون إنترنت</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-slate-300">
                  استمرارية كاملة في البيع والجرد وإصدار الفواتير بغض النظر عن توفر الشبكة.
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#14B8A6]">
                <Database className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <dt className="text-sm font-semibold text-white">قاعدة بيانات محلية موثوقة</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-slate-300">
                  حفظ فوري للمعاملات والقيود المرجعية وسجل التدقيق في مجلد بيانات مستقل وآمن.
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#14B8A6]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <dt className="text-sm font-semibold text-white">صلاحيات وتدقيق محاسبي دقيق</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-slate-300">
                  دعم كامل للدينار العراقي، البيع بالوزن، والتقويم الميلادي بتوقيت بغداد.
                </dd>
              </div>
            </div>
          </dl>
        </div>

        <div className="relative mt-10 flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-400">
          <span>{todayFormatted}</span>
          <span>نسخة التأسيس المستقلة</span>
        </div>
      </aside>

      {/* Left Authentication Form Panel */}
      <main className="flex flex-col justify-between px-6 py-8 lg:col-span-7 lg:px-14 xl:px-20">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isInitialSetup ? 'الإعداد الأولي للمتجر' : status?.storeName || 'ماركت برو'}
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'التبديل إلى المظهر الفاتح' : 'التبديل إلى المظهر الداكن'}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                <span>المظهر الفاتح</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>المظهر الداكن</span>
              </>
            )}
          </button>
        </div>

        <div className="mx-auto my-8 w-full max-w-md">
          {isInitialSetup ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-6">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  إعداد مدير النظام والمتجر
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  مرحباً بك في ماركت برو. أنشئ حساب المدير الرئيسي وسمّ متجرك لبدء العمل فوراً.
                </p>
              </div>

              {formError ? (
                <Alert variant="error" className="mb-5">
                  {formError}
                </Alert>
              ) : null}

              <form onSubmit={handleSetupSubmit} noValidate className="space-y-4">
                <Input
                  label="اسم السوبرماركت أو المتجر"
                  name="storeName"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  error={fieldErrors.storeName}
                  placeholder="مثال: سوبرماركت الرافدين المركزي"
                  leadingIcon={<Store className="h-4 w-4" aria-hidden="true" />}
                />

                <Input
                  label="الاسم الكامل لمدير النظام"
                  name="fullName"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  error={fieldErrors.fullName}
                  placeholder="مثال: أحمد كريم المنصور"
                  leadingIcon={<User className="h-4 w-4" aria-hidden="true" />}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="اسم المستخدم للدخول"
                    name="username"
                    required
                    dir="ltr"
                    className="text-left"
                    value={setupUsername}
                    onChange={(e) => setSetupUsername(e.target.value)}
                    error={fieldErrors.username}
                    placeholder="أدخل اسم المستخدم"
                    autoComplete="username"
                  />

                  <Input
                    label="رقم الهاتف (اختياري)"
                    name="phone"
                    dir="ltr"
                    className="text-left tabular-nums"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    error={fieldErrors.phone}
                    placeholder="07700000000"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="كلمة المرور"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    error={fieldErrors.password}
                    helperText="8 أحرف على الأقل"
                    autoComplete="new-password"
                  />

                  <Input
                    label="تأكيد كلمة المرور"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    error={fieldErrors.confirmPassword}
                    autoComplete="new-password"
                  />
                </div>

                <PasswordStrengthIndicator password={setupPassword} />

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPassword}
                    onChange={(e) => setShowPassword(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                  />
                  <span>إظهار كلمة المرور أثناء الكتابة</span>
                </label>

                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  className="mt-2 w-full"
                >
                  إنشاء حساب المدير والبدء بالعمل
                </Button>
              </form>
            </div>
          ) : recoveryMode ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryMode(false);
                    setRecoveryResult(null);
                    clearErrors();
                  }}
                  className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline dark:text-[#14B8A6] cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>العودة إلى تسجيل الدخول</span>
                </button>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  استعادة حساب مدير النظام محلياً
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  استخدم مفتاح الاستعادة المحفوظ لإعادة تعيين كلمة مرور المدير وفك القفل دون الحاجة للإنترنت.
                </p>
              </div>

              {recoveryResult ? (
                <div className="space-y-4">
                  <Alert variant="success" title="تمت استعادة الحساب بنجاح">
                    تم تحديث كلمة مرور الحساب ({recoveryResult.username}) وإلغاء جميع الجلسات السابقة. يرجى حفظ مفتاح الاستعادة الجديد أدناه قبل تسجيل الدخول.
                  </Alert>

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-3 dark:border-slate-700 dark:bg-slate-950">
                    <code
                      dir="ltr"
                      className="select-all font-mono text-sm font-bold tracking-wider text-slate-900 dark:text-slate-100"
                    >
                      {recoveryResult.newRecoveryKey}
                    </code>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(recoveryResult.newRecoveryKey);
                          setCopiedRecKey(true);
                          window.setTimeout(() => setCopiedRecKey(false), 2000);
                        } catch {
                          // ignore clipboard error
                        }
                      }}
                      icon={
                        copiedRecKey ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )
                      }
                    >
                      {copiedRecKey ? 'تم النسخ' : 'نسخ'}
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="lg"
                    className="w-full"
                    onClick={() => {
                      setRecoveryMode(false);
                      setRecoveryResult(null);
                      clearErrors();
                    }}
                  >
                    الانتقال لتسجيل الدخول بكلمة المرور الجديدة
                  </Button>
                </div>
              ) : (
                <>
                  {formError ? (
                    <Alert variant="error" className="mb-4">
                      {formError}
                    </Alert>
                  ) : null}

                  <form onSubmit={handleRecoverySubmit} noValidate className="space-y-4">
                    <Input
                      label="اسم مستخدم مدير النظام"
                      required
                      dir="ltr"
                      className="text-left"
                      value={recUsername}
                      onChange={(e) => setRecUsername(e.target.value)}
                      error={fieldErrors.username}
                      placeholder="admin"
                    />

                    <Input
                      label="مفتاح الاستعادة المحفوظ"
                      required
                      dir="ltr"
                      className="text-left font-mono"
                      value={recKey}
                      onChange={(e) => setRecKey(e.target.value)}
                      error={fieldErrors.recoveryKey}
                      placeholder="MP-XXXX-XXXX-XXXX-XXXX"
                      leadingIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input
                        label="كلمة المرور الجديدة"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={recNewPassword}
                        onChange={(e) => setRecNewPassword(e.target.value)}
                        error={fieldErrors.newPassword}
                        autoComplete="new-password"
                      />
                      <Input
                        label="تأكيد كلمة المرور"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={recConfirmPassword}
                        onChange={(e) => setRecConfirmPassword(e.target.value)}
                        error={fieldErrors.confirmPassword}
                        autoComplete="new-password"
                      />
                    </div>

                    <PasswordStrengthIndicator password={recNewPassword} />

                    <Button type="submit" size="lg" loading={submitting} className="w-full">
                      إعادة تعيين كلمة مرور المدير
                    </Button>
                  </form>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-6">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  تسجيل الدخول
                </h2>
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                  أدخل بيانات حسابك للوصول إلى لوحة إدارة {status?.storeName || 'المتجر'}.
                </p>
              </div>

              {formError ? (
                <Alert variant="error" className="mb-5">
                  {formError}
                </Alert>
              ) : null}

              <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
                <Input
                  label="اسم المستخدم"
                  name="username"
                  required
                  dir="ltr"
                  className="text-left"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  error={fieldErrors.username}
                  placeholder="أدخل اسم المستخدم"
                  autoComplete="username"
                  leadingIcon={<User className="h-4 w-4" aria-hidden="true" />}
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password-input"
                      className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                    >
                      كلمة المرور
                      <span className="mr-1 text-rose-600 dark:text-rose-400" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>إخفاء</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>إظهار</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400 dark:text-slate-500">
                      <Lock className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <input
                      id="login-password-input"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      placeholder="أدخل كلمة المرور"
                      className={`h-10 w-full rounded-lg border bg-white pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 ${
                        fieldErrors.password
                          ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20'
                          : 'border-slate-300 focus:border-[#0D9488] focus:ring-[#0D9488]/20 dark:border-slate-700'
                      }`}
                    />
                  </div>
                  {fieldErrors.password ? (
                    <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                      {fieldErrors.password}
                    </p>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  className="mt-2 w-full"
                >
                  دخول إلى النظام
                </Button>

                <div className="border-t border-slate-100 pt-3 text-center dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      clearErrors();
                      setRecoveryResult(null);
                      setRecUsername(username);
                      setRecKey('');
                      setRecNewPassword('');
                      setRecConfirmPassword('');
                      setRecoveryMode(true);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 transition-colors hover:text-[#0F766E] dark:text-slate-400 dark:hover:text-[#14B8A6] cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>استعادة حساب مدير النظام عبر مفتاح الاستعادة</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        <footer className="text-center text-xs text-slate-500 dark:text-slate-400">
          ماركت برو · نظام محلي مستقل لإدارة السوبرماركت
        </footer>
      </main>
    </div>
  );
}
