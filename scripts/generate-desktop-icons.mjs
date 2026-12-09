import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const assetsDir = path.resolve(__dirname, '..', 'electron', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

// 1. Clean SVG master icon for MARKET PRO
const svgContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0F172A"/>
      <stop offset="100%" stop-color="#0D9488"/>
    </linearGradient>
  </defs>
  <rect x="12" y="12" width="232" height="232" rx="48" fill="url(#bg)"/>
  <rect x="44" y="54" width="168" height="36" rx="12" fill="#FFFFFF" fill-opacity="0.16"/>
  <path d="M62 112h132l-12 72a16 16 0 0 1-16 14H90a16 16 0 0 1-16-14l-12-72Z" fill="#FFFFFF"/>
  <rect x="86" y="132" width="14" height="44" rx="4" fill="#0F172A"/>
  <rect x="108" y="132" width="8" height="44" rx="3" fill="#0F172A"/>
  <rect x="124" y="132" width="16" height="44" rx="4" fill="#0D9488"/>
  <rect x="148" y="132" width="8" height="44" rx="3" fill="#0F172A"/>
  <rect x="164" y="132" width="12" height="44" rx="4" fill="#0F172A"/>
  <circle cx="96" cy="72" r="7" fill="#5EEAD4"/>
  <circle cx="128" cy="72" r="7" fill="#FFFFFF"/>
  <circle cx="160" cy="72" r="7" fill="#5EEAD4"/>
</svg>
`;
fs.writeFileSync(path.join(assetsDir, 'icon.svg'), svgContent, 'utf8');

// 2. Pure-Node RGBA -> PNG encoder (zero external deps) for crisp 256x256 icon.png & Windows icon.ico
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = size * 0.05;
  const radius = size * 0.19;

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter none

    for (let x = 0; x < size; x += 1) {
      const px = rowOffset + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      // Rounded square mask
      const innerLeft = pad + radius;
      const innerRight = size - pad - radius;
      const dx = x < innerLeft ? innerLeft - x : x > innerRight ? x - innerRight : 0;
      const dy = y < innerLeft ? innerLeft - y : y > innerRight ? y - innerRight : 0;
      const inBox =
        x >= pad && x < size - pad && y >= pad && y < size - pad && dx * dx + dy * dy <= radius * radius;

      if (!inBox) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Teal-to-slate diagonal gradient
      const t = (nx + ny) * 0.5;
      let r = Math.round(15 * (1 - t) + 13 * t);
      let g = Math.round(23 * (1 - t) + 148 * t);
      let b = Math.round(42 * (1 - t) + 136 * t);
      const a = 255;

      // Top canopy bar
      if (nx >= 0.18 && nx <= 0.82 && ny >= 0.21 && ny <= 0.35) {
        r = Math.min(255, r + 34);
        g = Math.min(255, g + 40);
        b = Math.min(255, b + 44);
      }

      // Main white receipt/storefront emblem
      const inCard = nx >= 0.24 && nx <= 0.76 && ny >= 0.43 && ny <= 0.78;
      if (inCard) {
        r = 255;
        g = 255;
        b = 255;
        // Barcode stripes inside the white emblem
        if (ny >= 0.51 && ny <= 0.70) {
          const inBarDark =
            (nx >= 0.32 && nx <= 0.38) ||
            (nx >= 0.42 && nx <= 0.45) ||
            (nx >= 0.58 && nx <= 0.61) ||
            (nx >= 0.64 && nx <= 0.69);
          const inBarTeal = nx >= 0.49 && nx <= 0.55;
          if (inBarDark) {
            r = 15;
            g = 23;
            b = 42;
          } else if (inBarTeal) {
            r = 13;
            g = 148;
            b = 136;
          }
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const png256 = renderIconPng(256);
const png64 = renderIconPng(64);
const png32 = renderIconPng(32);

fs.writeFileSync(path.join(assetsDir, 'icon.png'), png256);

// 3. Valid multi-resolution Windows ICO container embedding 256, 64, and 32px PNG icons
const frames = [
  { size: 256, buf: png256 },
  { size: 64, buf: png64 },
  { size: 32, buf: png32 },
];
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type 1 = ICO
header.writeUInt16LE(frames.length, 4);

const entries = [];
let offset = 6 + frames.length * 16;
for (const frame of frames) {
  const entry = Buffer.alloc(16);
  entry[0] = frame.size === 256 ? 0 : frame.size;
  entry[1] = frame.size === 256 ? 0 : frame.size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(frame.buf.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += frame.buf.length;
}

const icoBuffer = Buffer.concat([header, ...entries, ...frames.map((f) => f.buf)]);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), icoBuffer);

console.log('[MarketPro] Generated desktop icons in electron/assets/ (icon.svg, icon.png, icon.ico)');
