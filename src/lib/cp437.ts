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

// ============================================================================
// Perceptual Color Math: Oklab (for optical LUTs) & Linear Scaled YCbCr (for exact closed-form MSE)
// ============================================================================

const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  SRGB_TO_LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linToSrgbByte(c: number): number {
  if (c <= 0) return 0;
  if (c >= 1) return 255;
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

function linRgbToOklab(lr: number, lg: number, lb: number, out: Float32Array, off: number): void {
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  out[off] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[off + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[off + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

// Linear perceptual color space (weighted Rec.601 YCbCr: luminance 1.45x, Cb 1.0x, Cr 1.15x).
// Strictly linear in RGB so sum(T(I)) === T(sum(I)) for O(1) closed-form 128-pixel MSE.
const YR = 0.43355;
const YG = 0.85115;
const YB = 0.1653;
const UR = -0.16874;
const UG = -0.33126;
const UB = 0.5;
const VR = 0.575;
const VG = -0.48152;
const VB = -0.09348;

// Multi-scale MSE weights: 35% exact 8x16 pixel fidelity + 65% optical-PSF blurred 4x8 fidelity.
const WF = 0.35;
const WB = 0.65;
const WB4 = 4.0 * WB;

// ============================================================================
// Pure Authentic CP437 Graphic Repertoire (Blocks, Shades, Box-Drawing, Diagonals, Geometry)
// Excludes letters, digits, accented Latin, and card/smiley icons so map graphics never
// degenerate into distracting "alphabet soup" that fights real cartographic labels.
// ============================================================================

const GRAPHIC_GLYPH_SET: readonly number[] = [
  // Halftone shades (░ ▒ ▓) — also evaluated via optical Oklab blend baseline
  0xb0, 0xb1, 0xb2,
  // All 40 IBM box-drawing lines, double lines, corners, tees, and intersections (0xB3..0xDA)
  ...Array.from({ length: 0xdb - 0xb3 }, (_, k) => 0xb3 + k),
  // Half-blocks & center square (▄ ▌ ▐ ▀ ■)
  0xdc, 0xdd, 0xde, 0xdf, 0xfe,
  // Geometric dots, circles, bars, triangles, house wedge
  0x07, 0x09, 0x10, 0x11, 0x16, 0x1e, 0x1f, 0x7f, 0xf8, 0xf9, 0xfa,
  // Clean strokes, diagonals, rails, parallels, curves, and brackets
  0x22, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f,
  0x3a, 0x3b, 0x3c, 0x3d, 0x3e,
  0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x7c, 0x7e,
  0xa9, 0xaa, 0xef, 0xf0, 0xf4, 0xf5, 0xf7,
];

// Tier 0: primary blocks, box-drawing, shades, diagonals, bars, triangles (0 penalty)
// Tier 1: clean brackets, curves, dots, parallels (tiny 1.8% tie-break penalty)
const TIER0_GRAPHIC = new Set<number>([
  ...Array.from({ length: 0xe0 - 0xb0 }, (_, k) => 0xb0 + k),
  0x07, 0x10, 0x11, 0x16, 0x1e, 0x1f, 0x2d, 0x2e, 0x2f, 0x3d, 0x5c, 0x5f, 0x7c, 0x7f,
  0xf0, 0xf9, 0xfa, 0xfe,
]);

const PARTIAL_COUNT = GRAPHIC_GLYPH_SET.length; // 83 pure non-textual CP437 graphic glyphs
const PARTIAL_CH = new Uint8Array(PARTIAL_COUNT);
const PARTIAL_BITS = new Uint32Array(PARTIAL_COUNT * 4);
const PARTIAL_ONES = new Uint8Array(PARTIAL_COUNT);
const PARTIAL_BLUR32 = new Float32Array(PARTIAL_COUNT * 32);
const PARTIAL_UNIT32 = new Float32Array(PARTIAL_COUNT * 32);
const PARTIAL_HAS_UNIT32 = new Uint8Array(PARTIAL_COUNT);
const PARTIAL_W1 = new Float32Array(PARTIAL_COUNT);
const PARTIAL_W2 = new Float32Array(PARTIAL_COUNT);
const PARTIAL_INV_DET = new Float32Array(PARTIAL_COUNT);
const PARTIAL_TIER_PEN = new Float32Array(PARTIAL_COUNT);
const CH_TO_PARTIAL_IDX = new Int16Array(256).fill(-1);

function blurGrid4x8(src: Float32Array, dst: Float32Array, dstOff: number): void {
  const tmp = new Float32Array(32);
  for (let y = 0; y < 8; y++) {
    const r = y * 4;
    tmp[r] = 0.75 * src[r] + 0.25 * src[r + 1];
    tmp[r + 1] = 0.25 * src[r] + 0.5 * src[r + 1] + 0.25 * src[r + 2];
    tmp[r + 2] = 0.25 * src[r + 1] + 0.5 * src[r + 2] + 0.25 * src[r + 3];
    tmp[r + 3] = 0.25 * src[r + 2] + 0.75 * src[r + 3];
  }
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 8; y++) {
      const ym = y > 0 ? y - 1 : 0;
      const yp = y < 7 ? y + 1 : 7;
      dst[dstOff + y * 4 + x] =
        0.25 * tmp[ym * 4 + x] + 0.5 * tmp[y * 4 + x] + 0.25 * tmp[yp * 4 + x];
    }
  }
}

{
  const box4x8 = new Float32Array(32);
  for (let i = 0; i < PARTIAL_COUNT; i++) {
    const ch = GRAPHIC_GLYPH_SET[i];
    PARTIAL_CH[i] = ch;
    CH_TO_PARTIAL_IDX[ch] = i;

    let ones = 0;
    for (let w = 0; w < 4; w++) {
      const base = ch * 16 + w * 4;
      const u =
        ((CP437_VGA_8X16_ROM[base] << 24) |
          (CP437_VGA_8X16_ROM[base + 1] << 16) |
          (CP437_VGA_8X16_ROM[base + 2] << 8) |
          CP437_VGA_8X16_ROM[base + 3]) >>>
        0;
      PARTIAL_BITS[i * 4 + w] = u;
      ones += popcnt32(u);
    }
    PARTIAL_ONES[i] = ones;

    const romOff = ch * 16;
    for (let by = 0; by < 8; by++) {
      const r0 = CP437_VGA_8X16_ROM[romOff + by * 2];
      const r1 = CP437_VGA_8X16_ROM[romOff + by * 2 + 1];
      for (let bx = 0; bx < 4; bx++) {
        const shift = 6 - bx * 2;
        const c =
          ((r0 >> (shift + 1)) & 1) +
          ((r0 >> shift) & 1) +
          ((r1 >> (shift + 1)) & 1) +
          ((r1 >> shift) & 1);
        box4x8[by * 4 + bx] = c * 0.25;
      }
    }

    const bOff = i * 32;
    blurGrid4x8(box4x8, PARTIAL_BLUR32, bOff);

    let m1 = 0;
    let m2 = 0;
    for (let k = 0; k < 32; k++) {
      const a = PARTIAL_BLUR32[bOff + k];
      m1 += a;
      m2 += a * a;
    }
    const w1 = WF * ones + WB4 * m1;
    const w2 = WF * ones + WB4 * m2;
    const det = 128 * w2 - w1 * w1;
    PARTIAL_W1[i] = w1;
    PARTIAL_W2[i] = w2;
    PARTIAL_INV_DET[i] = det > 1e-4 ? 1 / det : 0;

    // Exact full-resolution 4x8 (32-D) zero-mean unit shape vector for Stage 1 screening!
    const mean32 = m1 / 32;
    let normSq = 0;
    for (let k = 0; k < 32; k++) {
      const v = PARTIAL_BLUR32[bOff + k] - mean32;
      PARTIAL_UNIT32[bOff + k] = v;
      normSq += v * v;
    }
    if (normSq > 1e-4) {
      const invNorm = 1 / Math.sqrt(normSq);
      for (let k = 0; k < 32; k++) {
        PARTIAL_UNIT32[bOff + k] *= invNorm;
      }
      PARTIAL_HAS_UNIT32[i] = 1;
    } else {
      PARTIAL_HAS_UNIT32[i] = 0;
    }

    PARTIAL_TIER_PEN[i] = TIER0_GRAPHIC.has(ch) ? 0 : 0.018;
  }
}

const CORE_CANDIDATE_INDICES = new Uint8Array(
  [0xdc, 0xdd, 0xde, 0xdf, 0xb3, 0xc4, 0x2f, 0x5c]
    .map((ch) => CH_TO_PARTIAL_IDX[ch])
    .filter((idx) => idx >= 0)
);

const HALF_BLOCK_INDICES = new Uint8Array(
  [0xdc, 0xdd, 0xde, 0xdf].map((ch) => CH_TO_PARTIAL_IDX[ch]).filter((idx) => idx >= 0)
);

// ============================================================================
// Perceptual Oklab Palette Quantizers (Indexed, 12-bit OCS, and 24-bit Truecolor)
// ============================================================================

export type AnsiColorMode = 'indexed' | 'rgb444' | 'truecolor';

export interface AnsiPaletteQuantizer {
  mode: AnsiColorMode;
  count: number;
  abgr: Uint32Array;
  rgb: Uint8Array;
  yuv: Float32Array;
  linRgb: Float32Array;
  oklab: Float32Array;
  primaryLut: Uint16Array;
  shadeLut: Uint32Array;
  shadeMixRgb: Uint8Array;
  ditherStrength: number;
}

const SHADE_CHARS = [0x20, 0xb0, 0xb1, 0xb2, 0xdb];
const SHADE_ALPHAS = [0, 0.25, 0.5, 0.75, 1.0];

function rgbToAbgr32(r: number, g: number, b: number): number {
  return ((255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
}

export function buildTruecolorAnsiQuantizer(): AnsiPaletteQuantizer {
  return {
    mode: 'truecolor',
    count: 0,
    abgr: new Uint32Array(0),
    rgb: new Uint8Array(0),
    yuv: new Float32Array(0),
    linRgb: new Float32Array(0),
    oklab: new Float32Array(0),
    primaryLut: new Uint16Array(0),
    shadeLut: new Uint32Array(0),
    shadeMixRgb: new Uint8Array(0),
    ditherStrength: 0,
  };
}

export function buildRgb444AnsiQuantizer(): AnsiPaletteQuantizer {
  return {
    mode: 'rgb444',
    count: 0,
    abgr: new Uint32Array(0),
    rgb: new Uint8Array(0),
    yuv: new Float32Array(0),
    linRgb: new Float32Array(0),
    oklab: new Float32Array(0),
    primaryLut: new Uint16Array(0),
    shadeLut: new Uint32Array(0),
    shadeMixRgb: new Uint8Array(0),
    ditherStrength: 0.42,
  };
}

export function buildAnsiPaletteQuantizer(
  palette: ReadonlyArray<readonly [number, number, number]>
): AnsiPaletteQuantizer {
  const n = palette.length;
  const abgr = new Uint32Array(n);
  const rgb = new Uint8Array(n * 3);
  const yuv = new Float32Array(n * 3);
  const linRgb = new Float32Array(n * 3);
  const oklab = new Float32Array(n * 3);

  for (let i = 0; i < n; i++) {
    const [r, g, b] = palette[i];
    abgr[i] = rgbToAbgr32(r, g, b);
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    yuv[i * 3] = YR * r + YG * g + YB * b;
    yuv[i * 3 + 1] = UR * r + UG * g + UB * b;
    yuv[i * 3 + 2] = VR * r + VG * g + VB * b;
    const lr = SRGB_TO_LIN[r];
    const lg = SRGB_TO_LIN[g];
    const lb = SRGB_TO_LIN[b];
    linRgb[i * 3] = lr;
    linRgb[i * 3 + 1] = lg;
    linRgb[i * 3 + 2] = lb;
    linRgbToOklab(lr, lg, lb, oklab, i * 3);
  }

  const primaryLut = new Uint16Array(32768).fill(0xffff);
  const shadeLut = new Uint32Array(32768);
  const shadeMixRgb = new Uint8Array(32768 * 3);

  return {
    mode: 'indexed',
    count: n,
    abgr,
    rgb,
    yuv,
    linRgb,
    oklab,
    primaryLut,
    shadeLut,
    shadeMixRgb,
    ditherStrength: n <= 4 ? 0.72 : n <= 16 ? 0.68 : 0.52,
  };
}

const scratchLab = new Float32Array(3);
const scratchMixLab = new Float32Array(3);
const scratchTopIdx = new Uint16Array(10);
const scratchTopDist = new Float32Array(10);

function lookupNearestPaletteIndex(q: AnsiPaletteQuantizer, r: number, g: number, b: number): number {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  let idx = q.primaryLut[key];
  if (idx !== 0xffff) return idx;

  const r8 = ((key >> 10) & 31) * 8 + ((key >> 12) & 7);
  const g8 = ((key >> 5) & 31) * 8 + ((key >> 7) & 7);
  const b8 = (key & 31) * 8 + ((key >> 2) & 7);
  linRgbToOklab(SRGB_TO_LIN[r8], SRGB_TO_LIN[g8], SRGB_TO_LIN[b8], scratchLab, 0);
  const tL = scratchLab[0];
  const ta = scratchLab[1];
  const tb = scratchLab[2];

  let best = 0;
  let bestD = Infinity;
  const n = q.count;
  const palLab = q.oklab;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const dL = tL - palLab[o];
    const da = ta - palLab[o + 1];
    const db = tb - palLab[o + 2];
    const d = dL * dL + da * da + db * db;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  q.primaryLut[key] = best;
  return best;
}

/**
 * Lazy O(1) Oklab optical shade-blend lookup for smooth flat/gradient cells.
 * Finds the globally optimal (ch in {space, ░, ▒, ▓, █}, fgIdx, bgIdx) whose linear-light
 * CRT mix matches target RGB in Oklab with a small visual-grain regularizer.
 */
function lookupOptimalShade(q: AnsiPaletteQuantizer, r: number, g: number, b: number): number {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  const cached = q.shadeLut[key];
  if (cached !== 0) return cached;

  const r8 = ((key >> 10) & 31) * 8 + ((key >> 12) & 7);
  const g8 = ((key >> 5) & 31) * 8 + ((key >> 7) & 7);
  const b8 = (key & 31) * 8 + ((key >> 2) & 7);
  linRgbToOklab(SRGB_TO_LIN[r8], SRGB_TO_LIN[g8], SRGB_TO_LIN[b8], scratchLab, 0);
  const tL = scratchLab[0];
  const ta = scratchLab[1];
  const tb = scratchLab[2];

  const n = q.count;
  const palLab = q.oklab;
  const palLin = q.linRgb;

  let poolLen = n;
  if (n > 16) {
    poolLen = 10;
    for (let k = 0; k < 10; k++) {
      scratchTopIdx[k] = 0;
      scratchTopDist[k] = Infinity;
    }
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      const dL = tL - palLab[o];
      const da = ta - palLab[o + 1];
      const db = tb - palLab[o + 2];
      const d = dL * dL + da * da + db * db;
      if (d < scratchTopDist[9]) {
        let pos = 9;
        while (pos > 0 && d < scratchTopDist[pos - 1]) {
          scratchTopDist[pos] = scratchTopDist[pos - 1];
          scratchTopIdx[pos] = scratchTopIdx[pos - 1];
          pos--;
        }
        scratchTopDist[pos] = d;
        scratchTopIdx[pos] = i;
      }
    }
  }

  let bestCost = Infinity;
  let bestCh = 0x20;
  let bestFg = 0;
  let bestBg = 0;
  let bestMixR = 0;
  let bestMixG = 0;
  let bestMixB = 0;

  const grainBeta = n <= 4 ? 0.02 : 0.04;

  // 1. Solid colors (0 grain penalty)
  for (let pi = 0; pi < poolLen; pi++) {
    const idx = n > 16 ? scratchTopIdx[pi] : pi;
    const o = idx * 3;
    const dL = tL - palLab[o];
    const da = ta - palLab[o + 1];
    const db = tb - palLab[o + 2];
    const d = dL * dL + da * da + db * db;
    if (d < bestCost) {
      bestCost = d;
      bestCh = 0x20;
      bestFg = idx;
      bestBg = idx;
      bestMixR = q.rgb[o];
      bestMixG = q.rgb[o + 1];
      bestMixB = q.rgb[o + 2];
    }
  }

  // 2. Optical linear-light shade blends: ░ (25%), ▒ (50%), ▓ (75%)
  for (let pi = 0; pi < poolLen; pi++) {
    const i = n > 16 ? scratchTopIdx[pi] : pi;
    const oi = i * 3;
    const lrI = palLin[oi];
    const lgI = palLin[oi + 1];
    const lbI = palLin[oi + 2];
    const labLI = palLab[oi];
    const labAI = palLab[oi + 1];
    const labBI = palLab[oi + 2];

    for (let pj = pi + 1; pj < poolLen; pj++) {
      const j = n > 16 ? scratchTopIdx[pj] : pj;
      if (q.abgr[i] === q.abgr[j]) continue;
      const oj = j * 3;
      const lrJ = palLin[oj];
      const lgJ = palLin[oj + 1];
      const lbJ = palLin[oj + 2];

      const pDL = labLI - palLab[oj];
      const pDa = labAI - palLab[oj + 1];
      const pDb = labBI - palLab[oj + 2];
      const pairContrast = pDL * pDL + pDa * pDa + pDb * pDb;

      for (let s = 1; s <= 3; s++) {
        const a = SHADE_ALPHAS[s];
        const inv = 1 - a;
        const mixLr = a * lrI + inv * lrJ;
        const mixLg = a * lgI + inv * lgJ;
        const mixLb = a * lbI + inv * lbJ;
        linRgbToOklab(mixLr, mixLg, mixLb, scratchMixLab, 0);
        const dL = tL - scratchMixLab[0];
        const da = ta - scratchMixLab[1];
        const db = tb - scratchMixLab[2];
        const cost = dL * dL + da * da + db * db + grainBeta * a * inv * pairContrast;
        if (cost < bestCost) {
          bestCost = cost;
          bestCh = SHADE_CHARS[s];
          bestFg = i;
          bestBg = j;
          bestMixR = linToSrgbByte(mixLr);
          bestMixG = linToSrgbByte(mixLg);
          bestMixB = linToSrgbByte(mixLb);
        }
      }
    }
  }

  const packed = ((1 << 24) | (bestCh << 16) | (bestFg << 8) | bestBg) >>> 0;
  q.shadeLut[key] = packed;
  q.shadeMixRgb[key * 3] = bestMixR;
  q.shadeMixRgb[key * 3 + 1] = bestMixG;
  q.shadeMixRgb[key * 3 + 2] = bestMixB;
  return packed;
}

export function quantizeRgbToAnsiAbgr(
  q: AnsiPaletteQuantizer,
  r: number,
  g: number,
  b: number
): number {
  if (q.mode === 'truecolor') {
    return rgbToAbgr32(r, g, b);
  }
  if (q.mode === 'rgb444') {
    const q4 = (v: number) => Math.round(v / 17) * 17;
    return rgbToAbgr32(q4(r), q4(g), q4(b));
  }
  const idx = lookupNearestPaletteIndex(q, r, g, b);
  return q.abgr[idx];
}

// ============================================================================
// Reusable Zero-Allocation Scratch Buffers
// ============================================================================

const cellR = new Uint8Array(128);
const cellG = new Uint8Array(128);
const cellB = new Uint8Array(128);
const cellY = new Float32Array(128);
const cellU = new Float32Array(128);
const cellV = new Float32Array(128);

const boxR = new Float32Array(32);
const boxG = new Float32Array(32);
const boxB = new Float32Array(32);
const blurR = new Float32Array(32);
const blurG = new Float32Array(32);
const blurB = new Float32Array(32);
const blurTmp = new Float32Array(32);
const proj32 = new Float32Array(32);

const nibR = new Int32Array(512);
const nibG = new Int32Array(512);
const nibB = new Int32Array(512);

const candList = new Uint8Array(40);
const candSeenStamp = new Int32Array(256);
let candStampGen = 1;

const topShapeIdx = new Uint8Array(12);
const topShapeScore = new Float32Array(12);
const topFineIdx = new Uint8Array(6);
const topFineDist = new Int32Array(6);

let errCurR = new Float32Array(0);
let errCurG = new Float32Array(0);
let errCurB = new Float32Array(0);
let errNxtR = new Float32Array(0);
let errNxtG = new Float32Array(0);
let errNxtB = new Float32Array(0);

function ensureErrorBuffers(cols: number): void {
  const need = cols + 2;
  if (errCurR.length < need) {
    errCurR = new Float32Array(need);
    errCurG = new Float32Array(need);
    errCurB = new Float32Array(need);
    errNxtR = new Float32Array(need);
    errNxtG = new Float32Array(need);
    errNxtB = new Float32Array(need);
  }
  errCurR.fill(0, 0, need);
  errCurG.fill(0, 0, need);
  errCurB.fill(0, 0, need);
  errNxtR.fill(0, 0, need);
  errNxtG.fill(0, 0, need);
  errNxtB.fill(0, 0, need);
}

function blurChannel4x8(src: Float32Array, dst: Float32Array): void {
  for (let y = 0; y < 8; y++) {
    const r = y * 4;
    blurTmp[r] = 0.75 * src[r] + 0.25 * src[r + 1];
    blurTmp[r + 1] = 0.25 * src[r] + 0.5 * src[r + 1] + 0.25 * src[r + 2];
    blurTmp[r + 2] = 0.25 * src[r + 1] + 0.5 * src[r + 2] + 0.25 * src[r + 3];
    blurTmp[r + 3] = 0.25 * src[r + 2] + 0.75 * src[r + 3];
  }
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 8; y++) {
      const ym = y > 0 ? y - 1 : 0;
      const yp = y < 7 ? y + 1 : 7;
      dst[y * 4 + x] =
        0.25 * blurTmp[ym * 4 + x] + 0.5 * blurTmp[y * 4 + x] + 0.25 * blurTmp[yp * 4 + x];
    }
  }
}

function buildNibbleTables(): void {
  for (let dy = 0; dy < 16; dy++) {
    const rowOff = dy * 8;
    const lBase = dy * 32;
    const r0 = cellR[rowOff], g0 = cellG[rowOff], b0 = cellB[rowOff];
    const r1 = cellR[rowOff + 1], g1 = cellG[rowOff + 1], b1 = cellB[rowOff + 1];
    const r2 = cellR[rowOff + 2], g2 = cellG[rowOff + 2], b2 = cellB[rowOff + 2];
    const r3 = cellR[rowOff + 3], g3 = cellG[rowOff + 3], b3 = cellB[rowOff + 3];

    nibR[lBase] = 0; nibG[lBase] = 0; nibB[lBase] = 0;
    nibR[lBase + 1] = r3; nibG[lBase + 1] = g3; nibB[lBase + 1] = b3;
    nibR[lBase + 2] = r2; nibG[lBase + 2] = g2; nibB[lBase + 2] = b2;
    nibR[lBase + 3] = r2 + r3; nibG[lBase + 3] = g2 + g3; nibB[lBase + 3] = b2 + b3;
    nibR[lBase + 4] = r1; nibG[lBase + 4] = g1; nibB[lBase + 4] = b1;
    nibR[lBase + 5] = r1 + r3; nibG[lBase + 5] = g1 + g3; nibB[lBase + 5] = b1 + b3;
    nibR[lBase + 6] = r1 + r2; nibG[lBase + 6] = g1 + g2; nibB[lBase + 6] = b1 + b2;
    nibR[lBase + 7] = r1 + r2 + r3; nibG[lBase + 7] = g1 + g2 + g3; nibB[lBase + 7] = b1 + b2 + b3;
    for (let m = 0; m < 8; m++) {
      nibR[lBase + 8 + m] = r0 + nibR[lBase + m];
      nibG[lBase + 8 + m] = g0 + nibG[lBase + m];
      nibB[lBase + 8 + m] = b0 + nibB[lBase + m];
    }

    const rBase = lBase + 16;
    const r4 = cellR[rowOff + 4], g4 = cellG[rowOff + 4], b4 = cellB[rowOff + 4];
    const r5 = cellR[rowOff + 5], g5 = cellG[rowOff + 5], b5 = cellB[rowOff + 5];
    const r6 = cellR[rowOff + 6], g6 = cellG[rowOff + 6], b6 = cellB[rowOff + 6];
    const r7 = cellR[rowOff + 7], g7 = cellG[rowOff + 7], b7 = cellB[rowOff + 7];

    nibR[rBase] = 0; nibG[rBase] = 0; nibB[rBase] = 0;
    nibR[rBase + 1] = r7; nibG[rBase + 1] = g7; nibB[rBase + 1] = b7;
    nibR[rBase + 2] = r6; nibG[rBase + 2] = g6; nibB[rBase + 2] = b6;
    nibR[rBase + 3] = r6 + r7; nibG[rBase + 3] = g6 + g7; nibB[rBase + 3] = b6 + b7;
    nibR[rBase + 4] = r5; nibG[rBase + 4] = g5; nibB[rBase + 4] = b5;
    nibR[rBase + 5] = r5 + r7; nibG[rBase + 5] = g5 + g7; nibB[rBase + 5] = b5 + b7;
    nibR[rBase + 6] = r5 + r6; nibG[rBase + 6] = g5 + g6; nibB[rBase + 6] = b5 + b6;
    nibR[rBase + 7] = r5 + r6 + r7; nibG[rBase + 7] = g5 + g6 + g7; nibB[rBase + 7] = b5 + b6 + b7;
    for (let m = 0; m < 8; m++) {
      nibR[rBase + 8 + m] = r4 + nibR[rBase + m];
      nibG[rBase + 8 + m] = g4 + nibG[rBase + m];
      nibB[rBase + 8 + m] = b4 + nibB[rBase + m];
    }
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function clampRange(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Multi-Scale Perceptual Optimal CP437 ANSI Encoder.
 *
 * - Smooth/gradient regions: exact Oklab linear-light shade blending (░▒▓█) with optical
 *   error scoring + serpentine Sierra-Lite cross-cell error diffusion (or lossless 24-bit Truecolor).
 * - Structured edges, streets, coastlines, and contours: exact 4x8 blurred + 128-bit fine
 *   screening across the 83 pure non-textual CP437 graphic glyphs (blocks, halves, box-drawing,
 *   diagonals, strokes, triangles, arcs), ranked by closed-form optimal least-squares (fg*, bg*)
 *   in linear perceptual YCbCr space.
 */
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
  const baseBgAbgr = quantizeRgbToAnsiAbgr(quantizer, baseR, baseG, baseB);
  const isTruecolor = quantizer.mode === 'truecolor';
  const isRgb444 = quantizer.mode === 'rgb444';
  const useDither = quantizer.ditherStrength > 0;
  const ditherStr = quantizer.ditherStrength;

  if (useDither) {
    ensureErrorBuffers(cols);
  }

  for (let cy = 0; cy < rows; cy++) {
    const py0 = cy * 16;
    const serpentineRev = useDither && (cy & 1) === 1;

    if (useDither && cy > 0) {
      const tr = errCurR; errCurR = errNxtR; errNxtR = tr;
      const tg = errCurG; errCurG = errNxtG; errNxtG = tg;
      const tb = errCurB; errCurB = errNxtB; errNxtB = tb;
      errNxtR.fill(0, 0, cols + 2);
      errNxtG.fill(0, 0, cols + 2);
      errNxtB.fill(0, 0, cols + 2);
    }

    for (let step = 0; step < cols; step++) {
      const cx = serpentineRev ? cols - 1 - step : step;
      const px0 = cx * 8;
      const cellIdx = cy * cols + cx;

      // 1. Single-pass 128-pixel gather into L1 buffer + 4x8 (2x2 box) averages + bounds
      let minR = 255, maxR = 0;
      let minG = 255, maxG = 0;
      let minB = 255, maxB = 0;
      let sumR = 0, sumG = 0, sumB = 0;

      for (let by = 0; by < 8; by++) {
        const y0 = py0 + by * 2;
        const y1 = y0 + 1;
        let off0 = (y0 * pw + px0) << 2;
        let off1 = (y1 * pw + px0) << 2;
        let cOff0 = by * 16;
        let cOff1 = cOff0 + 8;

        for (let bx = 0; bx < 4; bx++, off0 += 8, off1 += 8, cOff0 += 2, cOff1 += 2) {
          const r00 = rgba[off0], g00 = rgba[off0 + 1], b00 = rgba[off0 + 2];
          const r01 = rgba[off0 + 4], g01 = rgba[off0 + 5], b01 = rgba[off0 + 6];
          const r10 = rgba[off1], g10 = rgba[off1 + 1], b10 = rgba[off1 + 2];
          const r11 = rgba[off1 + 4], g11 = rgba[off1 + 5], b11 = rgba[off1 + 6];

          cellR[cOff0] = r00; cellG[cOff0] = g00; cellB[cOff0] = b00;
          cellR[cOff0 + 1] = r01; cellG[cOff0 + 1] = g01; cellB[cOff0 + 1] = b01;
          cellR[cOff1] = r10; cellG[cOff1] = g10; cellB[cOff1] = b10;
          cellR[cOff1 + 1] = r11; cellG[cOff1 + 1] = g11; cellB[cOff1 + 1] = b11;

          const sr = r00 + r01 + r10 + r11;
          const sg = g00 + g01 + g10 + g11;
          const sb = b00 + b01 + b10 + b11;
          sumR += sr;
          sumG += sg;
          sumB += sb;

          const bIdx = by * 4 + bx;
          boxR[bIdx] = sr * 0.25;
          boxG[bIdx] = sg * 0.25;
          boxB[bIdx] = sb * 0.25;

          const loR = r00 < r01 ? (r10 < r11 ? (r00 < r10 ? r00 : r10) : (r00 < r11 ? r00 : r11)) : (r10 < r11 ? (r01 < r10 ? r01 : r10) : (r01 < r11 ? r01 : r11));
          const hiR = r00 > r01 ? (r10 > r11 ? (r00 > r10 ? r00 : r10) : (r00 > r11 ? r00 : r11)) : (r10 > r11 ? (r01 > r10 ? r01 : r10) : (r01 > r11 ? r01 : r11));
          const loG = g00 < g01 ? (g10 < g11 ? (g00 < g10 ? g00 : g10) : (g00 < g11 ? g00 : g11)) : (g10 < g11 ? (g01 < g10 ? g01 : g10) : (g01 < g11 ? g01 : g11));
          const hiG = g00 > g01 ? (g10 > g11 ? (g00 > g10 ? g00 : g10) : (g00 > g11 ? g00 : g11)) : (g10 > g11 ? (g01 > g10 ? g01 : g10) : (g01 > g11 ? g01 : g11));
          const loB = b00 < b01 ? (b10 < b11 ? (b00 < b10 ? b00 : b10) : (b00 < b11 ? b00 : b11)) : (b10 < b11 ? (b01 < b10 ? b01 : b10) : (b01 < b11 ? b01 : b11));
          const hiB = b00 > b01 ? (b10 > b11 ? (b00 > b10 ? b00 : b10) : (b00 > b11 ? b00 : b11)) : (b10 > b11 ? (b01 > b10 ? b01 : b10) : (b01 > b11 ? b01 : b11));
          if (loR < minR) minR = loR;
          if (hiR > maxR) maxR = hiR;
          if (loG < minG) minG = loG;
          if (hiG > maxG) maxG = hiG;
          if (loB < minB) minB = loB;
          if (hiB > maxB) maxB = hiB;
        }
      }

      const spread = Math.max(maxR - minR, maxG - minG, maxB - minB);
      const avgR = sumR / 128;
      const avgG = sumG / 128;
      const avgB = sumB / 128;

      const eCol = cx + 1;
      const er = useDither ? clampRange(errCurR[eCol], -44, 44) : 0;
      const eg = useDither ? clampRange(errCurG[eCol], -44, 44) : 0;
      const eb = useDither ? clampRange(errCurB[eCol], -44, 44) : 0;

      // 2. Fast O(1) path for smooth / flat cells
      if (spread < 16) {
        if (isTruecolor) {
          const abgr = rgbToAbgr32(Math.round(avgR), Math.round(avgG), Math.round(avgB));
          charBuf[cellIdx] = 0x20;
          bgBuf[cellIdx] = abgr;
          fgBuf[cellIdx] = abgr;
          continue;
        }

        const tR = clampByte(Math.round(avgR + er));
        const tG = clampByte(Math.round(avgG + eg));
        const tB = clampByte(Math.round(avgB + eb));

        if (isRgb444) {
          const qR = Math.round(tR / 17) * 17;
          const qG = Math.round(tG / 17) * 17;
          const qB = Math.round(tB / 17) * 17;
          const abgr = rgbToAbgr32(qR, qG, qB);
          charBuf[cellIdx] = 0x20;
          bgBuf[cellIdx] = abgr;
          fgBuf[cellIdx] = abgr;

          const dir = serpentineRev ? -1 : 1;
          const dr = (tR - qR) * ditherStr;
          const dg = (tG - qG) * ditherStr;
          const db = (tB - qB) * ditherStr;
          errCurR[eCol + dir] += dr * 0.4375;
          errCurG[eCol + dir] += dg * 0.4375;
          errCurB[eCol + dir] += db * 0.4375;
          errNxtR[eCol - dir] += dr * 0.1875;
          errNxtG[eCol - dir] += dg * 0.1875;
          errNxtB[eCol - dir] += db * 0.1875;
          errNxtR[eCol] += dr * 0.3125;
          errNxtG[eCol] += dg * 0.3125;
          errNxtB[eCol] += db * 0.3125;
          errNxtR[eCol + dir] += dr * 0.0625;
          errNxtG[eCol + dir] += dg * 0.0625;
          errNxtB[eCol + dir] += db * 0.0625;
          continue;
        }

        const distBase = Math.abs(avgR - baseR) + Math.abs(avgG - baseG) + Math.abs(avgB - baseB);
        if (distBase < 6) {
          charBuf[cellIdx] = 0x20;
          bgBuf[cellIdx] = baseBgAbgr;
          fgBuf[cellIdx] = baseBgAbgr;
          continue;
        }

        const packed = lookupOptimalShade(quantizer, tR, tG, tB);
        const sKey = ((tR >> 3) << 10) | ((tG >> 3) << 5) | (tB >> 3);
        const ch = (packed >>> 16) & 0xff;
        const fgIdx = (packed >>> 8) & 0xff;
        const bgIdx = packed & 0xff;
        charBuf[cellIdx] = ch;
        fgBuf[cellIdx] = quantizer.abgr[fgIdx];
        bgBuf[cellIdx] = quantizer.abgr[bgIdx];

        const renR = quantizer.shadeMixRgb[sKey * 3];
        const renG = quantizer.shadeMixRgb[sKey * 3 + 1];
        const renB = quantizer.shadeMixRgb[sKey * 3 + 2];
        const dir = serpentineRev ? -1 : 1;
        const dr = (tR - renR) * ditherStr;
        const dg = (tG - renG) * ditherStr;
        const db = (tB - renB) * ditherStr;
        errCurR[eCol + dir] += dr * 0.4375;
        errCurG[eCol + dir] += dg * 0.4375;
        errCurB[eCol + dir] += db * 0.4375;
        errNxtR[eCol - dir] += dr * 0.1875;
        errNxtG[eCol - dir] += dg * 0.1875;
        errNxtB[eCol - dir] += db * 0.1875;
        errNxtR[eCol] += dr * 0.3125;
        errNxtG[eCol] += dg * 0.3125;
        errNxtB[eCol] += db * 0.3125;
        errNxtR[eCol + dir] += dr * 0.0625;
        errNxtG[eCol + dir] += dg * 0.0625;
        errNxtB[eCol + dir] += db * 0.0625;
        continue;
      }

      // 3. Structured / Edge / Vector / Shaded Relief Cell -> Full Multi-Scale Optimal Solver
      blurChannel4x8(boxR, blurR);
      blurChannel4x8(boxG, blurG);
      blurChannel4x8(boxB, blurB);
      buildNibbleTables();

      let totBR = 0, totBG = 0, totBB = 0;
      for (let k = 0; k < 32; k++) {
        totBR += blurR[k];
        totBG += blurG[k];
        totBB += blurB[k];
      }

      const c0r = WF * sumR + WB4 * totBR;
      const c0g = WF * sumG + WB4 * totBG;
      const c0b = WF * sumB + WB4 * totBB;
      const c0y = YR * c0r + YG * c0g + YB * c0b;
      const c0u = UR * c0r + UG * c0g + UB * c0b;
      const c0v = VR * c0r + VG * c0g + VB * c0b;

      const avgY = YR * avgR + YG * avgG + YB * avgB;
      const avgU = UR * avgR + UG * avgG + UB * avgB;
      const avgV = VR * avgR + VG * avgG + VB * avgB;

      let farDist = -1;
      let farY = avgY, farU = avgU, farV = avgV;
      let cellEnergy = 0;
      for (let p = 0; p < 128; p++) {
        const r = cellR[p], g = cellG[p], b = cellB[p];
        const py = YR * r + YG * g + YB * b;
        const pu = UR * r + UG * g + UB * b;
        const pv = VR * r + VG * g + VB * b;
        cellY[p] = py;
        cellU[p] = pu;
        cellV[p] = pv;
        const dy = py - avgY;
        const du = pu - avgU;
        const dv = pv - avgV;
        const d2 = dy * dy + du * du + dv * dv;
        cellEnergy += d2;
        if (d2 > farDist) {
          farDist = d2;
          farY = py;
          farU = pu;
          farV = pv;
        }
      }

      // Stage 1: Full 4x8 (32-D) blurred correlation + exact 128-bit fine match across all 83 pure graphic glyphs
      candStampGen++;
      if (candStampGen > 1000000000) {
        candSeenStamp.fill(0);
        candStampGen = 1;
      }
      let candCount = 0;
      const pushCand = (idx: number) => {
        if (candSeenStamp[idx] !== candStampGen) {
          candSeenStamp[idx] = candStampGen;
          candList[candCount++] = idx;
        }
      };

      if (spread < 28) {
        for (let i = 0; i < HALF_BLOCK_INDICES.length; i++) {
          pushCand(HALF_BLOCK_INDICES[i]);
        }
      } else {
        let axisY = farY - avgY;
        let axisU = farU - avgU;
        let axisV = farV - avgV;
        const midThresh = 0.5 * (axisY * axisY + axisU * axisU + axisV * axisV);

        let nHi = 0, nLo = 0;
        let hiY = 0, hiU = 0, hiV = 0;
        let loY = 0, loU = 0, loV = 0;
        for (let p = 0; p < 128; p++) {
          const py = cellY[p], pu = cellU[p], pv = cellV[p];
          const proj = (py - avgY) * axisY + (pu - avgU) * axisU + (pv - avgV) * axisV;
          if (proj >= midThresh) {
            nHi++; hiY += py; hiU += pu; hiV += pv;
          } else {
            nLo++; loY += py; loU += pu; loV += pv;
          }
        }

        if (nHi > 0 && nLo > 0) {
          axisY = hiY / nHi - loY / nLo;
          axisU = hiU / nHi - loU / nLo;
          axisV = hiV / nHi - loV / nLo;
        }

        const midY = nHi > 0 && nLo > 0 ? 0.5 * (hiY / nHi + loY / nLo) : 0.5 * (avgY + farY);
        const midU = nHi > 0 && nLo > 0 ? 0.5 * (hiU / nHi + loU / nLo) : 0.5 * (avgU + farU);
        const midV = nHi > 0 && nLo > 0 ? 0.5 * (hiV / nHi + loV / nLo) : 0.5 * (avgV + farV);

        let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
        for (let w = 0; w < 4; w++) {
          let word = 0;
          const baseP = w * 32;
          for (let bit = 0; bit < 32; bit++) {
            const p = baseP + bit;
            if (
              (cellY[p] - midY) * axisY +
                (cellU[p] - midU) * axisU +
                (cellV[p] - midV) * axisV >=
              0
            ) {
              word |= 1 << (31 - bit);
            }
          }
          if (w === 0) m0 = word >>> 0;
          else if (w === 1) m1 = word >>> 0;
          else if (w === 2) m2 = word >>> 0;
          else m3 = word >>> 0;
        }

        // Full 4x8 (32-D) zero-mean blurred projection vector!
        let meanP32 = 0;
        for (let k = 0; k < 32; k++) {
          const py = YR * blurR[k] + YG * blurG[k] + YB * blurB[k];
          const pu = UR * blurR[k] + UG * blurG[k] + UB * blurB[k];
          const pv = VR * blurR[k] + VG * blurG[k] + VB * blurB[k];
          const val = py * axisY + pu * axisU + pv * axisV;
          proj32[k] = val;
          meanP32 += val;
        }
        meanP32 /= 32;
        for (let k = 0; k < 32; k++) proj32[k] -= meanP32;

        for (let i = 0; i < CORE_CANDIDATE_INDICES.length; i++) {
          pushCand(CORE_CANDIDATE_INDICES[i]);
        }

        const TOP_S = 10;
        const TOP_F = 5;
        for (let k = 0; k < TOP_S; k++) {
          topShapeScore[k] = -1;
          topShapeIdx[k] = 0;
        }
        for (let k = 0; k < TOP_F; k++) {
          topFineDist[k] = 999;
          topFineIdx[k] = 0;
        }

        for (let i = 0; i < PARTIAL_COUNT; i++) {
          if (PARTIAL_HAS_UNIT32[i]) {
            const uOff = i << 5;
            let dot = 0;
            for (let k = 0; k < 32; k += 4) {
              dot +=
                proj32[k] * PARTIAL_UNIT32[uOff + k] +
                proj32[k + 1] * PARTIAL_UNIT32[uOff + k + 1] +
                proj32[k + 2] * PARTIAL_UNIT32[uOff + k + 2] +
                proj32[k + 3] * PARTIAL_UNIT32[uOff + k + 3];
            }
            if (dot < 0) dot = -dot;
            if (dot > topShapeScore[TOP_S - 1]) {
              let pos = TOP_S - 1;
              while (pos > 0 && dot > topShapeScore[pos - 1]) {
                topShapeScore[pos] = topShapeScore[pos - 1];
                topShapeIdx[pos] = topShapeIdx[pos - 1];
                pos--;
              }
              topShapeScore[pos] = dot;
              topShapeIdx[pos] = i;
            }
          }

          const b = i << 2;
          let hd =
            popcnt32(m0 ^ PARTIAL_BITS[b]) +
            popcnt32(m1 ^ PARTIAL_BITS[b + 1]) +
            popcnt32(m2 ^ PARTIAL_BITS[b + 2]) +
            popcnt32(m3 ^ PARTIAL_BITS[b + 3]);
          if (hd > 64) hd = 128 - hd;
          if (hd < topFineDist[TOP_F - 1]) {
            let pos = TOP_F - 1;
            while (pos > 0 && hd < topFineDist[pos - 1]) {
              topFineDist[pos] = topFineDist[pos - 1];
              topFineIdx[pos] = topFineIdx[pos - 1];
              pos--;
            }
            topFineDist[pos] = hd;
            topFineIdx[pos] = i;
          }
        }

        for (let k = 0; k < TOP_S; k++) {
          if (topShapeScore[k] >= 0) pushCand(topShapeIdx[k]);
        }
        for (let k = 0; k < TOP_F; k++) {
          if (topFineDist[k] < 999) pushCand(topFineIdx[k]);
        }
      }

      // Stage 2: Exact Closed-Form Multi-Scale Perceptual YUV Evaluation
      let bestErr = Infinity;
      let bestCh = 0x20;
      let bestFgAbgr = baseBgAbgr;
      let bestBgAbgr = baseBgAbgr;
      let bestRenR = avgR;
      let bestRenG = avgG;
      let bestRenB = avgB;
      let winnerIsShade = false;

      // Baseline A: Solid single color cell (0x20)
      {
        const sR = clampByte(Math.round(avgR + er * 0.5));
        const sG = clampByte(Math.round(avgG + eg * 0.5));
        const sB = clampByte(Math.round(avgB + eb * 0.5));
        let qR: number, qG: number, qB: number;
        let qAbgr: number;
        if (isTruecolor) {
          qR = Math.round(avgR); qG = Math.round(avgG); qB = Math.round(avgB);
          qAbgr = rgbToAbgr32(qR, qG, qB);
        } else if (isRgb444) {
          qR = Math.round(sR / 17) * 17;
          qG = Math.round(sG / 17) * 17;
          qB = Math.round(sB / 17) * 17;
          qAbgr = rgbToAbgr32(qR, qG, qB);
        } else {
          const idx = lookupNearestPaletteIndex(quantizer, sR, sG, sB);
          qR = quantizer.rgb[idx * 3];
          qG = quantizer.rgb[idx * 3 + 1];
          qB = quantizer.rgb[idx * 3 + 2];
          qAbgr = quantizer.abgr[idx];
        }
        const by = YR * qR + YG * qG + YB * qB;
        const bu = UR * qR + UG * qG + UB * qB;
        const bv = VR * qR + VG * qG + VB * qB;
        bestErr = 128 * (by * by + bu * bu + bv * bv) - 2 * (by * c0y + bu * c0u + bv * c0v);
        bestCh = 0x20;
        bestFgAbgr = qAbgr;
        bestBgAbgr = qAbgr;
        bestRenR = qR;
        bestRenG = qG;
        bestRenB = qB;
        winnerIsShade = true;
      }

      // Baseline B (indexed modes): Oklab optical shade blend (░▒▓), evaluated by its true optical
      // mixed color + gentle grain penalty so smooth shaded relief never breaks into harsh half-blocks!
      if (!isTruecolor && !isRgb444) {
        const sR = clampByte(Math.round(avgR + er * 0.72));
        const sG = clampByte(Math.round(avgG + eg * 0.72));
        const sB = clampByte(Math.round(avgB + eb * 0.72));
        const packed = lookupOptimalShade(quantizer, sR, sG, sB);
        const sKey = ((sR >> 3) << 10) | ((sG >> 3) << 5) | (sB >> 3);
        const sCh = (packed >>> 16) & 0xff;
        const fgIdx = (packed >>> 8) & 0xff;
        const bgIdx = packed & 0xff;
        const pIdx = CH_TO_PARTIAL_IDX[sCh];
        if (pIdx >= 0 && fgIdx !== bgIdx) {
          const mixR = quantizer.shadeMixRgb[sKey * 3];
          const mixG = quantizer.shadeMixRgb[sKey * 3 + 1];
          const mixB = quantizer.shadeMixRgb[sKey * 3 + 2];
          const my = YR * mixR + YG * mixG + YB * mixB;
          const mu = UR * mixR + UG * mixG + UB * mixB;
          const mv = VR * mixR + VG * mixG + VB * mixB;
          const dyP = quantizer.yuv[fgIdx * 3] - quantizer.yuv[bgIdx * 3];
          const duP = quantizer.yuv[fgIdx * 3 + 1] - quantizer.yuv[bgIdx * 3 + 1];
          const dvP = quantizer.yuv[fgIdx * 3 + 2] - quantizer.yuv[bgIdx * 3 + 2];
          const alpha = PARTIAL_ONES[pIdx] / 128;
          const grainCost = 128 * 0.055 * alpha * (1 - alpha) * (dyP * dyP + duP * duP + dvP * dvP);
          // Compare optical blended color directly on the same C0 energy scale as solid/edge candidates!
          const err =
            128 * (my * my + mu * mu + mv * mv) -
            2 * (my * c0y + mu * c0u + mv * c0v) +
            grainCost;
          if (err < bestErr) {
            bestErr = err;
            bestCh = sCh;
            bestFgAbgr = quantizer.abgr[fgIdx];
            bestBgAbgr = quantizer.abgr[bgIdx];
            bestRenR = mixR;
            bestRenG = mixG;
            bestRenB = mixB;
            winnerIsShade = true;
          }
        }
      }

      // Evaluate all shortlisted pure graphic CP437 glyphs with exact closed-form least-squares (fg*, bg*)
      for (let ci = 0; ci < candCount; ci++) {
        const idx = candList[ci];
        const invDet = PARTIAL_INV_DET[idx];
        if (invDet === 0) continue;

        const ch = PARTIAL_CH[idx];
        // Uniform shade glyphs are already evaluated optically in Baseline B
        if (ch === 0xb0 || ch === 0xb1 || ch === 0xb2) continue;

        const romOff = ch << 4;
        let s1r = 0, s1g = 0, s1b = 0;
        for (let dy = 0; dy < 16; dy++) {
          const bits = CP437_VGA_8X16_ROM[romOff + dy];
          const l = (dy << 5) | (bits >> 4);
          const h = (dy << 5) | 16 | (bits & 15);
          s1r += nibR[l] + nibR[h];
          s1g += nibG[l] + nibG[h];
          s1b += nibB[l] + nibB[h];
        }

        const bOff = idx * 32;
        let taR = 0, taG = 0, taB = 0;
        for (let k = 0; k < 32; k++) {
          const a = PARTIAL_BLUR32[bOff + k];
          taR += a * blurR[k];
          taG += a * blurG[k];
          taB += a * blurB[k];
        }

        const c1r = WF * s1r + WB4 * taR;
        const c1g = WF * s1g + WB4 * taG;
        const c1b = WF * s1b + WB4 * taB;

        const w1 = PARTIAL_W1[idx];
        const w2 = PARTIAL_W2[idx];

        const drOpt = (128 * c1r - w1 * c0r) * invDet;
        const dgOpt = (128 * c1g - w1 * c0g) * invDet;
        const dbOpt = (128 * c1b - w1 * c0b) * invDet;
        const bgRopt = clampRange((c0r - w1 * drOpt) / 128, minR, maxR);
        const bgGopt = clampRange((c0g - w1 * dgOpt) / 128, minG, maxG);
        const bgBopt = clampRange((c0b - w1 * dbOpt) / 128, minB, maxB);
        const fgRopt = clampRange(bgRopt + drOpt, minR, maxR);
        const fgGopt = clampRange(bgGopt + dgOpt, minG, maxG);
        const fgBopt = clampRange(bgBopt + dbOpt, minB, maxB);

        let fgR: number, fgG: number, fgB: number;
        let bgR: number, bgG: number, bgB: number;
        let fgAbgr: number, bgAbgr: number;
        let fy: number, fu: number, fv: number;
        let by: number, bu: number, bv: number;

        if (isTruecolor) {
          fgR = Math.round(fgRopt); fgG = Math.round(fgGopt); fgB = Math.round(fgBopt);
          bgR = Math.round(bgRopt); bgG = Math.round(bgGopt); bgB = Math.round(bgBopt);
          if (fgR === bgR && fgG === bgG && fgB === bgB) continue;
          fgAbgr = rgbToAbgr32(fgR, fgG, fgB);
          bgAbgr = rgbToAbgr32(bgR, bgG, bgB);
          fy = YR * fgR + YG * fgG + YB * fgB;
          fu = UR * fgR + UG * fgG + UB * fgB;
          fv = VR * fgR + VG * fgG + VB * fgB;
          by = YR * bgR + YG * bgG + YB * bgB;
          bu = UR * bgR + UG * bgG + UB * bgB;
          bv = VR * bgR + VG * bgG + VB * bgB;
        } else if (isRgb444) {
          fgR = Math.round(fgRopt / 17) * 17;
          fgG = Math.round(fgGopt / 17) * 17;
          fgB = Math.round(fgBopt / 17) * 17;
          bgR = Math.round(bgRopt / 17) * 17;
          bgG = Math.round(bgGopt / 17) * 17;
          bgB = Math.round(bgBopt / 17) * 17;
          if (fgR === bgR && fgG === bgG && fgB === bgB) continue;
          fgAbgr = rgbToAbgr32(fgR, fgG, fgB);
          bgAbgr = rgbToAbgr32(bgR, bgG, bgB);
          fy = YR * fgR + YG * fgG + YB * fgB;
          fu = UR * fgR + UG * fgG + UB * fgB;
          fv = VR * fgR + VG * fgG + VB * fgB;
          by = YR * bgR + YG * bgG + YB * bgB;
          bu = UR * bgR + UG * bgG + UB * bgB;
          bv = VR * bgR + VG * bgG + VB * bgB;
        } else {
          const fgIdx = lookupNearestPaletteIndex(
            quantizer,
            clampByte(Math.round(fgRopt)),
            clampByte(Math.round(fgGopt)),
            clampByte(Math.round(fgBopt))
          );
          const bgIdx = lookupNearestPaletteIndex(
            quantizer,
            clampByte(Math.round(bgRopt)),
            clampByte(Math.round(bgGopt)),
            clampByte(Math.round(bgBopt))
          );
          if (fgIdx === bgIdx) continue;
          fgAbgr = quantizer.abgr[fgIdx];
          bgAbgr = quantizer.abgr[bgIdx];
          fgR = quantizer.rgb[fgIdx * 3];
          fgG = quantizer.rgb[fgIdx * 3 + 1];
          fgB = quantizer.rgb[fgIdx * 3 + 2];
          bgR = quantizer.rgb[bgIdx * 3];
          bgG = quantizer.rgb[bgIdx * 3 + 1];
          bgB = quantizer.rgb[bgIdx * 3 + 2];
          fy = quantizer.yuv[fgIdx * 3];
          fu = quantizer.yuv[fgIdx * 3 + 1];
          fv = quantizer.yuv[fgIdx * 3 + 2];
          by = quantizer.yuv[bgIdx * 3];
          bu = quantizer.yuv[bgIdx * 3 + 1];
          bv = quantizer.yuv[bgIdx * 3 + 2];
        }

        const c1y = YR * c1r + YG * c1g + YB * c1b;
        const c1u = UR * c1r + UG * c1g + UB * c1b;
        const c1v = VR * c1r + VG * c1g + VB * c1b;
        const dy = fy - by;
        const du = fu - bu;
        const dv = fv - bv;

        const err =
          128 * (by * by + bu * bu + bv * bv) +
          w2 * (dy * dy + du * du + dv * dv) +
          2 * w1 * (by * dy + bu * du + bv * dv) -
          2 * (by * c0y + bu * c0u + bv * c0v) -
          2 * (dy * c1y + du * c1u + dv * c1v) +
          PARTIAL_TIER_PEN[idx] * cellEnergy;

        if (err < bestErr) {
          bestErr = err;
          bestCh = ch;
          bestFgAbgr = fgAbgr;
          bestBgAbgr = bgAbgr;
          const alpha = PARTIAL_ONES[idx] / 128;
          bestRenR = alpha * fgR + (1 - alpha) * bgR;
          bestRenG = alpha * fgG + (1 - alpha) * bgG;
          bestRenB = alpha * fgB + (1 - alpha) * bgB;
          winnerIsShade = false;
        }
      }

      charBuf[cellIdx] = bestCh;
      fgBuf[cellIdx] = bestFgAbgr;
      bgBuf[cellIdx] = bestBgAbgr;

      if (useDither) {
        // Full smooth error diffusion across optical shade cells; suppress diffusion across
        // high-contrast chromatic vector edges (e.g. yellow roads on white relief) to prevent hue bleed
        const edgeDamp = winnerIsShade ? ditherStr : spread > 55 ? 0 : 0.35;
        if (edgeDamp > 0) {
          const errIn = winnerIsShade ? 0.72 : 0.25;
          const dir = serpentineRev ? -1 : 1;
          const dr = (avgR + er * errIn - bestRenR) * edgeDamp;
          const dg = (avgG + eg * errIn - bestRenG) * edgeDamp;
          const db = (avgB + eb * errIn - bestRenB) * edgeDamp;
          errCurR[eCol + dir] += dr * 0.4375;
          errCurG[eCol + dir] += dg * 0.4375;
          errCurB[eCol + dir] += db * 0.4375;
          errNxtR[eCol - dir] += dr * 0.1875;
          errNxtG[eCol - dir] += dg * 0.1875;
          errNxtB[eCol - dir] += db * 0.1875;
          errNxtR[eCol] += dr * 0.3125;
          errNxtG[eCol] += dg * 0.3125;
          errNxtB[eCol] += db * 0.3125;
          errNxtR[eCol + dir] += dr * 0.0625;
          errNxtG[eCol + dir] += dg * 0.0625;
          errNxtB[eCol + dir] += db * 0.0625;
        }
      }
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
