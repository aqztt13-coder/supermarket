import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  Monitor,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { ActiveSessionRecord } from '../../../shared/types/security';
import { DEFAULT_TIMEZONE, formatArabicDateTime } from '../../../shared/utils/formatters';
import { evaluatePasswordPolicy } from '../../../shared/utils/securityPolicy';
import { changeOwnPasswordSchema } from '../../../shared/validation/security.schema';
import { ApiClientError, apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';

export function PasswordStrengthIndicator({ password }: { password: string }) {
  if (!password) return null;
  const evaluation = evaluatePasswordPolicy(password);
  const strengthText =
    evaluation.strength === 'strong'
      ? 'قوية'
      : evaluation.strength === 'fair'
        ? 'متوسطة'
        : 'ضعيفة';
  const barColor =
    evaluation.strength === 'strong'
      ? 'bg-emerald-600'
      : evaluation.strength === 'fair'
        ? 'bg-amber-500'
        : 'bg-rose-500';
  const textColor =
    evaluation.strength === 'strong'
      ? 'text-emerald-700 dark:text-emerald-400'
      : evaluation.strength === 'fair'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-rose-700 dark:text-rose-400';

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-600 dark:text-slate-400">قوة كلمة المرور</span>
        <span className={`font-semibold ${textColor}`}>{strengthText}</span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-sm transition-colors ${
              evaluation.score >= step ? barColor : 'bg-slate-200 dark:bg-slate-800'
            }`}
          />
        ))}
      </div>
      {evaluation.errors.length > 0 ? (
        <ul className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
          {evaluation.errors.map((issue) => (
            <li key={issue}>• {issue}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>تستوفي كلمة المرور متطلبات الأمان المعتمدة.</span>
        </p>
      )}
    </div>
  );
}

interface ChangePasswordDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function ChangePasswordDialog({ open, onClose, onSuccess }: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccessMsg(null);
    }
  }, [open]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const parsed = changeOwnPasswordSchema.safeParse({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'يرجى مراجعة الحقول المطلوبة.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: true; revokedOtherSessions: number }>(
        '/api/auth/change-password',
        { method: 'POST', body: parsed.data }
      );
      setSuccessMsg(
        res.revokedOtherSessions > 0
          ? `تم تحديث كلمة المرور بنجاح وإنهاء ${res.revokedOtherSessions} جلسة أخرى نشطة.`
          : 'تم تحديث كلمة المرور الخاصة بك بنجاح.'
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onSuccess?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'تعذر تحديث كلمة المرور حالياً.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="تغيير كلمة المرور"
      subtitle="حدّث كلمة مرور حسابك الشخصي؛ سيتم إنهاء الجلسات الأخرى تلقائياً لزيادة الأمان."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        {successMsg ? <Alert variant="success">{successMsg}</Alert> : null}

        <Input
          label="كلمة المرور الحالية"
          type={showPasswords ? 'text' : 'password'}
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
        />

        <Input
          label="كلمة المرور الجديدة"
          type={showPasswords ? 'text' : 'password'}
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          helperText="8 أحرف على الأقل وتتضمن حروفاً وأرقاماً"
        />

        <PasswordStrengthIndicator password={newPassword} />

        <Input
          label="تأكيد كلمة المرور الجديدة"
          type={showPasswords ? 'text' : 'password'}
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
        />

        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={showPasswords}
            onChange={(e) => setShowPasswords(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
          />
          <span>إظهار كلمات المرور أثناء الكتابة</span>
        </label>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            إغلاق
          </Button>
          <Button type="submit" loading={submitting} icon={<KeyRound className="h-4 w-4" />}>
            حفظ كلمة المرور الجديدة
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface MySessionsDialogProps {
  open: boolean;
  onClose: () => void;
  timezone?: string;
}

export function MySessionsDialog({ open, onClose, timezone }: MySessionsDialogProps) {
  const [sessions, setSessions] = useState<ActiveSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | 'others' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tz = timezone || DEFAULT_TIMEZONE;

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ items: ActiveSessionRecord[] }>('/api/auth/sessions');
      setSessions(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الجلسات.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setNotice(null);
      void loadSessions();
    }
  }, [open, loadSessions]);

  const handleRevoke = async (id: number) => {
    setBusyId(id);
    setError(null);
    try {
      await apiRequest(`/api/auth/sessions/${id}`, { method: 'DELETE' });
      setNotice('تم إنهاء الجلسة المحددة.');
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنهاء الجلسة.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setBusyId('others');
    setError(null);
    try {
      const res = await apiRequest<{ ok: true; revokedCount: number }>(
        '/api/auth/sessions/revoke-others',
        { method: 'POST' }
      );
      setNotice(`تم إنهاء ${res.revokedCount} جلسة أخرى بنجاح.`);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنهاء الجلسات الأخرى.');
    } finally {
      setBusyId(null);
    }
  };

  const otherCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="جلسات العمل النشطة لحسابك"
      subtitle="استعرض الجلسات المفتوحة حالياً وقم بإنهاء أي جلسة غير مستخدمة فوراً."
      size="lg"
      footer={
        <>
          {otherCount > 0 ? (
            <Button
              variant="danger"
              size="sm"
              loading={busyId === 'others'}
              onClick={() => void handleRevokeOthers()}
              icon={<LogOut className="h-3.5 w-3.5" />}
            >
              إنهاء جميع الجلسات الأخرى ({otherCount})
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={onClose}>
            إغلاق
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        {notice ? <Alert variant="success">{notice}</Alert> : null}

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            جارٍ تحميل الجلسات النشطة...
          </p>
        ) : sessions.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            لا توجد جلسات نشطة حالياً.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <Monitor className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        جلسة محلية رقم #{session.id}
                      </span>
                      {session.isCurrent ? (
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          · الجلسة الحالية
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      بدأت: {formatArabicDateTime(session.createdAt, tz)} · تنتهي:{' '}
                      {formatArabicDateTime(session.expiresAt, tz)}
                    </p>
                  </div>
                </div>

                {!session.isCurrent ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busyId === session.id}
                    onClick={() => void handleRevoke(session.id)}
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                  >
                    إنهاء الجلسة
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

interface OneTimeRecoveryKeyDialogProps {
  recoveryKey: string | null;
  onClose: () => void;
  title?: string;
}

export function OneTimeRecoveryKeyDialog({
  recoveryKey,
  onClose,
  title = 'مفتاح استعادة مدير النظام (يُعرض مرة واحدة فقط)',
}: OneTimeRecoveryKeyDialogProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!recoveryKey) return;
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback: user can select text manually
    }
  };

  return (
    <Dialog
      open={Boolean(recoveryKey)}
      onClose={onClose}
      title={title}
      subtitle="احتفظ بهذا المفتاح في مكان آمن خارج الجهاز لاستعادة حساب المدير عند نسيان كلمة المرور دون الحاجة للإنترنت."
      size="md"
      footer={
        <Button variant="primary" onClick={onClose}>
          تم حفظ المفتاح في مكان آمن
        </Button>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning" title="تنبيه أمني هام">
          لا يتم تخزين النص الأصلي لهذا المفتاح في قاعدة البيانات ولن يظهر مجدداً بعد إغلاق هذه النافذة.
        </Alert>

        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-50 px-4 py-3.5 dark:border-slate-700 dark:bg-slate-950">
          <code
            dir="ltr"
            className="select-all font-mono text-base font-bold tracking-wider text-slate-900 dark:text-slate-100"
          >
            {recoveryKey}
          </code>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleCopy()}
            icon={copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
          >
            {copied ? 'تم النسخ' : 'نسخ'}
          </Button>
        </div>

        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p>
            يمكنك استخدام هذا المفتاح من شاشة تسجيل الدخول عبر خيار «استعادة حساب مدير النظام» لإعادة تعيين كلمة مرور المدير وفك القفل، كما يمكنك توليد مفتاح جديد لاحقاً من تبويب أمان النظام.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
