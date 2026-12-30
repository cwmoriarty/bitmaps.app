import type { Map as MapLibreMap } from 'maplibre-gl';
import type { ColorScheme } from './theme';
import type { LngLat, MapStylePreset, RouteResult } from '../types/map';
import { fetchTerrariumTile, lngLatToTileFrac, sampleCachedElevationMeters } from './elevation';

const patternCache = new Map<string, HTMLCanvasElement>();

let waterMaskCanvas: HTMLCanvasElement | null = null;
let parkMaskCanvas: HTMLCanvasElement | null = null;
let scratchCanvas: HTMLCanvasElement | null = null;
let innerScratchCanvas: HTMLCanvasElement | null = null;

/** Releases full-viewport offscreen canvases when leaving drafting modes (~40-60 MB freed on retina/mobile). */
export function releaseDraftingBuffers(): void {
  for (const c of [waterMaskCanvas, parkMaskCanvas, scratchCanvas, innerScratchCanvas]) {
    if (c) {
      c.width = 0;
      c.height = 0;
    }
  }
  waterMaskCanvas = null;
  parkMaskCanvas = null;
  scratchCanvas = null;
  innerScratchCanvas = null;
}

function ensureOffscreen(
  current: HTMLCanvasElement | null,
  w: number,
  h: number
): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = current ?? document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return [c, c.getContext('2d')];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/** Deterministic world-space hash so hand-drawn ink wobble stays locked to Earth (zero shimmer!) */
function hashGeo(lng: number, lat: number, salt = 0): number {
  const xi = Math.round(lng * 100000);
  const yi = Math.round(lat * 100000);
  let h = (xi * 374761393 + yi * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function makePatternTile(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): HTMLCanvasElement {
  const existing = patternCache.get(key);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, w, h);
  patternCache.set(key, c);
  return c;
}

function fillWrappedRadial(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  r: number,
  innerColor: string
): void {
  for (let dy = -h; dy <= h; dy += h) {
    if (y + dy + r < 0 || y + dy - r > h) continue;
    for (let dx = -w; dx <= w; dx += w) {
      if (x + dx + r < 0 || x + dx - r > w) continue;
      const g = ctx.createRadialGradient(x + dx, y + dy, 2, x + dx, y + dy, r);
      g.addColorStop(0, innerColor);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
}

function strokeWrappedSegment(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  ex: number,
  ey: number
): void {
  const minDx = Math.min(0, ex);
  const maxDx = Math.max(0, ex);
  const minDy = Math.min(0, ey);
  const maxDy = Math.max(0, ey);
  for (let dy = -h; dy <= h; dy += h) {
    const y0 = y + dy;
    if (y0 + maxDy < 0 || y0 + minDy > h) continue;
    for (let dx = -w; dx <= w; dx += w) {
      const x0 = x + dx;
      if (x0 + maxDx < 0 || x0 + minDx > w) continue;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + ex, y0 + ey);
      ctx.stroke();
    }
  }
}

function fillWrappedDot(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  rad: number
): void {
  for (let dy = -h; dy <= h; dy += h) {
    if (y + dy + rad < 0 || y + dy - rad > h) continue;
    for (let dx = -w; dx <= w; dx += w) {
      if (x + dx + rad < 0 || x + dx - rad > w) continue;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Integer toroidal hash in [0, 1) — mathematically seamless modulo `period` */
function hashTile2D(ix: number, iy: number, period: number, seed: number): number {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** C2-continuous periodic 2D value noise on [0, 1)^2 with exact integer period */
function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
  const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
  const n00 = hashTile2D(x0, y0, period, seed);
  const n10 = hashTile2D(x0 + 1, y0, period, seed);
  const n01 = hashTile2D(x0, y0 + 1, period, seed);
  const n11 = hashTile2D(x0 + 1, y0 + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/** Seamless multi-octave periodic fBM in [0, 1] */
function periodicFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
  persistence = 0.54
): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicValueNoise(u, v, p, seed + o * 97) * amp;
    norm += amp;
    amp *= persistence;
    p *= 2;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/**
 * Generates a mathematically seamless periodic watercolor pigment wash tile
 * with domain-warped wet-on-wet organic blooms and subtle mineral pigment granulation.
 */
function buildSeamlessWatercolorWashTile(
  key: string,
  size: number,
  seed: number,
  palette: {
    base: readonly [number, number, number];
    dark: readonly [number, number, number];
    light: readonly [number, number, number];
    warm: readonly [number, number, number];
    alpha?: number;
    basePeriod?: number;
    granulation?: number;
  }
): HTMLCanvasElement {
  return makePatternTile(key, size, size, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    const baseP = palette.basePeriod ?? 4;
    const gran = palette.granulation ?? 0.14;
    const fixedAlpha = palette.alpha;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        // Domain-warped periodic coordinates so pigment flows organically instead of grid-aligned blobs
        const wx = (periodicFbm(u, v, baseP, 2, seed + 13, 0.5) - 0.5) * 0.14;
        const wy = (periodicFbm(u, v, baseP, 2, seed + 53, 0.5) - 0.5) * 0.14;
        const uw = u + wx;
        const vw = v + wy;

        const wash = periodicFbm(uw, vw, baseP, 4, seed + 101, 0.55);
        const bloom = periodicFbm(uw, vw, baseP * 2, 3, seed + 227, 0.5);
        // Fine mineral pigment granulation settling into cold-press paper valleys
        const grain = periodicValueNoise(u, v, Math.round(size / 4), seed + 409) * 0.65 +
          periodicValueNoise(u, v, Math.round(size / 2), seed + 521) * 0.35;

        // Subtle watercolor backrun/cauliflower ridge where wash crosses mid-contour
        const edgeBand = Math.max(0, 1 - Math.abs(wash - 0.54) * 7.5) * 0.18;

        let r = palette.base[0];
        let g = palette.base[1];
        let b = palette.base[2];

        // Dark pigment pooling vs translucent paper-glow highlights
        const darkT = Math.max(0, Math.min(1, (0.52 - wash) * 1.65 + edgeBand));
        const lightT = Math.max(0, Math.min(1, (wash - 0.52) * 1.55));
        const warmT = Math.max(0, Math.min(1, (bloom - 0.54) * 1.25));

        r += (palette.dark[0] - r) * darkT + (palette.light[0] - r) * lightT + (palette.warm[0] - r) * warmT * 0.45;
        g += (palette.dark[1] - g) * darkT + (palette.light[1] - g) * lightT + (palette.warm[1] - g) * warmT * 0.45;
        b += (palette.dark[2] - b) * darkT + (palette.light[2] - b) * lightT + (palette.warm[2] - b) * warmT * 0.45;

        // Subtle granulation modulation (keeps dark areas gently textured like real watercolor)
        const granShift = (grain - 0.5) * 2 * gran * 28;
        const idx = (y * w + x) * 4;
        data[idx] = clampByte(r + granShift);
        data[idx + 1] = clampByte(g + granShift);
        data[idx + 2] = clampByte(b + granShift);
        data[idx + 3] = fixedAlpha !== undefined ? clampByte(fixedAlpha * 255) : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

function getPaperTextureTile(preset: MapStylePreset): HTMLCanvasElement {
  const key = `paper:${preset}`;

  if (preset === 'realmatlas') {
    return makePatternTile(key, 256, 256, (ctx, w, h) => {
      const rand = seededRand(0x3e1a9d);
      for (let i = 0; i < 64; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 16 + rand() * 54;
        const alpha = 0.05 + rand() * 0.06;
        fillWrappedRadial(ctx, w, h, x, y, r, `rgba(138, 86, 30, ${alpha.toFixed(4)})`);
      }
      for (let i = 0; i < 1100; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const len = 3 + rand() * 14;
        const ang = (rand() - 0.5) * 1.1;
        const ex = Math.cos(ang) * len;
        const ey = Math.sin(ang) * len;
        ctx.strokeStyle = `rgba(92, 54, 18, ${(0.042 + rand() * 0.055).toFixed(4)})`;
        ctx.lineWidth = 0.65;
        strokeWrappedSegment(ctx, w, h, x, y, ex, ey);
      }
      for (let i = 0; i < 320; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const rad = 0.5 + rand() * 1.4;
        ctx.fillStyle = `rgba(104, 58, 18, ${(0.055 + rand() * 0.085).toFixed(4)})`;
        fillWrappedDot(ctx, w, h, x, y, rad);
      }
    });
  }

  if (preset === 'parchment') {
    return makePatternTile(key, 256, 256, (ctx, w, h) => {
      const rand = seededRand(0x50a1c4);
      // Warm mottled calfskin vellum base blotches (toroidally wrapped for zero tile seams)
      for (let i = 0; i < 48; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 18 + rand() * 48;
        const alpha = 0.045 + rand() * 0.06;
        fillWrappedRadial(ctx, w, h, x, y, r, `rgba(150, 102, 40, ${alpha.toFixed(4)})`);
      }
      // Fine rag fibers (toroidally wrapped across tile edges)
      for (let i = 0; i < 950; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const len = 3 + rand() * 16;
        const ang = (rand() - 0.5) * 0.9;
        ctx.strokeStyle = `rgba(104, 68, 28, ${(0.038 + rand() * 0.055).toFixed(4)})`;
        ctx.lineWidth = 0.65;
        strokeWrappedSegment(ctx, w, h, x, y, Math.cos(ang) * len, Math.sin(ang) * len);
      }
      // Subtle antiquarian foxing specks (toroidally wrapped)
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = `rgba(116, 72, 24, ${(0.045 + rand() * 0.065).toFixed(4)})`;
        fillWrappedDot(ctx, w, h, rand() * w, rand() * h, 0.5 + rand() * 1.4);
      }
    });
  }

  if (preset === 'watercolor') {
    // True seamless 256x256 300gsm cold-press cotton paper micro-tooth via directional periodic heightfield
    return makePatternTile(key, 256, 256, (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      const data = img.data;
      const heightField = new Float32Array(w * h);

      for (let y = 0; y < h; y++) {
        const v = y / h;
        for (let x = 0; x < w; x++) {
          const u = x / w;
          // Organic cold-press cotton felt tooth (fine + medium dimples + faint warm deckle variation)
          const tooth =
            periodicValueNoise(u, v, 64, 0x71a1) * 0.45 +
            periodicValueNoise(u, v, 32, 0x71a2) * 0.35 +
            periodicValueNoise(u, v, 16, 0x71a3) * 0.20;
          const fiberH = periodicValueNoise(u, v * 3.0, 24, 0x71a4) * 0.14;
          heightField[y * w + x] = tooth + fiberH;
        }
      }

      for (let y = 0; y < h; y++) {
        const ym = (y - 1 + h) % h;
        const yp = (y + 1) % h;
        for (let x = 0; x < w; x++) {
          const xm = (x - 1 + w) % w;
          const xp = (x + 1) % w;
          // Directional raking light from upper-left reveals genuine tactile paper tooth without polka-dot artifacts
          const gx = heightField[y * w + xp] - heightField[y * w + xm];
          const gy = heightField[yp * w + x] - heightField[ym * w + x];
          const slope = (gx + gy) * 1.45;
          const idx = (y * w + x) * 4;
          if (slope >= 0) {
            data[idx] = 255;
            data[idx + 1] = 252;
            data[idx + 2] = 244;
            data[idx + 3] = clampByte(Math.min(0.085, slope * 0.18) * 255);
          } else {
            data[idx] = 104;
            data[idx + 1] = 90;
            data[idx + 2] = 74;
            data[idx + 3] = clampByte(Math.min(0.085, -slope * 0.20) * 255);
          }
        }
      }
      ctx.putImageData(img, 0, 0);
    });
  }

  if (preset === 'blueprint') {
    return makePatternTile(key, 256, 256, (ctx, w, h) => {
      const rand = seededRand(0xb10e97);
      // Prussian cyanotype chemical exposure wash clouds (toroidally wrapped)
      for (let i = 0; i < 36; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 20 + rand() * 52;
        fillWrappedRadial(
          ctx,
          w,
          h,
          x,
          y,
          r,
          i % 2 === 0 ? 'rgba(145, 212, 255, 0.05)' : 'rgba(2, 14, 38, 0.095)'
        );
      }
      for (let i = 0; i < 650; i++) {
        ctx.fillStyle =
          i % 2 === 0 ? 'rgba(200, 236, 255, 0.036)' : 'rgba(2, 12, 34, 0.06)';
        ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
      }
    });
  }

  if (preset === 'ukiyoe') {
    // Handmade Japanese mulberry washi paper with organic criss-cross bast fibers
    return makePatternTile(key, 256, 256, (ctx, w, h) => {
      const rand = seededRand(0xe0071e);
      for (let i = 0; i < 36; i++) {
        fillWrappedRadial(
          ctx,
          w,
          h,
          rand() * w,
          rand() * h,
          20 + rand() * 52,
          i % 2 === 0 ? 'rgba(214, 192, 148, 0.065)' : 'rgba(255, 250, 236, 0.07)'
        );
      }
      for (let i = 0; i < 780; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const len = 6 + rand() * 22;
        const ang = rand() * Math.PI;
        ctx.strokeStyle =
          i % 3 === 0 ? 'rgba(255, 252, 242, 0.16)' : 'rgba(136, 112, 74, 0.055)';
        ctx.lineWidth = 0.7;
        strokeWrappedSegment(ctx, w, h, x, y, Math.cos(ang) * len, Math.sin(ang) * len);
      }
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = 'rgba(110, 86, 52, 0.05)';
        fillWrappedDot(ctx, w, h, rand() * w, rand() * h, 0.6 + rand() * 0.9);
      }
    });
  }

  if (preset === 'charcoal') {
    // Toned warm-gray Ingres laid drawing paper with fine horizontal ribs and charcoal tooth
    return makePatternTile(key, 192, 192, (ctx, w, h) => {
      const rand = seededRand(0xc4a1c0);
      ctx.strokeStyle = 'rgba(40, 38, 34, 0.065)';
      ctx.lineWidth = 1;
      for (let y = 0; y < h; y += 3) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 253, 246, 0.075)';
      for (let x = 16; x < w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
        ctx.stroke();
      }
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle =
          i % 3 === 0 ? 'rgba(255, 253, 248, 0.06)' : 'rgba(28, 26, 24, 0.055)';
        fillWrappedDot(ctx, w, h, rand() * w, rand() * h, 0.5 + rand() * 0.9);
      }
    });
  }

  if (preset === 'risograph') {
    // Uncoated cream riso newsprint grain with faint soy-ink speckling
    return makePatternTile(key, 192, 192, (ctx, w, h) => {
      const rand = seededRand(0x21506a);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle =
          i % 4 === 0 ? 'rgba(255, 255, 255, 0.08)' : 'rgba(72, 62, 46, 0.045)';
        ctx.fillRect(rand() * w, rand() * h, 1.3, 1.3);
      }
      for (let i = 0; i < 42; i++) {
        ctx.fillStyle =
          i % 2 === 0 ? 'rgba(232, 56, 80, 0.032)' : 'rgba(27, 82, 168, 0.032)';
        fillWrappedDot(ctx, w, h, rand() * w, rand() * h, 0.7 + rand() * 0.9);
      }
    });
  }

  // Woodcut: 16th-century hand-laid ivory rag paper with horizontal wire lines + vertical chain lines
  return makePatternTile(key, 192, 192, (ctx, w, h) => {
    const rand = seededRand(0x300dc7);
    ctx.strokeStyle = 'rgba(64, 52, 36, 0.07)';
    ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 4) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(64, 52, 36, 0.10)';
    for (let x = 24; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = 'rgba(24, 18, 12, 0.05)';
      fillWrappedDot(ctx, w, h, rand() * w, rand() * h, 0.7);
    }
  });
}

/**
 * Secondary prime-sized (257x257) seamless watercolor pigment cloud layer.
 * Combined with the 384x384 primary wash (gcd(384, 257) = 1), the repeat period
 * expands to 98,688 x 98,688 px so large lakes and forests show zero perceptible tiling.
 */
function getWatercolorSecondaryWash(kind: 'water' | 'park'): HTMLCanvasElement {
  const key = `wc-mod:${kind}`;
  if (kind === 'water') {
    return buildSeamlessWatercolorWashTile(key, 257, 0x9183, {
      base: [152, 194, 214],
      dark: [64, 114, 152],
      light: [216, 236, 245],
      warm: [112, 166, 188],
      basePeriod: 3,
      granulation: 0.07,
    });
  }
  return buildSeamlessWatercolorWashTile(key, 257, 0x6247, {
    base: [192, 212, 166],
    dark: [108, 146, 86],
    light: [232, 238, 196],
    warm: [196, 198, 122],
    basePeriod: 3,
    granulation: 0.07,
  });
}

/** Procedural fill pattern for water interiors (woodcut carved waves, blueprint 45° hatch, parchment stipple, watercolor pigment clouds) */
function getWaterFillPattern(preset: MapStylePreset): HTMLCanvasElement {
  const key = `waterpat:${preset}`;

  if (preset === 'woodcut') {
    return makePatternTile(key, 64, 24, (ctx, w, h) => {
      ctx.fillStyle = '#efe6d2';
      ctx.fillRect(0, 0, w, h);
      // Iconic 16th-century carved horizontal undulating woodblock burin water lines
      ctx.strokeStyle = '#181410';
      for (let row = 0; row < 4; row++) {
        const baseY = row * 6 + 3;
        ctx.lineWidth = row % 2 === 0 ? 1.6 : 1.05;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const wy = baseY + Math.sin(((x + row * 11) / w) * Math.PI * 2) * 1.5;
          if (x === 0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
    });
  }

  if (preset === 'blueprint') {
    return makePatternTile(key, 24, 24, (ctx, w, h) => {
      ctx.fillStyle = '#082c5c';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(205, 236, 255, 0.44)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = -h; i < w + h; i += 6) {
        ctx.moveTo(i, h);
        ctx.lineTo(i + h, 0);
      }
      ctx.stroke();
    });
  }

  if (preset === 'watercolor') {
    return buildSeamlessWatercolorWashTile(key, 384, 0x4a7e, {
      base: [132, 174, 198],
      dark: [74, 118, 152],
      light: [190, 218, 232],
      warm: [104, 154, 178],
      basePeriod: 4,
      granulation: 0.14,
    });
  }

  if (preset === 'ukiyoe') {
    // Edo Bero-ai (Prussian blue) woodblock sea with traditional concentric seigaiha wave scallops
    return makePatternTile(key, 48, 28, (ctx, w, h) => {
      ctx.fillStyle = '#245c8a';
      ctx.fillRect(0, 0, w, h);
      const drawArcSet = (cx: number, cy: number) => {
        ctx.fillStyle = '#2e6c9c';
        ctx.beginPath();
        ctx.arc(cx, cy, 13, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(238, 242, 232, 0.38)';
        ctx.lineWidth = 0.95;
        for (const r of [12.5, 8.8, 5.2]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, Math.PI * 1.06, -Math.PI * 0.06);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(18, 42, 68, 0.55)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(cx, cy, 13.5, Math.PI, 0);
        ctx.stroke();
      };
      for (const row of [-1, 0, 1, 2]) {
        const y = row * 14 + 14;
        const xOff = (row & 1) ? 24 : 0;
        for (const col of [-1, 0, 1, 2]) {
          drawArcSet(col * 24 + xOff, y);
        }
      }
    });
  }

  if (preset === 'charcoal') {
    // Smudged 4B charcoal wash water with soft horizontal graphite rubbing strokes
    return makePatternTile(key, 128, 64, (ctx, w, h) => {
      const rand = seededRand(0xc4a991);
      ctx.fillStyle = '#a4a6a2';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 24; i++) {
        fillWrappedRadial(
          ctx,
          w,
          h,
          rand() * w,
          rand() * h,
          14 + rand() * 28,
          i % 2 === 0 ? 'rgba(64, 64, 62, 0.14)' : 'rgba(222, 220, 212, 0.14)'
        );
      }
      ctx.lineWidth = 0.85;
      for (let i = 0; i < 140; i++) {
        const y = rand() * h;
        const x = rand() * w;
        const len = 10 + rand() * 26;
        ctx.strokeStyle =
          i % 5 === 0 ? 'rgba(246, 244, 238, 0.24)' : 'rgba(42, 42, 40, 0.18)';
        strokeWrappedSegment(ctx, w, h, x, y, len, (rand() - 0.5) * 1.4);
      }
    });
  }

  if (preset === 'risograph') {
    // Angled Cobalt-Blue Risograph halftone dot screen on cream newsprint
    return makePatternTile(key, 16, 16, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(27, 82, 168, 0.18)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(27, 82, 168, 0.54)';
      const dots = [
        [2, 2], [10, 2],
        [6, 6], [14, 6],
        [2, 10], [10, 10],
        [6, 14], [14, 14],
      ];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, 1.85, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  // Realm Atlas: aged cream vellum sea with fine antique wave-crest flicks (coastal ripples hug shore separately)
  if (preset === 'realmatlas') {
    return makePatternTile(key, 160, 64, (ctx, w, h) => {
      const rand = seededRand(0x5ea911);
      ctx.fillStyle = '#e5d6b0';
      ctx.fillRect(0, 0, w, h);
      // Warm mottled sea-parchment aging
      for (let i = 0; i < 14; i++) {
        fillWrappedRadial(
          ctx,
          w,
          h,
          rand() * w,
          rand() * h,
          18 + rand() * 34,
          i % 2 === 0 ? 'rgba(148, 114, 64, 0.065)' : 'rgba(248, 238, 206, 0.09)'
        );
      }
      // Sparse delicate Tolkien-style triple wave flicks in open water
      ctx.strokeStyle = 'rgba(56, 34, 16, 0.24)';
      ctx.lineWidth = 0.72;
      for (let row = 0; row < 5; row++) {
        const baseY = row * 13 + 7;
        for (let k = 0; k < 2; k++) {
          const x0 = ((k * 0.5 + row * 0.29) * w + rand() * 18) % w;
          const span = 18 + rand() * 12;
          for (const dx of [-w, 0, w]) {
            const sx = x0 + dx;
            if (sx + span < 0 || sx > w) continue;
            ctx.beginPath();
            ctx.moveTo(sx, baseY);
            ctx.quadraticCurveTo(sx + span * 0.25, baseY - 1.5, sx + span * 0.5, baseY);
            ctx.quadraticCurveTo(sx + span * 0.75, baseY - 1.5, sx + span, baseY);
            ctx.stroke();
          }
        }
      }
    });
  }

  // Parchment: antique verdigris wash with staggered copperplate horizontal stipple dashes
  return makePatternTile(key, 128, 36, (ctx, w, h) => {
    const rand = seededRand(0x5ea222);
    ctx.fillStyle = '#cbd6cc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(74, 58, 38, 0.20)';
    ctx.lineWidth = 0.7;
    for (let row = 0; row < 6; row++) {
      const y = row * 6 + 3.5;
      let x = (row * 23) % 32;
      while (x < w) {
        const dash = 14 + rand() * 18;
        strokeWrappedSegment(ctx, w, h, x, y, dash, 0);
        x += dash + 10 + rand() * 16;
      }
    }
  });
}

/** Procedural fill pattern for parks/woods */
function getParkFillPattern(preset: MapStylePreset): HTMLCanvasElement {
  const key = `parkpat:${preset}`;

  if (preset === 'woodcut') {
    return makePatternTile(key, 160, 160, (ctx, w, h) => {
      const rand = seededRand(0x300d77);
      ctx.fillStyle = '#e7ddc4';
      ctx.fillRect(0, 0, w, h);
      const wrappedDist = (x1: number, y1: number, x2: number, y2: number): number => {
        let dx = Math.abs(x1 - x2);
        let dy = Math.abs(y1 - y2);
        if (dx > w * 0.5) dx = w - dx;
        if (dy > h * 0.5) dy = h - dy;
        return Math.hypot(dx, dy);
      };
      const trees: Array<[number, number, number]> = [];
      for (let attempt = 0; attempt < 260 && trees.length < 44; attempt++) {
        const tx = rand() * w;
        const ty = rand() * h;
        const r = 3.0 + rand() * 1.4;
        if (trees.some(([ox, oy, or]) => wrappedDist(tx, ty, ox, oy) < (r + or) * 2.1)) continue;
        trees.push([tx, ty, r]);
      }
      trees.sort((a, b) => a[1] - b[1]);
      ctx.strokeStyle = '#1b1712';
      ctx.lineWidth = 1.1;
      for (const [tx, ty, r] of trees) {
        for (const dy of [-h, 0, h]) {
          for (const dx of [-w, 0, w]) {
            const x = tx + dx;
            const y = ty + dy;
            if (x + r * 2 < 0 || x - r * 2 > w || y + r * 2.5 < 0 || y - r * 2.5 > h) continue;
            ctx.beginPath();
            ctx.moveTo(x, y + r * 1.1);
            ctx.lineTo(x, y - r * 0.5);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x, y - r * 1.1, r, Math.PI * 0.85, Math.PI * 2.15);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x - r, y + r * 1.1);
            ctx.lineTo(x + r, y + r * 1.1);
            ctx.stroke();
          }
        }
      }
    });
  }

  if (preset === 'blueprint') {
    return makePatternTile(key, 20, 20, (ctx, w, h) => {
      ctx.fillStyle = '#144c8c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(210, 238, 255, 0.45)';
      ctx.fillRect(4, 4, 1.4, 1.4);
      ctx.fillRect(14, 14, 1.4, 1.4);
      ctx.strokeStyle = 'rgba(200, 232, 255, 0.30)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(10, 10, 3.5, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  if (preset === 'watercolor') {
    const baseTile = buildSeamlessWatercolorWashTile(key, 384, 0x3a91, {
      base: [168, 194, 144],
      dark: [106, 142, 86],
      light: [212, 224, 178],
      warm: [184, 194, 118],
      basePeriod: 4,
      granulation: 0.13,
    });
    // Add delicate toroidally-wrapped botanical brush flecks (Poisson-spaced, zero edge clipping!)
    const ctx = baseTile.getContext('2d');
    if (ctx) {
      const w = baseTile.width;
      const h = baseTile.height;
      const rand = seededRand(0x3a9155);
      const wrappedDist = (x1: number, y1: number, x2: number, y2: number): number => {
        let dx = Math.abs(x1 - x2);
        let dy = Math.abs(y1 - y2);
        if (dx > w * 0.5) dx = w - dx;
        if (dy > h * 0.5) dy = h - dy;
        return Math.hypot(dx, dy);
      };
      const wisps: Array<[number, number, number, number]> = [];
      for (let i = 0; i < 180 && wisps.length < 36; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 4.5 + rand() * 4.5;
        if (wisps.some(([ox, oy, or]) => wrappedDist(x, y, ox, oy) < (r + or) * 2.4)) continue;
        wisps.push([x, y, r, rand() * Math.PI * 2]);
      }
      ctx.strokeStyle = 'rgba(54, 82, 42, 0.17)';
      ctx.lineWidth = 0.85;
      ctx.lineCap = 'round';
      for (const [wx, wy, r, startAng] of wisps) {
        for (const dy of [-h, 0, h]) {
          for (const dx of [-w, 0, w]) {
            const tx = wx + dx;
            const ty = wy + dy;
            if (tx + r + 2 < 0 || tx - r - 2 > w || ty + r + 2 < 0 || ty - r - 2 > h) continue;
            ctx.beginPath();
            ctx.arc(tx, ty, r, startAng, startAng + Math.PI * 1.15);
            ctx.stroke();
          }
        }
      }
    }
    return baseTile;
  }

  if (preset === 'ukiyoe') {
    // Edo pine-moss bokashi wash with stylized sumi-inked cedar & maple canopies
    return makePatternTile(key, 144, 144, (ctx, w, h) => {
      const rand = seededRand(0xe00f07);
      ctx.fillStyle = '#7ea074';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        fillWrappedRadial(
          ctx,
          w,
          h,
          rand() * w,
          rand() * h,
          18 + rand() * 34,
          i % 2 === 0 ? 'rgba(46, 86, 56, 0.22)' : 'rgba(182, 206, 148, 0.20)'
        );
      }
      ctx.strokeStyle = 'rgba(24, 30, 24, 0.65)';
      ctx.lineWidth = 1.0;
      for (let i = 0; i < 28; i++) {
        const tx = rand() * w;
        const ty = rand() * h;
        const r = 4.2 + rand() * 2.4;
        for (const dy of [-h, 0, h]) {
          for (const dx of [-w, 0, w]) {
            const x = tx + dx;
            const y = ty + dy;
            if (x + 12 < 0 || x - 12 > w || y + 12 < 0 || y - 12 > h) continue;
            // Stylized flat-layered Japanese pine boughs
            ctx.fillStyle = '#537b50';
            ctx.beginPath();
            ctx.ellipse(x, y - r * 0.45, r * 1.15, r * 0.55, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x, y + r * 0.1);
            ctx.lineTo(x, y + r * 0.9);
            ctx.stroke();
          }
        }
      }
    });
  }

  if (preset === 'charcoal') {
    // Loose diagonal 2B graphite foliage shading on toned rag paper
    return makePatternTile(key, 128, 128, (ctx, w, h) => {
      const rand = seededRand(0xc4a442);
      ctx.fillStyle = '#bfc1b6';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 18; i++) {
        fillWrappedRadial(
          ctx,
          w,
          h,
          rand() * w,
          rand() * h,
          14 + rand() * 26,
          i % 2 === 0 ? 'rgba(62, 66, 58, 0.14)' : 'rgba(235, 234, 224, 0.12)'
        );
      }
      ctx.strokeStyle = 'rgba(44, 44, 40, 0.28)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 180; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const len = 5 + rand() * 11;
        const ang = -Math.PI * 0.3 + (rand() - 0.5) * 0.35;
        strokeWrappedSegment(ctx, w, h, x, y, Math.cos(ang) * len, Math.sin(ang) * len);
      }
    });
  }

  if (preset === 'risograph') {
    // Riso Hunter-Green angled halftone dot screen
    return makePatternTile(key, 16, 16, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(29, 138, 94, 0.16)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(29, 138, 94, 0.58)';
      const dots = [
        [4, 2], [12, 2],
        [0, 6], [8, 6], [16, 6],
        [4, 10], [12, 10],
        [0, 14], [8, 14], [16, 14],
      ];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, 1.75, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  // Realm Atlas: authentic Tolkien Mirkwood/Fangorn dense billowing hand-inked canopy groves
  if (preset === 'realmatlas') {
    return makePatternTile(key, 192, 192, (ctx, w, h) => {
      const rand = seededRand(0x4f07e5);
      ctx.fillStyle = '#e7d9b2';
      ctx.fillRect(0, 0, w, h);

      // Warm sepia-olive under-wash blotches
      for (let i = 0; i < 18; i++) {
        fillWrappedRadial(
          ctx,
          w,
          h,
          rand() * w,
          rand() * h,
          20 + rand() * 32,
          i % 2 === 0 ? 'rgba(136, 118, 66, 0.14)' : 'rgba(226, 208, 160, 0.18)'
        );
      }

      // Draw clustered multi-lobe billowing tree canopies (classic Tolkien connected clump silhouette)
      const wrappedDist = (x1: number, y1: number, x2: number, y2: number): number => {
        let dx = Math.abs(x1 - x2);
        let dy = Math.abs(y1 - y2);
        if (dx > w * 0.5) dx = w - dx;
        if (dy > h * 0.5) dy = h - dy;
        return Math.hypot(dx, dy);
      };

      const groves: Array<{ x: number; y: number; r: number; pine: boolean }> = [];
      for (let attempt = 0; attempt < 340 && groves.length < 62; attempt++) {
        const x = rand() * w;
        const y = rand() * h;
        const pine = rand() < 0.24;
        const r = pine ? 3.5 + rand() * 2.0 : 4.2 + rand() * 2.5;
        if (groves.some((t) => wrappedDist(x, y, t.x, t.y) < (t.r + r) * 1.05)) continue;
        groves.push({ x, y, r, pine });
      }
      groves.sort((a, b) => a.y - b.y);

      const drawTolkienTree = (tx: number, ty: number, r: number, pine: boolean) => {
        ctx.strokeStyle = '#2d1a0c';
        if (pine) {
          const ph = r * 2.35;
          ctx.fillStyle = '#d6c89a';
          ctx.beginPath();
          ctx.moveTo(tx, ty - ph);
          ctx.lineTo(tx + r * 0.9, ty + r * 0.35);
          ctx.lineTo(tx - r * 0.9, ty + r * 0.35);
          ctx.closePath();
          ctx.fill();
          // Shaded east slope of fir
          ctx.fillStyle = 'rgba(72, 48, 22, 0.24)';
          ctx.beginPath();
          ctx.moveTo(tx, ty - ph);
          ctx.lineTo(tx + r * 0.9, ty + r * 0.35);
          ctx.lineTo(tx + r * 0.1, ty + r * 0.35);
          ctx.closePath();
          ctx.fill();
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(tx - r * 0.9, ty + r * 0.35);
          ctx.lineTo(tx, ty - ph);
          ctx.lineTo(tx + r * 0.9, ty + r * 0.35);
          ctx.moveTo(tx, ty + r * 0.35);
          ctx.lineTo(tx, ty + r * 0.95);
          ctx.stroke();
        } else {
          // Billowing Tolkien deciduous canopy cloud with crisp sunlit top-left & cross-hatched right shade
          ctx.fillStyle = '#dfd0a4';
          ctx.beginPath();
          ctx.arc(tx, ty - r * 0.35, r, 0, Math.PI * 2);
          ctx.arc(tx - r * 0.55, ty - r * 0.12, r * 0.65, 0, Math.PI * 2);
          ctx.arc(tx + r * 0.55, ty - r * 0.08, r * 0.68, 0, Math.PI * 2);
          ctx.fill();

          // East-side hatched shadow inside crown
          ctx.lineWidth = 0.65;
          ctx.strokeStyle = 'rgba(48, 28, 12, 0.45)';
          ctx.beginPath();
          ctx.moveTo(tx + r * 0.18, ty - r * 0.95);
          ctx.lineTo(tx + r * 0.85, ty - r * 0.22);
          ctx.moveTo(tx + r * 0.05, ty - r * 0.52);
          ctx.lineTo(tx + r * 0.72, ty + r * 0.18);
          ctx.moveTo(tx + r * 0.28, ty - r * 0.12);
          ctx.lineTo(tx + r * 0.55, ty + r * 0.32);
          ctx.stroke();

          // Scalloped ink upper-crown & tiny dark trunk base
          ctx.strokeStyle = '#2d1a0c';
          ctx.lineWidth = 0.95;
          ctx.beginPath();
          ctx.arc(tx, ty - r * 0.35, r, Math.PI * 1.05, Math.PI * 1.98);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(tx - r * 0.55, ty - r * 0.12, r * 0.65, Math.PI * 0.75, Math.PI * 1.48);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(tx + r * 0.55, ty - r * 0.08, r * 0.68, -Math.PI * 0.38, Math.PI * 0.35);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(tx, ty + r * 0.42);
          ctx.lineTo(tx, ty + r * 1.1);
          ctx.moveTo(tx - r * 0.55, ty + r * 1.1);
          ctx.lineTo(tx + r * 0.55, ty + r * 1.1);
          ctx.stroke();
        }
      };

      for (const t of groves) {
        const pad = t.r * 2.8;
        for (const dy of [-h, 0, h]) {
          for (const dx of [-w, 0, w]) {
            const tx = t.x + dx;
            const ty = t.y + dy;
            if (tx + pad < 0 || tx - pad > w || ty + pad < 0 || ty - pad > h) continue;
            drawTolkienTree(tx, ty, t.r, t.pine);
          }
        }
      }
    });
  }

  // Parchment: seamless 192×192 olive-buff wash with organically scattered engraved deciduous grove tufts
  return makePatternTile(key, 192, 192, (ctx, w, h) => {
    const rand = seededRand(0x50a977);
    ctx.fillStyle = '#dad8b0';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) {
      fillWrappedRadial(
        ctx,
        w,
        h,
        rand() * w,
        rand() * h,
        18 + rand() * 34,
        i % 2 === 0 ? 'rgba(134, 132, 76, 0.12)' : 'rgba(232, 226, 178, 0.18)'
      );
    }
    const wrappedDist = (x1: number, y1: number, x2: number, y2: number): number => {
      let dx = Math.abs(x1 - x2);
      let dy = Math.abs(y1 - y2);
      if (dx > w * 0.5) dx = w - dx;
      if (dy > h * 0.5) dy = h - dy;
      return Math.hypot(dx, dy);
    };
    const spots: Array<[number, number, number]> = [];
    for (let attempt = 0; attempt < 220 && spots.length < 38; attempt++) {
      const tx = rand() * w;
      const ty = rand() * h;
      const r = 3.2 + rand() * 1.6;
      if (spots.some(([ox, oy, or]) => wrappedDist(tx, ty, ox, oy) < (r + or) * 2.2)) continue;
      spots.push([tx, ty, r]);
    }
    ctx.strokeStyle = 'rgba(72, 54, 28, 0.36)';
    ctx.lineWidth = 0.85;
    for (const [tx, ty, r] of spots) {
      for (const dy of [-h, 0, h]) {
        for (const dx of [-w, 0, w]) {
          const x = tx + dx;
          const y = ty + dy;
          if (x + r * 2 < 0 || x - r * 2 > w || y + r * 2 < 0 || y - r * 2 > h) continue;
          ctx.beginPath();
          ctx.arc(x, y - 2, r, Math.PI * 0.9, Math.PI * 2.1);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x - 1, y + 3);
          ctx.lineTo(x - 1, y - 1);
          ctx.moveTo(x - r, y + 3.2);
          ctx.lineTo(x + r + 0.5, y + 3.2);
          ctx.stroke();
        }
      }
    }
  });
}

/** Procedural 45° hatching pattern for drafted buildings */
function getBuildingHatchPattern(preset: MapStylePreset): HTMLCanvasElement {
  const key = `bldghatch:${preset}`;

  if (preset === 'blueprint') {
    return makePatternTile(key, 12, 12, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(28, 102, 184, 0.72)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(232, 247, 255, 0.65)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(w, 0);
      ctx.moveTo(-w, h);
      ctx.lineTo(w, -h);
      ctx.moveTo(0, h * 2);
      ctx.lineTo(w * 2, 0);
      ctx.stroke();
    });
  }

  if (preset === 'woodcut') {
    return makePatternTile(key, 10, 10, (ctx, w, h) => {
      ctx.fillStyle = '#efe6d2';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#181410';
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(w, 0);
      ctx.moveTo(-w, h);
      ctx.lineTo(w, -h);
      ctx.moveTo(0, h * 2);
      ctx.lineTo(w * 2, 0);
      ctx.stroke();
    });
  }

  if (preset === 'ukiyoe') {
    return makePatternTile(key, 12, 12, (ctx, w, h) => {
      ctx.fillStyle = '#e3cfa4';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(28, 24, 20, 0.34)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, 4.5);
      ctx.lineTo(w, 4.5);
      ctx.moveTo(0, 10.5);
      ctx.lineTo(w, 10.5);
      ctx.stroke();
    });
  }

  if (preset === 'charcoal') {
    return makePatternTile(key, 10, 10, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(182, 178, 168, 0.85)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(38, 36, 32, 0.58)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(w, 0);
      ctx.moveTo(-w, h);
      ctx.lineTo(w, -h);
      ctx.moveTo(0, h * 2);
      ctx.lineTo(w * 2, 0);
      ctx.stroke();
    });
  }

  if (preset === 'risograph') {
    return makePatternTile(key, 10, 10, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(232, 56, 80, 0.16)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(25, 40, 72, 0.44)';
      ctx.beginPath();
      ctx.arc(2.5, 2.5, 1.25, 0, Math.PI * 2);
      ctx.arc(7.5, 7.5, 1.25, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Parchment: fine sepia quill 45° cross-hatching on warm aged buff
  return makePatternTile(key, 10, 10, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(226, 206, 166, 0.88)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(78, 52, 24, 0.48)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, 0);
    ctx.moveTo(-w, h);
    ctx.lineTo(w, -h);
    ctx.moveTo(0, h * 2);
    ctx.lineTo(w * 2, 0);
    ctx.stroke();
  });
}

