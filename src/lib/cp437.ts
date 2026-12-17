// Authentic IBM PC BIOS VGA 8x16 Code Page 437 (CP437) 256-glyph ROM bitmap
// Derived from VileR's Oldschool PC Font Pack (CC-BY-SA 4.0, see /public/fonts/LICENSE-int10h.txt).
// Every glyph 0x00..0xFF is 16 rows x 8 bits (4,096 bytes total).
const CP437_VGA_8X16_B64 =
  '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';

function decodeBase64(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const buf = (globalThis as unknown as { Buffer: { from(s: string, e: string): Uint8Array } }).Buffer.from(
    b64,
    'base64'
  );
  return new Uint8Array(buf);
}

export const CP437_VGA_8X16_ROM: Uint8Array = decodeBase64(CP437_VGA_8X16_B64);

// Full 256-entry IBM Code Page 437 -> Unicode table (0x00..0xFF)
export const CP437_UNICODE: readonly number[] = [
  0x0020, 0x263a, 0x263b, 0x2665, 0x2666, 0x2663, 0x2660, 0x2022, 0x25d8, 0x25cb, 0x25d9, 0x2642, 0x2640, 0x266a, 0x266b, 0x263c,
  0x25ba, 0x25c4, 0x2195, 0x203c, 0x00b6, 0x00a7, 0x25ac, 0x21a8, 0x2191, 0x2193, 0x2192, 0x2190, 0x221f, 0x2194, 0x25b2, 0x25bc,
  0x0020, 0x0021, 0x0022, 0x0023, 0x0024, 0x0025, 0x0026, 0x0027, 0x0028, 0x0029, 0x002a, 0x002b, 0x002c, 0x002d, 0x002e, 0x002f,
  0x0030, 0x0031, 0x0032, 0x0033, 0x0034, 0x0035, 0x0036, 0x0037, 0x0038, 0x0039, 0x003a, 0x003b, 0x003c, 0x003d, 0x003e, 0x003f,
  0x0040, 0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046, 0x0047, 0x0048, 0x0049, 0x004a, 0x004b, 0x004c, 0x004d, 0x004e, 0x004f,
  0x0050, 0x0051, 0x0052, 0x0053, 0x0054, 0x0055, 0x0056, 0x0057, 0x0058, 0x0059, 0x005a, 0x005b, 0x005c, 0x005d, 0x005e, 0x005f,
  0x0060, 0x0061, 0x0062, 0x0063, 0x0064, 0x0065, 0x0066, 0x0067, 0x0068, 0x0069, 0x006a, 0x006b, 0x006c, 0x006d, 0x006e, 0x006f,
  0x0070, 0x0071, 0x0072, 0x0073, 0x0074, 0x0075, 0x0076, 0x0077, 0x0078, 0x0079, 0x007a, 0x007b, 0x007c, 0x007d, 0x007e, 0x2302,
  0x00c7, 0x00fc, 0x00e9, 0x00e2, 0x00e4, 0x00e0, 0x00e5, 0x00e7, 0x00ea, 0x00eb, 0x00e8, 0x00ef, 0x00ee, 0x00ec, 0x00c4, 0x00c5,
  0x00c9, 0x00e6, 0x00c6, 0x00f4, 0x00f6, 0x00f2, 0x00fb, 0x00f9, 0x00ff, 0x00d6, 0x00dc, 0x00a2, 0x00a3, 0x00a5, 0x20a7, 0x0192,
  0x00e1, 0x00ed, 0x00f3, 0x00fa, 0x00f1, 0x00d1, 0x00aa, 0x00ba, 0x00bf, 0x2310, 0x00ac, 0x00bd, 0x00bc, 0x00a1, 0x00ab, 0x00bb,
  0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x2561, 0x2562, 0x2556, 0x2555, 0x2563, 0x2551, 0x2557, 0x255d, 0x255c, 0x255b, 0x2510,
  0x2514, 0x2534, 0x252c, 0x251c, 0x2500, 0x253c, 0x255e, 0x255f, 0x255a, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256c, 0x2567,
  0x2568, 0x2564, 0x2565, 0x2559, 0x2558, 0x2552, 0x2553, 0x256b, 0x256a, 0x2518, 0x250c, 0x2588, 0x2584, 0x258c, 0x2590, 0x2580,
  0x03b1, 0x00df, 0x0393, 0x03c0, 0x03a3, 0x03c3, 0x00b5, 0x03c4, 0x03a6, 0x0398, 0x03a9, 0x03b4, 0x221e, 0x03c6, 0x03b5, 0x2229,
  0x2261, 0x00b1, 0x2265, 0x2264, 0x2320, 0x2321, 0x00f7, 0x2248, 0x00b0, 0x2219, 0x00b7, 0x221a, 0x207f, 0x00b2, 0x25a0, 0x00a0,
];

