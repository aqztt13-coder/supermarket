import type { ReceiptPaperWidth, StoreSettings } from '../../../shared/types/domain';
import type { PrintingSettingsRecord, ReceiptFontSize } from '../../../shared/types/printing';
import type { SaleInvoiceDetail, SalesReturnRecord } from '../../../shared/types/sales';
import {
  formatArabicDateTime,
  formatIQD,
  formatQuantity,
  formatTaxRateBps,
} from '../../../shared/utils/formatters';
import { BarcodeSvg } from './BarcodeSvg';

export interface ThermalReceiptViewProps {
  invoice?: SaleInvoiceDetail | null;
  salesReturn?: SalesReturnRecord | null;
  store?: Partial<StoreSettings> | null;
  printing?: Partial<PrintingSettingsRecord> | null;
  paperWidthOverride?: ReceiptPaperWidth;
  isDuplicate?: boolean;
  copyNumber?: number;
}

const FONT_SCALE_CLASSES: Record<
  ReceiptFontSize,
  { base: string; title: string; total: string; meta: string }
> = {
  small: {
    base: 'text-[10px] leading-snug',
    title: 'text-sm',
    total: 'text-xs',
    meta: 'text-[9.5px]',
  },
  normal: {
    base: 'text-[11.5px] leading-snug',
    title: 'text-base',
    total: 'text-sm',
    meta: 'text-[10.5px]',
  },
  large: {
    base: 'text-[13px] leading-normal',
    title: 'text-lg',
    total: 'text-base',
    meta: 'text-xs',
  },
};