type RingCoords = Array<[number, number]>;
type ProjectedRing = Array<[number, number]>;

function extractPolygonRings(geom: GeoJSON.Geometry | null | undefined): RingCoords[] {
  if (!geom) return [];
  const rings: RingCoords[] = [];
  if (geom.type === 'Polygon') {
    for (const r of geom.coordinates) {
      if (r.length >= 3) rings.push(r as RingCoords);
    }
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      for (const r of poly) {
        if (r.length >= 3) rings.push(r as RingCoords);
      }
    }
  }
  return rings;
}

function extractLineStrings(geom: GeoJSON.Geometry | null | undefined): RingCoords[] {
  if (!geom) return [];
  const lines: RingCoords[] = [];
  if (geom.type === 'LineString') {
    if (geom.coordinates.length >= 2) lines.push(geom.coordinates as RingCoords);
  } else if (geom.type === 'MultiLineString') {
    for (const l of geom.coordinates) {
      if (l.length >= 2) lines.push(l as RingCoords);
    }
  }
  return lines;
}

/**
 * Traces a polyline with deterministic world-coordinate organic hand wobble (or crisp
 * architectural overshoot in blueprint mode) onto ctx.
 */
// Fast inline flat-Mercator projector for north-up pitch=0 views (20x faster than map.project per vertex)
type FastProject = (lng: number, lat: number, out: [number, number]) => void;

