import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import type { ProductDetailRecord, ProductListItem } from '../../../shared/types/catalog';
import {
  PURCHASE_PAYMENT_METHOD_LABELS_AR,
  type PurchaseInvoiceDetailRecord,
  type PurchasePaymentMethod,
  type SupplierListItem,
} from '../../../shared/types/purchasing';
import {
  DEFAULT_TIMEZONE,
  formatIQD,
  formatQuantity,
  parseIQDToInteger,
} from '../../../shared/utils/formatters';
import { calculatePurchaseInvoiceTotals } from '../../../shared/utils/purchaseMath';
import { apiRequest } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';

function todayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

interface UnitChoice {
  unitId: number;
  label: string;
  symbolAr: string;
  factorToBase: number;
}

interface DraftLine {
  key: string;
  productId: string;
  unitId: string;
  factorToBase: number;
  quantityRaw: string;
  unitCostRaw: string;
  discountRaw: string;
  batchNumber: string;
  expiryDate: string;
}

function createEmptyLine(): DraftLine {
  return {
    key: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: '',
    unitId: '',
    factorToBase: 1,
    quantityRaw: '1',
    unitCostRaw: '0',
    discountRaw: '0',
    batchNumber: '',
    expiryDate: '',
  };
}

interface PurchaseInvoiceFormViewProps {
  suppliers: SupplierListItem[];
  products: ProductListItem[];
  editingInvoice?: PurchaseInvoiceDetailRecord | null;
  onCancel: () => void;
  onSaved: (invoice: PurchaseInvoiceDetailRecord) => void;
}

