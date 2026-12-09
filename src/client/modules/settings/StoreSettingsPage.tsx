import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Building2,
  Hash,
  ImagePlus,
  Moon,
  Plus,
  Ruler,
  Save,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import type { UnitRecord } from '../../../shared/types/catalog';
import type {
  DateFormatOption,
  NegativeStockPolicy,
  PaymentMethodKey,
  ReceiptPaperWidth,
  StoreSettings,
  TimeFormatOption,
} from '../../../shared/types/domain';
import type {
  DocumentSequenceRecord,
  DocumentSequenceResetPolicy,
  StorageProtectionInfo,
} from '../../../shared/types/settingsBackup';
import { formatArabicDateTime, formatTaxRateBps } from '../../../shared/utils/formatters';
import { formatBytesAr, formatSequencePreview } from '../../../shared/utils/portabilityUtils';
import { updateStoreSettingsSchema } from '../../../shared/validation/store.schema';
import { ApiClientError, apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

interface StoreSettingsPageProps {
  onSettingsSaved: () => void;
}

type SettingsTab = 'profile' | 'system' | 'sequences' | 'units';

const PAYMENT_METHOD_OPTIONS: Array<{ key: PaymentMethodKey; labelAr: string }> = [
  { key: 'cash', labelAr: 'نقدي (الصندوق)' },
  { key: 'card', labelAr: 'بطاقة إلكترونية / كي كارد' },
  { key: 'wallet', labelAr: 'محفظة إلكترونية (زين كاش / آسيا حوالة)' },
  { key: 'credit', labelAr: 'آجل (على حساب العميل)' },
];

const RESET_POLICY_LABELS: Record<DocumentSequenceResetPolicy, string> = {
  never: 'مستمر دون إعادة تعيين',
  yearly: 'إعادة تعيين سنوية',
  monthly: 'إعادة تعيين شهرية',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

export function StoreSettingsPage({ onSettingsSaved }: StoreSettingsPageProps) {
  const { updateLocalStore } = useAuth();
  const { theme, setTheme } = useTheme();
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Store Profile state
  const [storeName, setStoreName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [commercialRegister, setCommercialRegister] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [currencyCode, setCurrencyCode] = useState('IQD');
  const [currencySymbolAr, setCurrencySymbolAr] = useState('د.ع');
  const [timezone, setTimezone] = useState('Asia/Baghdad');
  const [dateFormat, setDateFormat] = useState<DateFormatOption>('DD/MM/YYYY');
  const [timeFormat, setTimeFormat] = useState<TimeFormatOption>('12h');
  const [receiptHeader, setReceiptHeader] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  // System Settings state
  const [taxRatePercent, setTaxRatePercent] = useState('0');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [negativeStockPolicy, setNegativeStockPolicy] = useState<NegativeStockPolicy>('block');
  const [expiryWarningDays, setExpiryWarningDays] = useState('30');
  const [expiryCriticalDays, setExpiryCriticalDays] = useState('7');
  const [maxDiscountPercent, setMaxDiscountPercent] = useState('25');
  const [requireDiscountPermission, setRequireDiscountPermission] = useState(true);
  const [enabledPaymentMethods, setEnabledPaymentMethods] = useState<PaymentMethodKey[]>([
    'cash',
    'card',
    'wallet',
    'credit',
  ]);
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<PaymentMethodKey>('cash');
  const [receiptPaperWidth, setReceiptPaperWidth] = useState<ReceiptPaperWidth>('80mm');
  const [receiptShowLogo, setReceiptShowLogo] = useState(true);
  const [receiptShowBarcode, setReceiptShowBarcode] = useState(true);
  const [receiptShowCashier, setReceiptShowCashier] = useState(true);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [cashRequireOpenShift, setCashRequireOpenShift] = useState(true);
  const [cashDefaultOpeningFloatIqd, setCashDefaultOpeningFloatIqd] = useState('0');
  const [cashVarianceAlertThresholdIqd, setCashVarianceAlertThresholdIqd] = useState('5000');
  const [defaultTheme, setDefaultTheme] = useState<'light' | 'dark'>(theme);

  // Auxiliary data (Storage Info, Document Sequences, Units)
  const [storageInfo, setStorageInfo] = useState<StorageProtectionInfo | null>(null);
  const [sequences, setSequences] = useState<DocumentSequenceRecord[]>([]);
  const [seqEdits, setSeqEdits] = useState<
    Record<
      string,
      { prefix: string; currentNumber: string; paddingLength: string; resetPolicy: DocumentSequenceResetPolicy }
    >
  >({});
  const [savingSeqKey, setSavingSeqKey] = useState<string | null>(null);

  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [newUnitCode, setNewUnitCode] = useState('');
  const [newUnitNameAr, setNewUnitNameAr] = useState('');
  const [newUnitSymbolAr, setNewUnitSymbolAr] = useState('');
  const [newUnitDecimal, setNewUnitDecimal] = useState(false);
  const [addingUnit, setAddingUnit] = useState(false);
  const [editingUnitId, setEditingUnitId] = useState<number | null>(null);
  const [editUnitNameAr, setEditUnitNameAr] = useState('');
  const [editUnitSymbolAr, setEditUnitSymbolAr] = useState('');
  const [editUnitDecimal, setEditUnitDecimal] = useState(false);
  const [editUnitActive, setEditUnitActive] = useState(true);

  const hydrate = (data: StoreSettings) => {
    setStoreName(data.storeName);
    setLegalName(data.legalName ?? '');
    setCommercialRegister(data.commercialRegister ?? '');
    setTaxNumber(data.taxNumber ?? '');
    setPhone(data.phone ?? '');
    setSecondaryPhone(data.secondaryPhone ?? '');
    setEmail(data.email ?? '');
    setCity(data.city ?? '');
    setAddress(data.address ?? '');
    setLogoUrl(data.logoUrl ?? null);
    setCurrencyCode(data.currencyCode || 'IQD');
    setCurrencySymbolAr(data.currencySymbolAr || 'د.ع');
    setTimezone(data.timezone || 'Asia/Baghdad');
    setDateFormat(data.dateFormat || 'DD/MM/YYYY');
    setTimeFormat(data.timeFormat || '12h');
    setTaxRatePercent(String(data.defaultTaxRateBps / 100));
    setLowStockThreshold(String(data.lowStockThresholdDefault));
    setReceiptHeader(data.receiptHeader ?? '');
    setReceiptFooter(data.receiptFooter ?? '');
    setNegativeStockPolicy(data.negativeStockPolicy || 'block');
    setExpiryWarningDays(String(data.expiryWarningDays ?? 30));
    setExpiryCriticalDays(String(data.expiryCriticalDays ?? 7));
    setMaxDiscountPercent(String(data.maxDiscountPercent ?? 25));
    setRequireDiscountPermission(Boolean(data.requireDiscountPermission));
    setEnabledPaymentMethods(
      data.enabledPaymentMethods?.length ? data.enabledPaymentMethods : ['cash']
    );
    setDefaultPaymentMethod(data.defaultPaymentMethod || 'cash');
    setReceiptPaperWidth(data.receiptPaperWidth || '80mm');
    setReceiptShowLogo(Boolean(data.receiptShowLogo));
    setReceiptShowBarcode(Boolean(data.receiptShowBarcode));
    setReceiptShowCashier(Boolean(data.receiptShowCashier));
    setReceiptAutoPrint(Boolean(data.receiptAutoPrint));
    setCashRequireOpenShift(Boolean(data.cashRequireOpenShift));
    setCashDefaultOpeningFloatIqd(String(data.cashDefaultOpeningFloatIqd ?? 0));
    setCashVarianceAlertThresholdIqd(String(data.cashVarianceAlertThresholdIqd ?? 5000));
    setDefaultTheme(data.defaultTheme || 'light');
    setLastUpdatedAt(data.updatedAt);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [settingsData, storageData, seqData, unitsData] = await Promise.all([
        apiRequest<StoreSettings>('/api/store/settings'),
        apiRequest<StorageProtectionInfo>('/api/store/storage-info'),
        apiRequest<{ items: DocumentSequenceRecord[] }>('/api/store/sequences'),
        apiRequest<{ items: UnitRecord[] }>('/api/store/units'),
      ]);
      hydrate(settingsData);
      setStorageInfo(storageData);
      setSequences(seqData.items);
      const nextSeqEdits: typeof seqEdits = {};
      for (const s of seqData.items) {
        nextSeqEdits[s.docType] = {
          prefix: s.prefix,
          currentNumber: String(s.currentNumber),
          paddingLength: String(s.paddingLength),
          resetPolicy: s.resetPolicy,
        };
      }
      setSeqEdits(nextSeqEdits);
      setUnits(unitsData.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات المتجر.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const togglePaymentMethod = (key: PaymentMethodKey) => {
    setEnabledPaymentMethods((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        const next = prev.filter((k) => k !== key);
        if (defaultPaymentMethod === key) {
          setDefaultPaymentMethod(next[0]);
        }
        return next;
      }
      return [...prev, key];
    });
  };

  const handleSaveSettings = async (event: FormEvent) => {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);
    setFieldErrors({});

    const taxNum = Number(taxRatePercent);
    const thresholdNum = Number(lowStockThreshold);

    const payload = {
      storeName,
      legalName: legalName || null,
      commercialRegister: commercialRegister || null,
      taxNumber: taxNumber || null,
      phone: phone || null,
      secondaryPhone: secondaryPhone || null,
      email: email || null,
      city: city || null,
      address: address || null,
      currencyCode,
      currencySymbolAr,
      timezone,
      dateFormat,
      timeFormat,
      defaultTaxRateBps: Number.isFinite(taxNum) ? Math.round(taxNum * 100) : -1,
      receiptHeader: receiptHeader || null,
      receiptFooter: receiptFooter || null,
      lowStockThresholdDefault: Number.isFinite(thresholdNum) ? thresholdNum : -1,
      negativeStockPolicy,
      expiryWarningDays: Number(expiryWarningDays),
      expiryCriticalDays: Number(expiryCriticalDays),
      maxDiscountPercent: Number(maxDiscountPercent),
      requireDiscountPermission,
      enabledPaymentMethods,
      defaultPaymentMethod,
      receiptPaperWidth,
      receiptShowLogo,
      receiptShowBarcode,
      receiptShowCashier,
      receiptAutoPrint,
      cashRequireOpenShift,
      cashDefaultOpeningFloatIqd: Number(cashDefaultOpeningFloatIqd) || 0,
      cashVarianceAlertThresholdIqd: Number(cashVarianceAlertThresholdIqd) || 0,
      defaultTheme,
    };

    const parsed = updateStoreSettingsSchema.safeParse(payload);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'general');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setSaveError(parsed.error.issues[0]?.message ?? 'يرجى التحقق من المدخلات.');
      return;
    }

    setSaving(true);
    try {
      const updated = await apiRequest<StoreSettings>('/api/store/settings', {
        method: 'PUT',
        body: parsed.data,
      });
      hydrate(updated);
      updateLocalStore(updated);
      setTheme(updated.defaultTheme);
      setSaveSuccess('تم حفظ إعدادات المتجر والنظام بنجاح في قاعدة البيانات المحلية.');
      onSettingsSaved();
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSaveError(error.message);
        if (error.details) {
          setFieldErrors(error.details);
        }
      } else {
        setSaveError('تعذر حفظ الإعدادات حالياً.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSaveError(null);
    setSaveSuccess(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setSaveError('صيغة شعار المتجر يجب أن تكون PNG أو JPG أو WEBP فقط.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setSaveError('حجم شعار المتجر يجب ألا يتجاوز 2 ميغابايت.');
      return;
    }

    setLogoBusy(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const updated = await apiRequest<StoreSettings>('/api/store/logo', {
        method: 'POST',
        body: {
          mimeType: file.type,
          dataBase64,
        },
      });
      hydrate(updated);
      updateLocalStore(updated);
      setSaveSuccess('تم رفع شعار المتجر وحفظه محلياً بنجاح.');
      onSettingsSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر رفع شعار المتجر.');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleRemoveLogo = async () => {
    setSaveError(null);
    setSaveSuccess(null);
    setLogoBusy(true);
    try {
      const updated = await apiRequest<StoreSettings>('/api/store/logo', { method: 'DELETE' });
      hydrate(updated);
      updateLocalStore(updated);
      setSaveSuccess('تمت إزالة شعار المتجر.');
      onSettingsSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر إزالة شعار المتجر.');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleSaveSequence = async (docType: string) => {
    const draft = seqEdits[docType];
    if (!draft) return;
    setSaveError(null);
    setSaveSuccess(null);
    setSavingSeqKey(docType);
    try {
      const updated = await apiRequest<DocumentSequenceRecord>(`/api/store/sequences/${docType}`, {
        method: 'PUT',
        body: {
          prefix: draft.prefix.trim().toUpperCase(),
          currentNumber: Number(draft.currentNumber),
          paddingLength: Number(draft.paddingLength),
          resetPolicy: draft.resetPolicy,
        },
      });
      setSequences((prev) => prev.map((s) => (s.docType === docType ? updated : s)));
      setSeqEdits((prev) => ({
        ...prev,
        [docType]: {
          prefix: updated.prefix,
          currentNumber: String(updated.currentNumber),
          paddingLength: String(updated.paddingLength),
          resetPolicy: updated.resetPolicy,
        },
      }));
      setSaveSuccess(`تم تحديث ترقيم "${updated.labelAr}" بنجاح (التالي: ${updated.nextPreview}).`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر تحديث تسلسل المستند.');
    } finally {
      setSavingSeqKey(null);
    }
  };

  const handleCreateUnit = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);
    setAddingUnit(true);
    try {
      const created = await apiRequest<UnitRecord>('/api/store/units', {
        method: 'POST',
        body: {
          code: newUnitCode.trim().toLowerCase(),
          nameAr: newUnitNameAr.trim(),
          symbolAr: newUnitSymbolAr.trim(),
          allowsDecimal: newUnitDecimal,
        },
      });
      setUnits((prev) => [...prev, created]);
      setNewUnitCode('');
      setNewUnitNameAr('');
      setNewUnitSymbolAr('');
      setNewUnitDecimal(false);
      setSaveSuccess(`تمت إضافة وحدة القياس "${created.nameAr}" بنجاح.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر إضافة وحدة القياس.');
    } finally {
      setAddingUnit(false);
    }
  };

  const startEditUnit = (unit: UnitRecord) => {
    setEditingUnitId(unit.id);
    setEditUnitNameAr(unit.nameAr);
    setEditUnitSymbolAr(unit.symbolAr);
    setEditUnitDecimal(unit.allowsDecimal);
    setEditUnitActive(unit.isActive);
  };

  const handleSaveUnit = async (unitId: number) => {
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const updated = await apiRequest<UnitRecord>(`/api/store/units/${unitId}`, {
        method: 'PUT',
        body: {
          nameAr: editUnitNameAr.trim(),
          symbolAr: editUnitSymbolAr.trim(),
          allowsDecimal: editUnitDecimal,
          isActive: editUnitActive,
        },
      });
      setUnits((prev) => prev.map((u) => (u.id === unitId ? updated : u)));
      setEditingUnitId(null);
      setSaveSuccess(`تم تحديث وحدة القياس "${updated.nameAr}".`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر تحديث وحدة القياس.');
    }
  };

  if (loading) {
    return (
      <Card>
        <CardBody className="space-y-4">
          <Skeleton className="h-8 w-56" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        </CardBody>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Alert variant="error" title="تعذر تحميل إعدادات المتجر">
        {loadError}
      </Alert>
    );
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Building2 }> = [
    { id: 'profile', label: 'ملف المتجر والهوية', icon: Building2 },
    { id: 'system', label: 'إعدادات النظام والتشغيل', icon: SlidersHorizontal },
    { id: 'sequences', label: 'ترقيم الفواتير والمستندات', icon: Hash },
    { id: 'units', label: 'وحدات القياس', icon: Ruler },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Primary Save Button */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إعدادات المتجر والنظام
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            إدارة ملف المتجر والشعار، السياسات المالية والمخزنية، الإيصالات، الترقيم، ووحدات القياس
          </p>
        </div>

        {activeTab === 'profile' || activeTab === 'system' ? (
          <Button
            type="button"
            loading={saving}
            onClick={(e) => void handleSaveSettings(e)}
            icon={<Save className="h-4 w-4" aria-hidden="true" />}
          >
            حفظ التغييرات
          </Button>
        ) : null}
      </div>

      {/* Tab Strip */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setSaveError(null);
                setSaveSuccess(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {saveSuccess ? <Alert variant="success">{saveSuccess}</Alert> : null}
      {saveError ? <Alert variant="error">{saveError}</Alert> : null}

      {/* TAB 1: STORE PROFILE */}
      {activeTab === 'profile' ? (
        <form onSubmit={handleSaveSettings} noValidate className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="xl:col-span-8">
            <CardHeader
              title="ملف المتجر والبيانات التجارية"
              subtitle="تظهر هذه البيانات على فواتير البيع، تقارير المحاسبة، وترويسة النظام"
            />
            <CardBody className="space-y-5">
              {/* Store Logo Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt="شعار المتجر"
                        className="h-full w-full object-contain p-1"
                      />
                    ) : (
                      <Building2 className="h-7 w-7 text-slate-400" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      شعار المتجر المحلي
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      يُحفظ محلياً بصيغة PNG أو JPG أو WEBP (بحد أقصى 2 ميغابايت) ويظهر في القائمة والإيصالات
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={logoBusy}
                    onClick={() => logoInputRef.current?.click()}
                    icon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
                  >
                    {logoUrl ? 'تغيير الشعار' : 'رفع شعار'}
                  </Button>
                  {logoUrl ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={logoBusy}
                      onClick={() => void handleRemoveLogo()}
                      icon={<Trash2 className="h-4 w-4 text-rose-500" aria-hidden="true" />}
                    >
                      إزالة
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Input
                  label="اسم المتجر التجاري"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  error={fieldErrors.storeName}
                />
                <Input
                  label="الاسم القانوني أو اسم الشركة"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  error={fieldErrors.legalName}
                  placeholder="اختياري"
                />
                <Input
                  label="رقم السجل التجاري"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={commercialRegister}
                  onChange={(e) => setCommercialRegister(e.target.value)}
                  error={fieldErrors.commercialRegister}
                  placeholder="اختياري"
                />
                <Input
                  label="الرقم الضريبي"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  error={fieldErrors.taxNumber}
                  placeholder="اختياري"
                />
                <Input
                  label="رقم الهاتف الرئيسي"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  error={fieldErrors.phone}
                  placeholder="07700000000"
                />
                <Input
                  label="رقم هاتف بديل"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={secondaryPhone}
                  onChange={(e) => setSecondaryPhone(e.target.value)}
                  error={fieldErrors.secondaryPhone}
                  placeholder="اختياري"
                />
                <Input
                  label="البريد الإلكتروني التجاري"
                  type="email"
                  dir="ltr"
                  className="text-left"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  error={fieldErrors.email}
                  placeholder="store@example.iq"
                />
                <Input
                  label="المدينة / المحافظة"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  error={fieldErrors.city}
                  placeholder="مثال: بغداد"
                />
                <div className="md:col-span-2">
                  <Input
                    label="العنوان التفصيلي"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    error={fieldErrors.address}
                    placeholder="الحي، الشارع، أقرب نقطة دالة"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 md:grid-cols-2 dark:border-slate-800">
                <Input
                  label="عبارة ترويسة الإيصال"
                  value={receiptHeader}
                  onChange={(e) => setReceiptHeader(e.target.value)}
                  error={fieldErrors.receiptHeader}
                  placeholder="أهلاً بكم في متجرنا"
                />
                <Input
                  label="عبارة تذييل الإيصال"
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  error={fieldErrors.receiptFooter}
                  placeholder="شكراً لتسوقكم معنا — البضاعة المباعة ترد خلال 24 ساعة"
                />
              </div>
            </CardBody>
          </Card>

          <Card className="xl:col-span-4">
            <CardHeader
              title="الإعدادات الإقليمية والتوقيت"
              subtitle="الافتراضي: دينار عراقي، توقيت بغداد، واجهة عربية"
            />
            <CardBody className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="رمز العملة"
                  dir="ltr"
                  className="text-left font-mono"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                />
                <Input
                  label="الرمز بالعربية"
                  value={currencySymbolAr}
                  onChange={(e) => setCurrencySymbolAr(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  المنطقة الزمنية
                </label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="Asia/Baghdad">توقيت بغداد (Asia/Baghdad)</option>
                  <option value="Asia/Riyadh">توقيت الرياض (Asia/Riyadh)</option>
                  <option value="Asia/Amman">توقيت عمّان (Asia/Amman)</option>
                  <option value="Asia/Dubai">توقيت دبي (Asia/Dubai)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    صيغة التاريخ
                  </label>
                  <select
                    value={dateFormat}
                    onChange={(e) => setDateFormat(e.target.value as DateFormatOption)}
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="DD-MM-YYYY">DD-MM-YYYY</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    صيغة الوقت
                  </label>
                  <select
                    value={timeFormat}
                    onChange={(e) => setTimeFormat(e.target.value as TimeFormatOption)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="12h">نظام 12 ساعة</option>
                    <option value="24h">نظام 24 ساعة</option>
                  </select>
                </div>
              </div>

              {storageInfo ? (
                <div className="space-y-2 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">حجم قاعدة البيانات</span>
                    <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {formatBytesAr(storageInfo.databaseSizeBytes)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">إصدار المخطط</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      v{storageInfo.schemaVersion}
                    </span>
                  </div>
                  <div className="space-y-1 pt-1">
                    <span className="block text-slate-500 dark:text-slate-400">مسار البيانات المحلي</span>
                    <code
                      dir="ltr"
                      className="block truncate rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      title={storageInfo.dataDir}
                    >
                      {storageInfo.dataDir}
                    </code>
                  </div>
                </div>
              ) : null}

              {lastUpdatedAt ? (
                <p className="border-t border-slate-100 pt-3 text-xs text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
                  آخر تحديث: {formatArabicDateTime(lastUpdatedAt)}
                </p>
              ) : null}
            </CardBody>
          </Card>
        </form>
      ) : null}

      {/* TAB 2: SYSTEM SETTINGS */}
      {activeTab === 'system' ? (
        <form onSubmit={handleSaveSettings} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Tax, Discounts & Payment Methods */}
          <Card>
            <CardHeader
              title="الضريبة والخصومات وطرق الدفع"
              subtitle="تبدأ الضريبة بنسبة 0% افتراضياً ويمكن تخصيصها لاحقاً حسب الحاجة"
            />
            <CardBody className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="نسبة الضريبة الافتراضية (%)"
                  type="number"
                  step="0.25"
                  min="0"
                  max="50"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={taxRatePercent}
                  onChange={(e) => setTaxRatePercent(e.target.value)}
                  error={fieldErrors.defaultTaxRateBps}
                  helperText={`المطبّقة حالياً: ${formatTaxRateBps(
                    Math.round((Number(taxRatePercent) || 0) * 100)
                  )}`}
                />
                <Input
                  label="الحد الأقصى للخصم المسموح (%)"
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={maxDiscountPercent}
                  onChange={(e) => setMaxDiscountPercent(e.target.value)}
                  error={fieldErrors.maxDiscountPercent}
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireDiscountPermission}
                  onChange={(e) => setRequireDiscountPermission(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                />
                <span>تقييد تطبيق الخصومات بالمستخدمين الحاصلين على صلاحية الخصم</span>
              </label>

              <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  طرق الدفع المفعّلة في نقطة البيع
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PAYMENT_METHOD_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={enabledPaymentMethods.includes(opt.key)}
                        onChange={() => togglePaymentMethod(opt.key)}
                        className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                      />
                      <span>{opt.labelAr}</span>
                    </label>
                  ))}
                </div>

                <div className="pt-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    طريقة الدفع الافتراضية
                  </label>
                  <select
                    value={defaultPaymentMethod}
                    onChange={(e) => setDefaultPaymentMethod(e.target.value as PaymentMethodKey)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {PAYMENT_METHOD_OPTIONS.filter((o) =>
                      enabledPaymentMethods.includes(o.key)
                    ).map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.labelAr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </CardBody>
          </Card>

          {/* Inventory & Expiry Policies */}
          <Card>
            <CardHeader
              title="سياسات المخزون وتنبيهات الصلاحية"
              subtitle="ضبط البيع عند نفاد الرصيد ومهل التحذير من انتهاء الصلاحية"
            />
            <CardBody className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  سياسة المخزون السالب عند البيع
                </label>
                <select
                  value={negativeStockPolicy}
                  onChange={(e) => setNegativeStockPolicy(e.target.value as NegativeStockPolicy)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="block">منع البيع عند عدم توفر رصيد كافٍ (موصى به)</option>
                  <option value="warn_override">تحذير مع السماح بالتجاوز لصاحب الصلاحية</option>
                  <option value="allow">السماح بالبيع بالسالب مع التسجيل في الحركات</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  label="تنبيه نقص المخزون الافتراضي"
                  type="number"
                  step="0.5"
                  min="0"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  error={fieldErrors.lowStockThresholdDefault}
                />
                <Input
                  label="تنبيه الصلاحية المبكر (يوم)"
                  type="number"
                  min="1"
                  max="365"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={expiryWarningDays}
                  onChange={(e) => setExpiryWarningDays(e.target.value)}
                  error={fieldErrors.expiryWarningDays}
                />
                <Input
                  label="تنبيه الصلاحية الحرج (يوم)"
                  type="number"
                  min="1"
                  max="180"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={expiryCriticalDays}
                  onChange={(e) => setExpiryCriticalDays(e.target.value)}
                  error={fieldErrors.expiryCriticalDays}
                />
              </div>
            </CardBody>
          </Card>

          {/* Receipt & Printing Configuration */}
          <Card>
            <CardHeader
              title="إعدادات الإيصال والطباعة الحرارية"
              subtitle="تحديد عرض الورق والعناصر المعروضة في إيصال الكاشير"
            />
            <CardBody className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  مقاس ورق الإيصال الافتراضي
                </label>
                <select
                  value={receiptPaperWidth}
                  onChange={(e) => setReceiptPaperWidth(e.target.value as ReceiptPaperWidth)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="80mm">طابعة حرارية قياسية (80 ملم)</option>
                  <option value="58mm">طابعة حرارية صغيرة (58 ملم)</option>
                  <option value="a4">فاتورة مكتبية كاملة (A4)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptShowLogo}
                    onChange={(e) => setReceiptShowLogo(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                  />
                  <span>إظهار شعار المتجر في الترويسة</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptShowBarcode}
                    onChange={(e) => setReceiptShowBarcode(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                  />
                  <span>طباعة باركود رقم الفاتورة</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptShowCashier}
                    onChange={(e) => setReceiptShowCashier(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                  />
                  <span>إظهار اسم الكاشير على الإيصال</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptAutoPrint}
                    onChange={(e) => setReceiptAutoPrint(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                  />
                  <span>فتح الطباعة تلقائياً بعد إتمام البيع</span>
                </label>
              </div>
            </CardBody>
          </Card>

          {/* Cash Register & Application Theme */}
          <Card>
            <CardHeader
              title="إعدادات الصندوق ومظهر التطبيق"
              subtitle="قواعد فتح الوردية ومطابقة العهدة النقدية والمظهر العام"
            />
            <CardBody className="space-y-4">
              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cashRequireOpenShift}
                  onChange={(e) => setCashRequireOpenShift(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                />
                <span>إلزام فتح وردية صندوق قبل تنفيذ عمليات البيع النقدي</span>
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="العهدة الافتتاحية المقترحة (د.ع)"
                  type="number"
                  min="0"
                  step="1000"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={cashDefaultOpeningFloatIqd}
                  onChange={(e) => setCashDefaultOpeningFloatIqd(e.target.value)}
                />
                <Input
                  label="حد التنبيه لفارق الجرد النقدي (د.ع)"
                  type="number"
                  min="0"
                  step="500"
                  dir="ltr"
                  className="text-left tabular-nums"
                  value={cashVarianceAlertThresholdIqd}
                  onChange={(e) => setCashVarianceAlertThresholdIqd(e.target.value)}
                />
              </div>

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  مظهر واجهة التطبيق الافتراضي
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setDefaultTheme('light');
                      setTheme('light');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                      defaultTheme === 'light'
                        ? 'border-[#0D9488] bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Sun className="h-4 w-4" aria-hidden="true" />
                    <span>المظهر النهاري</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDefaultTheme('dark');
                      setTheme('dark');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                      defaultTheme === 'dark'
                        ? 'border-[#0D9488] bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Moon className="h-4 w-4" aria-hidden="true" />
                    <span>المظهر الليلي</span>
                  </button>
                </div>
              </div>
            </CardBody>
          </Card>
        </form>
      ) : null}

      {/* TAB 3: DOCUMENT SEQUENCES */}
      {activeTab === 'sequences' ? (
        <Card>
          <CardHeader
            title="ترقيم الفواتير والمستندات التلقائي"
            subtitle="تخصيص البادئة وطول الترقيم وسياسة إعادة التعيين لكل نوع مستند مع منع تكرار الأرقام"
          />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">نوع المستند</th>
                    <th className="px-4 py-3">البادئة</th>
                    <th className="px-4 py-3">آخر رقم مستخدم</th>
                    <th className="px-4 py-3">عدد الخانات</th>
                    <th className="px-4 py-3">سياسة الإعادة</th>
                    <th className="px-4 py-3">معاينة الرقم القادم</th>
                    <th className="px-4 py-3 text-left">حفظ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sequences.map((seq) => {
                    const draft = seqEdits[seq.docType] ?? {
                      prefix: seq.prefix,
                      currentNumber: String(seq.currentNumber),
                      paddingLength: String(seq.paddingLength),
                      resetPolicy: seq.resetPolicy,
                    };
                    const preview = formatSequencePreview(
                      draft.prefix.toUpperCase() || seq.prefix,
                      Number(draft.currentNumber) || 0,
                      Math.min(10, Math.max(2, Number(draft.paddingLength) || 6))
                    );
                    return (
                      <tr key={seq.docType} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {seq.labelAr}
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="text"
                            dir="ltr"
                            maxLength={12}
                            value={draft.prefix}
                            onChange={(e) =>
                              setSeqEdits((prev) => ({
                                ...prev,
                                [seq.docType]: { ...draft, prefix: e.target.value },
                              }))
                            }
                            className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            dir="ltr"
                            min={seq.currentNumber}
                            value={draft.currentNumber}
                            onChange={(e) =>
                              setSeqEdits((prev) => ({
                                ...prev,
                                [seq.docType]: { ...draft, currentNumber: e.target.value },
                              }))
                            }
                            className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            dir="ltr"
                            min={2}
                            max={10}
                            value={draft.paddingLength}
                            onChange={(e) =>
                              setSeqEdits((prev) => ({
                                ...prev,
                                [seq.docType]: { ...draft, paddingLength: e.target.value },
                              }))
                            }
                            className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-left font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            value={draft.resetPolicy}
                            onChange={(e) =>
                              setSeqEdits((prev) => ({
                                ...prev,
                                [seq.docType]: {
                                  ...draft,
                                  resetPolicy: e.target.value as DocumentSequenceResetPolicy,
                                },
                              }))
                            }
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {(Object.keys(RESET_POLICY_LABELS) as DocumentSequenceResetPolicy[]).map(
                              (policy) => (
                                <option key={policy} value={policy}>
                                  {RESET_POLICY_LABELS[policy]}
                                </option>
                              )
                            )}
                          </select>
                        </td>
                        <td className="px-4 py-2.5">
                          <code
                            dir="ltr"
                            className="rounded bg-slate-100 px-2 py-1 font-mono text-xs font-semibold text-teal-700 dark:bg-slate-800 dark:text-teal-300"
                          >
                            {preview}
                          </code>
                        </td>
                        <td className="px-4 py-2.5 text-left">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={savingSeqKey === seq.docType}
                            onClick={() => void handleSaveSequence(seq.docType)}
                          >
                            حفظ
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* TAB 4: PRODUCT UNITS */}
      {activeTab === 'units' ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="xl:col-span-8">
            <CardHeader
              title="وحدات القياس المعتمدة"
              subtitle="تُستخدم في تعريف المنتجات، الباركودات المتعددة، البيع بالوزن، والمشتريات"
            />
            <CardBody className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3">الرمز</th>
                      <th className="px-4 py-3">الاسم بالعربية</th>
                      <th className="px-4 py-3">الاختصار</th>
                      <th className="px-4 py-3">الكسور العشرية</th>
                      <th className="px-4 py-3">الحالة</th>
                      <th className="px-4 py-3 text-left">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {units.map((unit) => {
                      const isEditing = editingUnitId === unit.id;
                      return (
                        <tr key={unit.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-500" dir="ltr">
                            {unit.code}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editUnitNameAr}
                                onChange={(e) => setEditUnitNameAr(e.target.value)}
                                className="w-32 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                              />
                            ) : (
                              unit.nameAr
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editUnitSymbolAr}
                                onChange={(e) => setEditUnitSymbolAr(e.target.value)}
                                className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                              />
                            ) : (
                              unit.symbolAr
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {isEditing ? (
                              <label className="inline-flex items-center gap-1.5 text-xs">
                                <input
                                  type="checkbox"
                                  checked={editUnitDecimal}
                                  onChange={(e) => setEditUnitDecimal(e.target.checked)}
                                />
                                <span>يدعم الكسور</span>
                              </label>
                            ) : unit.allowsDecimal ? (
                              <Badge variant="info">نعم (أوزان/كسور)</Badge>
                            ) : (
                              <Badge variant="neutral">أعداد صحيحة</Badge>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {isEditing ? (
                              <label className="inline-flex items-center gap-1.5 text-xs">
                                <input
                                  type="checkbox"
                                  checked={editUnitActive}
                                  onChange={(e) => setEditUnitActive(e.target.checked)}
                                />
                                <span>نشطة</span>
                              </label>
                            ) : unit.isActive ? (
                              <Badge variant="success">نشطة</Badge>
                            ) : (
                              <Badge variant="warning">معطلة</Badge>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-left">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => void handleSaveUnit(unit.id)}
                                >
                                  حفظ
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingUnitId(null)}
                                >
                                  إلغاء
                                </Button>
                              </div>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => startEditUnit(unit)}
                              >
                                تعديل
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardBody>
          </Card>

          <Card className="xl:col-span-4">
            <CardHeader
              title="إضافة وحدة قياس جديدة"
              subtitle="مثل: درزن، صندوق كبير، كيس، ربطة"
            />
            <CardBody>
              <form onSubmit={handleCreateUnit} className="space-y-4">
                <Input
                  label="الرمز البرمجي (إنجليزي)"
                  dir="ltr"
                  className="text-left font-mono"
                  required
                  value={newUnitCode}
                  onChange={(e) => setNewUnitCode(e.target.value)}
                  placeholder="dozen"
                />
                <Input
                  label="اسم الوحدة بالعربية"
                  required
                  value={newUnitNameAr}
                  onChange={(e) => setNewUnitNameAr(e.target.value)}
                  placeholder="درزن"
                />
                <Input
                  label="الاختصار بالعربية"
                  required
                  value={newUnitSymbolAr}
                  onChange={(e) => setNewUnitSymbolAr(e.target.value)}
                  placeholder="دز"
                />
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newUnitDecimal}
                    onChange={(e) => setNewUnitDecimal(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0D9488]"
                  />
                  <span>تسمح بالكسور العشرية (للأوزان والسوائل)</span>
                </label>
                <Button
                  type="submit"
                  className="w-full"
                  loading={addingUnit}
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                >
                  إضافة الوحدة
                </Button>
              </form>
            </CardBody>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