function makeFastProjector(map: MapLibreMap, w: number, h: number): FastProject {
  const pitch = map.getPitch();
  const bearing = map.getBearing();
  if (Math.abs(pitch) < 0.05 && Math.abs(bearing) < 0.05) {
    const center = map.getCenter();
    const scale = 512 * Math.pow(2, map.getZoom());
    const cx = ((center.lng + 180) / 360) * scale;
    const cRad = (Math.max(-85.0511, Math.min(85.0511, center.lat)) * Math.PI) / 180;
    const cy = ((1 - Math.log(Math.tan(cRad) + 1 / Math.cos(cRad)) / Math.PI) * 0.5) * scale;
    const halfW = w * 0.5;
    const halfH = h * 0.5;
    const degToPx = scale / 360;
    const radFactor = Math.PI / 180;
    const invPiHalfScale = (0.5 * scale) / Math.PI;
    return (lng, lat, out) => {
      out[0] = halfW + (lng + 180) * degToPx - cx;
      const cl = lat < -85.0511 ? -85.0511 : lat > 85.0511 ? 85.0511 : lat;
      const rad = cl * radFactor;
      const mercY = 0.5 * scale - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) * invPiHalfScale;
      out[1] = halfH + mercY - cy;
    };
  }
  return (lng, lat, out) => {
    const p = map.project([lng, lat]);
    out[0] = p.x;
    out[1] = p.y;
  };
}