const UNICODE_TO_CP437 = new Map<number, number>();
for (let ch = 1; ch < 255; ch++) {
  UNICODE_TO_CP437.set(CP437_UNICODE[ch], ch);
}

export function encodeCp437String(raw: string, forceUpper: boolean): Uint8Array {
  const src = forceUpper ? raw.toUpperCase() : raw;
  const bytes: number[] = [];
  for (const ch of src) {
    const cp = ch.codePointAt(0) ?? 0x20;
    const direct = UNICODE_TO_CP437.get(cp);
    if (direct !== undefined) {
      bytes.push(direct);
      continue;
    }
    // Strip combining marks if outside native CP437 accented Latin/Greek repertoire
    const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const scp = stripped.codePointAt(0) ?? 0x20;
    bytes.push(UNICODE_TO_CP437.get(scp) ?? 0x20);
  }
  return new Uint8Array(bytes);
}

export function popcnt32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Pack ALL 253 non-space CP437 glyphs (0x01..0x1F, 0x21..0xFE) into 128-bit (4 x uint32) templates
// sorted by set-bit count for exact branch-and-bound Hamming search across the entire 256-glyph ROM.
const GLYPH_BITS = new Uint32Array(256 * 4);
const GLYPH_ONES = new Uint8Array(256);
const nonSpaceList: number[] = [];

for (let ch = 1; ch < 255; ch++) {
  if (ch === 0x20) continue;
  let ones = 0;
  for (let w = 0; w < 4; w++) {
    const base = ch * 16 + w * 4;
    const u =
      ((CP437_VGA_8X16_ROM[base] << 24) |
        (CP437_VGA_8X16_ROM[base + 1] << 16) |
        (CP437_VGA_8X16_ROM[base + 2] << 8) |
        CP437_VGA_8X16_ROM[base + 3]) >>>
      0;
    GLYPH_BITS[ch * 4 + w] = u;
    ones += popcnt32(u);
  }
  GLYPH_ONES[ch] = ones;
  if (ones > 0) {
    nonSpaceList.push(ch);
  }
}

nonSpaceList.sort((a, b) => GLYPH_ONES[a] - GLYPH_ONES[b]);

const SORTED_COUNT = nonSpaceList.length; // 253 active visual glyphs (+ 0x00, 0x20, 0xFF blank spaces = 256)
const SORTED_CH = new Uint8Array(SORTED_COUNT);
const SORTED_ONES = new Uint8Array(SORTED_COUNT);
const SORTED_BITS = new Uint32Array(SORTED_COUNT * 4);

for (let i = 0; i < SORTED_COUNT; i++) {
  const ch = nonSpaceList[i];
  SORTED_CH[i] = ch;
  SORTED_ONES[i] = GLYPH_ONES[ch];
  SORTED_BITS[i * 4] = GLYPH_BITS[ch * 4];
  SORTED_BITS[i * 4 + 1] = GLYPH_BITS[ch * 4 + 1];
  SORTED_BITS[i * 4 + 2] = GLYPH_BITS[ch * 4 + 2];
  SORTED_BITS[i * 4 + 3] = GLYPH_BITS[ch * 4 + 3];
}