export function ThermalReceiptView({
  invoice,
  salesReturn,
  store,
  printing,
  paperWidthOverride,
  isDuplicate = false,
  copyNumber,
}: ThermalReceiptViewProps) {
  if (!invoice && !salesReturn) {
    return null;
  }

  const isReturn = Boolean(salesReturn);
  const paperWidth: ReceiptPaperWidth =
    paperWidthOverride ?? printing?.paperWidth ?? store?.receiptPaperWidth ?? '80mm';
  const fontSize: ReceiptFontSize = printing?.fontSize ?? 'normal';
  const scale = FONT_SCALE_CLASSES[fontSize];
  const is58mm = paperWidth === '58mm';
  const isA4 = paperWidth === 'a4';

  const showLogo = printing?.showLogo ?? store?.receiptShowLogo ?? true;
  const showAddress = printing?.showStoreAddress ?? true;
  const showPhone = printing?.showStorePhone ?? true;
  const showCashier = printing?.showCashier ?? store?.receiptShowCashier ?? true;
  const showCustomer = printing?.showCustomer ?? true;
  const showItemDiscounts = printing?.showItemDiscounts ?? true;
  const showTaxBreakdown = printing?.showTaxBreakdown ?? true;
  const showBarcode = printing?.showInvoiceBarcode ?? store?.receiptShowBarcode ?? true;
  const duplicateLabel = printing?.duplicateBadgeTextAr || 'نسخة مكررة — إعادة طباعة';

  const padTopPx = Math.round((printing?.marginTopMm ?? 2) * 3);
  const padBottomPx = Math.round((printing?.marginBottomMm ?? 4) * 3);
  const padLeftPx = Math.round((printing?.marginLeftMm ?? 2) * 3);
  const padRightPx = Math.round((printing?.marginRightMm ?? 2) * 3);

  const widthClass = is58mm
    ? 'w-[228px]'
    : isA4
      ? 'w-full max-w-[680px]'
      : 'w-[312px]';

  const docNumber = isReturn ? salesReturn!.returnNumber : invoice!.invoiceNumber;
  const docDate = formatArabicDateTime(
    isReturn ? salesReturn!.createdAt : invoice!.completedAt || invoice!.createdAt
  );

  return (
    <div
      dir="rtl"
      data-receipt-width={paperWidth}
      data-receipt-duplicate={isDuplicate ? 'true' : 'false'}
      style={{
        paddingTop: `${Math.max(10, padTopPx)}px`,
        paddingBottom: `${Math.max(12, padBottomPx)}px`,
        paddingLeft: `${Math.max(10, padLeftPx)}px`,
        paddingRight: `${Math.max(10, padRightPx)}px`,
      }}
      className={`print-surface mx-auto rounded-md border border-slate-300 bg-white text-slate-950 shadow-xs ${widthClass} ${scale.base}`}
    >
      {/* Duplicate Copy Banner */}
      {isDuplicate ? (
        <div className="mb-2 border border-dashed border-slate-900 bg-slate-100 px-2 py-1 text-center font-bold text-slate-950">
          {duplicateLabel}
          {copyNumber && copyNumber > 1 ? ` (نسخة #${copyNumber})` : ''}
        </div>
      ) : null}

      {/* Store Header */}
      <div className="border-b border-dashed border-slate-400 pb-2.5 text-center">
        {showLogo && store?.logoUrl ? (
          <img
            src={store.logoUrl}
            alt={store.storeName || 'شعار المتجر'}
            className={`mx-auto mb-1.5 object-contain ${is58mm ? 'max-h-10' : 'max-h-14'}`}
          />
        ) : null}

        <h3 className={`font-display font-bold text-slate-950 ${scale.title}`}>
          {store?.storeName || 'ماركت برو'}
        </h3>

        {store?.receiptHeader ? (
          <p className={`mt-0.5 text-slate-700 ${scale.meta}`}>{store.receiptHeader}</p>
        ) : null}

        {showAddress && (store?.address || store?.city) ? (
          <p className={`mt-0.5 text-slate-600 ${scale.meta}`}>
            {[store?.city, store?.address].filter(Boolean).join(' — ')}
          </p>
        ) : null}

        {showPhone && store?.phone ? (
          <p className={`mt-0.5 text-slate-700 ${scale.meta}`}>
            هاتف:{' '}
            <span className="inline-block font-mono tabular-nums" dir="ltr">
              {store.phone}
            </span>
          </p>
        ) : null}

        {store?.taxNumber ? (
          <p className={`mt-0.5 text-slate-600 ${scale.meta}`}>
            الرقم الضريبي:{' '}
            <span className="inline-block font-mono tabular-nums" dir="ltr">
              {store.taxNumber}
            </span>
          </p>
        ) : null}

        <div className="mt-2 border-t border-slate-200 pt-1 font-bold text-slate-950">
          {isReturn ? 'إشعار مرتجع مبيعات' : 'إيصال / فاتورة مبيعات'}
        </div>
      </div>

      {/* Invoice Metadata */}
      <div
        className={`border-b border-dashed border-slate-400 py-2 ${
          paperWidth === 'a4' ? 'grid grid-cols-2 gap-x-4 gap-y-1' : 'space-y-1'
        } ${scale.meta}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-slate-600">رقم الفاتورة:</span>
          <span className="font-mono font-bold tabular-nums text-slate-950" dir="ltr">
            {docNumber}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-slate-600">التاريخ:</span>
          <span className="whitespace-nowrap tabular-nums text-slate-950">{docDate}</span>
        </div>

        {showCashier ? (
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-slate-600">الكاشير:</span>
            <span className="truncate font-medium text-slate-950">
              {isReturn ? salesReturn!.cashierNameAr : invoice!.cashierNameAr}
            </span>
          </div>
        ) : null}

        {showCustomer ? (
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-slate-600">العميل:</span>
            <span className="truncate font-medium text-slate-950">
              {isReturn ? salesReturn!.customerNameAr : invoice!.customerNameAr}
            </span>
          </div>
        ) : null}

        {isReturn ? (
          <div
            className={
              paperWidth === 'a4'
                ? 'col-span-2 flex items-center justify-between gap-2'
                : 'flex items-center justify-between gap-2'
            }
          >
            <span className="shrink-0 text-slate-600">الفاتورة الأصلية:</span>
            <span className="font-mono font-semibold tabular-nums" dir="ltr">
              {salesReturn!.salesInvoiceNumber}
            </span>
          </div>
        ) : null}
      </div>

      {/* Line Items */}
      <div className="border-b border-dashed border-slate-400 py-2">
        {is58mm ? (
          <div className="divide-y divide-dotted divide-slate-300">
            {isReturn
              ? salesReturn!.items.map((item) => (
                  <div key={item.id} className="py-1.5">
                    <div className="font-semibold text-slate-950">{item.productNameAr}</div>
                    <div className="mt-0.5 flex items-center justify-between tabular-nums text-slate-700">
                      <span>
                        {formatQuantity(item.quantity, item.unitSymbolAr)} ×{' '}
                        {formatIQD(item.unitPriceIqd, { showSymbol: false })}
                      </span>
                      <span className="font-bold text-slate-950">
                        {formatIQD(item.lineTotalIqd)}
                      </span>
                    </div>
                  </div>
                ))
              : invoice!.items.map((item) => (
                  <div key={item.id} className="py-1.5">
                    <div className="font-semibold text-slate-950">{item.productNameAr}</div>
                    <div className="mt-0.5 flex items-center justify-between tabular-nums text-slate-700">
                      <span>
                        {formatQuantity(item.quantity, item.unitSymbolAr)} ×{' '}
                        {formatIQD(item.unitPriceIqd, { showSymbol: false })}
                      </span>
                      <span className="font-bold text-slate-950">
                        {formatIQD(item.lineTotalIqd)}
                      </span>
                    </div>
                    {showItemDiscounts && item.discountIqd > 0 ? (
                      <div className="text-[10px] text-slate-700">
                        خصم الصنف: - {formatIQD(item.discountIqd)}
                      </div>
                    ) : null}
                  </div>
                ))}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-300 text-slate-700">
                <th className="pb-1 text-right font-bold">الصنف</th>
                <th className="pb-1 text-center font-bold">الكمية</th>
                <th className="pb-1 text-left font-bold">السعر</th>
                <th className="pb-1 text-left font-bold">الإجمالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-slate-200">
              {isReturn
                ? salesReturn!.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-1.5 pl-1.5">
                        <div className="font-semibold text-slate-950">{item.productNameAr}</div>
                        <div className={`text-slate-600 ${scale.meta}`}>
                          {item.itemConditionLabelAr}
                        </div>
                      </td>
                      <td className="py-1.5 text-center tabular-nums">
                        {formatQuantity(item.quantity, item.unitSymbolAr)}
                      </td>
                      <td className="py-1.5 text-left tabular-nums">
                        {formatIQD(item.unitPriceIqd, { showSymbol: false })}
                      </td>
                      <td className="py-1.5 text-left font-bold tabular-nums">
                        {formatIQD(item.lineTotalIqd, { showSymbol: false })}
                      </td>
                    </tr>
                  ))
                : invoice!.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-1.5 pl-1.5">
                        <div className="font-semibold text-slate-950">{item.productNameAr}</div>
                        {showItemDiscounts && item.discountIqd > 0 ? (
                          <div className={`text-slate-700 ${scale.meta}`}>
                            خصم: - {formatIQD(item.discountIqd)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-1.5 text-center tabular-nums">
                        {formatQuantity(item.quantity, item.unitSymbolAr)}
                      </td>
                      <td className="py-1.5 text-left tabular-nums">
                        {formatIQD(item.unitPriceIqd, { showSymbol: false })}
                      </td>
                      <td className="py-1.5 text-left font-bold tabular-nums">
                        {formatIQD(item.lineTotalIqd, { showSymbol: false })}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Totals & Payment Details */}
      {isReturn ? (
        <div className="space-y-1 border-b border-dashed border-slate-400 py-2">
          <div className={`flex items-center justify-between font-bold text-slate-950 ${scale.total}`}>
            <span>إجمالي المبلغ المسترد</span>
            <span className="tabular-nums">{formatIQD(salesReturn!.refundTotalIqd)}</span>
          </div>
          <div className="flex items-center justify-between text-slate-700">
            <span>طريقة التسوية</span>
            <span className="font-semibold">{salesReturn!.refundMethodLabelAr}</span>
          </div>
          {salesReturn!.reason ? (
            <div className="pt-0.5 text-slate-700">
              <span className="font-semibold">السبب: </span>
              {salesReturn!.reason}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-1 border-b border-dashed border-slate-400 py-2">
          <div className="flex items-center justify-between text-slate-700">
            <span>عدد الأصناف ({invoice!.items.length}) · المجموع الفرعي</span>
            <span className="tabular-nums">{formatIQD(invoice!.subtotalIqd)}</span>
          </div>

          {invoice!.lineDiscountTotalIqd + invoice!.discountIqd > 0 ? (
            <div className="flex items-center justify-between text-slate-800">
              <span>إجمالي الخصم</span>
              <span className="tabular-nums">
                ({formatIQD(invoice!.lineDiscountTotalIqd + invoice!.discountIqd)})
              </span>
            </div>
          ) : null}

          {showTaxBreakdown && invoice!.taxIqd > 0 ? (
            <div className="flex items-center justify-between text-slate-700">
              <span>الضريبة ({formatTaxRateBps(invoice!.taxRateBps)})</span>
              <span className="tabular-nums">{formatIQD(invoice!.taxIqd)}</span>
            </div>
          ) : null}

          <div
            className={`mt-1 flex items-center justify-between border-y border-slate-900 py-1.5 font-bold text-slate-950 ${scale.total}`}
          >
            <span>الإجمالي النهائي</span>
            <span className="tabular-nums">{formatIQD(invoice!.totalIqd)}</span>
          </div>

          {invoice!.payments.length > 0 ? (
            <div className="space-y-0.5 pt-1">
              <div className={`font-semibold text-slate-700 ${scale.meta}`}>تفاصيل الدفع:</div>
              {invoice!.payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-slate-800">
                  <span>
                    {p.paymentMethodLabelAr}
                    {p.referenceNumber ? (
                      <span className="mr-1 font-mono text-[10px]" dir="ltr">
                        ({p.referenceNumber})
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums">{formatIQD(p.amountIqd)}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex items-center justify-between pt-1 text-slate-800">
            <span>المبلغ المستلم</span>
            <span className="tabular-nums">{formatIQD(invoice!.tenderedIqd)}</span>
          </div>

          {invoice!.changeIqd > 0 ? (
            <div className="flex items-center justify-between font-bold text-slate-950">
              <span>الباقي للعميل</span>
              <span className="tabular-nums">{formatIQD(invoice!.changeIqd)}</span>
            </div>
          ) : null}

          {invoice!.balanceDueIqd > 0 ? (
            <div className="flex items-center justify-between font-bold text-slate-950">
              <span>المتبقي على حساب العميل</span>
              <span className="tabular-nums">{formatIQD(invoice!.balanceDueIqd)}</span>
            </div>
          ) : null}
        </div>
      )}

      {/* Invoice Barcode */}
      {showBarcode ? (
        <div className="mt-2 flex flex-col items-center">
          <BarcodeSvg
            value={docNumber}
            format="CODE128"
            height={is58mm ? 26 : 34}
            showValue={true}
            className={is58mm ? 'w-[175px]' : 'w-[220px]'}
          />
        </div>
      ) : null}

      {/* Footer */}
      <div className={`mt-2.5 text-center text-slate-700 ${scale.meta}`}>
        <p className="font-medium">{store?.receiptFooter || 'شكراً لتسوقكم معنا'}</p>
        {isDuplicate ? (
          <p className="mt-1 font-semibold text-slate-900">*** {duplicateLabel} ***</p>
        ) : null}
      </div>
    </div>
  );
}