let activeProject: FastProject | null = null;
const scratchPt: [number, number] = [0, 0];

// Cached CanvasPatterns per context (avoids ctx.createPattern every frame)
const patternCacheByCtx = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern | null>>();
function getCachedPattern(
  ctx: CanvasRenderingContext2D,
  key: string,
  factory: () => HTMLCanvasElement
): CanvasPattern | null {
  let map = patternCacheByCtx.get(ctx);
  if (!map) {
    map = new Map();
    patternCacheByCtx.set(ctx, map);
  }
  if (map.has(key)) return map.get(key) ?? null;
  const pat = ctx.createPattern(factory(), 'repeat');
  map.set(key, pat);
  return pat;
}

function traceHandLine(
  ctx: CanvasRenderingContext2D,
  map: MapLibreMap,
  coords: RingCoords,
  wobblePx: number,
  overshootPx = 0,
  minChordPx = 4
): void {
  const n = coords.length;
  if (n < 2) return;

  const proj = activeProject;
  const pts: Array<[number, number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const [lng, lat] = coords[i];
    let px: number;
    let py: number;
    if (proj) {
      proj(lng, lat, scratchPt);
      px = scratchPt[0];
      py = scratchPt[1];
    } else {
      const p = map.project([lng, lat]);
      px = p.x;
      py = p.y;
    }
    if (pts.length > 0 && i < n - 1) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(px - prev[0], py - prev[1]) < minChordPx) continue;
    }
    pts.push([px, py, lng, lat]);
  }
  if (pts.length < 2) return;

  // Apply subtle overshoot at endpoints for fountain pen / blueprint drafting feel
  if (overshootPx > 0) {
    const a = pts[0];
    const b = pts[1];
    const len0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len0 > 6) {
      const ux = (b[0] - a[0]) / len0;
      const uy = (b[1] - a[1]) / len0;
      pts[0] = [a[0] - ux * overshootPx, a[1] - uy * overshootPx, a[2], a[3]];
    }
    const y = pts[pts.length - 2];
    const z = pts[pts.length - 1];
    const len1 = Math.hypot(z[0] - y[0], z[1] - y[1]);
    if (len1 > 6) {
      const ux = (z[0] - y[0]) / len1;
      const uy = (z[1] - y[1]) / len1;
      pts[pts.length - 1] = [z[0] + ux * overshootPx, z[1] + uy * overshootPx, z[2], z[3]];
    }
  }

  ctx.moveTo(pts[0][0], pts[0][1]);
  if (wobblePx <= 0.05) {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    return;
  }

  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const dist = Math.hypot(dx, dy);
    if (dist < 1) continue;

    // Subdivide long straight lines into organic hand-drawn pen chords (~22px)
    const steps = Math.min(8, Math.max(1, Math.round(dist / 22)));
    const nx = -dy / dist;
    const ny = dx / dist;
    for (let s = 1; s <= steps; s++) {
      const t0 = (s - 1) / steps;
      const t1 = s / steps;
      const tm = (t0 + t1) * 0.5;
      const mLng = p0[2] + (p1[2] - p0[2]) * tm;
      const mLat = p0[3] + (p1[3] - p0[3]) * tm;
      const jitter = (hashGeo(mLng, mLat, s) - 0.5) * 2 * wobblePx;
      const cx = p0[0] + dx * tm + nx * jitter;
      const cy = p0[1] + dy * tm + ny * jitter;
      const ex = p0[0] + dx * t1 + (s < steps ? nx * (hashGeo(mLng, mLat, s + 31) - 0.5) * wobblePx : 0);
      const ey = p0[1] + dy * t1 + (s < steps ? ny * (hashGeo(mLng, mLat, s + 31) - 0.5) * wobblePx : 0);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
    }
  }
}

/** Rasterizes all polygon geometries of a layer into a seamless union silhouette mask (zero tile seams!) */
function fillPolygonUnionMask(
  maskCtx: CanvasRenderingContext2D,
  map: MapLibreMap,
  features: GeoJSON.Feature[],
  w: number,
  h: number,
  scale: number
): boolean {
  maskCtx.setTransform(scale, 0, 0, scale, 0, 0);
  maskCtx.clearRect(0, 0, w, h);
  if (features.length === 0) return false;

  maskCtx.fillStyle = '#000000';
  maskCtx.strokeStyle = '#000000';
  maskCtx.lineWidth = 1.1; // Slight seam seal so adjacent vector tiles fuse cleanly with zero hairline cracks
  maskCtx.lineJoin = 'round';

  let drewAny = false;
  for (let i = 0; i < features.length; i++) {
    const geom = features[i].geometry;
    if (!geom) continue;
    const polys =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
          ? geom.coordinates
          : null;
    if (!polys) continue;

    const proj = activeProject;
    for (const poly of polys) {
      maskCtx.beginPath();
      let valid = false;
      for (const ring of poly) {
        if (ring.length < 3) continue;
        if (proj) {
          proj(ring[0][0], ring[0][1], scratchPt);
          maskCtx.moveTo(scratchPt[0], scratchPt[1]);
          for (let k = 1; k < ring.length; k++) {
            proj(ring[k][0], ring[k][1], scratchPt);
            maskCtx.lineTo(scratchPt[0], scratchPt[1]);
          }
        } else {
          const p0 = map.project([ring[0][0], ring[0][1]]);
          maskCtx.moveTo(p0.x, p0.y);
          for (let k = 1; k < ring.length; k++) {
            const pk = map.project([ring[k][0], ring[k][1]]);
            maskCtx.lineTo(pk.x, pk.y);
          }
        }
        maskCtx.closePath();
        valid = true;
      }
      if (valid) {
        maskCtx.fill('evenodd');
        maskCtx.stroke();
        drewAny = true;
      }
    }
  }
  return drewAny;
}

/**
 * Draws a crisp seamless silhouette outline (or concentric water ripples / wet watercolor edge)
 * directly from an offscreen union mask canvas with ZERO internal tile-boundary lines.
 */
function compositeSeamlessRegion(
  ctx: CanvasRenderingContext2D,
  maskCanvas: HTMLCanvasElement,
  scratch: HTMLCanvasElement,
  scratchCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  pattern: CanvasPattern | string,
  outlinePasses: Array<{ color: string; blur: number; offsetPx: number; alpha: number; innerOnly?: boolean }>,
  secondaryOverlay?: {
    pattern: CanvasPattern;
    alpha: number;
    offsetX: number;
    offsetY: number;
  },
  worldOffset?: { x: number; y: number }
): void {
  const pw = scratch.width;
  const ph = scratch.height;
  const dstW = ctx.canvas.width;
  const dstH = ctx.canvas.height;
  const ox = worldOffset?.x ?? 0;
  const oy = worldOffset?.y ?? 0;

  // 1. Paint pattern/color clipped to exact union silhouette on scratch canvas (anchored to world coords when panning!)
  scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
  scratchCtx.globalCompositeOperation = 'source-over';
  scratchCtx.globalAlpha = 1;
  scratchCtx.clearRect(0, 0, pw, ph);
  scratchCtx.drawImage(maskCanvas, 0, 0, pw, ph);
  scratchCtx.globalCompositeOperation = 'source-in';
  scratchCtx.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr);
  scratchCtx.fillStyle = pattern;
  scratchCtx.fillRect(-ox, -oy, w, h);

  // Optional coprime secondary wash pass (breaks up long-range repetition across large lakes & forests)
  if (secondaryOverlay) {
    const sx = ox + secondaryOverlay.offsetX;
    const sy = oy + secondaryOverlay.offsetY;
    scratchCtx.globalCompositeOperation = 'source-atop';
    scratchCtx.globalAlpha = secondaryOverlay.alpha;
    scratchCtx.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
    scratchCtx.fillStyle = secondaryOverlay.pattern;
    scratchCtx.fillRect(-sx, -sy, w, h);
    scratchCtx.globalAlpha = 1;
  }

  // Copy filled region onto main canvas at exact full canvas dimensions (100% alignment!)
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0, dstW, dstH);
  ctx.restore();

  // 2. Seamless silhouette borders / coastal ripples / wet pigment blooms via 8-direction ring dilation
  for (const pass of outlinePasses) {
    scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
    scratchCtx.globalCompositeOperation = 'source-over';
    scratchCtx.globalAlpha = 1;
    scratchCtx.clearRect(0, 0, pw, ph);

    const r = pass.offsetPx * dpr;
    if (pass.innerOnly) {
      const dirs: Array<[number, number]> = [
        [r, 0], [-r, 0], [0, r], [0, -r],
        [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7],
      ];
      scratchCtx.fillStyle = pass.color;
      scratchCtx.fillRect(0, 0, pw, ph);
      scratchCtx.globalCompositeOperation = 'destination-out';
      scratchCtx.drawImage(maskCanvas, 0, 0, pw, ph);
      // Draw the 8 dilated offsets ONCE without blur, then apply a single blur pass (16x-32x faster!)
      const [tempC, tctx] = ensureOffscreen(innerScratchCanvas, pw, ph);
      innerScratchCanvas = tempC;
      if (tctx) {
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.globalCompositeOperation = 'source-over';
        tctx.globalAlpha = 1;
        tctx.filter = 'none';
        tctx.clearRect(0, 0, pw, ph);
        for (const [ox, oy] of dirs) {
          tctx.drawImage(scratch, ox, oy);
        }
        if (pass.blur > 0) {
          scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
          scratchCtx.globalCompositeOperation = 'source-over';
          scratchCtx.clearRect(0, 0, pw, ph);
          scratchCtx.filter = `blur(${(pass.blur * dpr).toFixed(1)}px)`;
          scratchCtx.drawImage(tempC, 0, 0);
          scratchCtx.filter = 'none';
          tctx.clearRect(0, 0, pw, ph);
          tctx.drawImage(scratch, 0, 0);
        }
        tctx.globalCompositeOperation = 'destination-in';
        tctx.drawImage(maskCanvas, 0, 0, pw, ph);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = pass.alpha;
        ctx.drawImage(tempC, 0, 0, dstW, dstH);
        ctx.restore();
      }
    } else {
      // Crisp outer shoreline stroke (dilated mask minus original mask)
      const dirs: Array<[number, number]> = [
        [r, 0], [-r, 0], [0, r], [0, -r],
        [r * 0.72, r * 0.72], [-r * 0.72, r * 0.72], [r * 0.72, -r * 0.72], [-r * 0.72, -r * 0.72],
      ];
      for (const [ox, oy] of dirs) {
        scratchCtx.drawImage(maskCanvas, ox, oy, pw, ph);
      }
      scratchCtx.globalCompositeOperation = 'destination-out';
      scratchCtx.drawImage(maskCanvas, 0, 0, pw, ph);
      scratchCtx.globalCompositeOperation = 'source-in';
      scratchCtx.fillStyle = pass.color;
      scratchCtx.fillRect(0, 0, pw, ph);

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = pass.alpha;
      ctx.drawImage(scratch, 0, 0, dstW, dstH);
      ctx.restore();
    }
  }
}

function formatDms(val: number, posHem: string, negHem: string): string {
  const hem = val >= 0 ? posHem : negHem;
  const abs = Math.abs(val);
  const d = Math.floor(abs);
  const m = Math.round((abs - d) * 60);
  return `${d}°${String(m).padStart(2, '0')}'${hem}`;
}

function drawCompassRoseParchment(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  ink: string,
  fillLight: string,
  accent: string
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle radiating portolan rhumb lines across the vellum sheet
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.085;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 1400, Math.sin(a) * 1400);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Outer engraved rings
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.64, 0, Math.PI * 2);
  ctx.stroke();

  // 8 intercardinal + cardinal points with classic half-black / half-cream copperplate shading
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 - Math.PI / 2;
    const isCardinal = i % 2 === 0;
    const tipR = isCardinal ? r : r * 0.72;
    const wingR = isCardinal ? r * 0.2 : r * 0.14;

    const tipX = Math.cos(ang) * tipR;
    const tipY = Math.sin(ang) * tipR;
    const leftX = Math.cos(ang - 0.34) * wingR;
    const leftY = Math.sin(ang - 0.34) * wingR;
    const rightX = Math.cos(ang + 0.34) * wingR;
    const rightY = Math.sin(ang + 0.34) * wingR;

    // Shaded half
    ctx.fillStyle = i === 0 ? accent : ink;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(rightX, rightY);
    ctx.closePath();
    ctx.fill();

    // Light half
    ctx.fillStyle = fillLight;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(leftX, leftY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(leftX, leftY);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(rightX, rightY);
    ctx.closePath();
    ctx.stroke();
  }

  // Engraved N / E / S / W serif letters (Uncial Antiqua for Realm Atlas!)
  ctx.fillStyle = ink;
  ctx.font =
    accent === '#9e2318'
      ? '400 12px "Uncial Antiqua", "IM Fell English", Georgia, serif'
      : '700 10px Georgia, "Palatino Linotype", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -r - 9);
  ctx.fillText('S', 0, r + 10);
  ctx.fillText('E', r + 10, 0);
  ctx.fillText('W', -r - 10, 0);
  ctx.restore();
}