export function PurchaseInvoiceFormView({
  suppliers,
  products,
  editingInvoice,
  onCancel,
  onSaved,
}: PurchaseInvoiceFormViewProps) {
  const [supplierId, setSupplierId] = useState<string>(
    editingInvoice ? String(editingInvoice.supplierId) : suppliers[0] ? String(suppliers[0].id) : ''
  );
  const [invoiceDate, setInvoiceDate] = useState<string>(
    editingInvoice ? editingInvoice.invoiceDate : todayIso()
  );
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState<string>(
    editingInvoice?.supplierInvoiceNumber ?? ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>(
    editingInvoice?.paymentMethod ?? 'credit'
  );
  const [discountRaw, setDiscountRaw] = useState<string>(
    editingInvoice ? String(editingInvoice.discountIqd) : '0'
  );
  const [taxPercentRaw, setTaxPercentRaw] = useState<string>(
    editingInvoice ? String(editingInvoice.taxRateBps / 100) : '0'
  );
  const [additionalCostsRaw, setAdditionalCostsRaw] = useState<string>(
    editingInvoice ? String(editingInvoice.additionalCostsIqd) : '0'
  );
  const [initialPaidRaw, setInitialPaidRaw] = useState<string>('0');
  const [paymentReferenceNumber, setPaymentReferenceNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>(editingInvoice?.notes ?? '');

  const [lines, setLines] = useState<DraftLine[]>(() => {
    if (editingInvoice && editingInvoice.items.length > 0) {
      return editingInvoice.items.map((item) => ({
        key: `edit-${item.id}`,
        productId: String(item.productId),
        unitId: String(item.unitId),
        factorToBase: item.conversionFactor,
        quantityRaw: String(item.quantity),
        unitCostRaw: String(item.unitCostIqd),
        discountRaw: String(item.discountIqd),
        batchNumber: item.batchNumber ?? '',
        expiryDate: item.expiryDate ?? '',
      }));
    }
    return [createEmptyLine()];
  });

  // Cache of per-product unit choices (base unit + configured conversions)
  const [productUnitsCache, setProductUnitsCache] = useState<Record<number, UnitChoice[]>>({});
  const [savingMode, setSavingMode] = useState<'draft' | 'confirm' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ensureProductUnits = async (prodId: number) => {
    if (productUnitsCache[prodId]) return;
    try {
      const detail = await apiRequest<ProductDetailRecord>(`/api/products/${prodId}`);
      const choices: UnitChoice[] = [
        {
          unitId: detail.baseUnitId,
          label: `${detail.baseUnitNameAr} (أساسية)`,
          symbolAr: detail.baseUnitSymbolAr,
          factorToBase: 1,
        },
        ...detail.unitConversions.map((conv) => ({
          unitId: conv.unitId,
          label: `${conv.unitNameAr} (= ${formatQuantity(conv.factorToBase, detail.baseUnitSymbolAr)})`,
          symbolAr: conv.unitSymbolAr,
          factorToBase: conv.factorToBase,
        })),
      ];
      setProductUnitsCache((prev) => ({ ...prev, [prodId]: choices }));
    } catch {
      // Fallback to base unit from ProductListItem
    }
  };

  useEffect(() => {
    if (editingInvoice) {
      for (const item of editingInvoice.items) {
        void ensureProductUnits(item.productId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingInvoice?.id]);

  const getUnitsForProduct = (prodIdStr: string): UnitChoice[] => {
    const prodId = Number(prodIdStr);
    if (!Number.isInteger(prodId) || prodId <= 0) return [];
    if (productUnitsCache[prodId]) return productUnitsCache[prodId];
    const prod = products.find((p) => p.id === prodId);
    if (!prod) return [];
    return [
      {
        unitId: prod.baseUnitId,
        label: `${prod.baseUnitNameAr} (أساسية)`,
        symbolAr: prod.baseUnitSymbolAr,
        factorToBase: 1,
      },
    ];
  };

  const handleProductSelect = (lineKey: string, nextProductId: string) => {
    const prod = products.find((p) => String(p.id) === nextProductId);
    if (prod) {
      void ensureProductUnits(prod.id);
    }
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== lineKey) return line;
        if (!prod) {
          return { ...line, productId: '', unitId: '', factorToBase: 1, unitCostRaw: '0' };
        }
        return {
          ...line,
          productId: String(prod.id),
          unitId: String(prod.baseUnitId),
          factorToBase: 1,
          unitCostRaw: String(prod.costPriceIqd),
        };
      })
    );
  };

  const handleUnitSelect = (lineKey: string, nextUnitId: string, prodIdStr: string) => {
    const choices = getUnitsForProduct(prodIdStr);
    const chosen = choices.find((c) => String(c.unitId) === nextUnitId);
    const prod = products.find((p) => String(p.id) === prodIdStr);

    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== lineKey) return line;
        const factor = chosen?.factorToBase ?? 1;
        const suggestedUnitCost = prod ? Math.round(prod.costPriceIqd * factor) : Number(line.unitCostRaw || '0');
        return {
          ...line,
          unitId: nextUnitId,
          factorToBase: factor,
          unitCostRaw: String(suggestedUnitCost),
        };
      })
    );
  };

  const updateLineField = (lineKey: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === lineKey ? { ...l, ...patch } : l)));
  };

  const removeLine = (lineKey: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== lineKey) : prev));
  };

  const computed = useMemo(() => {
    const taxPercent = Number(taxPercentRaw || '0');
    const taxRateBps = Number.isFinite(taxPercent)
      ? Math.max(0, Math.min(5000, Math.round(taxPercent * 100)))
      : 0;

    return calculatePurchaseInvoiceTotals({
      lines: lines.map((line) => ({
        quantity: Number(line.quantityRaw) > 0 ? Number(line.quantityRaw) : 0,
        factorToBase: line.factorToBase > 0 ? line.factorToBase : 1,
        unitCostIqd: parseIQDToInteger(line.unitCostRaw || '0') ?? 0,
        discountIqd: parseIQDToInteger(line.discountRaw || '0') ?? 0,
      })),
      invoiceDiscountIqd: parseIQDToInteger(discountRaw || '0') ?? 0,
      taxRateBps,
      additionalCostsIqd: parseIQDToInteger(additionalCostsRaw || '0') ?? 0,
    });
  }, [lines, discountRaw, taxPercentRaw, additionalCostsRaw]);

  const submitInvoice = async (confirmImmediately: boolean) => {
    setError(null);

    const parsedSupplierId = Number(supplierId);
    if (!Number.isInteger(parsedSupplierId) || parsedSupplierId <= 0) {
      setError('يرجى اختيار المورد أولاً.');
      return;
    }

    const itemsPayload: Array<{
      productId: number;
      unitId: number | null;
      quantity: number;
      unitCostIqd: number;
      discountIqd: number;
      batchNumber: string | null;
      expiryDate: string | null;
    }> = [];

    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      const pid = Number(line.productId);
      if (!Number.isInteger(pid) || pid <= 0) {
        setError(`يرجى اختيار المنتج في السطر رقم ${idx + 1}.`);
        return;
      }
      const qty = Number(line.quantityRaw);
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(`يرجى إدخال كمية أكبر من صفر في السطر رقم ${idx + 1}.`);
        return;
      }
      const unitCostIqd = parseIQDToInteger(line.unitCostRaw || '0');
      if (unitCostIqd === null || unitCostIqd < 0) {
        setError(`سعر الشراء غير صالح في السطر رقم ${idx + 1}.`);
        return;
      }
      const lineDisc = parseIQDToInteger(line.discountRaw || '0');
      if (lineDisc === null || lineDisc < 0) {
        setError(`خصم السطر غير صالح في السطر رقم ${idx + 1}.`);
        return;
      }

      itemsPayload.push({
        productId: pid,
        unitId: line.unitId ? Number(line.unitId) : null,
        quantity: qty,
        unitCostIqd,
        discountIqd: lineDisc,
        batchNumber: line.batchNumber.trim() || null,
        expiryDate: line.expiryDate.trim() || null,
      });
    }

    const invoiceDiscountIqd = parseIQDToInteger(discountRaw || '0') ?? 0;
    const additionalCostsIqd = parseIQDToInteger(additionalCostsRaw || '0') ?? 0;
    const taxPercent = Number(taxPercentRaw || '0');
    const taxRateBps = Number.isFinite(taxPercent)
      ? Math.max(0, Math.min(5000, Math.round(taxPercent * 100)))
      : 0;
    const initialPaidIqd = confirmImmediately
      ? parseIQDToInteger(initialPaidRaw || '0') ?? 0
      : 0;

    if (confirmImmediately && initialPaidIqd > computed.grandTotalIqd) {
      setError('المبلغ المدفوع عند التأكيد لا يمكن أن يتجاوز إجمالي الفاتورة.');
      return;
    }

    setSavingMode(confirmImmediately ? 'confirm' : 'draft');
    try {
      const payload = {
        supplierId: parsedSupplierId,
        invoiceDate,
        supplierInvoiceNumber: supplierInvoiceNumber.trim() || null,
        discountIqd: invoiceDiscountIqd,
        taxRateBps,
        additionalCostsIqd,
        paymentMethod,
        initialPaidIqd,
        paymentReferenceNumber: paymentReferenceNumber.trim() || null,
        notes: notes.trim() || null,
        confirmImmediately,
        items: itemsPayload,
      };

      const saved = editingInvoice
        ? await apiRequest<PurchaseInvoiceDetailRecord>(
            `/api/purchases/invoices/${editingInvoice.id}`,
            {
              method: 'PUT',
              body: JSON.stringify(payload),
            }
          )
        : await apiRequest<PurchaseInvoiceDetailRecord>('/api/purchases/invoices', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ فاتورة المشتريات.');
    } finally {
      setSavingMode(null);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitInvoice(false);
  };

  return (
    <form onSubmit={handleFormSubmit} className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onCancel}
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            فواتير المشتريات
          </Button>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {editingInvoice
                ? `تعديل مسودة فاتورة المشتريات (${editingInvoice.invoiceNumber})`
                : 'إنشاء فاتورة مشتريات جديدة'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يمكنك حفظ الفاتورة كمسودة للمراجعة أو تأكيدها مباشرة لتحديث المخزون وحساب المورد
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            type="submit"
            loading={savingMode === 'draft'}
            disabled={savingMode !== null}
            icon={<Save className="h-4 w-4" aria-hidden="true" />}
          >
            حفظ كمسودة
          </Button>
          <Button
            variant="primary"
            type="button"
            loading={savingMode === 'confirm'}
            disabled={savingMode !== null}
            onClick={() => void submitInvoice(true)}
            icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          >
            حفظ وتأكيد الفاتورة
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* Invoice Header Metadata */}
      <Card>
        <CardHeader
          title="بيانات الفاتورة والمورد"
          subtitle="المورد، التاريخ، الرقم المرجعي، وطريقة السداد"
        />
        <CardBody className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Select
            label="المورد"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            options={[
              { value: '', label: '— اختر المورد —' },
              ...suppliers.map((s) => ({
                value: String(s.id),
                label: `${s.nameAr} (${s.code})`,
              })),
            ]}
          />

          <Input
            label="تاريخ الفاتورة"
            type="date"
            required
            dir="ltr"
            className="text-right"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
          />

          <Input
            label="رقم فاتورة المورد (مرجع)"
            value={supplierInvoiceNumber}
            onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
            placeholder="رقم الفاتورة الورقية"
            helperText="يُمنع تكرار نفس الرقم المرجعي لنفس المورد"
          />

          <Select
            label="طريقة الدفع الافتراضية"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PurchasePaymentMethod)}
            options={(
              Object.entries(PURCHASE_PAYMENT_METHOD_LABELS_AR) as Array<
                [PurchasePaymentMethod, string]
              >
            ).map(([value, label]) => ({ value, label }))}
          />
        </CardBody>
      </Card>

      {/* Invoice Line Items */}
      <Card>
        <CardHeader
          title="أصناف فاتورة المشتريات"
          subtitle="اختر المنتج، وحدة الشراء، الكمية، سعر الشراء، الدفعة وتاريخ الصلاحية"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLines((prev) => [...prev, createEmptyLine()])}
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              إضافة صنف
            </Button>
          }
        />

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="min-w-[210px] px-3 py-2.5 text-right">المنتج</th>
                <th className="min-w-[140px] px-2 py-2.5 text-right">وحدة الشراء</th>
                <th className="w-24 px-2 py-2.5 text-center">الكمية</th>
                <th className="w-32 px-2 py-2.5 text-center">سعر الوحدة (د.ع)</th>
                <th className="w-28 px-2 py-2.5 text-center">خصم السطر</th>
                <th className="w-32 px-2 py-2.5 text-center">رقم الدفعة</th>
                <th className="w-36 px-2 py-2.5 text-center">تاريخ الصلاحية</th>
                <th className="w-32 px-3 py-2.5 text-left">صافي السطر</th>
                <th className="w-10 px-2 py-2.5 text-center">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {lines.map((line, index) => {
                const units = getUnitsForProduct(line.productId);
                const compLine = computed.lines[index];
                const prod = products.find((p) => String(p.id) === line.productId);

                return (
                  <tr key={line.key} className="align-top">
                    <td className="px-3 py-2.5">
                      <select
                        aria-label={`المنتج في السطر ${index + 1}`}
                        value={line.productId}
                        onChange={(e) => handleProductSelect(line.key, e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="">— اختر المنتج —</option>
                        {products.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.nameAr} ({p.sku})
                          </option>
                        ))}
                      </select>
                      {prod && compLine ? (
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          الرصيد: {formatQuantity(prod.currentStockQty, prod.baseUnitSymbolAr)} •
                          الكمية الأساسية:{' '}
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {formatQuantity(compLine.baseQuantity, prod.baseUnitSymbolAr)}
                          </span>
                        </p>
                      ) : null}
                    </td>

                    <td className="px-2 py-2.5">
                      <select
                        aria-label={`الوحدة في السطر ${index + 1}`}
                        value={line.unitId}
                        disabled={!line.productId}
                        onChange={(e) => handleUnitSelect(line.key, e.target.value, line.productId)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        {units.length === 0 ? (
                          <option value="">—</option>
                        ) : (
                          units.map((u) => (
                            <option key={u.unitId} value={String(u.unitId)}>
                              {u.label}
                            </option>
                          ))
                        )}
                      </select>
                    </td>

                    <td className="px-2 py-2.5">
                      <input
                        type="number"
                        min={0.001}
                        step="any"
                        dir="ltr"
                        aria-label={`الكمية في السطر ${index + 1}`}
                        value={line.quantityRaw}
                        onChange={(e) =>
                          updateLineField(line.key, { quantityRaw: e.target.value })
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-center tabular-nums text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </td>

                    <td className="px-2 py-2.5">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        dir="ltr"
                        aria-label={`سعر الشراء في السطر ${index + 1}`}
                        value={line.unitCostRaw}
                        onChange={(e) =>
                          updateLineField(line.key, { unitCostRaw: e.target.value })
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-center tabular-nums text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </td>

                    <td className="px-2 py-2.5">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        dir="ltr"
                        aria-label={`خصم السطر ${index + 1}`}
                        value={line.discountRaw}
                        onChange={(e) =>
                          updateLineField(line.key, { discountRaw: e.target.value })
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-center tabular-nums text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </td>

                    <td className="px-2 py-2.5">
                      <input
                        type="text"
                        aria-label={`رقم الدفعة في السطر ${index + 1}`}
                        value={line.batchNumber}
                        onChange={(e) =>
                          updateLineField(line.key, { batchNumber: e.target.value })
                        }
                        placeholder="تلقائي"
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </td>

                    <td className="px-2 py-2.5">
                      <input
                        type="date"
                        dir="ltr"
                        aria-label={`تاريخ الصلاحية في السطر ${index + 1}`}
                        value={line.expiryDate}
                        onChange={(e) =>
                          updateLineField(line.key, { expiryDate: e.target.value })
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-[#0D9488] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </td>

                    <td className="px-3 py-2.5 text-left tabular-nums">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatIQD(compLine?.netBeforeInvoiceAdjustmentsIqd ?? 0)}
                      </p>
                      {compLine && compLine.effectiveUnitCostIqd > 0 && prod ? (
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          كلفة الوحدة: {formatIQD(compLine.effectiveUnitCostIqd)}
                        </p>
                      ) : null}
                    </td>

                    <td className="px-2 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        disabled={lines.length === 1}
                        aria-label="حذف السطر"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Bottom Grid: Adjustments/Notes + Financial Summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            title="الخصومات والضرائب والتكاليف الإضافية والسداد الفوري"
            subtitle="توزّع التكاليف الإضافية والضرائب تلقائياً على تكلفة الدفعات لحساب المتوسط المرجح بدقة"
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Input
                label="خصم إضافي على الفاتورة (د.ع)"
                type="number"
                min={0}
                step={1}
                dir="ltr"
                className="text-right tabular-nums"
                value={discountRaw}
                onChange={(e) => setDiscountRaw(e.target.value)}
              />
              <Input
                label="نسبة الضريبة (%)"
                type="number"
                min={0}
                max={50}
                step={0.5}
                dir="ltr"
                className="text-right tabular-nums"
                value={taxPercentRaw}
                onChange={(e) => setTaxPercentRaw(e.target.value)}
              />
              <Input
                label="تكاليف شراء إضافية / شحن (د.ع)"
                type="number"
                min={0}
                step={1}
                dir="ltr"
                className="text-right tabular-nums"
                value={additionalCostsRaw}
                onChange={(e) => setAdditionalCostsRaw(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/50 sm:grid-cols-2">
              <Input
                label="المبلغ المدفوع الآن عند التأكيد (د.ع)"
                type="number"
                min={0}
                step={1}
                dir="ltr"
                className="text-right tabular-nums"
                value={initialPaidRaw}
                onChange={(e) => setInitialPaidRaw(e.target.value)}
                helperText="اتركه 0 للفواتير الآجلة، أو أدخل جزءاً أو كامل الإجمالي"
              />
              <Input
                label="مرجع الدفعة الفورية (اختياري)"
                value={paymentReferenceNumber}
                onChange={(e) => setPaymentReferenceNumber(e.target.value)}
                placeholder="رقم وصل الدفع أو الحوالة"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                ملاحظات الفاتورة
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات الاستلام، حالة البضاعة، أو شروط السداد المتفق عليها..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader title="ملخص حساب الفاتورة" />
          <CardBody className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">المجموع الفرعي قبل الخصم</span>
              <span className="tabular-nums font-medium">{formatIQD(computed.grossSubtotalIqd)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">إجمالي خصومات السطور</span>
              <span className="tabular-nums text-rose-700 dark:text-rose-400">
                - {formatIQD(computed.lineDiscountTotalIqd)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">خصم الفاتورة</span>
              <span className="tabular-nums text-rose-700 dark:text-rose-400">
                - {formatIQD(computed.invoiceDiscountIqd)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">الضريبة</span>
              <span className="tabular-nums">{formatIQD(computed.taxIqd)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">تكاليف الشراء الإضافية</span>
              <span className="tabular-nums">{formatIQD(computed.additionalCostsIqd)}</span>
            </div>

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  الإجمالي النهائي للفاتورة
                </span>
                <span className="font-display text-xl font-bold tabular-nums text-[#0B1F3A] dark:text-white">
                  {formatIQD(computed.grandTotalIqd)}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>المتبقي على الحساب (بعد الدفعة الفورية)</span>
                <span className="tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                  {formatIQD(
                    Math.max(
                      0,
                      computed.grandTotalIqd - (parseIQDToInteger(initialPaidRaw || '0') ?? 0)
                    )
                  )}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200">
              ملاحظة محاسبية: تُقيد مشتريات البضاعة كأصل مخزني ولا تُحتسب كمصروف تشغيلي.
            </div>
          </CardBody>
        </Card>
      </div>
    </form>
  );
}