const START_IDX_FOR_ONES = new Uint8Array(129);
for (let o = 0; o <= 128; o++) {
  let bestI = 0;
  let bestD = 999;
  for (let i = 0; i < SORTED_COUNT; i++) {
    const d = Math.abs(SORTED_ONES[i] - o);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  START_IDX_FOR_ONES[o] = bestI;
}

const BAYER_8X8: Float32Array = new Float32Array(
  [
    0, 48, 12, 60, 3, 51, 15, 63,
    32, 16, 44, 28, 35, 19, 47, 31,
    8, 56, 4, 52, 11, 59, 7, 55,
    40, 24, 36, 20, 43, 27, 39, 23,
    2, 50, 14, 62, 1, 49, 13, 61,
    34, 18, 46, 30, 33, 17, 45, 29,
    10, 58, 6, 54, 9, 57, 5, 53,
    42, 26, 38, 22, 41, 25, 37, 21,
  ].map((v) => (v + 0.5) / 64)
);

function searchSortedGlyphs(
  m0: number,
  m1: number,
  m2: number,
  m3: number,
  targetOnes: number,
  penaltyOffset: number,
  initialBestCost: number
): { ch: number; cost: number } {
  let bestCost = initialBestCost;
  let bestCh = 0xb0;
  const center = START_IDX_FOR_ONES[targetOnes];

  for (let i = center; i < SORTED_COUNT; i++) {
    const dDiff = SORTED_ONES[i] - targetOnes;
    if (dDiff > 0 && dDiff + (dDiff >> 1) + penaltyOffset >= bestCost) break;
    const absDiff = dDiff < 0 ? -dDiff : dDiff;
    const b = i << 2;
    const hd =
      popcnt32(m0 ^ SORTED_BITS[b]) +
      popcnt32(m1 ^ SORTED_BITS[b + 1]) +
      popcnt32(m2 ^ SORTED_BITS[b + 2]) +
      popcnt32(m3 ^ SORTED_BITS[b + 3]);
    const cost = hd + (absDiff >> 1) + penaltyOffset;
    if (cost < bestCost) {
      bestCost = cost;
      bestCh = SORTED_CH[i];
    }
  }

  for (let i = center - 1; i >= 0; i--) {
    const dDiff = targetOnes - SORTED_ONES[i];
    if (dDiff > 0 && dDiff + (dDiff >> 1) + penaltyOffset >= bestCost) break;
    const absDiff = dDiff < 0 ? -dDiff : dDiff;
    const b = i << 2;
    const hd =
      popcnt32(m0 ^ SORTED_BITS[b]) +
      popcnt32(m1 ^ SORTED_BITS[b + 1]) +
      popcnt32(m2 ^ SORTED_BITS[b + 2]) +
      popcnt32(m3 ^ SORTED_BITS[b + 3]);
    const cost = hd + (absDiff >> 1) + penaltyOffset;
    if (cost < bestCost) {
      bestCost = cost;
      bestCh = SORTED_CH[i];
    }
  }

  return { ch: bestCh, cost: bestCost };
}

export function matchCp437Mask128(
  m0: number,
  m1: number,
  m2: number,
  m3: number,
  targetOnes: number,
  allowInvert = true
): { ch: number; inverted: boolean } {
  if (targetOnes <= 0) return { ch: 0x20, inverted: false };
  if (targetOnes >= 128) return { ch: 0xdb, inverted: false };

  const upright = searchSortedGlyphs(m0, m1, m2, m3, targetOnes, 0, 9999);
  if (!allowInvert) {
    return { ch: upright.ch, inverted: false };
  }

  const inv = searchSortedGlyphs(
    (~m0) >>> 0,
    (~m1) >>> 0,
    (~m2) >>> 0,
    (~m3) >>> 0,
    128 - targetOnes,
    3,
    upright.cost
  );
  if (inv.cost < upright.cost) {
    return { ch: inv.ch, inverted: true };
  }
  return { ch: upright.ch, inverted: false };
}

export interface AnsiPaletteQuantizer {
  abgr: Uint32Array;
  primaryLut: Uint16Array;
  secondaryLut: Uint16Array;
}

export function buildAnsiPaletteQuantizer(
  palette: ReadonlyArray<readonly [number, number, number]>
): AnsiPaletteQuantizer {
  const n = palette.length;
  const abgr = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = palette[i];
    abgr[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }

  const primaryLut = new Uint16Array(32768);
  const secondaryLut = new Uint16Array(32768);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let best1 = 0;
        let best2 = n > 1 ? 1 : 0;
        let d1 = Infinity;
        let d2 = Infinity;
        for (let i = 0; i < n; i++) {
          const [pr, pg, pb] = palette[i];
          const dr = r - pr;
          const dg = g - pg;
          const db = b - pb;
          const dist = dr * dr + dg * dg + db * db;
          if (dist < d1) {
            if (abgr[i] !== abgr[best1]) {
              d2 = d1;
              best2 = best1;
            }
            d1 = dist;
            best1 = i;
          } else if (dist < d2 && abgr[i] !== abgr[best1]) {
            d2 = dist;
            best2 = i;
          }
        }
        const key = (r5 << 10) | (g5 << 5) | b5;
        primaryLut[key] = best1;
        secondaryLut[key] = best2;
      }
    }
  }

  return { abgr, primaryLut, secondaryLut };
}

