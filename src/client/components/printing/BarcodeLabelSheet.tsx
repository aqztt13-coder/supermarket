import type { LabelPrintQueueItem } from '../../../shared/types/printing';
import { formatIQD } from '../../../shared/utils/formatters';
import { BarcodeSvg } from './BarcodeSvg';

export interface BarcodeLabelSheetProps {
  items: LabelPrintQueueItem[];
  storeName: string;
  labelWidthMm: number;
  labelHeightMm: number;
  columns: number;
  gapMm: number;
  showStoreName: boolean;
  showProductName: boolean;
  showPrice: boolean;
  showBarcodeNumber: boolean;
  maxPreviewLabels?: number;
}

export function BarcodeLabelSheet({
  items,
  storeName,
  labelWidthMm,
  labelHeightMm,
  columns,
  gapMm,
  showStoreName,
  showProductName,
  showPrice,
  showBarcodeNumber,
  maxPreviewLabels,
}: BarcodeLabelSheetProps) {
  // Expand queue into individual stickers
  const expanded: Array<{ key: string; item: LabelPrintQueueItem }> = [];
  for (const item of items) {
    const qty = Math.max(1, Math.min(200, Math.trunc(item.quantity)));
    for (let i = 0; i < qty; i += 1) {
      expanded.push({ key: `${item.id}-${i}`, item });
    }
  }

  const visibleLabels =
    typeof maxPreviewLabels === 'number' ? expanded.slice(0, maxPreviewLabels) : expanded;

  const compactHeight = labelHeightMm <= 26;
  const barcodeHeight = compactHeight ? 24 : Math.min(44, Math.round(labelHeightMm * 1.1));

  return (
    <div
      dir="rtl"
      className="print-surface inline-grid bg-white p-2 text-slate-950"
      style={{
        gridTemplateColumns: `repeat(${Math.max(1, Math.min(6, columns))}, ${labelWidthMm}mm)`,
        gap: `${Math.max(0, gapMm)}mm`,
      }}
    >
      {visibleLabels.map(({ key, item }) => (
        <div
          key={key}
          style={{
            width: `${labelWidthMm}mm`,
            height: `${labelHeightMm}mm`,
            padding: compactHeight ? '1.5mm 2mm' : '2mm 2.5mm',
          }}
          className="flex flex-col items-center justify-between overflow-hidden rounded border border-dashed border-slate-400 bg-white text-center text-slate-950"
        >
          {showStoreName ? (
            <div className="w-full truncate text-[8.5px] font-semibold text-slate-600">
              {storeName || 'ماركت برو'}
            </div>
          ) : null}

          {showProductName ? (
            <div
              className={`w-full truncate font-bold text-slate-950 ${
                compactHeight ? 'text-[9.5px] leading-tight' : 'text-[11px] leading-tight'
              }`}
            >
              {item.productNameAr}
            </div>
          ) : null}

          <div className="my-0.5 flex w-full flex-1 items-center justify-center overflow-hidden">
            <BarcodeSvg
              value={item.barcode}
              format={item.format}
              height={barcodeHeight}
              showValue={showBarcodeNumber}
              className="w-full max-w-[95%]"
            />
          </div>

          {showPrice ? (
            <div
              className={`w-full font-display font-extrabold tabular-nums text-slate-950 ${
                compactHeight ? 'text-[10.5px] leading-none' : 'text-xs leading-none'
              }`}
            >
              {formatIQD(item.salePriceIqd)}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
