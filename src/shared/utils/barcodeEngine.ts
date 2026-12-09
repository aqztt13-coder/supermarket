import type { RetailBarcodeFormat } from '../types/printing';

// ============================================================================
// Pure Offline Retail Barcode Engine (EAN-13, EAN-8, Code 128B)
// Generates standards-compliant bar/space module bitstrings for crisp SVG
// thermal labels & real USB barcode scanner compatibility.
// ============================================================================

const EAN_L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];

const EAN_G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];

const EAN_R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];

const EAN13_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

// ISO/IEC 15417 Code 128 patterns (values 0..106)
const CODE128_PATTERNS: string[] = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100', '1100011101011',
];

export interface EncodedBarcodeResult {
  valid: boolean;
  format: RetailBarcodeFormat;
  value: string;
  bits: string;
  rects: Array<{ x: number; width: number; isGuard?: boolean }>;
  totalModules: number;
  errorAr?: string;
}

/** Computes GS1 EAN-13 check digit from 12 numeric digits */
export function computeEan13CheckDigit(digits12: string): string {
  if (!/^\d{12}$/.test(digits12)) {
    throw new Error('EAN-13 requires exactly 12 payload digits.');
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(digits12[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

/** Computes GS1 EAN-8 check digit from 7 numeric digits */
export function computeEan8CheckDigit(digits7: string): string {
  if (!/^\d{7}$/.test(digits7)) {
    throw new Error('EAN-8 requires exactly 7 payload digits.');
  }
  let sum = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = Number(digits7[i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(code: string): boolean {
  const clean = code.trim();
  if (!/^\d{13}$/.test(clean)) return false;
  return computeEan13CheckDigit(clean.slice(0, 12)) === clean[12];
}

export function isValidEan8(code: string): boolean {
  const clean = code.trim();
  if (!/^\d{8}$/.test(clean)) return false;
  return computeEan8CheckDigit(clean.slice(0, 7)) === clean[7];
}

export function isValidCode128B(code: string): boolean {
  const clean = code.trim();
  if (clean.length === 0 || clean.length > 48) return false;
  for (let i = 0; i < clean.length; i += 1) {
    const cp = clean.charCodeAt(i);
    if (cp < 32 || cp > 126) return false;
  }
  return true;
}

/**
 * Formats an internal store barcode cleanly using the requested standard:
 * - EAN13: GS1 in-store restricted range 200-299 + 9-digit sequence + check digit
 * - EAN8: 2-digit in-store prefix (e.g. '20') + 5-digit sequence + check digit
 * - CODE128: Compact alphanumeric internal code (e.g. MP200-000001)
 */
export function formatInternalBarcode(
  sequenceNumber: number,
  format: RetailBarcodeFormat,
  prefix = '200'
): string {
  const safeSeq = Math.max(1, Math.trunc(sequenceNumber));
  const cleanPrefix = /^2\d{2}$/.test(prefix) ? prefix : '200';

  if (format === 'EAN13') {
    const body = `${cleanPrefix}${String(safeSeq).padStart(9, '0').slice(-9)}`;
    return `${body}${computeEan13CheckDigit(body)}`;
  }

  if (format === 'EAN8') {
    const shortPrefix = cleanPrefix.slice(0, 2); // e.g. '20'
    const body = `${shortPrefix}${String(safeSeq).padStart(5, '0').slice(-5)}`;
    return `${body}${computeEan8CheckDigit(body)}`;
  }

  return `MP${cleanPrefix}-${String(safeSeq).padStart(6, '0')}`;
}

export function detectBestBarcodeFormat(value: string): RetailBarcodeFormat {
  const clean = value.trim();
  if (isValidEan13(clean)) return 'EAN13';
  if (isValidEan8(clean)) return 'EAN8';
  return 'CODE128';
}

function bitsToRects(
  bits: string,
  guardRanges: Array<[number, number]> = []
): Array<{ x: number; width: number; isGuard?: boolean }> {
  const rects: Array<{ x: number; width: number; isGuard?: boolean }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      const inGuard = guardRanges.some(([gStart, gEnd]) => start >= gStart && start < gEnd);
      while (i < bits.length && bits[i] === '1') {
        const curGuard = guardRanges.some(([gStart, gEnd]) => i >= gStart && i < gEnd);
        if (curGuard !== inGuard) break;
        i += 1;
      }
      rects.push({ x: start, width: i - start, isGuard: inGuard });
    } else {
      i += 1;
    }
  }
  return rects;
}

export function encodeBarcode(
  rawValue: string,
  requestedFormat?: RetailBarcodeFormat
): EncodedBarcodeResult {
  const value = rawValue.trim();
  const format = requestedFormat ?? detectBestBarcodeFormat(value);

  if (!value) {
    return {
      valid: false,
      format,
      value,
      bits: '',
      rects: [],
      totalModules: 0,
      errorAr: 'قيمة الباركود فارغة.',
    };
  }

  if (format === 'EAN13') {
    if (!isValidEan13(value)) {
      // Automatically fall back to CODE128 only if caller didn't strictly request EAN13
      if (!requestedFormat && isValidCode128B(value)) {
        return encodeBarcode(value, 'CODE128');
      }
      return {
        valid: false,
        format: 'EAN13',
        value,
        bits: '',
        rects: [],
        totalModules: 0,
        errorAr: 'رمز EAN-13 يجب أن يتكون من 13 رقماً مع رقم تحقق صحيح.',
      };
    }

    const firstDigit = Number(value[0]);
    const parity = EAN13_PARITY[firstDigit];
    let bits = '101'; // Left guard (modules 0..2)

    for (let i = 0; i < 6; i += 1) {
      const d = Number(value[i + 1]);
      bits += parity[i] === 'L' ? EAN_L_CODES[d] : EAN_G_CODES[d];
    }

    bits += '01010'; // Center guard (modules 45..49)

    for (let i = 7; i < 13; i += 1) {
      const d = Number(value[i]);
      bits += EAN_R_CODES[d];
    }

    bits += '101'; // Right guard (modules 92..94)

    return {
      valid: true,
      format: 'EAN13',
      value,
      bits,
      rects: bitsToRects(bits, [
        [0, 3],
        [45, 50],
        [92, 95],
      ]),
      totalModules: bits.length,
    };
  }

  if (format === 'EAN8') {
    if (!isValidEan8(value)) {
      if (!requestedFormat && isValidCode128B(value)) {
        return encodeBarcode(value, 'CODE128');
      }
      return {
        valid: false,
        format: 'EAN8',
        value,
        bits: '',
        rects: [],
        totalModules: 0,
        errorAr: 'رمز EAN-8 يجب أن يتكون من 8 أرقام مع رقم تحقق صحيح.',
      };
    }

    let bits = '101'; // Left guard (0..2)
    for (let i = 0; i < 4; i += 1) {
      bits += EAN_L_CODES[Number(value[i])];
    }
    bits += '01010'; // Center guard (31..35)
    for (let i = 4; i < 8; i += 1) {
      bits += EAN_R_CODES[Number(value[i])];
    }
    bits += '101'; // Right guard (64..66)

    return {
      valid: true,
      format: 'EAN8',
      value,
      bits,
      rects: bitsToRects(bits, [
        [0, 3],
        [31, 36],
        [64, 67],
      ]),
      totalModules: bits.length,
    };
  }

  // CODE128B
  if (!isValidCode128B(value)) {
    return {
      valid: false,
      format: 'CODE128',
      value,
      bits: '',
      rects: [],
      totalModules: 0,
      errorAr: 'يدعم Code 128 الأحرف اللاتينية والأرقام والرموز القياسية فقط (حتى 48 حرفاً).',
    };
  }

  const START_B = 104;
  const STOP = 106;
  let checksum = START_B;
  let bits = CODE128_PATTERNS[START_B];

  for (let i = 0; i < value.length; i += 1) {
    const codeValue = value.charCodeAt(i) - 32;
    checksum += codeValue * (i + 1);
    bits += CODE128_PATTERNS[codeValue];
  }

  bits += CODE128_PATTERNS[checksum % 103];
  bits += CODE128_PATTERNS[STOP];

  return {
    valid: true,
    format: 'CODE128',
    value,
    bits,
    rects: bitsToRects(bits),
    totalModules: bits.length,
  };
}