function drawDraftingFrameAndChrome(
  ctx: CanvasRenderingContext2D,
  map: MapLibreMap,
  w: number,
  h: number,
  preset: MapStylePreset
): void {
  const center = map.getCenter();
  const zoom = map.getZoom();
  const metersPerPx =
    (156543.03392 * Math.max(0.15, Math.cos((center.lat * Math.PI) / 180))) / 2 ** zoom;
  const approxScale = Math.max(500, Math.round((metersPerPx * 3780) / 500) * 500);

  if (preset === 'realmatlas') {
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.26,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.56
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(98, 56, 18, 0.34)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.strokeStyle = 'rgba(72, 42, 16, 0.14)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(Math.round(w * 0.5) + 0.5, 18);
    ctx.lineTo(Math.round(w * 0.5) + 0.5, h - 18);
    ctx.moveTo(18, Math.round(h * 0.5) + 0.5);
    ctx.lineTo(w - 18, Math.round(h * 0.5) + 0.5);
    ctx.stroke();
    ctx.restore();

    const ink = '#2d1a0c';
    const vermilion = '#9e2318';
    const cream = '#f2e3bf';

    if (w > 460 && h > 360) {
      ctx.save();
      ctx.translate(74, h - 112);
      ctx.rotate((-map.getBearing() * Math.PI) / 180);
      drawCompassRoseParchment(ctx, 0, 0, 34, ink, cream, vermilion);
      ctx.restore();
    }

    if (w > 220 && h > 180) {
      const m1 = 7;
      const m2 = 13;
      const m3 = 18;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.strokeRect(m1 + 0.5, m1 + 0.5, w - m1 * 2 - 1, h - m1 * 2 - 1);
      ctx.strokeStyle = vermilion;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(m3 + 0.5, m3 + 0.5, w - m3 * 2 - 1, h - m3 * 2 - 1);

      const corners = [
        [m1 + 5.5, m1 + 5.5],
        [w - m1 - 5.5, m1 + 5.5],
        [m1 + 5.5, h - m1 - 5.5],
        [w - m1 - 5.5, h - m1 - 5.5],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillStyle = cream;
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.fillStyle = vermilion;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 5);
        ctx.lineTo(cx + 5, cy);
        ctx.lineTo(cx, cy + 5);
        ctx.lineTo(cx - 5, cy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = cream;
        ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
      }

      if (w > 540 && h > 340) {
        const cbW = 214;
        const cbH = 56;
        const cbX = w - m3 - cbW - 56;
        const cbY = h - m3 - cbH - 38;
        ctx.save();
        ctx.fillStyle = 'rgba(244, 229, 192, 0.94)';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;
        ctx.fillRect(cbX, cbY, cbW, cbH);
        ctx.strokeRect(cbX + 0.5, cbY + 0.5, cbW - 1, cbH - 1);
        ctx.strokeStyle = vermilion;
        ctx.lineWidth = 0.9;
        ctx.strokeRect(cbX + 4, cbY + 4, cbW - 8, cbH - 8);

        const metersPerLeague = 4828;
        const rawLeaguePx = metersPerLeague / metersPerPx;
        const niceLeagues = [0.25, 0.5, 1, 2, 5, 10, 25, 50, 100];
        let chosenL = niceLeagues[0];
        for (const l of niceLeagues) {
          if (l * rawLeaguePx <= 118) chosenL = l;
        }
        const barPx = Math.max(36, Math.min(130, chosenL * rawLeaguePx));
        const bx = cbX + (cbW - barPx) * 0.5;
        const by = cbY + 34;

        ctx.fillStyle = vermilion;
        ctx.font = '400 12.5px "Uncial Antiqua", "IM Fell English", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Scale in Leagues', cbX + cbW * 0.5, cbY + 17);

        ctx.fillStyle = ink;
        ctx.fillRect(bx, by, barPx * 0.5, 4);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, barPx, 4);

        ctx.font = 'italic 400 11px "IM Fell English", Georgia, serif';
        ctx.fillText('0', bx, by + 12);
        ctx.fillText(`${chosenL} ${chosenL === 1 ? 'league' : 'leagues'}`, bx + barPx, by + 12);
        ctx.restore();
      }
    }
    return;
  }

  if (preset === 'ukiyoe' && w > 220 && h > 180) {
    // Edo nishiki-e dark sumi print border + traditional vermilion artist hanko seal
    const m1 = 8;
    const m2 = 13;
    ctx.strokeStyle = '#182028';
    ctx.lineWidth = 3.2;
    ctx.strokeRect(m1 + 1, m1 + 1, w - (m1 + 1) * 2, h - (m1 + 1) * 2);
    ctx.strokeStyle = '#c73d26';
    ctx.lineWidth = 0.95;
    ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

    if (w > 420 && h > 300) {
      // Vertical cartouche + vermilion hanko chop seal in bottom-right (clear of zoom buttons)
      const cx = w - 82;
      const cy = h - 118;
      ctx.save();
      ctx.fillStyle = 'rgba(244, 236, 214, 0.92)';
      ctx.strokeStyle = '#182028';
      ctx.lineWidth = 1.4;
      ctx.fillRect(cx, cy, 24, 62);
      ctx.strokeRect(cx + 0.5, cy + 0.5, 23, 61);
      ctx.fillStyle = '#182028';
      ctx.font = '600 11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('地', cx + 12, cy + 16);
      ctx.fillText('図', cx + 12, cy + 33);
      ctx.fillText('版', cx + 12, cy + 50);

      // Vermilion hanko chop seal directly below cartouche
      const sy = cy + 68;
      ctx.fillStyle = '#c73d26';
      ctx.fillRect(cx + 2, sy, 20, 20);
      ctx.strokeStyle = '#f4ecd6';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx + 4.5, sy + 2.5, 15, 15);
      ctx.fillStyle = '#f4ecd6';
      ctx.font = '700 10px Georgia, serif';
      ctx.fillText('印', cx + 12, sy + 10.5);
      ctx.restore();
    }
    return;
  }

  if (preset === 'charcoal' && w > 220 && h > 180) {
    // Hand-ruled double graphite margin with subtle pencil overshoot at corners + vignette
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.3, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.58);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(32, 30, 26, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const m = 12;
    const over = 9;
    ctx.save();
    ctx.strokeStyle = 'rgba(36, 34, 30, 0.72)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(m - over, m); ctx.lineTo(w - m + over, m);
    ctx.moveTo(m - over, h - m); ctx.lineTo(w - m + over, h - m);
    ctx.moveTo(m, m - over); ctx.lineTo(m, h - m + over);
    ctx.moveTo(w - m, m - over); ctx.lineTo(w - m, h - m + over);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(252, 250, 244, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(m + 2.5, m + 2.5, w - m * 2 - 5, h - m * 2 - 5);

    if (w > 460 && h > 300) {
      ctx.fillStyle = 'rgba(218, 214, 204, 0.88)';
      ctx.strokeStyle = '#302e2a';
      ctx.lineWidth = 1.1;
      const sx = w - 234;
      const sy = h - 62;
      ctx.fillRect(sx, sy, 168, 28);
      ctx.strokeRect(sx + 0.5, sy + 0.5, 167, 27);
      ctx.fillStyle = '#24221e';
      ctx.font = 'italic 600 10.5px "IM Fell English", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`GRAPHITE STUDY · 1:${approxScale.toLocaleString()}`, sx + 84, sy + 14);
    }
    ctx.restore();
    return;
  }

  if (preset === 'risograph' && w > 220 && h > 180) {
    // Printmaker corner registration crop marks (⊕) + 3-ink calibration strip
    const m = 12;
    ctx.save();
    ctx.strokeStyle = '#192848';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(m + 0.5, m + 0.5, w - m * 2 - 1, h - m * 2 - 1);

    const drawRegMark = (cx: number, cy: number) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.moveTo(cx - 7.5, cy); ctx.lineTo(cx + 7.5, cy);
      ctx.moveTo(cx, cy - 7.5); ctx.lineTo(cx, cy + 7.5);
      ctx.stroke();
    };
    ctx.strokeStyle = '#e83850';
    drawRegMark(m + 10.5, m + 10.5);
    drawRegMark(w - m - 10.5, m + 10.5);
    ctx.strokeStyle = '#1b52a8';
    drawRegMark(m + 10, m + 10);
    drawRegMark(w - m - 10, m + 10);
    drawRegMark(m + 10, h - m - 10);
    drawRegMark(w - m - 10, h - m - 10);

    if (w > 480 && h > 300) {
      const bx = w - 256;
      const by = h - 58;
      ctx.fillStyle = 'rgba(245, 240, 226, 0.94)';
      ctx.strokeStyle = '#192848';
      ctx.lineWidth = 1.1;
      ctx.fillRect(bx, by, 194, 24);
      ctx.strokeRect(bx + 0.5, by + 0.5, 193, 23);
      const swatches = ['#e83850', '#1b52a8', '#1d8a5e', '#192848'];
      swatches.forEach((col, idx) => {
        ctx.fillStyle = col;
        ctx.fillRect(bx + 6 + idx * 14, by + 6, 11, 12);
      });
      ctx.fillStyle = '#192848';
      ctx.font = '700 9.5px "Courier New", Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`RISO 3-INK · 1:${approxScale.toLocaleString()}`, bx + 68, by + 12.5);
    }
    ctx.restore();
    return;
  }

  if (preset === 'parchment') {
    // Aged calfskin vignette + subtle unfolded atlas folio creases
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.3,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.56
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(116, 74, 24, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle book-folio fold creases across center
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 60, 22, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(w * 0.5) + 0.5, 16);
    ctx.lineTo(Math.round(w * 0.5) + 0.5, h - 16);
    ctx.moveTo(16, Math.round(h * 0.5) + 0.5);
    ctx.lineTo(w - 16, Math.round(h * 0.5) + 0.5);
    ctx.stroke();
    ctx.restore();

    const ink = 'rgba(54, 34, 14, 0.88)';
    const cream = '#f4e6c6';
    const accent = '#9c321e';

    // Ornate 16-point maritime compass rose rotated to live map bearing, lifted cleanly above libleft
    if (w > 460 && h > 360) {
      ctx.save();
      ctx.translate(74, h - 108);
      ctx.rotate((-map.getBearing() * Math.PI) / 180);
      drawCompassRoseParchment(ctx, 0, 0, 32, ink, cream, accent);
      ctx.restore();
    }

    // Double-ruled lat/lon degree neatline border with alternating sepia/ivory bar segments
    if (w > 220 && h > 180) {
      const m1 = 8;
      const m2 = 17;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(m1 + 0.5, m1 + 0.5, w - m1 * 2 - 1, h - m1 * 2 - 1);
      ctx.lineWidth = 1;
      ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

      const seg = 48;
      for (let x = m2, idx = 0; x < w - m2; x += seg, idx++) {
        const bw = Math.min(seg, w - m2 - x);
        ctx.fillStyle = idx % 2 === 0 ? ink : cream;
        ctx.fillRect(x, m1 + 1.5, bw, m2 - m1 - 2.5);
        ctx.fillRect(x, h - m2 + 1, bw, m2 - m1 - 2.5);
      }
      for (let y = m2, idx = 0; y < h - m2; y += seg, idx++) {
        const bh = Math.min(seg, h - m2 - y);
        ctx.fillStyle = idx % 2 === 0 ? ink : cream;
        ctx.fillRect(m1 + 1.5, y, m2 - m1 - 2.5, bh);
        ctx.fillRect(w - m2 + 1, y, m2 - m1 - 2.5, bh);
      }

      // Live degree graticule ticks along bottom & right neatline
      ctx.fillStyle = ink;
      ctx.font = 'italic 600 9.5px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (let x = Math.max(120, Math.round(w * 0.25)); x < w - 120; x += Math.max(140, Math.round(w * 0.25))) {
        const ll = map.unproject([x, h - m2]);
        ctx.fillText(formatDms(ll.lng, 'E', 'W'), x, h - m2 - 3);
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let y = Math.max(100, Math.round(h * 0.28)); y < h - 100; y += Math.max(120, Math.round(h * 0.28))) {
        const ll = map.unproject([w - m2, y]);
        ctx.fillText(formatDms(ll.lat, 'N', 'S'), w - m2 - 4, y);
      }

      // Corner medallions
      const corners = [
        [m1, m1],
        [w - m2, m1],
        [m1, h - m2],
        [w - m2, h - m2],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillStyle = cream;
        ctx.fillRect(cx, cy, m2 - m1, m2 - m1);
        ctx.strokeStyle = ink;
        ctx.strokeRect(cx + 0.5, cy + 0.5, m2 - m1 - 1, m2 - m1 - 1);
        ctx.fillStyle = ink;
        ctx.fillRect(cx + 3, cy + 3, m2 - m1 - 6, m2 - m1 - 6);
      }
    }
    return;
  }

  if (preset === 'watercolor') {
    // Soft sunlit cold-press deckle wash vignette
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.36,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.58
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(138, 120, 94, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (w > 180 && h > 160) {
      // Expressive overshot fountain-pen sketchbook margin + faint graphite guide
      const m = 13;
      const over = 9;
      ctx.strokeStyle = 'rgba(42, 36, 32, 0.70)';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(m - over, m + 0.5);
      ctx.lineTo(w - m + over, m + 0.5);
      ctx.moveTo(m - over, h - m + 0.5);
      ctx.lineTo(w - m + over, h - m + 0.5);
      ctx.moveTo(m + 0.5, m - over);
      ctx.lineTo(m + 0.5, h - m + over);
      ctx.moveTo(w - m + 0.5, m - over);
      ctx.lineTo(w - m + 0.5, h - m + over);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 50, 44, 0.24)';
      ctx.lineWidth = 0.75;
      ctx.strokeRect(m + 4.5, m + 4.5, w - (m + 4) * 2 - 1, h - (m + 4) * 2 - 1);
    }
    return;
  }

  if (preset === 'blueprint') {
    const lineCol = 'rgba(238, 249, 255, 0.92)';
    const m1 = 8;
    const m2 = 22;
    if (w > 220 && h > 180) {
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 1.7;
      ctx.strokeRect(m1 + 0.5, m1 + 0.5, w - m1 * 2 - 1, h - m1 * 2 - 1);
      ctx.lineWidth = 1.0;
      ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

      ctx.fillStyle = lineCol;
      ctx.font = '700 9.5px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cols = Math.max(4, Math.min(10, Math.round(w / 140)));
      const rows = Math.max(3, Math.min(6, Math.round(h / 130)));
      const innerW = w - m2 * 2;
      const innerH = h - m2 * 2;
      for (let c = 0; c < cols; c++) {
        const x0 = m2 + (c * innerW) / cols;
        const xm = m2 + ((c + 0.5) * innerW) / cols;
        if (c > 0) {
          ctx.beginPath();
          ctx.moveTo(x0, m1);
          ctx.lineTo(x0, m2);
          ctx.moveTo(x0, h - m2);
          ctx.lineTo(x0, h - m1);
          ctx.stroke();
        }
        ctx.fillText(String(c + 1), xm, (m1 + m2) * 0.5 + 0.5);
        ctx.fillText(String(c + 1), xm, h - (m1 + m2) * 0.5 + 0.5);
      }
      for (let r = 0; r < rows; r++) {
        const y0 = m2 + (r * innerH) / rows;
        const ym = m2 + ((r + 0.5) * innerH) / rows;
        const letter = String.fromCharCode(65 + r);
        if (r > 0) {
          ctx.beginPath();
          ctx.moveTo(m1, y0);
          ctx.lineTo(m2, y0);
          ctx.moveTo(w - m2, y0);
          ctx.lineTo(w - m1, y0);
          ctx.stroke();
        }
        ctx.fillText(letter, (m1 + m2) * 0.5, ym);
        ctx.fillText(letter, w - (m1 + m2) * 0.5, ym);
      }

      // Authentic Architectural Title Block (bottom-right, clear of compass controls)
      if (w > 460 && h > 300) {
        const tbW = 224;
        const tbH = 58;
        const tbX = w - m2 - tbW - 56;
        const tbY = h - m2 - tbH - 22;
        ctx.fillStyle = 'rgba(10, 44, 92, 0.94)';
        ctx.fillRect(tbX, tbY, tbW, tbH);
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(tbX + 0.5, tbY + 0.5, tbW - 1, tbH - 1);
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(tbX, tbY + 20);
        ctx.lineTo(tbX + tbW, tbY + 20);
        ctx.moveTo(tbX, tbY + 39);
        ctx.lineTo(tbX + tbW, tbY + 39);
        ctx.moveTo(tbX + 122, tbY + 20);
        ctx.lineTo(tbX + 122, tbY + tbH);
        ctx.stroke();

        ctx.fillStyle = lineCol;
        ctx.textAlign = 'left';
        ctx.font = '700 10px "Courier New", Consolas, monospace';
        ctx.fillText('BITMAPS ARCHITECTURAL PLAN', tbX + 8, tbY + 11);
        ctx.font = '600 9px "Courier New", Consolas, monospace';
        ctx.fillText(`SCALE 1:${approxScale.toLocaleString()}`, tbX + 8, tbY + 30);
        ctx.fillText(`DWG BM-01`, tbX + 129, tbY + 30);
        ctx.fillText(
          `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`,
          tbX + 8,
          tbY + 49
        );
        ctx.fillText(`Z${zoom.toFixed(1)} · MERC`, tbX + 129, tbY + 49);
      }
    }
    return;
  }

  // Woodcut: bold carved double relief woodblock frame with dentil cuts & corner rosettes
  if (preset === 'woodcut' && w > 200 && h > 160) {
    const ink = '#181410';
    const paper = '#efe6d2';
    const m1 = 7;
    const m2 = 18;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.2;
    ctx.strokeRect(m1 + 1.5, m1 + 1.5, w - (m1 + 1.5) * 2, h - (m1 + 1.5) * 2);
    ctx.lineWidth = 1.4;
    ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

    ctx.fillStyle = ink;
    for (let x = m2 + 4; x < w - m2 - 4; x += 12) {
      ctx.fillRect(x, m1 + 5, 5, m2 - m1 - 6);
      ctx.fillRect(x, h - m2 + 1, 5, m2 - m1 - 6);
    }
    for (let y = m2 + 4; y < h - m2 - 4; y += 12) {
      ctx.fillRect(m1 + 5, y, m2 - m1 - 6, 5);
      ctx.fillRect(w - m2 + 1, y, m2 - m1 - 6, 5);
    }

    const corners = [
      [m1 + 6, m1 + 6],
      [w - m1 - 6, m1 + 6],
      [m1 + 6, h - m1 - 6],
      [w - m1 - 6, h - m1 - 6],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillStyle = ink;
      ctx.fillRect(cx - 7, cy - 7, 14, 14);
      ctx.fillStyle = paper;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx + 5, cy);
      ctx.lineTo(cx, cy + 5);
      ctx.lineTo(cx - 5, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
    }
  }
}

