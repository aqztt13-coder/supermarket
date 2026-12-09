import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Layers,
  Minus,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Scale,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  User,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {
  SALE_PAYMENT_METHOD_LABELS_AR,
  type CustomerSummaryRecord,
  type PosBarcodeLookupResponse,
  type PosBootstrapResponse,
  type PosProductCard,
  type SaleInvoiceDetail,
  type SalePaymentMethod,
} from '../../../shared/types/sales';
import { formatIQD, formatQuantity } from '../../../shared/utils/formatters';
import { roundQty } from '../../../shared/utils/inventoryMath';
import {
  calculatePaymentSettlement,
  calculateSalesInvoiceTotals,
} from '../../../shared/utils/salesMath';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../context/AuthContext';
import { HeldInvoicesDialog } from './HeldInvoicesDialog';
import { QuickCustomerDialog } from './QuickCustomerDialog';
import { ReceiptPrintDialog } from './ReceiptPrintDialog';

interface CartLine {
  key: string;
  productId: number;
  productNameAr: string;
  productSku: string;
  barcodeSnapshot: string | null;
  unitId: number;
  unitSymbolAr: string;
  conversionFactor: number;
  quantity: number;
  unitPriceIqd: number;
  discountIqd: number;
  isWeighted: boolean;
  allowsDecimal: boolean;
  trackInventory: boolean;
  availableBaseStockQty: number;
  unitOptions: PosProductCard['unitOptions'];
}

interface SplitPaymentRow {
  id: string;
  paymentMethod: SalePaymentMethod;
  amountIqd: number;
  referenceNumber: string;
}