export function quantizeRgbToAnsiAbgr(
  q: AnsiPaletteQuantizer,
  r: number,
  g: number,
  b: number
): number {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  return q.abgr[q.primaryLut[key]];
}

const scratchRawRows = new Uint8Array(16);
const scratchRows16 = new Uint8Array(16);

// Precomputed 64x64 seamless periodic wave field for fast ANSI polygon fill textures (0 trig ops per pixel)
const WAVE_64X64 = new Float32Array(64 * 64);
{
  const k1x = (3 * Math.PI * 2) / 64;
  const k1y = (2 * Math.PI * 2) / 64;
  const k2x = (2 * Math.PI * 2) / 64;
  const k2y = (4 * Math.PI * 2) / 64;
  for (let y = 0; y < 64; y++) {
    const rowOff = y << 6;
    for (let x = 0; x < 64; x++) {
      WAVE_64X64[rowOff + x] =
        0.15 * Math.sin(x * k1x + y * k1y) + 0.11 * Math.cos(x * k2x - y * k2y);
    }
  }
}

export function convertRgbaToCp437Grid(
  rgba: Uint8ClampedArray,
  cols: number,
  rows: number,
  quantizer: AnsiPaletteQuantizer,
  baseBgRgb: readonly [number, number, number],
  charBuf: Uint8Array,
  fgBuf: Uint32Array,
  bgBuf: Uint32Array
): void {
  const pw = cols * 8;
  const [baseR, baseG, baseB] = baseBgRgb;
  const baseKey = ((baseR >> 3) << 10) | ((baseG >> 3) << 5) | (baseB >> 3);
  const baseIdx = quantizer.primaryLut[baseKey];
  const baseBgAbgr = quantizer.abgr[baseIdx];

  for (let cy = 0; cy < rows; cy++) {
    const py0 = cy * 16;
    for (let cx = 0; cx < cols; cx++) {
      const px0 = cx * 8;
      const cellIdx = cy * cols + cx;

      let minR = 255, maxR = 0;
      let minG = 255, maxG = 0;
      let minB = 255, maxB = 0;
      let minLuma = 255, maxLuma = 0;
      let minLumaR = 0, minLumaG = 0, minLumaB = 0;
      let maxLumaR = 0, maxLumaG = 0, maxLumaB = 0;
      let sumR = 0, sumG = 0, sumB = 0;

      for (let dy = 0; dy < 16; dy++) {
        let off = ((py0 + dy) * pw + px0) << 2;
        for (let dx = 0; dx < 8; dx++, off += 4) {
          const r = rgba[off];
          const g = rgba[off + 1];
          const b = rgba[off + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          if (r < minR) minR = r;
          if (r > maxR) maxR = r;
          if (g < minG) minG = g;
          if (g > maxG) maxG = g;
          if (b < minB) minB = b;
          if (b > maxB) maxB = b;
          const luma = (r * 77 + g * 150 + b * 29) >> 8;
          if (luma <= minLuma) {
            minLuma = luma;
            minLumaR = r;
            minLumaG = g;
            minLumaB = b;
          }
          if (luma >= maxLuma) {
            maxLuma = luma;
            maxLumaR = r;
            maxLumaG = g;
            maxLumaB = b;
          }
        }
      }

      const spread = Math.max(maxR - minR, maxG - minG, maxB - minB);
      const avgR = sumR >> 7;
      const avgG = sumG >> 7;
      const avgB = sumB >> 7;

      // 1. Structured vector edge / street / coastline / intersection / building contour cell
      if (spread >= 22) {
        // Choose principal color axis endpoints inside the 8x16 cell
        let c0r = minLumaR, c0g = minLumaG, c0b = minLumaB;
        let c1r = maxLumaR, c1g = maxLumaG, c1b = maxLumaB;
        if (maxLuma - minLuma < 14) {
          // Isoluminant color contrast (e.g. CGA Cyan vs Magenta, or Green park vs Red road)
          c0r = minR; c0g = minG; c0b = minB;
          c1r = maxR; c1g = maxG; c1b = maxB;
        }
        const dr = c1r - c0r;
        const dg = c1g - c0g;
        const db = c1b - c0b;
        const axisMid = (dr * dr + dg * dg + db * db) * 0.44;

        let rawOnes = 0;
        for (let dy = 0; dy < 16; dy++) {
          let off = ((py0 + dy) * pw + px0) << 2;
          let rowByte = 0;
          for (let dx = 0; dx < 8; dx++, off += 4) {
            const proj = (rgba[off] - c0r) * dr + (rgba[off + 1] - c0g) * dg + (rgba[off + 2] - c0b) * db;
            if (proj >= axisMid) {
              rowByte |= 0x80 >> dx;
              rawOnes++;
            }
          }
          scratchRawRows[dy] = rowByte;
        }

        // Preserve thin 1-2px horizontal streets across 16-scanline character cells
        if (rawOnes > 0 && rawOnes <= 28) {
          for (let dy = 0; dy < 16; dy++) {
            scratchRows16[dy] =
              scratchRawRows[dy] |
              (dy > 0 ? scratchRawRows[dy - 1] : 0) |
              (dy < 15 ? scratchRawRows[dy + 1] : 0);
          }
        } else {
          scratchRows16.set(scratchRawRows);
        }

        const m0 =
          ((scratchRows16[0] << 24) | (scratchRows16[1] << 16) | (scratchRows16[2] << 8) | scratchRows16[3]) >>> 0;
        const m1 =
          ((scratchRows16[4] << 24) | (scratchRows16[5] << 16) | (scratchRows16[6] << 8) | scratchRows16[7]) >>> 0;
        const m2 =
          ((scratchRows16[8] << 24) | (scratchRows16[9] << 16) | (scratchRows16[10] << 8) | scratchRows16[11]) >>> 0;
        const m3 =
          ((scratchRows16[12] << 24) | (scratchRows16[13] << 16) | (scratchRows16[14] << 8) | scratchRows16[15]) >>> 0;
        const targetOnes = popcnt32(m0) + popcnt32(m1) + popcnt32(m2) + popcnt32(m3);

        const k0 = ((c0r >> 3) << 10) | ((c0g >> 3) << 5) | (c0b >> 3);
        const k1 = ((c1r >> 3) << 10) | ((c1g >> 3) << 5) | (c1b >> 3);
        const idx0 = quantizer.primaryLut[k0];
        let idx1 = quantizer.primaryLut[k1];
        if (idx1 === idx0) {
          idx1 = quantizer.secondaryLut[k1];
        }

        const matched = matchCp437Mask128(m0, m1, m2, m3, targetOnes, true);
        charBuf[cellIdx] = matched.ch;
        if (matched.inverted) {
          bgBuf[cellIdx] = quantizer.abgr[idx1];
          fgBuf[cellIdx] = quantizer.abgr[idx0];
        } else {
          bgBuf[cellIdx] = quantizer.abgr[idx0];
          fgBuf[cellIdx] = quantizer.abgr[idx1];
        }
        continue;
      }

      // 2. Empty base land / background cell -> crisp blank space
      const distFromBase = Math.abs(avgR - baseR) + Math.abs(avgG - baseG) + Math.abs(avgB - baseB);
      if (distFromBase < 22) {
        charBuf[cellIdx] = 0x20;
        bgBuf[cellIdx] = baseBgAbgr;
        fgBuf[cellIdx] = baseBgAbgr;
        continue;
      }

      // 3. Non-empty polygon fill (water, river, harbor, park, 3D building) -> spatial CP437 halftone pattern
      const fgKey = ((avgR >> 3) << 10) | ((avgG >> 3) << 5) | (avgB >> 3);
      let fgIdx = quantizer.primaryLut[fgKey];
      const darkKey = (((avgR * 72) >> 11) << 10) | (((avgG * 72) >> 11) << 5) | ((avgB * 72) >> 11);
      let bgIdx = quantizer.primaryLut[darkKey];
      if (fgIdx === bgIdx) {
        if (fgIdx !== baseIdx) {
          bgIdx = baseIdx;
        } else {
          fgIdx = quantizer.secondaryLut[fgKey];
        }
      }

      const avgLuma = ((avgR * 77 + avgG * 150 + avgB * 29) >> 8) / 255;
      const baseDensity = 0.16 + Math.min(0.56, Math.max(0.06, avgLuma * 0.62));
      let targetOnes = 0;

      for (let dy = 0; dy < 16; dy++) {
        const py = py0 + dy;
        const waveRow = (py & 63) << 6;
        const bayerRow = ((py + cx * 3) & 7) << 3;
        let rowByte = 0;
        for (let dx = 0; dx < 8; dx++) {
          const px = px0 + dx;
          const wave = WAVE_64X64[waveRow | (px & 63)];
          const bayer = BAYER_8X8[bayerRow | ((px + cy * 5) & 7)];
          if (baseDensity + wave > bayer) {
            rowByte |= 0x80 >> dx;
            targetOnes++;
          }
        }
        scratchRows16[dy] = rowByte;
      }

      const m0 =
        ((scratchRows16[0] << 24) | (scratchRows16[1] << 16) | (scratchRows16[2] << 8) | scratchRows16[3]) >>> 0;
      const m1 =
        ((scratchRows16[4] << 24) | (scratchRows16[5] << 16) | (scratchRows16[6] << 8) | scratchRows16[7]) >>> 0;
      const m2 =
        ((scratchRows16[8] << 24) | (scratchRows16[9] << 16) | (scratchRows16[10] << 8) | scratchRows16[11]) >>> 0;
      const m3 =
        ((scratchRows16[12] << 24) | (scratchRows16[13] << 16) | (scratchRows16[14] << 8) | scratchRows16[15]) >>> 0;

      const matched = matchCp437Mask128(m0, m1, m2, m3, targetOnes, false);
      charBuf[cellIdx] = matched.ch;
      bgBuf[cellIdx] = quantizer.abgr[bgIdx];
      fgBuf[cellIdx] = quantizer.abgr[fgIdx];
    }
  }
}

export function stampCp437Label(
  bytes: ArrayLike<number>,
  centerCol: number,
  row: number,
  cols: number,
  rows: number,
  fgAbgr: number,
  bgAbgr: number,
  charBuf: Uint8Array,
  fgBuf: Uint32Array,
  bgBuf: Uint32Array,
  occupied: Uint8Array,
  padCols = 1,
  padRows = 1
): boolean {
  const len = bytes.length;
  if (len === 0 || row < 1 || row >= rows - 1) return false;
  const startCol = Math.round(centerCol - len / 2);
  if (startCol < 1 || startCol + len >= cols - 1) return false;

  const x0 = Math.max(0, startCol - padCols);
  const x1 = Math.min(cols - 1, startCol + len - 1 + padCols);
  const y0 = Math.max(0, row - padRows);
  const y1 = Math.min(rows - 1, row + padRows);

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * cols;
    for (let x = x0; x <= x1; x++) {
      if (occupied[rowOff + x]) return false;
    }
  }

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * cols;
    for (let x = x0; x <= x1; x++) {
      occupied[rowOff + x] = 1;
    }
  }

  const destOff = row * cols + startCol;
  for (let i = 0; i < len; i++) {
    charBuf[destOff + i] = bytes[i];
    fgBuf[destOff + i] = fgAbgr;
    bgBuf[destOff + i] = bgAbgr;
  }
  return true;
}