/**
 * Full-DPI procedural hand-drafted cartography renderer.
 * Re-renders live MapLibre OSM vector geometry directly onto physical paper,
 * watercolor cotton, Prussian cyanotype blueprint, or carved woodblock sheets
 * with deterministic geographic wobble, seamless coastal silhouettes, hatching,
 * and studio drafting chrome.
 */
/** Draw hand-inked side-view mountain peaks & foothills from AWS/USGS Terrarium DEM elevations */
const requestedDemKeys = new Set<string>();

function drawRealmAtlasMountains(
  ctx: CanvasRenderingContext2D,
  map: MapLibreMap,
  w: number,
  h: number,
  fastMode: boolean,
  onDemReady?: () => void
): void {
  const zoom = map.getZoom();
  if (zoom < 3 || zoom > 15.5) return;
  const demZ = Math.max(3, Math.min(11, Math.round(zoom) - 1));
  const bounds = map.getBounds();
  const nw = lngLatToTileFrac(bounds.getWest(), bounds.getNorth(), demZ);
  const se = lngLatToTileFrac(bounds.getEast(), bounds.getSouth(), demZ);
  const tx0 = Math.floor(nw.tx);
  const tx1 = Math.floor(se.tx);
  const ty0 = Math.floor(nw.ty);
  const ty1 = Math.floor(se.ty);

  if (!fastMode) {
    const missing: Array<Promise<Float32Array | null>> = [];
    for (let ty = ty0; ty <= ty1 && missing.length < 9; ty++) {
      for (let tx = tx0; tx <= tx1 && missing.length < 9; tx++) {
        const k = `${demZ}/${tx}/${ty}`;
        if (!requestedDemKeys.has(k)) {
          if (requestedDemKeys.size > 160) requestedDemKeys.clear();
          requestedDemKeys.add(k);
          missing.push(fetchTerrariumTile(demZ, tx, ty));
        }
      }
    }
    if (missing.length > 0 && onDemReady) {
      void Promise.all(missing).then((res) => {
        if (res.some((r) => r !== null)) onDemReady();
      });
    }
  }

  const stepX = fastMode ? 48 : 34;
  const stepY = fastMode ? 38 : 26;
  const peaks: Array<{ x: number; y: number; size: number; ridge: boolean }> = [];
  let minE = Infinity;
  let maxE = -Infinity;
  const samples: Array<{ x: number; y: number; e: number; lng: number; lat: number }> = [];

  for (let py = 36; py < h - 36; py += stepY) {
    const rowOff = (Math.floor(py / stepY) & 1) * (stepX * 0.45);
    for (let px = 30 + rowOff; px < w - 30; px += stepX) {
      const ll = map.unproject([px, py]);
      const e = sampleCachedElevationMeters(ll.lng, ll.lat, demZ);
      if (e === null) continue;
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
      samples.push({ x: px, y: py, e, lng: ll.lng, lat: ll.lat });
    }
  }

  if (samples.length === 0) return;
  const reliefSpan = maxE - minE;
  if (reliefSpan < 8) return;
  const isMountainTerrain = reliefSpan >= 42;

  for (const s of samples) {
    // Keep mountains strictly on land (avoid ocean peaks)
    if (s.e <= 2.5) continue;
    const rel = (s.e - minE) / Math.max(1, reliefSpan);
    if (rel < (isMountainTerrain ? 0.24 : 0.42)) continue;
    if (rel < 0.54 && hashGeo(s.lng, s.lat, 29) < 0.28) continue;
    const jitterX = (hashGeo(s.lng, s.lat, 11) - 0.5) * 34;
    const jitterY = (hashGeo(s.lng, s.lat, 17) - 0.5) * 22;
    const isPeak = isMountainTerrain ? rel >= 0.45 : rel >= 0.72;
    const sizeScale = 0.8 + hashGeo(s.lng, s.lat, 43) * 0.52;
    const size = (isPeak ? 9 + rel * 18 : 6.5 + rel * 9) * sizeScale;
    peaks.push({ x: s.x + jitterX, y: s.y + jitterY, size, ridge: isPeak });
  }

  peaks.sort((a, b) => a.y - b.y);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const ink = '#28160a';
  const paper = '#f1e2bd';
  const shadowWash = '#ccb07a';

  for (const pk of peaks) {
    const halfW = pk.size * (pk.ridge ? 1.12 : 1.42);
    const peakH = pk.size * (pk.ridge ? 1.02 : 0.44);
    const x = pk.x;
    const y = pk.y;
    if (pk.ridge) {
      // Opaque cream parchment silhouette hides background forest trees cleanly
      ctx.beginPath();
      ctx.moveTo(x - halfW - 2, y + 3);
      ctx.quadraticCurveTo(x - halfW * 0.34, y - peakH * 0.34, x, y - peakH - 1);
      ctx.quadraticCurveTo(x + halfW * 0.34, y - peakH * 0.34, x + halfW + 2, y + 3);
      ctx.closePath();
      ctx.fillStyle = paper;
      ctx.fill();

      // Tolkien east-flank ink shadow wedge
      ctx.beginPath();
      ctx.moveTo(x, y - peakH);
      ctx.quadraticCurveTo(x + halfW * 0.35, y - peakH * 0.3, x + halfW, y + 2);
      ctx.lineTo(x + halfW * 0.08, y + 2);
      ctx.closePath();
      ctx.fillStyle = shadowWash;
      ctx.fill();

      // Bold asymmetric western ridge + jagged crest spine
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(x - halfW, y + 2);
      ctx.quadraticCurveTo(x - halfW * 0.35, y - peakH * 0.32, x, y - peakH);
      ctx.quadraticCurveTo(x + halfW * 0.35, y - peakH * 0.32, x + halfW, y + 2);
      ctx.moveTo(x, y - peakH);
      ctx.lineTo(x - halfW * 0.06, y - peakH * 0.38);
      ctx.lineTo(x + halfW * 0.14, y + 2);
      ctx.stroke();

      // Crisp Tolkien hatched east-side shading lines
      ctx.lineWidth = 0.78;
      ctx.beginPath();
      for (let t = 0.2; t <= 0.88; t += 0.17) {
        const sy = y - peakH * (1 - t);
        const sx0 = x + halfW * (0.14 * t - 0.03 * (1 - t));
        const sx1 = x + halfW * t * 0.94;
        ctx.moveTo(sx0, sy);
        ctx.lineTo(sx1, sy + 1.8);
      }
      ctx.stroke();
    } else {
      // Rolling Shire-style hillock with right-side stipple hatch
      ctx.beginPath();
      ctx.moveTo(x - halfW, y + 1.5);
      ctx.quadraticCurveTo(x, y - peakH * 1.45, x + halfW, y + 1.5);
      ctx.closePath();
      ctx.fillStyle = paper;
      ctx.fill();
      ctx.strokeStyle = 'rgba(48, 28, 12, 0.78)';
      ctx.lineWidth = 1.05;
      ctx.stroke();
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(x + halfW * 0.15, y - peakH * 0.55);
      ctx.lineTo(x + halfW * 0.55, y + 1.0);
      ctx.moveTo(x + halfW * 0.42, y - peakH * 0.35);
      ctx.lineTo(x + halfW * 0.78, y + 1.2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderDraftingMap(
  ctx: CanvasRenderingContext2D,
  map: MapLibreMap,
  w: number,
  h: number,
  dpr: number,
  preset: MapStylePreset,
  _scheme: ColorScheme,
  route: RouteResult | null = null,
  fastMode = false,
  measurePoints?: ReadonlyArray<LngLat>,
  onDemReady?: () => void
): void {
  void _scheme;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Opaque physical paper / cyanotype medium base (always authentic physical stock!)
  if (preset === 'realmatlas') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.62);
    bg.addColorStop(0, '#f3e5c0');
    bg.addColorStop(1, '#d4b780');
    ctx.fillStyle = bg;
  } else if (preset === 'parchment') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.6);
    bg.addColorStop(0, '#f5e8cb');
    bg.addColorStop(1, '#e4cf9f');
    ctx.fillStyle = bg;
  } else if (preset === 'watercolor') {
    ctx.fillStyle = '#f8f4e8';
  } else if (preset === 'blueprint') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.62);
    bg.addColorStop(0, '#144c8c');
    bg.addColorStop(1, '#0b3366');
    ctx.fillStyle = bg;
  } else if (preset === 'ukiyoe') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.64);
    bg.addColorStop(0, '#f4ebd4');
    bg.addColorStop(1, '#e6d8b5');
    ctx.fillStyle = bg;
  } else if (preset === 'charcoal') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.64);
    bg.addColorStop(0, '#dcd7cb');
    bg.addColorStop(1, '#c8c3b6');
    ctx.fillStyle = bg;
  } else if (preset === 'risograph') {
    ctx.fillStyle = '#f5f0e2';
  } else {
    ctx.fillStyle = '#efe6d2';
  }
  ctx.fillRect(0, 0, w, h);

  // Blueprint millimeter + centimeter drafting grid underneath drafted ink
  if (preset === 'blueprint') {
    const minor = 24;
    const major = 96;
    ctx.strokeStyle = 'rgba(215, 238, 255, 0.12)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = minor; x < w; x += minor) {
      if (x % major === 0) continue;
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = minor; y < h; y += minor) {
      if (y % major === 0) continue;
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(232, 246, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = major; x < w; x += major) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = major; y < h; y += major) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
  }

  // 2. Query live OSM features inside the viewport in ONE single spatial-index traversal (9x fewer queries!)
  activeProject = makeFastProjector(map, w, h);
  if (map.isStyleLoaded()) {
    const ALL_LAYERS = [
      'parks-fill',
      'water-fill',
      'waterway-lines',
      'decode-buildings-anchor',
      'boundaries',
      'railroads',
      'roads-minor',
      'roads-major',
      'roads-highway',
    ];
    const presentLayers = ALL_LAYERS.filter((id) => Boolean(map.getLayer(id)));
    const byLayer = new Map<string, GeoJSON.Feature[]>();
    if (presentLayers.length > 0) {
      try {
        const all = map.queryRenderedFeatures({ layers: presentLayers }) as unknown as Array<
          GeoJSON.Feature & { layer?: { id?: string } }
        >;
        for (let i = 0; i < all.length; i++) {
          const id = all[i].layer?.id;
          if (!id) continue;
          let arr = byLayer.get(id);
          if (!arr) {
            arr = [];
            byLayer.set(id, arr);
          }
          arr.push(all[i]);
        }
      } catch {
        // Ignore transient style reload states
      }
    }
    const safeQuery = (layers: string[]): GeoJSON.Feature[] => {
      if (layers.length === 1) return byLayer.get(layers[0]) ?? [];
      const out: GeoJSON.Feature[] = [];
      for (const id of layers) {
        const list = byLayer.get(id);
        if (list) for (let i = 0; i < list.length; i++) out.push(list[i]);
      }
      return out;
    };

    const maskScale = fastMode ? Math.min(0.85, dpr) : Math.min(1.25, dpr);
    const mw = Math.max(64, Math.round(w * maskScale));
    const mh = Math.max(64, Math.round(h * maskScale));
    const [wmCanvas, wmCtx] = ensureOffscreen(waterMaskCanvas, mw, mh);
    waterMaskCanvas = wmCanvas;
    const [pmCanvas, pmCtx] = ensureOffscreen(parkMaskCanvas, mw, mh);
    parkMaskCanvas = pmCanvas;
    const [scCanvas, scCtx] = ensureOffscreen(scratchCanvas, mw, mh);
    scratchCanvas = scCanvas;

    // World-space pattern anchor (keeps watercolor washes & woodlands locked to geography while panning)
    const center = map.getCenter();
    const mercScale = 512 * Math.pow(2, map.getZoom());
    const cRad = (Math.max(-85.0511, Math.min(85.0511, center.lat)) * Math.PI) / 180;
    const worldCx = ((center.lng + 180) / 360) * mercScale;
    const worldCy = (0.5 - Math.log(Math.tan(cRad) + 1 / Math.cos(cRad)) / (2 * Math.PI)) * mercScale;
    // Modulo 98688 (384 * 257) avoids float precision loss at high zooms while staying exact across both coprime periods
    const patAnchor = {
      x: -(((worldCx - w * 0.5) % 98688 + 98688) % 98688),
      y: -(((worldCy - h * 0.5) % 98688 + 98688) % 98688),
    };

    // 2a. Seamless Parks / Groves / Foliage Wash
    const parkFeats = safeQuery(['parks-fill']);
    if (pmCtx && scCtx && fillPolygonUnionMask(pmCtx, map, parkFeats, w, h, maskScale)) {
      const parkPat = getCachedPattern(scCtx, `park:${preset}`, () => getParkFillPattern(preset)) ?? '#bdd6b3';
      const parkModPat =
        preset === 'watercolor'
          ? getCachedPattern(scCtx, 'wc-mod:park', () => getWatercolorSecondaryWash('park'))
          : null;
      const parkOutlines =
        preset === 'watercolor'
          ? [
              { color: '#6ea05b', blur: 3.5, offsetPx: 3.5, alpha: 0.48, innerOnly: true },
              { color: '#3a4c34', blur: 0, offsetPx: 1.0, alpha: 0.42 },
            ]
          : preset === 'blueprint'
            ? [{ color: '#b8e0ff', blur: 0, offsetPx: 1.1, alpha: 0.65 }]
            : preset === 'woodcut'
              ? [{ color: '#1b1712', blur: 0, offsetPx: 1.2, alpha: 0.72 }]
              : preset === 'ukiyoe'
                ? [
                    { color: '#2b4d34', blur: 1.5, offsetPx: 3.0, alpha: 0.42, innerOnly: true },
                    { color: '#181512', blur: 0, offsetPx: 1.25, alpha: 0.85 },
                  ]
                : preset === 'charcoal'
                  ? [{ color: '#383630', blur: 0.6, offsetPx: 1.2, alpha: 0.52 }]
                  : preset === 'risograph'
                    ? [{ color: '#1d8a5e', blur: 0, offsetPx: 1.35, alpha: 0.82 }]
                    : preset === 'realmatlas'
                      ? [{ color: '#3a2210', blur: 0, offsetPx: 1.15, alpha: 0.72 }]
                      : [{ color: '#6e5c3a', blur: 0, offsetPx: 1.0, alpha: 0.55 }];

      compositeSeamlessRegion(
        ctx,
        pmCanvas,
        scCanvas,
        scCtx,
        w,
        h,
        maskScale,
        parkPat,
        parkOutlines,
        parkModPat ? { pattern: parkModPat, alpha: 0.44, offsetX: 83, offsetY: 137 } : undefined,
        patAnchor
      );
    }

    // 2b. Seamless Water Silhouette + Signature Coastline Effects (ZERO tile seams!)
    const waterFeats = safeQuery(['water-fill']);
    if (wmCtx && scCtx && fillPolygonUnionMask(wmCtx, map, waterFeats, w, h, maskScale)) {
      const waterPat = getCachedPattern(scCtx, `water:${preset}`, () => getWaterFillPattern(preset)) ?? '#a0c4d8';
      const waterModPat =
        preset === 'watercolor'
          ? getCachedPattern(scCtx, 'wc-mod:water', () => getWatercolorSecondaryWash('water'))
          : null;
      const waterOutlines =
        preset === 'realmatlas'
          ? fastMode
            ? [
                { color: '#4d3219', blur: 0, offsetPx: 5.5, alpha: 0.36, innerOnly: true },
                { color: '#28160a', blur: 0, offsetPx: 1.8, alpha: 0.96 },
              ]
            : [
                // 5-ring tight-to-wide Tolkien engraved shoreline ripples
                { color: '#5c3f24', blur: 0, offsetPx: 18.0, alpha: 0.14, innerOnly: true },
                { color: '#52361c', blur: 0, offsetPx: 12.5, alpha: 0.24, innerOnly: true },
                { color: '#462d16', blur: 0, offsetPx: 8.0, alpha: 0.36, innerOnly: true },
                { color: '#392210', blur: 0, offsetPx: 4.5, alpha: 0.52, innerOnly: true },
                { color: '#28160a', blur: 0, offsetPx: 1.9, alpha: 0.96 },
              ]
          : preset === 'ukiyoe'
            ? [
                { color: '#f2ead4', blur: 0, offsetPx: 3.4, alpha: 0.72, innerOnly: true },
                { color: '#181512', blur: 0, offsetPx: 1.8, alpha: 0.95 },
              ]
            : preset === 'charcoal'
              ? [
                  { color: '#f7f4ec', blur: 0.4, offsetPx: 2.8, alpha: 0.78, innerOnly: true },
                  { color: '#2a2824', blur: 0.6, offsetPx: 1.6, alpha: 0.85 },
                ]
              : preset === 'risograph'
                ? [
                    { color: '#1b52a8', blur: 0, offsetPx: 1.6, alpha: 0.9 },
                  ]
                : preset === 'parchment'
          ? fastMode
            ? [{ color: '#4a311a', blur: 0, offsetPx: 1.4, alpha: 0.85 }]
            : [
                { color: '#63492d', blur: 0.4, offsetPx: 8.5, alpha: 0.24, innerOnly: true },
                { color: '#573d22', blur: 0.3, offsetPx: 4.5, alpha: 0.38, innerOnly: true },
                { color: '#3c2510', blur: 0, offsetPx: 1.6, alpha: 0.90 },
              ]
          : preset === 'watercolor'
            ? fastMode
              ? [{ color: '#3d6f8f', blur: 0, offsetPx: 1.3, alpha: 0.75 }]
              : [
                  { color: '#2e6b94', blur: 4.5, offsetPx: 5.5, alpha: 0.52, innerOnly: true },
                  { color: '#2f3438', blur: 0, offsetPx: 1.25, alpha: 0.72 },
                ]
            : preset === 'blueprint'
              ? [
                  { color: '#b2deff', blur: 0, offsetPx: 4.0, alpha: 0.40, innerOnly: true },
                  { color: '#e8f7ff', blur: 0, offsetPx: 1.5, alpha: 0.94 },
                ]
              : [
                  { color: '#181410', blur: 0, offsetPx: 2.2, alpha: 0.96 },
                  { color: '#efe6d2', blur: 0, offsetPx: 4.0, alpha: 0.88, innerOnly: true },
                  { color: '#181410', blur: 0, offsetPx: 5.8, alpha: 0.80, innerOnly: true },
                ];

      compositeSeamlessRegion(
        ctx,
        wmCanvas,
        scCanvas,
        scCtx,
        w,
        h,
        maskScale,
        waterPat,
        waterOutlines,
        waterModPat ? { pattern: waterModPat, alpha: 0.46, offsetX: 113, offsetY: 67 } : undefined,
        patAnchor
      );
    }

    // 2c. Waterways (rivers & creeks)
    const waterwayFeats = safeQuery(['waterway-lines']);
    if (waterwayFeats.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle =
        preset === 'blueprint'
          ? '#c8e8ff'
          : preset === 'woodcut'
            ? '#181410'
            : preset === 'watercolor'
              ? '#4d8cb3'
              : preset === 'ukiyoe'
                ? '#225988'
                : preset === 'charcoal'
                  ? '#444644'
                  : preset === 'risograph'
                    ? '#1b52a8'
                    : '#3a2412';
      ctx.lineWidth = preset === 'watercolor' ? 2.4 : preset === 'realmatlas' ? 2.3 : 1.5;
      ctx.beginPath();
      const wobble = preset === 'blueprint' ? 0 : preset === 'watercolor' ? 1.4 : preset === 'charcoal' ? 1.25 : 1.0;
      for (let i = 0; i < Math.min(240, waterwayFeats.length); i++) {
        for (const line of extractLineStrings(waterwayFeats[i].geometry)) {
          traceHandLine(ctx, map, line, wobble, 0, 5);
        }
      }
      ctx.stroke();
      // Double-banked winding Tolkien rivers (ink edges with pale cream water core)
      if (preset === 'realmatlas') {
        ctx.strokeStyle = '#eadbb6';
        ctx.lineWidth = 1.05;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2c-bis. Hand-inked DEM mountain ridges & foothills in Realm Atlas mode
    if (preset === 'realmatlas') {
      drawRealmAtlasMountains(ctx, map, w, h, fastMode, onDemReady);
    }

    // 2d. Hand-Drafted Buildings across all 8 drafting modes starting at OpenFreeMap z13
    const zoom = map.getZoom();
    if (zoom >= 13) {
      const bldgFeats = safeQuery(['decode-buildings-anchor']);
      if (bldgFeats.length > 0) {
        // OpenFreeMap groups many buildings into MultiPolygons per tile; flatten ring references first
        // so capping/striding spans all viewport tiles evenly instead of cutting off southern tiles.
        const allRings: RingCoords[] = [];
        for (let i = 0; i < bldgFeats.length; i++) {
          const rings = extractPolygonRings(bldgFeats[i].geometry);
          for (let r = 0; r < rings.length; r++) allRings.push(rings[r]);
        }
        const limit = fastMode ? 2400 : 16000;
        const step = allRings.length > limit ? allRings.length / limit : 1;
        const hatchPat =
          preset !== 'watercolor'
            ? getCachedPattern(ctx, `bldg:${preset}`, () => getBuildingHatchPattern(preset))
            : null;
        const wcPalette = [
          'rgba(206,138,104,0.46)',
          'rgba(218,176,118,0.46)',
          'rgba(164,174,192,0.46)',
          'rgba(196,154,126,0.46)',
        ];

        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        const projBuildings: Array<{ proj: ProjectedRing; hIdx: number; large: boolean }> = [];
        const projFn = activeProject;
        const iterCount = step > 1 ? limit : allRings.length;
        for (let idx = 0; idx < iterCount; idx++) {
          const ring = allRings[step > 1 ? Math.floor(idx * step) : idx];
          const proj: ProjectedRing = [];
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [lng, lat] of ring) {
            let px: number;
            let py: number;
            if (projFn) {
              projFn(lng, lat, scratchPt);
              px = scratchPt[0];
              py = scratchPt[1];
            } else {
              const p = map.project([lng, lat]);
              px = p.x;
              py = p.y;
            }
            proj.push([px, py]);
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
          if (maxX < -10 || minX > w + 10 || maxY < -10 || minY > h + 10) continue;
          if (maxX - minX < 2.5 && maxY - minY < 2.5) continue;
          projBuildings.push({
            proj,
            hIdx: Math.floor(hashGeo(ring[0][0], ring[0][1], 7) * wcPalette.length),
            large: maxX - minX > 16 || maxY - minY > 16,
          });
        }

        // Batched relief shadows for woodcut & watercolor
        if (preset === 'woodcut' || preset === 'watercolor') {
          const sh = preset === 'woodcut' ? 2.5 : 2.6;
          ctx.fillStyle =
            preset === 'woodcut' ? 'rgba(20, 16, 12, 0.88)' : 'rgba(72, 62, 52, 0.22)';
          ctx.beginPath();
          for (const { proj } of projBuildings) {
            ctx.moveTo(proj[0][0] + sh, proj[0][1] + sh);
            for (let k = 1; k < proj.length; k++) {
              ctx.lineTo(proj[k][0] + sh, proj[k][1] + sh);
            }
            ctx.closePath();
          }
          ctx.fill();
        }

        if (preset === 'watercolor') {
          // Batched by 4 watercolor pigment buckets
          for (let c = 0; c < wcPalette.length; c++) {
            ctx.fillStyle = wcPalette[c];
            ctx.beginPath();
            for (const b of projBuildings) {
              if (b.hIdx !== c) continue;
              ctx.moveTo(b.proj[0][0], b.proj[0][1]);
              for (let k = 1; k < b.proj.length; k++) {
                ctx.lineTo(b.proj[k][0], b.proj[k][1]);
              }
              ctx.closePath();
            }
            ctx.fill();
          }
          ctx.strokeStyle = 'rgba(44, 36, 30, 0.78)';
          ctx.lineWidth = 1.05;
          ctx.beginPath();
          for (const { proj } of projBuildings) {
            ctx.moveTo(proj[0][0], proj[0][1]);
            for (let k = 1; k < proj.length; k++) {
              ctx.lineTo(proj[k][0], proj[k][1]);
            }
            ctx.closePath();
          }
          ctx.stroke();
        } else {
          // Single batched hatched fill + outline across all buildings!
          ctx.fillStyle = hatchPat ?? '#cccccc';
          ctx.strokeStyle =
            preset === 'blueprint'
              ? '#eef8ff'
              : preset === 'woodcut' || preset === 'ukiyoe'
                ? '#16120e'
                : preset === 'charcoal'
                  ? '#2e2c28'
                  : preset === 'risograph'
                    ? '#192848'
                    : '#4d351d';
          ctx.lineWidth = preset === 'woodcut' || preset === 'ukiyoe' ? 1.4 : preset === 'blueprint' ? 1.15 : 0.95;
          ctx.beginPath();
          for (const { proj } of projBuildings) {
            ctx.moveTo(proj[0][0], proj[0][1]);
            for (let k = 1; k < proj.length; k++) {
              ctx.lineTo(proj[k][0], proj[k][1]);
            }
            ctx.closePath();
          }
          ctx.fill();
          ctx.stroke();

          // Architectural blueprint corner construction overshoot ticks on larger structures!
          if (preset === 'blueprint' && !fastMode) {
            ctx.strokeStyle = 'rgba(230, 246, 255, 0.52)';
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            const tick = 5.5;
            for (const { proj, large } of projBuildings) {
              if (!large) continue;
              for (let k = 0; k < Math.min(6, proj.length - 1); k++) {
                const a = proj[k];
                const b = proj[(k + 1) % proj.length];
                const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
                if (d < 10) continue;
                const ux = (b[0] - a[0]) / d;
                const uy = (b[1] - a[1]) / d;
                ctx.moveTo(a[0] - ux * tick, a[1] - uy * tick);
                ctx.lineTo(a[0], a[1]);
                ctx.moveTo(b[0], b[1]);
                ctx.lineTo(b[0] + ux * tick, b[1] + uy * tick);
              }
            }
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // 2e. Boundaries & Rail lines
    const bndFeats = safeQuery(['boundaries']);
    if (bndFeats.length > 0) {
      ctx.save();
      ctx.strokeStyle =
        preset === 'blueprint'
          ? 'rgba(205, 236, 255, 0.75)'
          : preset === 'parchment' || preset === 'realmatlas'
            ? 'rgba(148, 48, 30, 0.72)'
            : preset === 'woodcut'
              ? 'rgba(28, 22, 16, 0.75)'
              : 'rgba(98, 86, 74, 0.62)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash(preset === 'blueprint' ? [10, 4, 2, 4] : [6, 4]);
      ctx.beginPath();
      for (let i = 0; i < Math.min(140, bndFeats.length); i++) {
        for (const line of extractLineStrings(bndFeats[i].geometry)) {
          traceHandLine(ctx, map, line, preset === 'blueprint' ? 0 : 0.9, 0, 8);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    const railFeats = safeQuery(['railroads']);
    if (railFeats.length > 0) {
      ctx.save();
      ctx.strokeStyle =
        preset === 'blueprint'
          ? '#d4eeff'
          : preset === 'woodcut'
            ? '#181410'
            : '#4a3828';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < Math.min(200, railFeats.length); i++) {
        for (const line of extractLineStrings(railFeats[i].geometry)) {
          traceHandLine(ctx, map, line, preset === 'blueprint' ? 0 : 0.55, 0, 6);
        }
      }
      ctx.stroke();
      ctx.lineWidth = 3.6;
      ctx.setLineDash([1.5, 6.5]);
      ctx.stroke();
      ctx.restore();
    }

    // 2f. Hand-Drafted Street Network (minor -> major -> highway)
    const minorFeats = safeQuery(['roads-minor']);
    const majorFeats = safeQuery(['roads-major']);
    const hwyFeats = safeQuery(['roads-highway']);

    const roadWobble =
      preset === 'blueprint' ? 0 : preset === 'watercolor' ? 1.35 : preset === 'woodcut' ? 1.15 : 0.95;
    const roadOvershoot = preset === 'watercolor' ? 2.5 : preset === 'blueprint' ? 3.0 : 0;

    const strokeRoadGroup = (
      feats: GeoJSON.Feature[],
      maxCount: number,
      casingColor: string | null,
      casingW: number,
      coreColor: string,
      coreW: number,
      centerDashColor?: string
    ) => {
      if (feats.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const lim = Math.min(maxCount, feats.length);
      const step = feats.length > maxCount ? feats.length / maxCount : 1;
      for (let idx = 0; idx < lim; idx++) {
        const i = step > 1 ? Math.floor(idx * step) : idx;
        for (const line of extractLineStrings(feats[i].geometry)) {
          traceHandLine(ctx, map, line, roadWobble, roadOvershoot, fastMode ? 8 : 5);
        }
      }
      if (casingColor && casingW > 0) {
        ctx.strokeStyle = casingColor;
        ctx.lineWidth = casingW;
        ctx.stroke();
      }
      ctx.strokeStyle = coreColor;
      ctx.lineWidth = coreW;
      ctx.stroke();
      if (centerDashColor) {
        ctx.strokeStyle = centerDashColor;
        ctx.lineWidth = Math.max(0.8, coreW * 0.28);
        ctx.setLineDash([7, 5]);
        ctx.stroke();
      }
      ctx.restore();
    };

    const minorCap = fastMode ? 650 : 2600;
    const majorCap = fastMode ? 500 : 2200;
    const hwyCap = fastMode ? 400 : 1600;

    if (preset === 'realmatlas') {
      // Delicate dotted Shire footpaths, hand-inked double cart tracks, rubricated crimson Great Roads
      ctx.save();
      ctx.setLineDash([2.5, 4.0]);
      strokeRoadGroup(minorFeats, minorCap, null, 0, 'rgba(72, 46, 22, 0.45)', 0.9);
      ctx.restore();
      strokeRoadGroup(majorFeats, majorCap, '#331d0c', 3.4, '#ecd6a6', 1.7);
      strokeRoadGroup(hwyFeats, hwyCap, '#281408', 4.8, '#9e2117', 2.4, '#f2e2bc');
    } else if (preset === 'parchment') {
      strokeRoadGroup(minorFeats, minorCap, 'rgba(98, 72, 42, 0.58)', 2.4, '#faf0d6', 1.2);
      strokeRoadGroup(majorFeats, majorCap, '#4a2e14', 4.6, '#e0b878', 2.5);
      strokeRoadGroup(hwyFeats, hwyCap, '#361d0b', 6.4, '#b23b24', 3.6);
    } else if (preset === 'watercolor') {
      strokeRoadGroup(minorFeats, minorCap, 'rgba(66, 58, 50, 0.45)', 2.2, '#fbf7ee', 1.05);
      strokeRoadGroup(majorFeats, majorCap, 'rgba(244, 192, 92, 0.58)', 7.8, '#3c342e', 1.5);
      strokeRoadGroup(hwyFeats, hwyCap, 'rgba(228, 120, 88, 0.60)', 9.6, '#2a2420', 2.1);
    } else if (preset === 'blueprint') {
      strokeRoadGroup(minorFeats, minorCap, 'rgba(195, 232, 255, 0.65)', 2.6, '#11427d', 1.1);
      strokeRoadGroup(majorFeats, majorCap, '#d8f0ff', 5.2, '#10407a', 3.0, 'rgba(235, 248, 255, 0.78)');
      strokeRoadGroup(hwyFeats, hwyCap, '#ffffff', 7.2, '#155096', 4.4, '#ffffff');
    } else if (preset === 'ukiyoe') {
      strokeRoadGroup(minorFeats, minorCap, '#181512', 2.5, '#f2e8cf', 1.15);
      strokeRoadGroup(majorFeats, majorCap, '#181512', 4.8, '#e3be6f', 2.5);
      strokeRoadGroup(hwyFeats, hwyCap, '#181512', 6.8, '#c73d26', 3.8);
    } else if (preset === 'charcoal') {
      // Double-pass loose sketchy graphite pencil strokes + white chalk highlight on major avenues
      strokeRoadGroup(minorFeats, minorCap, null, 0, 'rgba(42, 40, 36, 0.52)', 1.0);
      strokeRoadGroup(majorFeats, majorCap, 'rgba(34, 32, 28, 0.78)', 4.2, 'rgba(244, 242, 234, 0.85)', 1.8);
      ctx.save();
      ctx.translate(1.2, -0.9);
      strokeRoadGroup(majorFeats, majorCap, null, 0, 'rgba(44, 42, 38, 0.34)', 0.9);
      ctx.restore();
      strokeRoadGroup(hwyFeats, hwyCap, '#1e1c1a', 6.4, '#f4f2ea', 3.0, '#363430');
    } else if (preset === 'risograph') {
      // Deliberately misregistered 3-ink soy plates composited with multiply overprint
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      strokeRoadGroup(minorFeats, minorCap, null, 0, 'rgba(25, 40, 72, 0.42)', 1.1);
      ctx.save();
      ctx.translate(-1.3, 1.1);
      strokeRoadGroup(majorFeats, majorCap, null, 0, 'rgba(27, 82, 168, 0.82)', 3.2);
      ctx.restore();
      ctx.save();
      ctx.translate(1.7, -1.2);
      strokeRoadGroup(hwyFeats, hwyCap, null, 0, 'rgba(232, 56, 80, 0.88)', 4.8);
      ctx.restore();
      ctx.restore();
    } else {
      strokeRoadGroup(minorFeats, minorCap, '#181410', 2.5, '#efe6d2', 0.9);
      strokeRoadGroup(majorFeats, majorCap, '#181410', 5.0, '#efe6d2', 2.2);
      strokeRoadGroup(hwyFeats, hwyCap, '#181410', 7.6, '#efe6d2', 3.8, '#181410');
    }

    // 2g. Active Turn-by-Turn Route in matching hand-drafted ink
    if (route && route.geometry.coordinates.length >= 2) {
      const coords = route.geometry.coordinates as RingCoords;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      traceHandLine(ctx, map, coords, preset === 'blueprint' ? 0 : 1.1, 0, 4);
      ctx.strokeStyle =
        preset === 'blueprint' ? '#071d3b' : preset === 'woodcut' ? '#efe6d2' : '#ffffff';
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.strokeStyle =
        preset === 'blueprint'
          ? '#ffe46b'
          : preset === 'parchment' || preset === 'realmatlas'
            ? '#9c2618'
            : preset === 'woodcut'
              ? '#c43422'
              : '#2d6a4f';
      ctx.lineWidth = 3.8;
      if (preset === 'parchment' || preset === 'realmatlas' || preset === 'blueprint') {
        ctx.setLineDash([10, 6]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 2h. Active Measure / GPX track rendered right on the physical paper sheet
    if (measurePoints && measurePoints.length >= 1) {
      const mCoords = measurePoints.map((p) => [p.lng, p.lat] as [number, number]);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (mCoords.length >= 2) {
        ctx.beginPath();
        traceHandLine(ctx, map, mCoords, preset === 'blueprint' ? 0 : 0.9, 0, 2);
        ctx.strokeStyle = preset === 'blueprint' ? '#ffe46b' : '#b22222';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (mCoords.length <= 200) {
        for (const [lng, lat] of mCoords) {
          const p = map.project([lng, lat]);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = preset === 'blueprint' ? '#071d3b' : '#b22222';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  // 3. Physical paper / cyanotype / rag-laid surface grain composited over ALL ink & washes
  const paperTile = getPaperTextureTile(preset);
  const pat = getCachedPaperPattern(ctx, preset, paperTile);
  if (pat) {
    ctx.save();
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 4. Studio framing, compass rose, architectural title block, and degree neatlines
  drawDraftingFrameAndChrome(ctx, map, w, h, preset);
}

const paperPatternCache = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

function getCachedPaperPattern(
  ctx: CanvasRenderingContext2D,
  preset: string,
  tile: HTMLCanvasElement
): CanvasPattern | null {
  let byPreset = paperPatternCache.get(ctx);
  if (!byPreset) {
    byPreset = new Map();
    paperPatternCache.set(ctx, byPreset);
  }
  let pat = byPreset.get(preset) ?? null;
  if (!pat) {
    pat = ctx.createPattern(tile, 'repeat');
    if (pat) byPreset.set(preset, pat);
  }
  return pat;
}