interface PosPageProps {
  resumeDraftId?: number | null;
  onDraftConsumed?: () => void;
  onDataChanged?: () => void;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const QUICK_CASH_DELTAS = [1000, 5000, 10000, 25000, 50000];

export function PosPage({ resumeDraftId, onDraftConsumed, onDataChanged }: PosPageProps) {
  const { user } = useAuth();

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const productSearchInputRef = useRef<HTMLInputElement | null>(null);
  const amountReceivedInputRef = useRef<HTMLInputElement | null>(null);

  const [bootstrap, setBootstrap] = useState<PosBootstrapResponse | null>(null);
  const [products, setProducts] = useState<PosProductCard[]>([]);
  const [customers, setCustomers] = useState<CustomerSummaryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [productsLoading, setProductsLoading] = useState(false);

  // Filters & Scanner State
  const [barcodeInput, setBarcodeInput] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [activeCategoryTab, setActiveCategoryTab] = useState<'frequent' | 'all' | number>('frequent');
  const [scannerFeedback, setScannerFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Active Invoice / Cart State
  const [activeDraftId, setActiveDraftId] = useState<number | null>(null);
  const [activeDraftNumber, setActiveDraftNumber] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [cartLines, setCartLines] = useState<CartLine[]>([]);
  const [invoiceDiscountInput, setInvoiceDiscountInput] = useState('0');
  const [taxRatePercentInput, setTaxRatePercentInput] = useState('0');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());

  // Payment State
  const [splitMode, setSplitMode] = useState(false);
  const [singleMethod, setSingleMethod] = useState<SalePaymentMethod>('cash');
  const [singleAmountInput, setSingleAmountInput] = useState('');
  const [singleReference, setSingleReference] = useState('');
  const [splitRows, setSplitRows] = useState<SplitPaymentRow[]>([
    { id: 'sp-1', paymentMethod: 'cash', amountIqd: 0, referenceNumber: '' },
    { id: 'sp-2', paymentMethod: 'card', amountIqd: 0, referenceNumber: '' },
  ]);

  // Action States & Dialogs
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [heldDialogOpen, setHeldDialogOpen] = useState(false);
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [lastCompletedInvoice, setLastCompletedInvoice] = useState<SaleInvoiceDetail | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [receiptIsReprint, setReceiptIsReprint] = useState(false);

  const focusBarcodeInput = useCallback(() => {
    window.setTimeout(() => {
      barcodeInputRef.current?.focus();
      barcodeInputRef.current?.select();
    }, 30);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<PosBootstrapResponse>('/api/pos/bootstrap');
      setBootstrap(data);
      setCustomers(data.customers);
      setTaxRatePercentInput(String(data.defaultTaxRateBps / 100));
      setProducts(
        data.frequentProducts.length > 0 ? data.frequentProducts : data.products
      );
    } catch (err) {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : 'تعذر تحميل بيانات نقطة البيع.'
      );
    } finally {
      setLoading(false);
      focusBarcodeInput();
    }
  }, [focusBarcodeInput]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Fetch catalog products when category or search changes
  useEffect(() => {
    if (!bootstrap) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setProductsLoading(true);
      try {
        const params = new URLSearchParams();
        if (productSearch.trim()) {
          params.set('search', productSearch.trim());
        } else if (activeCategoryTab === 'frequent') {
          params.set('frequent', '1');
        } else if (typeof activeCategoryTab === 'number') {
          params.set('categoryId', String(activeCategoryTab));
        }
        params.set('limit', '60');
        const res = await apiRequest<{ items: PosProductCard[] }>(
          `/api/pos/products?${params.toString()}`,
          { signal: controller.signal }
        );
        setProducts(res.items);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setScannerFeedback({
            type: 'error',
            message: err instanceof ApiClientError ? err.message : 'تعذر تحميل قائمة المنتجات.',
          });
        }
      } finally {
        setProductsLoading(false);
      }
    }, productSearch.trim() ? 180 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeCategoryTab, productSearch, bootstrap]);

  // Live totals calculation using pure shared salesMath
  const invoiceDiscountIqd = useMemo(() => {
    const parsed = Number.parseInt(invoiceDiscountInput || '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [invoiceDiscountInput]);

  const taxRateBps = useMemo(() => {
    const pct = Number.parseFloat(taxRatePercentInput || '0');
    if (!Number.isFinite(pct) || pct <= 0) return 0;
    return Math.min(10000, Math.round(pct * 100));
  }, [taxRatePercentInput]);

  const totals = useMemo(
    () =>
      calculateSalesInvoiceTotals({
        lines: cartLines.map((l) => ({
          quantity: l.quantity,
          unitPriceIqd: l.unitPriceIqd,
          discountIqd: l.discountIqd,
        })),
        invoiceDiscountIqd,
        taxRateBps,
      }),
    [cartLines, invoiceDiscountIqd, taxRateBps]
  );

  // Derive active payments array
  const effectivePayments = useMemo(() => {
    if (splitMode) {
      return splitRows
        .filter((r) => r.amountIqd > 0)
        .map((r) => ({
          paymentMethod: r.paymentMethod,
          amountIqd: Math.max(0, Math.trunc(r.amountIqd)),
          referenceNumber: r.referenceNumber.trim() || null,
        }));
    }

    const parsedReceived = Number.parseInt(singleAmountInput.trim(), 10);
    const hasManualInput = singleAmountInput.trim() !== '' && Number.isFinite(parsedReceived);

    if (singleMethod === 'credit') {
      return [
        {
          paymentMethod: 'credit' as SalePaymentMethod,
          amountIqd: totals.grandTotalIqd,
          referenceNumber: singleReference.trim() || null,
        },
      ];
    }

    const amount = hasManualInput ? Math.max(0, parsedReceived) : totals.grandTotalIqd;
    return [
      {
        paymentMethod: singleMethod,
        amountIqd: amount,
        referenceNumber: singleReference.trim() || null,
      },
    ];
  }, [splitMode, splitRows, singleMethod, singleAmountInput, singleReference, totals.grandTotalIqd]);

  const settlement = useMemo(
    () =>
      calculatePaymentSettlement({
        grandTotalIqd: totals.grandTotalIqd,
        payments: effectivePayments.map((p) => ({
          paymentMethod: p.paymentMethod,
          amountIqd: p.amountIqd,
        })),
      }),
    [totals.grandTotalIqd, effectivePayments]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  // Reset idempotency key whenever cart composition changes
  const bumpIdempotencyKey = useCallback(() => {
    setIdempotencyKey(makeIdempotencyKey());
  }, []);

  const addProductToCart = useCallback(
    (
      product: PosProductCard,
      override?: {
        unitId?: number | null;
        unitSymbolAr?: string | null;
        conversionFactor?: number;
        unitPriceIqd?: number;
        barcodeSnapshot?: string | null;
      }
    ) => {
      const targetUnitId = override?.unitId ?? product.baseUnitId;
      const unitOpt =
        product.unitOptions.find((u) => u.unitId === targetUnitId) ?? product.unitOptions[0];
      const finalUnitId = unitOpt?.unitId ?? product.baseUnitId;
      const finalSymbol = override?.unitSymbolAr ?? unitOpt?.unitSymbolAr ?? product.baseUnitSymbolAr;
      const finalFactor = override?.conversionFactor ?? unitOpt?.factorToBase ?? 1;
      const finalPrice = override?.unitPriceIqd ?? unitOpt?.salePriceIqd ?? product.salePriceIqd;
      const lineKey = `${product.id}:${finalUnitId}`;

      setCheckoutError(null);
      bumpIdempotencyKey();

      setCartLines((prev) => {
        const existingIdx = prev.findIndex((item) => item.key === lineKey);
        if (existingIdx >= 0) {
          const next = [...prev];
          const existing = next[existingIdx];
          next[existingIdx] = {
            ...existing,
            quantity: roundQty(existing.quantity + 1),
          };
          return next;
        }
        return [
          ...prev,
          {
            key: lineKey,
            productId: product.id,
            productNameAr: product.nameAr,
            productSku: product.sku,
            barcodeSnapshot: override?.barcodeSnapshot ?? product.primaryBarcode,
            unitId: finalUnitId,
            unitSymbolAr: finalSymbol,
            conversionFactor: finalFactor,
            quantity: 1,
            unitPriceIqd: finalPrice,
            discountIqd: 0,
            isWeighted: product.isWeighted,
            allowsDecimal: unitOpt?.allowsDecimal ?? product.allowsDecimal,
            trackInventory: product.trackInventory,
            availableBaseStockQty: product.currentStockQty,
            unitOptions: product.unitOptions,
          },
        ];
      });

      setScannerFeedback({
        type: 'success',
        message: `تمت إضافة "${product.nameAr}" (${finalSymbol}) — ${formatIQD(finalPrice)}`,
      });
    },
    [bumpIdempotencyKey]
  );

  // Barcode scan handler (Enter-terminated keyboard wedge OR manual entry)
  const handleBarcodeSubmit = async (rawCode?: string) => {
    const code = (rawCode ?? barcodeInput).trim();
    if (!code) {
      focusBarcodeInput();
      return;
    }

    setBarcodeInput('');
    setCheckoutError(null);

    try {
      const lookup = await apiRequest<PosBarcodeLookupResponse>(
        `/api/pos/barcode/${encodeURIComponent(code)}`
      );
      if (!lookup.found || !lookup.product) {
        setScannerFeedback({
          type: 'error',
          message: lookup.messageAr || `الباركود "${code}" غير مسجل في النظام.`,
        });
      } else {
        addProductToCart(lookup.product, {
          unitId: lookup.matchedUnitId,
          unitSymbolAr: lookup.matchedUnitSymbolAr,
          conversionFactor: lookup.matchedConversionFactor,
          unitPriceIqd: lookup.matchedUnitPriceIqd,
          barcodeSnapshot: lookup.barcode,
        });
      }
    } catch (err) {
      setScannerFeedback({
        type: 'error',
        message: err instanceof ApiClientError ? err.message : 'تعذر قراءة الباركود.',
      });
    } finally {
      focusBarcodeInput();
    }
  };

  const resetCartForNextSale = useCallback(() => {
    setActiveDraftId(null);
    setActiveDraftNumber(null);
    setSelectedCustomerId(null);
    setCartLines([]);
    setInvoiceDiscountInput('0');
    setTaxRatePercentInput(String((bootstrap?.defaultTaxRateBps ?? 0) / 100));
    setInvoiceNotes('');
    setSplitMode(false);
    setSingleMethod('cash');
    setSingleAmountInput('');
    setSingleReference('');
    setSplitRows([
      { id: 'sp-1', paymentMethod: 'cash', amountIqd: 0, referenceNumber: '' },
      { id: 'sp-2', paymentMethod: 'card', amountIqd: 0, referenceNumber: '' },
    ]);
    setCheckoutError(null);
    setIdempotencyKey(makeIdempotencyKey());
    focusBarcodeInput();
  }, [bootstrap?.defaultTaxRateBps, focusBarcodeInput]);

  // Resume draft/held invoice into POS cart
  const handleResumeDraft = useCallback(
    async (invoiceId: number) => {
      setCheckoutError(null);
      try {
        const detail = await apiRequest<SaleInvoiceDetail>(`/api/sales/invoices/${invoiceId}`);
        if (detail.status !== 'draft') {
          setCheckoutError('لا يمكن استئناف فاتورة مكتملة أو ملغاة.');
          return;
        }

        // Load latest product options for cart items
        const prodCatalog = bootstrap?.products ?? [];
        const prodMap = new Map(prodCatalog.map((p) => [p.id, p]));

        setActiveDraftId(detail.id);
        setActiveDraftNumber(detail.invoiceNumber);
        setSelectedCustomerId(detail.customerId);
        setInvoiceDiscountInput(String(detail.discountIqd));
        setTaxRatePercentInput(String(detail.taxRateBps / 100));
        setInvoiceNotes(detail.notes ?? '');
        setCartLines(
          detail.items.map((item) => {
            const liveProd = prodMap.get(item.productId);
            return {
              key: `${item.productId}:${item.unitId ?? 0}`,
              productId: item.productId,
              productNameAr: item.productNameAr,
              productSku: item.productSku,
              barcodeSnapshot: item.barcodeSnapshot,
              unitId: item.unitId ?? liveProd?.baseUnitId ?? 1,
              unitSymbolAr: item.unitSymbolAr,
              conversionFactor: item.conversionFactor,
              quantity: item.quantity,
              unitPriceIqd: item.unitPriceIqd,
              discountIqd: item.discountIqd,
              isWeighted: item.isWeighted,
              allowsDecimal: item.allowsDecimal,
              trackInventory: liveProd?.trackInventory ?? true,
              availableBaseStockQty: liveProd?.currentStockQty ?? 0,
              unitOptions: liveProd?.unitOptions ?? [
                {
                  unitId: item.unitId ?? 1,
                  unitNameAr: item.unitSymbolAr,
                  unitSymbolAr: item.unitSymbolAr,
                  factorToBase: item.conversionFactor,
                  salePriceIqd: item.unitPriceIqd,
                  allowsDecimal: item.allowsDecimal,
                  isBase: true,
                },
              ],
            };
          })
        );
        setSplitMode(false);
        setSingleMethod('cash');
        setSingleAmountInput('');
        setHeldDialogOpen(false);
        setIdempotencyKey(makeIdempotencyKey());
        setScannerFeedback({
          type: 'info',
          message: `تم استئناف الفاتورة ${detail.invoiceNumber} — جاهزة للتعديل أو الإتمام.`,
        });
        focusBarcodeInput();
      } catch (err) {
        setCheckoutError(
          err instanceof ApiClientError ? err.message : 'تعذر استئناف الفاتورة.'
        );
      }
    },
    [bootstrap?.products, focusBarcodeInput]
  );

  // Trigger resume when navigated from Sales module
  useEffect(() => {
    if (resumeDraftId && bootstrap) {
      void handleResumeDraft(resumeDraftId);
      onDraftConsumed?.();
    }
  }, [resumeDraftId, bootstrap, handleResumeDraft, onDraftConsumed]);

  const handleSaveDraftOrHold = useCallback(
    async (isHeld: boolean) => {
      if (cartLines.length === 0) {
        setCheckoutError('السلة فارغة. أضف منتجاً واحداً على الأقل قبل الحفظ أو التعليق.');
        return;
      }

      setSavingDraft(true);
      setCheckoutError(null);
      try {
        const payload = {
          customerId: selectedCustomerId,
          isHeld,
          holdLabel: isHeld
            ? selectedCustomer
              ? `معلقة - ${selectedCustomer.nameAr}`
              : `فاتورة معلقة (${cartLines.length} أصناف)`
            : null,
          invoiceDiscountIqd,
          taxRateBps,
          notes: invoiceNotes.trim() || null,
          items: cartLines.map((l) => ({
            productId: l.productId,
            unitId: l.unitId,
            barcodeSnapshot: l.barcodeSnapshot,
            quantity: l.quantity,
            unitPriceIqd: l.unitPriceIqd,
            discountIqd: l.discountIqd,
          })),
        };

        const saved = activeDraftId
          ? await apiRequest<SaleInvoiceDetail>(`/api/sales/invoices/${activeDraftId}/draft`, {
              method: 'PUT',
              body: payload,
            })
          : await apiRequest<SaleInvoiceDetail>('/api/sales/invoices/draft', {
              method: 'POST',
              body: payload,
            });

        setScannerFeedback({
          type: 'info',
          message: isHeld
            ? `تم تعليق الفاتورة برقم ${saved.invoiceNumber}. يمكنك بدء فاتورة جديدة الآن.`
            : `تم حفظ مسودة الفاتورة برقم ${saved.invoiceNumber}.`,
        });

        resetCartForNextSale();
        void loadBootstrap();
        onDataChanged?.();
      } catch (err) {
        setCheckoutError(
          err instanceof ApiClientError ? err.message : 'تعذر حفظ أو تعليق الفاتورة.'
        );
      } finally {
        setSavingDraft(false);
      }
    },
    [
      activeDraftId,
      cartLines,
      invoiceDiscountIqd,
      invoiceNotes,
      loadBootstrap,
      onDataChanged,
      resetCartForNextSale,
      selectedCustomer,
      selectedCustomerId,
      taxRateBps,
    ]
  );

  const handleCompleteSale = useCallback(async () => {
    if (submitting) return;
    if (cartLines.length === 0) {
      setCheckoutError('لا توجد أصناف في الفاتورة الحالية.');
      focusBarcodeInput();
      return;
    }

    if (effectivePayments.length === 0 && totals.grandTotalIqd > 0) {
      setCheckoutError('يرجى إدخال مبلغ دفع واحد على الأقل.');
      return;
    }

    if (settlement.balanceDueIqd > 0 && !selectedCustomerId) {
      setCheckoutError(
        'المبلغ المستلم أقل من إجمالي الفاتورة. يرجى استكمال الدفع أو اختيار عميل مسجل لتسجيل المتبقي على حسابه.'
      );
      return;
    }

    setSubmitting(true);
    setCheckoutError(null);

    try {
      const result = await apiRequest<{ invoice: SaleInvoiceDetail; deduplicated: boolean }>(
        '/api/sales/invoices/complete',
        {
          method: 'POST',
          body: {
            draftInvoiceId: activeDraftId,
            idempotencyKey,
            customerId: selectedCustomerId,
            invoiceDiscountIqd,
            taxRateBps,
            notes: invoiceNotes.trim() || null,
            allowNegativeOverride: false,
            items: cartLines.map((l) => ({
              productId: l.productId,
              unitId: l.unitId,
              barcodeSnapshot: l.barcodeSnapshot,
              quantity: l.quantity,
              unitPriceIqd: l.unitPriceIqd,
              discountIqd: l.discountIqd,
            })),
            payments:
              effectivePayments.length > 0
                ? effectivePayments
                : [{ paymentMethod: 'cash', amountIqd: 0, referenceNumber: null }],
          },
        }
      );

      setLastCompletedInvoice(result.invoice);
      setReceiptIsReprint(false);
      setReceiptAutoPrint(true);
      setReceiptOpen(true);
      setScannerFeedback({
        type: 'success',
        message: `تم إتمام الفاتورة ${result.invoice.invoiceNumber} بنجاح (${formatIQD(result.invoice.totalIqd)})${
          result.invoice.changeIqd > 0
            ? ` · الباقي للعميل: ${formatIQD(result.invoice.changeIqd)}`
            : ''
        }`,
      });

      resetCartForNextSale();
      void loadBootstrap();
      onDataChanged?.();
    } catch (err) {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : 'تعذر إتمام عملية البيع.'
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    activeDraftId,
    cartLines,
    effectivePayments,
    focusBarcodeInput,
    idempotencyKey,
    invoiceDiscountIqd,
    invoiceNotes,
    loadBootstrap,
    onDataChanged,
    resetCartForNextSale,
    selectedCustomerId,
    settlement.balanceDueIqd,
    submitting,
    taxRateBps,
    totals.grandTotalIqd,
  ]);

  // Global POS keyboard shortcuts (F2, F3, F4, F6, F8, F9, F10)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
      } else if (event.key === 'F3') {
        event.preventDefault();
        productSearchInputRef.current?.focus();
        productSearchInputRef.current?.select();
      } else if (event.key === 'F4') {
        event.preventDefault();
        if (cartLines.length > 0 && !savingDraft && !submitting) {
          void handleSaveDraftOrHold(true);
        }
      } else if (event.key === 'F6') {
        event.preventDefault();
        setHeldDialogOpen(true);
      } else if (event.key === 'F8') {
        event.preventDefault();
        amountReceivedInputRef.current?.focus();
        amountReceivedInputRef.current?.select();
      } else if (event.key === 'F9') {
        event.preventDefault();
        if (!receiptOpen && !heldDialogOpen && !quickCustomerOpen) {
          void handleCompleteSale();
        }
      } else if (event.key === 'F10') {
        event.preventDefault();
        if (lastCompletedInvoice) {
          setReceiptAutoPrint(false);
          setReceiptIsReprint(true);
          setReceiptOpen(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cartLines.length,
    handleCompleteSale,
    handleSaveDraftOrHold,
    heldDialogOpen,
    lastCompletedInvoice,
    quickCustomerOpen,
    receiptOpen,
    savingDraft,
    submitting,
  ]);

  const updateLineQuantity = (key: string, nextQty: number) => {
    const cleanQty = roundQty(nextQty);
    bumpIdempotencyKey();
    if (cleanQty <= 0) {
      setCartLines((prev) => prev.filter((l) => l.key !== key));
      return;
    }
    setCartLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, quantity: cleanQty } : l))
    );
  };

  const updateLineDiscount = (key: string, nextDiscount: number) => {
    const clean = Math.max(0, Math.trunc(Number.isFinite(nextDiscount) ? nextDiscount : 0));
    bumpIdempotencyKey();
    setCartLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, discountIqd: clean } : l))
    );
  };

  const updateLineUnit = (key: string, newUnitId: number) => {
    bumpIdempotencyKey();
    setCartLines((prev) => {
      const target = prev.find((l) => l.key === key);
      if (!target) return prev;
      const opt = target.unitOptions.find((u) => u.unitId === newUnitId);
      if (!opt) return prev;
      const newKey = `${target.productId}:${opt.unitId}`;
      const existingSameUnit = prev.find((l) => l.key === newKey && l.key !== key);
      if (existingSameUnit) {
        return prev
          .filter((l) => l.key !== key)
          .map((l) =>
            l.key === newKey ? { ...l, quantity: roundQty(l.quantity + target.quantity) } : l
          );
      }
      return prev.map((l) =>
        l.key === key
          ? {
              ...l,
              key: newKey,
              unitId: opt.unitId,
              unitSymbolAr: opt.unitSymbolAr,
              conversionFactor: opt.factorToBase,
              unitPriceIqd: opt.salePriceIqd,
              allowsDecimal: opt.allowsDecimal,
              quantity: opt.allowsDecimal ? l.quantity : Math.max(1, Math.round(l.quantity)),
            }
          : l
      );
    });
  };

  const handleToggleSplitMode = () => {
    if (!splitMode) {
      setSplitRows([
        {
          id: 'sp-1',
          paymentMethod: 'cash',
          amountIqd: totals.grandTotalIqd,
          referenceNumber: '',
        },
        {
          id: 'sp-2',
          paymentMethod: 'card',
          amountIqd: 0,
          referenceNumber: '',
        },
      ]);
    }
    setSplitMode(!splitMode);
  };

  const updateSplitRow = (id: string, patch: Partial<SplitPaymentRow>) => {
    setSplitRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addSplitRow = () => {
    const remaining = Math.max(0, settlement.balanceDueIqd);
    setSplitRows((prev) => [
      ...prev,
      {
        id: `sp-${Date.now()}`,
        paymentMethod: 'wallet',
        amountIqd: remaining,
        referenceNumber: '',
      },
    ]);
  };

  const removeSplitRow = (id: string) => {
    setSplitRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const canApplyDiscount = bootstrap?.canApplyDiscount ?? true;
  const currentInvoiceDisplay = activeDraftNumber || bootstrap?.nextInvoicePreview || 'SAL-000001';

  return (
    <div className="space-y-2.5">
      {/* TOP SECTION: Scanner, Search, Customer, Invoice Meta & Cashier */}
      <div className="rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12 lg:items-center">
          {/* Barcode Scanner Field */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleBarcodeSubmit();
            }}
            className="lg:col-span-4"
          >
            <label
              htmlFor="pos-barcode-input"
              className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              <span className="flex items-center gap-1.5">
                <Barcode className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                مسح الباركود السريع
              </span>
              <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                F2
              </span>
            </label>
            <div className="flex gap-1.5">
              <input
                ref={barcodeInputRef}
                id="pos-barcode-input"
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="امسح الباركود أو أدخل رمز الصنف ثم اضغط إدخال..."
                autoComplete="off"
                className="h-9 w-full rounded-lg border-2 border-[#0D9488]/60 bg-white px-2.5 text-sm text-slate-900 outline-none transition-colors focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/20 dark:border-teal-600/60 dark:bg-slate-950 dark:text-slate-100"
              />
              <Button type="submit" variant="primary" size="sm" className="shrink-0 h-9 px-3.5">
                إضافة
              </Button>
            </div>
          </form>

          {/* Product Search Field */}
          <div className="lg:col-span-3">
            <label
              htmlFor="pos-product-search"
              className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              <span className="flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                بحث بالمنتجات
              </span>
              <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                F3
              </span>
            </label>
            <input
              ref={productSearchInputRef}
              id="pos-product-search"
              type="search"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="ابحث بالاسم أو العلامة أو الباركود..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none transition-colors focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {/* Customer Selector + Quick Add */}
          <div className="lg:col-span-3">
            <label
              htmlFor="pos-customer-select"
              className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              <span className="flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                العميل
              </span>
              {selectedCustomer && selectedCustomer.currentBalanceIqd !== 0 ? (
                <span className="text-[11px] font-semibold text-amber-700 tabular-nums dark:text-amber-400">
                  رصيد: {formatIQD(selectedCustomer.currentBalanceIqd)}
                </span>
              ) : null}
            </label>
            <div className="flex gap-1.5">
              <select
                id="pos-customer-select"
                value={selectedCustomerId ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCustomerId(val ? Number(val) : null);
                  focusBarcodeInput();
                }}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">عميل نقدي (افتراضي)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr}
                    {c.phone ? ` — ${c.phone}` : ''}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-9"
                onClick={() => setQuickCustomerOpen(true)}
                aria-label="إضافة عميل جديد"
                title="إضافة عميل جديد"
                icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
          </div>

          {/* Current Invoice Number & Cashier Info */}
          <div className="flex flex-wrap items-center justify-between gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 lg:col-span-2 lg:flex-col lg:items-stretch dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">الفاتورة:</span>
              <span
                className="inline-block font-mono font-bold text-[#0B1F3A] tabular-nums dark:text-teal-400"
                dir="ltr"
              >
                {currentInvoiceDisplay}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">الكاشير:</span>
              <span className="max-w-[120px] truncate font-medium text-slate-800 dark:text-slate-200">
                {user?.fullName || '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Scanner Feedback & Quick Toolbar */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5 dark:border-slate-800">
          <div className="min-h-[20px] flex-1">
            {scannerFeedback ? (
              <p
                className={`text-xs font-medium ${
                  scannerFeedback.type === 'error'
                    ? 'text-rose-700 dark:text-rose-400'
                    : scannerFeedback.type === 'success'
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {scannerFeedback.message}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                جاهز لمسح الباركود · الاختصارات: <span className="font-mono" dir="ltr">F2</span> باركود ·{' '}
                <span className="font-mono" dir="ltr">F3</span> بحث ·{' '}
                <span className="font-mono" dir="ltr">F4</span> تعليق ·{' '}
                <span className="font-mono" dir="ltr">F6</span> المعلقة ·{' '}
                <span className="font-mono" dir="ltr">F8</span> المستلم ·{' '}
                <span className="font-mono" dir="ltr">F9</span> إتمام البيع
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setHeldDialogOpen(true)}
              icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              الفواتير المعلقة ({(bootstrap?.heldCount ?? 0) + (bootstrap?.draftCount ?? 0)})
            </Button>
            {lastCompletedInvoice ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setReceiptAutoPrint(false);
                  setReceiptIsReprint(true);
                  setReceiptOpen(true);
                }}
                icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                طباعة آخر إيصال
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {checkoutError ? <Alert variant="error">{checkoutError}</Alert> : null}

      {/* MAIN SPLIT WORKSPACE */}
      <div className="grid grid-cols-1 gap-3 xl:h-[calc(100vh-204px)] xl:min-h-[530px] xl:grid-cols-12">
        {/* PRODUCT AREA (7 columns on xl) */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white xl:col-span-7 xl:h-full dark:border-slate-800 dark:bg-slate-900">
          {/* Categories Strip */}
          <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-slate-100 p-2.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setProductSearch('');
                setActiveCategoryTab('frequent');
                focusBarcodeInput();
              }}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                activeCategoryTab === 'frequent' && !productSearch.trim()
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              الأكثر مبيعاً
            </button>
            <button
              type="button"
              onClick={() => {
                setProductSearch('');
                setActiveCategoryTab('all');
                focusBarcodeInput();
              }}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                activeCategoryTab === 'all' && !productSearch.trim()
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              جميع المنتجات
            </button>
            {(bootstrap?.categories ?? []).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setProductSearch('');
                  setActiveCategoryTab(cat.id);
                  focusBarcodeInput();
                }}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  activeCategoryTab === cat.id && !productSearch.trim()
                    ? 'bg-[#0B1F3A] text-white dark:bg-[#0D9488]'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {cat.nameAr} ({cat.productsCount})
              </button>
            ))}
          </div>

          {/* Product Grid */}
          <div className="min-h-[300px] flex-1 overflow-y-auto p-2.5">
            {loading || productsLoading ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50"
                  />
                ))}
              </div>
            ) : products.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center text-center">
                <Package className="mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  لا توجد منتجات مطابقة
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  أضف منتجات نشطة من وحدة المنتجات أو جرّب البحث باسم أو باركود آخر.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {products.map((product) => {
                  const outOfStock = product.trackInventory && product.currentStockQty <= 0;
                  const lowStock =
                    product.trackInventory &&
                    product.currentStockQty > 0 &&
                    product.currentStockQty <= product.minStockQty;

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => {
                        addProductToCart(product);
                        focusBarcodeInput();
                      }}
                      className={`group flex flex-col justify-between rounded-lg border p-2.5 text-right transition-colors cursor-pointer ${
                        outOfStock
                          ? 'border-rose-200 bg-rose-50/40 hover:border-rose-300 dark:border-rose-900/50 dark:bg-rose-950/20'
                          : 'border-slate-200 bg-white hover:border-[#0D9488] hover:bg-teal-50/30 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-teal-600 dark:hover:bg-teal-950/20'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt={product.nameAr}
                            className="h-11 w-11 shrink-0 rounded-md border border-slate-200 object-cover dark:border-slate-700"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {product.isWeighted ? (
                              <Scale className="h-5 w-5" aria-hidden="true" />
                            ) : (
                              <Package className="h-5 w-5" aria-hidden="true" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 text-xs font-semibold leading-snug text-slate-900 group-hover:text-[#0B1F3A] dark:text-slate-100 dark:group-hover:text-teal-300">
                            {product.nameAr}
                          </div>
                          {product.primaryBarcode ? (
                            <div
                              className="mt-0.5 truncate font-mono text-[10px] text-slate-400 tabular-nums"
                              dir="ltr"
                            >
                              {product.primaryBarcode}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-end justify-between border-t border-slate-100 pt-2 dark:border-slate-800/80">
                        <div>
                          <div className="text-sm font-bold text-[#0B1F3A] tabular-nums dark:text-teal-400">
                            {formatIQD(product.salePriceIqd)}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            لكل {product.baseUnitSymbolAr}
                            {product.isWeighted ? ' · وزن' : ''}
                          </div>
                        </div>

                        <div
                          className={`text-[11px] font-semibold tabular-nums ${
                            outOfStock
                              ? 'text-rose-700 dark:text-rose-400'
                              : lowStock
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {product.trackInventory
                            ? outOfStock
                              ? 'نفد المخزون'
                              : `متوفر: ${formatQuantity(product.currentStockQty)}`
                            : 'غير مقيد'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* INVOICE & PAYMENT PANEL (5 columns on xl) */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white xl:col-span-5 xl:h-full dark:border-slate-800 dark:bg-slate-900">
          {/* Cart Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                بنود الفاتورة ({cartLines.length})
              </h2>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={cartLines.length === 0 || savingDraft}
                onClick={() => {
                  void handleSaveDraftOrHold(true);
                }}
                icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                تعليق
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={cartLines.length === 0 || savingDraft}
                onClick={() => {
                  void handleSaveDraftOrHold(false);
                }}
                icon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                مسودة
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={cartLines.length === 0 && !activeDraftId}
                onClick={resetCartForNextSale}
                aria-label="تفريغ السلة"
                title="تفريغ السلة"
                icon={<RotateCcw className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
              />
            </div>
          </div>

          {/* Cart Items Area */}
          <div className="min-h-[120px] flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {cartLines.length === 0 ? (
              <div className="flex h-full min-h-[140px] flex-col items-center justify-center px-4 text-center">
                <ShoppingCart className="mb-2 h-7 w-7 text-slate-300 dark:text-slate-700" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  سلة الفاتورة فارغة
                </p>
                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  امسح باركود أي منتج أو اختره من القائمة لإضافته فوراً.
                </p>
              </div>
            ) : (
              cartLines.map((line, index) => {
                const calcLine = totals.lines[index];
                const requiredBase = roundQty(line.quantity * line.conversionFactor);
                const stockWarning =
                  line.trackInventory && requiredBase > line.availableBaseStockQty;

                return (
                  <div key={line.key} className="space-y-1.5 px-3 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                          {line.productNameAr}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {line.barcodeSnapshot ? (
                            <span className="inline-block font-mono tabular-nums" dir="ltr">
                              {line.barcodeSnapshot}
                            </span>
                          ) : null}
                          <span className="tabular-nums">
                            السعر: {formatIQD(line.unitPriceIqd)}
                          </span>
                          {stockWarning ? (
                            <span className="font-semibold text-rose-600 dark:text-rose-400">
                              · المتوفر {formatQuantity(line.availableBaseStockQty)} فقط
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatIQD(calcLine?.lineTotalIqd ?? 0)}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateLineQuantity(line.key, 0)}
                          aria-label="إزالة الصنف"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Quantity, Unit & Line Discount Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateLineQuantity(
                              line.key,
                              line.quantity - (line.allowsDecimal ? 0.25 : 1)
                            )
                          }
                          aria-label="إنقاص الكمية"
                          className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <Minus className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <input
                          type="number"
                          aria-label={`كمية ${line.productNameAr}`}
                          min={line.allowsDecimal ? 0.001 : 1}
                          step={line.allowsDecimal ? 'any' : 1}
                          value={line.quantity}
                          onChange={(e) => {
                            const val = Number.parseFloat(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              updateLineQuantity(line.key, val);
                            }
                          }}
                          className="h-6 w-14 rounded border border-slate-300 bg-white px-1 text-center text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateLineQuantity(
                              line.key,
                              line.quantity + (line.allowsDecimal ? 0.25 : 1)
                            )
                          }
                          aria-label="زيادة الكمية"
                          className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>

                        {line.unitOptions.length > 1 ? (
                          <select
                            aria-label="وحدة البيع"
                            value={line.unitId}
                            onChange={(e) => updateLineUnit(line.key, Number(e.target.value))}
                            className="mr-1 h-6 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-800 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {line.unitOptions.map((u) => (
                              <option key={u.unitId} value={u.unitId}>
                                {u.unitSymbolAr}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="mr-1 text-xs text-slate-500 dark:text-slate-400">
                            {line.unitSymbolAr}
                          </span>
                        )}
                      </div>

                      {canApplyDiscount ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            خصم:
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={250}
                            aria-label={`خصم ${line.productNameAr}`}
                            value={line.discountIqd}
                            onChange={(e) =>
                              updateLineDiscount(line.key, Number.parseInt(e.target.value || '0', 10))
                            }
                            className="h-6 w-20 rounded border border-slate-300 bg-white px-1.5 text-left text-xs tabular-nums text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* BOTTOM SECTION: Totals, Discount, Tax, Payment Methods & Complete Sale */}
          <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            {/* Subtotal, Invoice Discount, Tax */}
            <div className="grid grid-cols-3 gap-1.5">
              <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">المجموع الفرعي</div>
                <div className="text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(totals.subtotalIqd)}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                <label
                  htmlFor="pos-invoice-discount"
                  className="block text-[10px] text-slate-500 dark:text-slate-400"
                >
                  خصم الفاتورة (د.ع)
                </label>
                <input
                  id="pos-invoice-discount"
                  type="number"
                  min={0}
                  step={250}
                  disabled={!canApplyDiscount}
                  value={invoiceDiscountInput}
                  onChange={(e) => {
                    setInvoiceDiscountInput(e.target.value);
                    bumpIdempotencyKey();
                  }}
                  className="w-full bg-transparent text-xs font-bold tabular-nums text-slate-900 outline-none disabled:opacity-50 dark:text-slate-100"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                <label
                  htmlFor="pos-tax-rate"
                  className="block text-[10px] text-slate-500 dark:text-slate-400"
                >
                  الضريبة (%)
                </label>
                <input
                  id="pos-tax-rate"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={taxRatePercentInput}
                  onChange={(e) => {
                    setTaxRatePercentInput(e.target.value);
                    bumpIdempotencyKey();
                  }}
                  className="w-full bg-transparent text-xs font-bold tabular-nums text-slate-900 outline-none dark:text-slate-100"
                />
              </div>
            </div>

            {/* Grand Total Strip */}
            <div className="flex items-center justify-between rounded-lg bg-[#0B1F3A] px-3 py-2 text-white dark:bg-[#0D9488]">
              <div>
                <div className="text-xs font-medium text-slate-200 dark:text-teal-50">الإجمالي النهائي</div>
                {totals.taxIqd > 0 ? (
                  <div className="text-[10px] text-slate-300 dark:text-teal-100">
                    شامل ضريبة {formatIQD(totals.taxIqd)}
                  </div>
                ) : null}
              </div>
              <div className="font-display text-lg font-bold tabular-nums">
                {formatIQD(totals.grandTotalIqd)}
              </div>
            </div>

            {/* Payment Method Selector + Split Toggle */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  طريقة الدفع
                </span>
                <button
                  type="button"
                  onClick={handleToggleSplitMode}
                  className={`flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    splitMode
                      ? 'text-[#0D9488]'
                      : 'text-slate-600 hover:text-[#0B1F3A] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  {splitMode ? 'العودة للدفع الموحّد' : 'دفع مقسّم (متعدد الطرق)'}
                </button>
              </div>

              {!splitMode ? (
                <>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'cash', label: 'نقدي', icon: Banknote },
                        { id: 'card', label: 'بطاقة', icon: CreditCard },
                        { id: 'wallet', label: 'إلكتروني', icon: Smartphone },
                        { id: 'credit', label: 'آجل', icon: Wallet },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      const active = singleMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSingleMethod(m.id);
                            if (m.id !== 'cash') {
                              setSingleAmountInput('');
                            }
                          }}
                          className={`flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0D9488] bg-teal-50 text-[#0F766E] dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {singleMethod !== 'credit' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <label
                            htmlFor="pos-amount-received"
                            className="mb-0.5 flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-400"
                          >
                            <span>المبلغ المستلم (د.ع)</span>
                            <span className="font-mono text-[10px]" dir="ltr">
                              F8
                            </span>
                          </label>
                          <input
                            ref={amountReceivedInputRef}
                            id="pos-amount-received"
                            type="number"
                            min={0}
                            step={250}
                            value={singleAmountInput}
                            onChange={(e) => setSingleAmountInput(e.target.value)}
                            placeholder={String(totals.grandTotalIqd)}
                            className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                        {singleMethod === 'card' || singleMethod === 'wallet' ? (
                          <div className="w-36">
                            <label
                              htmlFor="pos-payment-ref"
                              className="mb-0.5 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                            >
                              رقم المرجع
                            </label>
                            <input
                              id="pos-payment-ref"
                              type="text"
                              value={singleReference}
                              onChange={(e) => setSingleReference(e.target.value)}
                              placeholder="اختياري"
                              className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>
                        ) : null}
                      </div>

                      {singleMethod === 'cash' ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSingleAmountInput(String(totals.grandTotalIqd))}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                          >
                            دقيق
                          </button>
                          {QUICK_CASH_DELTAS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => {
                                const current = Number.parseInt(singleAmountInput || '0', 10) || 0;
                                setSingleAmountInput(String(current + amt));
                              }}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                            >
                              +{amt.toLocaleString('en-US')}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                      {selectedCustomer
                        ? `سيتم قيد كامل المبلغ (${formatIQD(totals.grandTotalIqd)}) على حساب العميل "${selectedCustomer.nameAr}".`
                        : 'يرجى اختيار عميل مسجل من الأعلى لتسجيل الفاتورة على حسابه (آجل).'}
                    </div>
                  )}
                </>
              ) : (
                /* Split Payment Rows */
                <div className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                  {splitRows.map((row) => (
                    <div key={row.id} className="flex items-center gap-1.5">
                      <select
                        aria-label="طريقة الدفع الجزئي"
                        value={row.paymentMethod}
                        onChange={(e) =>
                          updateSplitRow(row.id, {
                            paymentMethod: e.target.value as SalePaymentMethod,
                          })
                        }
                        className="h-7 w-28 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-800 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        {(Object.keys(SALE_PAYMENT_METHOD_LABELS_AR) as SalePaymentMethod[]).map(
                          (method) => (
                            <option key={method} value={method}>
                              {SALE_PAYMENT_METHOD_LABELS_AR[method]}
                            </option>
                          )
                        )}
                      </select>
                      <input
                        type="number"
                        min={0}
                        step={250}
                        aria-label="المبلغ"
                        value={row.amountIqd}
                        onChange={(e) =>
                          updateSplitRow(row.id, {
                            amountIqd: Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0),
                          })
                        }
                        className="h-7 flex-1 rounded border border-slate-300 bg-white px-2 text-xs font-bold tabular-nums text-slate-900 outline-none focus:border-[#0D9488] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => removeSplitRow(row.id)}
                        disabled={splitRows.length <= 1}
                        aria-label="حذف طريقة دفع"
                        className="rounded p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addSplitRow}
                    className="flex items-center gap-1 text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    إضافة طريقة دفع أخرى
                  </button>
                </div>
              )}
            </div>

            {/* Live Received / Remaining / Change Indicators */}
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg border border-slate-200 bg-white py-1 px-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">المستلم</div>
                <div className="text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatIQD(settlement.tenderedIqd)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white py-1 px-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">المتبقي</div>
                <div
                  className={`text-xs font-bold tabular-nums ${
                    settlement.balanceDueIqd > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatIQD(settlement.balanceDueIqd)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white py-1 px-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">الباقي للعميل</div>
                <div
                  className={`text-xs font-bold tabular-nums ${
                    settlement.changeIqd > 0
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatIQD(settlement.changeIqd)}
                </div>
              </div>
            </div>

            {/* Complete Sale Button */}
            <Button
              type="button"
              variant="primary"
              size="md"
              className="w-full"
              loading={submitting}
              disabled={cartLines.length === 0 || submitting}
              onClick={() => {
                void handleCompleteSale();
              }}
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            >
              إتمام البيع وإصدار الإيصال (F9)
            </Button>

            {/* Optional Note Toggle Input */}
            <div className="flex items-center gap-2">
              <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                value={invoiceNotes}
                onChange={(e) => setInvoiceNotes(e.target.value)}
                placeholder="ملاحظة على الفاتورة (اختياري)..."
                className="w-full bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400 dark:text-slate-300"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Dialogs */}
      <QuickCustomerDialog
        open={quickCustomerOpen}
        onClose={() => {
          setQuickCustomerOpen(false);
          focusBarcodeInput();
        }}
        onCreated={(created) => {
          setCustomers((prev) => [created, ...prev]);
          setSelectedCustomerId(created.id);
          setQuickCustomerOpen(false);
          setScannerFeedback({
            type: 'success',
            message: `تم تسجيل واختيار العميل "${created.nameAr}".`,
          });
          focusBarcodeInput();
        }}
      />

      <HeldInvoicesDialog
        open={heldDialogOpen}
        onClose={() => {
          setHeldDialogOpen(false);
          focusBarcodeInput();
        }}
        onResume={(id) => {
          void handleResumeDraft(id);
        }}
        onChanged={() => {
          void loadBootstrap();
          onDataChanged?.();
        }}
      />

      <ReceiptPrintDialog
        open={receiptOpen}
        onClose={() => {
          setReceiptOpen(false);
          setReceiptAutoPrint(false);
          focusBarcodeInput();
        }}
        invoice={lastCompletedInvoice}
        isReprintContext={receiptIsReprint}
        autoPrintOnOpen={receiptAutoPrint}
      />
    </div>
  );
}