export function rasterizeCp437BufferToAbgr(
  charBuf: Uint8Array,
  fgBuf: Uint32Array,
  bgBuf: Uint32Array,
  cols: number,
  rows: number,
  outU32: Uint32Array
): void {
  const pw = cols * 8;
  for (let cy = 0; cy < rows; cy++) {
    const py0 = cy * 16;
    const cellRowOff = cy * cols;
    for (let cx = 0; cx < cols; cx++) {
      const idx = cellRowOff + cx;
      const romOff = charBuf[idx] << 4;
      const fg = fgBuf[idx];
      const bg = bgBuf[idx];
      const px0 = cx << 3;

      for (let dy = 0; dy < 16; dy++) {
        const bits = CP437_VGA_8X16_ROM[romOff + dy];
        const dst = (py0 + dy) * pw + px0;
        outU32[dst] = bits & 0x80 ? fg : bg;
        outU32[dst + 1] = bits & 0x40 ? fg : bg;
        outU32[dst + 2] = bits & 0x20 ? fg : bg;
        outU32[dst + 3] = bits & 0x10 ? fg : bg;
        outU32[dst + 4] = bits & 0x08 ? fg : bg;
        outU32[dst + 5] = bits & 0x04 ? fg : bg;
        outU32[dst + 6] = bits & 0x02 ? fg : bg;
        outU32[dst + 7] = bits & 0x01 ? fg : bg;
      }
    }
  }
}
