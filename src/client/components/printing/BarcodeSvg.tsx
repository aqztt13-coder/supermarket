import { useMemo } from 'react';
import type { RetailBarcodeFormat } from '../../../shared/types/printing';
import { encodeBarcode } from '../../../shared/utils/barcodeEngine';

interface BarcodeSvgProps {
  value: string;
  format?: RetailBarcodeFormat;
  height?: number;
  showValue?: boolean;
  className?: string;
}

export function BarcodeSvg({
  value,
  format,
  height = 44,
  showValue = true,
  className = '',
}: BarcodeSvgProps) {
  const encoded = useMemo(() => encodeBarcode(value, format), [value, format]);

  if (!encoded.valid) {
    return (
      <div
        className={`rounded border border-rose-200 bg-rose-50 px-2 py-1 text-center text-[11px] text-rose-700 ${className}`}
      >
        {encoded.errorAr || 'باركود غير صالح'}
      </div>
    );
  }

  const quietZone = 8;
  const viewWidth = encoded.totalModules + quietZone * 2;
  const barHeight = Math.max(24, height);
  const guardExtra = encoded.format === 'CODE128' ? 0 : 5;
  const textHeight = showValue ? 13 : 0;
  const viewHeight = barHeight + guardExtra + textHeight;

  return (
    <div className={`inline-flex flex-col items-center justify-center ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        role="img"
        aria-label={`باركود ${encoded.value}`}
        className="w-full max-w-full bg-white"
        preserveAspectRatio="xMidYMid meet"
      >
        <rect x="0" y="0" width={viewWidth} height={viewHeight} fill="#ffffff" />
        {encoded.rects.map((rect, idx) => (
          <rect
            key={`${rect.x}-${idx}`}
            x={quietZone + rect.x}
            y={0}
            width={rect.width}
            height={rect.isGuard ? barHeight + guardExtra : barHeight}
            fill="#000000"
          />
        ))}
        {showValue ? (
          <text
            x={viewWidth / 2}
            y={barHeight + guardExtra + 10}
            textAnchor="middle"
            fill="#000000"
            fontSize="10"
            fontFamily="monospace"
            fontWeight="600"
            letterSpacing="0.8"
          >
            {encoded.value}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
