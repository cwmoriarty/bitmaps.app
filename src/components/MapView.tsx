import { useEffect, useRef, useState } from 'react';
import maplibregl, { type Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  hexToAbgr32,
  measureBitmapTextCells,
  normalizeAsciiUpper,
  plotBitmapText,
} from '../lib/bitmapFont';
import {
  buildAnsiPaletteQuantizer,
  buildRgb444AnsiQuantizer,
  buildTruecolorAnsiQuantizer,
  convertRgbaToCp437Grid,
  encodeCp437String,
  quantizeRgbToAnsiAbgr,
  rasterizeCp437BufferToAbgr,
  stampCp437Label,
  type AnsiPaletteQuantizer,
} from '../lib/cp437';
import { createRetroGpuPipeline, type RetroGpuPipeline } from '../lib/retroShader';
import { getComputerCanvasFontSpec, resolveComputerFont } from '../lib/int10hFonts';
import {
  ensurePMTilesProtocol,
  getEmulatorPalette,
  getFramebufferMetrics,
  getLabelColors,
  getNativePixelRatio,
  getPixelGrid,
  getResolutionLodBias,
  isPMTilesProtocolReady,
  isValidPmtilesUrl,
  resolveMapStyle,
} from '../lib/mapStyles';
import type { ColorScheme } from '../lib/theme';
import {
  isClassicGamePreset,
  isDraftingPreset,
  type DisplayMode,
  type LngLat,
  type MapStylePreset,
  type Place,
  type ResolutionMode,
  type RouteResult,
  type SavedPlace,
} from '../types/map';

interface MapViewProps {
  stylePreset: MapStylePreset;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  ansiMode: boolean;
  crtScanlines?: boolean;
  suspended?: boolean;
  showTrainStations: boolean;
  showSlopeShading?: boolean;
  showContours?: boolean;
  colorScheme: ColorScheme;
  pmtilesUrl: string;
  initialCenter?: LngLat;
  initialZoom?: number;
  initialBearing?: number;
  initialPitch?: number;
  selectedPlace: Place | null;
  savedPlaces: SavedPlace[];
  route: RouteResult | null;
  measurePoints?: ReadonlyArray<LngLat>;
  userLocation: LngLat | null;
  userHeading: number | null;
  isNavigating: boolean;
  measureOpen?: boolean;
  onMapClick: (coords: LngLat) => void;
  onMapCenterChange?: (coords: LngLat) => void;
  onMapViewChange?: (view: { lng: number; lat: number; zoom: number; bearing: number; pitch: number }) => void;
  onUserInteract?: () => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  mapRefOut: React.MutableRefObject<MapLibreMap | null>;
}

const ROUTE_SOURCE_ID = 'bitmaps-route-source';
const ROUTE_CASING_LAYER_ID = 'bitmaps-route-casing';
const ROUTE_LINE_LAYER_ID = 'bitmaps-route-line';

// Harvard SYMAP / BASIC line-printer overstrike density symbols
const SYMAP_RAMP = [' ', '.', ':', '-', '+', '=', '*', '#', '@'];

const CGA_PALETTE_RGB: Array<[number, number, number, string]> = [
  [0, 0, 0, '#000000'],
  [85, 255, 255, '#55ffff'],
  [255, 85, 255, '#ff55ff'],
  [255, 255, 255, '#ffffff'],
];

const CGARG_PALETTE_RGB: Array<[number, number, number, string]> = [
  [0, 0, 0, '#000000'],
  [85, 255, 85, '#55ff55'],
  [255, 85, 85, '#ff5555'],
  [255, 255, 85, '#ffff55'],
];

const STN_LCD_PALETTE_RGB: Array<[number, number, number, string]> = [
  [15, 56, 15, '#0f380f'],
  [48, 98, 48, '#306230'],
  [139, 172, 15, '#8bac0f'],
  [155, 188, 15, '#9bbc0f'],
];

const ZX_PALETTE_RGB: Array<[number, number, number, string]> = [
  [0, 0, 0, '#000000'],
  [0, 0, 215, '#0000d7'],
  [215, 0, 0, '#d70000'],
  [215, 0, 215, '#d700d7'],
  [0, 215, 0, '#00d700'],
  [0, 215, 215, '#00d7d7'],
  [215, 215, 0, '#d7d700'],
  [215, 215, 215, '#d7d7d7'],
  [0, 0, 255, '#0000ff'],
  [255, 0, 0, '#ff0000'],
  [255, 0, 255, '#ff00ff'],
  [0, 255, 0, '#00ff00'],
  [0, 255, 255, '#00ffff'],
  [255, 255, 0, '#ffff00'],
  [255, 255, 255, '#ffffff'],
];

const VFD_PALETTE_RGB: Array<[number, number, number, string]> = [
  [4, 13, 14, '#040d0e'],
  [10, 56, 49, '#0a3831'],
  [21, 153, 130, '#159982'],
  [46, 255, 213, '#2effd5'],
  [158, 40, 18, '#9e2812'],
  [255, 79, 43, '#ff4f2b'],
];

const XYVECTOR_PALETTE_RGB: Array<[number, number, number, string]> = [
  [2, 7, 6, '#020706'],
  [25, 158, 120, '#199e78'],
  [40, 240, 184, '#28f0b8'],
  [125, 255, 232, '#7dffe8'],
  [234, 255, 251, '#eafffb'],
];

const EGA_PALETTE_RGB: Array<[number, number, number, string]> = [
  [0, 0, 0, '#000000'],
  [170, 0, 0, '#aa0000'],
  [0, 170, 0, '#00aa00'],
  [170, 85, 0, '#aa5500'],
  [0, 0, 170, '#0000aa'],
  [170, 0, 170, '#aa00aa'],
  [0, 170, 170, '#00aaaa'],
  [170, 170, 170, '#aaaaaa'],
  [85, 85, 85, '#555555'],
  [255, 85, 85, '#ff5555'],
  [85, 255, 85, '#55ff55'],
  [255, 255, 85, '#ffff55'],
  [85, 85, 255, '#5555ff'],
  [255, 85, 255, '#ff55ff'],
  [85, 255, 255, '#55ffff'],
  [255, 255, 255, '#ffffff'],
];

function buildRgb555Lut(palette: Array<[number, number, number, string]>): Uint32Array {
  const lut = new Uint32Array(32768);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let bestDist = Infinity;
        let br = 0;
        let bg = 0;
        let bb = 0;
        for (const [pr, pg, pb] of palette) {
          const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
          if (d < bestDist) {
            bestDist = d;
            br = pr;
            bg = pg;
            bb = pb;
          }
        }
        // Little-endian ABGR32 for ImageData Uint32Array view
        lut[(r5 << 10) | (g5 << 5) | b5] = (255 << 24) | (bb << 16) | (bg << 8) | br;
      }
    }
  }
  return lut;
}

function buildFourToneLumaLut(
  tones: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ]
): Uint32Array {
  const lut = new Uint32Array(32768);
  const abgr = tones.map(([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        lut[(r5 << 10) | (g5 << 5) | b5] =
          luma < 14 ? abgr[0] : luma < 84 ? abgr[1] : luma < 164 ? abgr[2] : abgr[3];
      }
    }
  }
  return lut;
}

function buildOcs12BitLut(): Uint32Array {
  // 1985 12-bit (4-bit per channel = 4,096-color) hardware DAC quantizer
  const lut = new Uint32Array(32768);
  for (let r5 = 0; r5 < 32; r5++) {
    const r4 = ((r5 >> 1) * 17) & 255;
    for (let g5 = 0; g5 < 32; g5++) {
      const g4 = ((g5 >> 1) * 17) & 255;
      for (let b5 = 0; b5 < 32; b5++) {
        const b4 = ((b5 >> 1) * 17) & 255;
        lut[(r5 << 10) | (g5 << 5) | b5] = ((255 << 24) | (b4 << 16) | (g4 << 8) | r4) >>> 0;
      }
    }
  }
  return lut;
}

function buildVfdDualLut(): Uint32Array {
  const lut = new Uint32Array(32768);
  const bg = ((255 << 24) | (14 << 16) | (13 << 8) | 4) >>> 0; // #040d0e
  const t1 = ((255 << 24) | (49 << 16) | (56 << 8) | 10) >>> 0; // #0a3831
  const t2 = ((255 << 24) | (130 << 16) | (153 << 8) | 21) >>> 0; // #159982
  const t3 = ((255 << 24) | (213 << 16) | (255 << 8) | 46) >>> 0; // #2effd5
  const r1 = ((255 << 24) | (18 << 16) | (40 << 8) | 158) >>> 0; // #9e2812
  const r2 = ((255 << 24) | (43 << 16) | (79 << 8) | 255) >>> 0; // #ff4f2b
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const key = (r5 << 10) | (g5 << 5) | b5;
        if (luma < 16) {
          lut[key] = bg;
        } else if (r > g * 1.35 && r > b * 1.35 && r >= 90) {
          lut[key] = r >= 180 ? r2 : r1;
        } else {
          lut[key] = luma < 72 ? t1 : luma < 160 ? t2 : t3;
        }
      }
    }
  }
  return lut;
}

// 16-step IBM VGA 6-bit DAC grayscale ramp (registers 16..31) + 6x6x6 color cube (registers 32..247)
const VGA_GRAY_STEPS = [0, 20, 28, 36, 44, 52, 60, 68, 76, 88, 100, 116, 136, 160, 192, 252] as const;
const VGA_CUBE_STEPS = [0, 52, 100, 152, 204, 252] as const;

function nearestTwoCubeIndices(v: number): [number, number] {
  let i0 = 0;
  let d0 = Math.abs(v - VGA_CUBE_STEPS[0]);
  for (let i = 1; i < 6; i++) {
    const d = Math.abs(v - VGA_CUBE_STEPS[i]);
    if (d < d0) {
      d0 = d;
      i0 = i;
    }
  }
  const prev = i0 > 0 ? i0 - 1 : -1;
  const next = i0 < 5 ? i0 + 1 : -1;
  if (prev < 0) return [i0, next];
  if (next < 0) return [i0, prev];
  return Math.abs(v - VGA_CUBE_STEPS[prev]) <= Math.abs(v - VGA_CUBE_STEPS[next])
    ? [i0, prev]
    : [i0, next];
}

// Analytical exact nearest-neighbor builder for the 248-color VGA DAC (~7.5x faster than brute-forcing 248 entries)
function buildVga256Lut(): Uint32Array {
  const lut = new Uint32Array(32768);
  const baseColors: Array<readonly [number, number, number]> = [
    ...EGA_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const),
    ...VGA_GRAY_STEPS.map((g) => [g, g, g] as const),
  ];
  const baseAbgr = baseColors.map(([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0);

  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    const [r0] = nearestTwoCubeIndices(r);
    const cr = VGA_CUBE_STEPS[r0];
    const drC = r - cr;
    const drC2 = drC * drC;
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      const [g0] = nearestTwoCubeIndices(g);
      const cg = VGA_CUBE_STEPS[g0];
      const dgC = g - cg;
      const dgC2 = dgC * dgC;
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        const [b0] = nearestTwoCubeIndices(b);
        const cb = VGA_CUBE_STEPS[b0];
        const dbC = b - cb;
        let bestDist = drC2 + dgC2 + dbC * dbC;
        let bestAbgr = ((255 << 24) | (cb << 16) | (cg << 8) | cr) >>> 0;

        for (let i = 0; i < baseColors.length; i++) {
          const [pr, pg, pb] = baseColors[i];
          const dr = r - pr;
          const dg = g - pg;
          const db = b - pb;
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) {
            bestDist = d;
            bestAbgr = baseAbgr[i];
          }
        }
        lut[(r5 << 10) | (g5 << 5) | b5] = bestAbgr;
      }
    }
  }
  return lut;
}

// 248-color VGA / xterm-style ANSI quantizer using perceptual Oklab nearest + optical shade blending
function buildVga256AnsiQuantizer(): AnsiPaletteQuantizer {
  const palette: Array<readonly [number, number, number]> = [
    ...EGA_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const),
    ...VGA_GRAY_STEPS.map((g) => [g, g, g] as const),
  ];
  for (const r of VGA_CUBE_STEPS) {
    for (const g of VGA_CUBE_STEPS) {
      for (const b of VGA_CUBE_STEPS) {
        palette.push([r, g, b]);
      }
    }
  }
  return buildAnsiPaletteQuantizer(palette);
}

// Lazy cached display LUTs (zero synchronous module-load startup cost)
const displayLutCache = new Map<DisplayMode, Uint32Array>();

function getDisplayLut(mode: DisplayMode): Uint32Array | null {
  if (mode === 'svga' || mode === 'native' || mode === 'mac1bit') return null;
  const cached = displayLutCache.get(mode);
  if (cached) return cached;

  let built: Uint32Array;
  switch (mode) {
    case 'mono':
      built = buildFourToneLumaLut([
        [0, 0, 0],
        [24, 120, 24],
        [54, 212, 54],
        [125, 255, 125],
      ]);
      break;
    case 'amber':
      built = buildFourToneLumaLut([
        [8, 4, 0],
        [74, 41, 0],
        [184, 107, 0],
        [255, 176, 0],
      ]);
      break;
    case 'plasma':
      built = buildFourToneLumaLut([
        [20, 4, 1],
        [92, 25, 3],
        [184, 55, 8],
        [255, 90, 20],
      ]);
      break;
    case 'stnlcd':
      built = buildRgb555Lut(STN_LCD_PALETTE_RGB);
      break;
    case 'cga':
      built = buildRgb555Lut(CGA_PALETTE_RGB);
      break;
    case 'cgarg':
      built = buildRgb555Lut(CGARG_PALETTE_RGB);
      break;
    case 'zxclash':
      built = buildRgb555Lut(ZX_PALETTE_RGB);
      break;
    case 'ega':
      built = buildRgb555Lut(EGA_PALETTE_RGB);
      break;
    case 'ocs12':
      built = buildOcs12BitLut();
      break;
    case 'vfd':
      built = buildVfdDualLut();
      break;
    case 'xyvector':
      built = buildRgb555Lut(XYVECTOR_PALETTE_RGB);
      break;
    case 'vga':
      built = buildVga256Lut();
      break;
  }
  displayLutCache.set(mode, built);
  return built;
}

// Lazy cached ANSI palette quantizers (built on demand only when ANSI ART is enabled)
const ansiQuantizerCache = new Map<string, AnsiPaletteQuantizer>();

function getAnsiQuantizer(mode: DisplayMode): AnsiPaletteQuantizer {
  const key = mode === 'svga' || mode === 'native' ? 'truecolor' : mode;
  const cached = ansiQuantizerCache.get(key);
  if (cached) return cached;

  let built: AnsiPaletteQuantizer;
  switch (key) {
    case 'truecolor':
      built = buildTruecolorAnsiQuantizer();
      break;
    case 'ocs12':
      built = buildRgb444AnsiQuantizer();
      break;
    case 'vga':
      built = buildVga256AnsiQuantizer();
      break;
    case 'mono':
      built = buildAnsiPaletteQuantizer([
        [0, 0, 0],
        [24, 120, 24],
        [54, 212, 54],
        [125, 255, 125],
      ]);
      break;
    case 'amber':
      built = buildAnsiPaletteQuantizer([
        [8, 4, 0],
        [74, 41, 0],
        [184, 107, 0],
        [255, 176, 0],
      ]);
      break;
    case 'plasma':
      built = buildAnsiPaletteQuantizer([
        [20, 4, 1],
        [92, 25, 3],
        [184, 55, 8],
        [255, 90, 20],
      ]);
      break;
    case 'mac1bit':
      built = buildAnsiPaletteQuantizer([
        [0, 0, 0],
        [255, 255, 255],
      ]);
      break;
    case 'stnlcd':
      built = buildAnsiPaletteQuantizer(STN_LCD_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
    case 'cga':
      built = buildAnsiPaletteQuantizer(CGA_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
    case 'cgarg':
      built = buildAnsiPaletteQuantizer(CGARG_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
    case 'zxclash':
      built = buildAnsiPaletteQuantizer(ZX_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
    case 'vfd':
      built = buildAnsiPaletteQuantizer(VFD_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
    case 'xyvector':
      built = buildAnsiPaletteQuantizer(XYVECTOR_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
    default:
      built = buildAnsiPaletteQuantizer(EGA_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const));
      break;
  }

  ansiQuantizerCache.set(key, built);
  return built;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type LabelKind = 'primary' | 'neighborhood' | 'station' | 'airport' | 'street' | 'poi';

interface ProgressiveLabelItem {
  name: string;
  kind: LabelKind;
  priority: number;
  coords: [number, number];
}

const STREET_ABBREV_PAIRS: Array<[RegExp, string]> = [
  [/\bBoulevard\b/gi, 'Blvd'],
  [/\bExpressway\b/gi, 'Expy'],
  [/\bParkway\b/gi, 'Pkwy'],
  [/\bTurnpike\b/gi, 'Tpke'],
  [/\bHighway\b/gi, 'Hwy'],
  [/\bAvenue\b/gi, 'Ave'],
  [/\bStreet\b/gi, 'St'],
  [/\bRoad\b/gi, 'Rd'],
  [/\bDrive\b/gi, 'Dr'],
  [/\bPlace\b/gi, 'Pl'],
  [/\bCourt\b/gi, 'Ct'],
  [/\bLane\b/gi, 'Ln'],
  [/\bTerrace\b/gi, 'Ter'],
  [/\bSquare\b/gi, 'Sq'],
  [/^West\s+/i, 'W '],
  [/^East\s+/i, 'E '],
  [/^North\s+/i, 'N '],
  [/^South\s+/i, 'S '],
];

function compactStreetName(raw: string): string {
  let out = raw.trim();
  if (out.length <= 16) return out;
  for (const [re, rep] of STREET_ABBREV_PAIRS) {
    out = out.replace(re, rep);
  }
  return out;
}

// Zero-allocation Liang-Barsky clip returning packed [t0, t1] via shared scratch tuple
const clipOut: [number, number] = [0, 0];

function clipSegmentToBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;

  // Left: -dx, x0 - minX
  if (Math.abs(dx) < 1e-9) {
    if (x0 < minX || x0 > maxX) return false;
  } else {
    const rL = (x0 - minX) / -dx;
    if (-dx < 0) {
      if (rL > t1) return false;
      if (rL > t0) t0 = rL;
    } else {
      if (rL < t0) return false;
      if (rL < t1) t1 = rL;
    }
    const rR = (maxX - x0) / dx;
    if (dx < 0) {
      if (rR > t1) return false;
      if (rR > t0) t0 = rR;
    } else {
      if (rR < t0) return false;
      if (rR < t1) t1 = rR;
    }
  }

  // Top & Bottom
  if (Math.abs(dy) < 1e-9) {
    if (y0 < minY || y0 > maxY) return false;
  } else {
    const rT = (y0 - minY) / -dy;
    if (-dy < 0) {
      if (rT > t1) return false;
      if (rT > t0) t0 = rT;
    } else {
      if (rT < t0) return false;
      if (rT < t1) t1 = rT;
    }
    const rB = (maxY - y0) / dy;
    if (dy < 0) {
      if (rB > t1) return false;
      if (rB > t0) t0 = rB;
    } else {
      if (rB < t0) return false;
      if (rB < t1) t1 = rB;
    }
  }

  if (t0 >= t1) return false;
  clipOut[0] = t0;
  clipOut[1] = t1;
  return true;
}

function findVisibleStreetMidpoint(
  map: MapLibreMap,
  geom: GeoJSON.Geometry,
  viewW: number,
  viewH: number
): { coords: [number, number]; visiblePx: number } | null {
  if (geom.type === 'Point') {
    const [lng, lat] = geom.coordinates as [number, number];
    const pt = map.project([lng, lat]);
    if (pt.x < 48 || pt.x > viewW - 48 || pt.y < 54 || pt.y > viewH - 44) return null;
    return { coords: [lng, lat], visiblePx: 80 };
  }

  const lines: number[][][] =
    geom.type === 'LineString'
      ? [geom.coordinates]
      : geom.type === 'MultiLineString'
        ? geom.coordinates
        : [];
  if (lines.length === 0) return null;

  const minX = 44;
  const maxX = viewW - 44;
  const minY = 52;
  const maxY = viewH - 42;

  let bestSegs: Array<{
    c0: [number, number];
    c1: [number, number];
    len: number;
  }> | null = null;
  let bestLen = 0;

  for (const ring of lines) {
    if (ring.length < 2) continue;
    let curSegs: Array<{ c0: [number, number]; c1: [number, number]; len: number }> = [];
    let curLen = 0;

    let prevCoord = ring[0] as [number, number];
    let prevPt = map.project(prevCoord);

    for (let i = 1; i < ring.length; i++) {
      const nextCoord = ring[i] as [number, number];
      const nextPt = map.project(nextCoord);
      const clipped = clipSegmentToBox(
        prevPt.x,
        prevPt.y,
        nextPt.x,
        nextPt.y,
        minX,
        minY,
        maxX,
        maxY
      );

      if (clipped) {
        const t0 = clipOut[0];
        const t1 = clipOut[1];
        const fullLen = Math.hypot(nextPt.x - prevPt.x, nextPt.y - prevPt.y);
        const segLen = (t1 - t0) * fullLen;
        if (segLen > 0.5) {
          const c0: [number, number] = [
            prevCoord[0] + (nextCoord[0] - prevCoord[0]) * t0,
            prevCoord[1] + (nextCoord[1] - prevCoord[1]) * t0,
          ];
          const c1: [number, number] = [
            prevCoord[0] + (nextCoord[0] - prevCoord[0]) * t1,
            prevCoord[1] + (nextCoord[1] - prevCoord[1]) * t1,
          ];
          curSegs.push({ c0, c1, len: segLen });
          curLen += segLen;
        }
        if (t1 < 1 && curLen > 0) {
          if (curLen > bestLen) {
            bestLen = curLen;
            bestSegs = curSegs;
          }
          curSegs = [];
          curLen = 0;
        }
      } else if (curLen > 0) {
        if (curLen > bestLen) {
          bestLen = curLen;
          bestSegs = curSegs;
        }
        curSegs = [];
        curLen = 0;
      }

      prevCoord = nextCoord;
      prevPt = nextPt;
    }

    if (curLen > bestLen) {
      bestLen = curLen;
      bestSegs = curSegs;
    }
  }

  if (!bestSegs || bestLen < 46) return null;

  const targetDist = bestLen / 2;
  let acc = 0;
  for (const seg of bestSegs) {
    if (acc + seg.len >= targetDist) {
      const t = (targetDist - acc) / seg.len;
      return {
        coords: [
          seg.c0[0] + (seg.c1[0] - seg.c0[0]) * t,
          seg.c0[1] + (seg.c1[1] - seg.c0[1]) * t,
        ],
        visiblePx: bestLen,
      };
    }
    acc += seg.len;
  }

  const last = bestSegs[bestSegs.length - 1];
  return { coords: last.c1, visiblePx: bestLen };
}

const TRANSIT_POI_CLASSES = new Set([
  'railway',
  'rail',
  'bus',
  'ferry_terminal',
  'entrance',
  'aerialway',
]);

const MAJOR_STATION_NAME_RE =
  /\b(station|terminal|central|union|penn|amtrak|junction|international|gare|hauptbahnhof|bahnhof|stazione|estaci[oó]n|centraal)\b/i;

function isMajorTrainStation(
  props: Record<string, unknown> | undefined,
  rawName: string
): boolean {
  if (!props) return false;
  const cls = String(props.class || '');
  if (cls !== 'railway' && cls !== 'rail') return false;

  const subclass = String(props.subclass || '');
  // Strictly mainline/commuter rail stations — exclude subway, tram_stop, light_rail, halt, entrance
  if (subclass && subclass !== 'station') return false;

  const rank = Number(props.rank ?? 20);
  if (rank > 14) return false;

  let langCount = 0;
  for (const key of Object.keys(props)) {
    if (key.startsWith('name:')) langCount++;
  }

  // Major rail hubs carry broad Wikidata translations (11+ languages) or explicit station/terminal naming
  if (langCount >= 11) return true;
  if (rank <= 8 && MAJOR_STATION_NAME_RE.test(rawName)) return true;
  return false;
}

function isCoordInCameraFrustum(
  map: MapLibreMap,
  coords: [number, number],
  viewW: number,
  viewH: number,
  pitch: number
): boolean {
  const pt = map.project(coords);
  if (pt.x < 16 || pt.x > viewW - 16 || pt.y < 16 || pt.y > viewH - 16) return false;
  // Flat 2D Mercator (pitch <= 1) has no behind-camera horizon wrap; skip costly unproject()
  if (pitch <= 1) return true;
  const back = map.unproject(pt);
  if (Math.abs(back.lat - coords[1]) > 8) return false;
  const dLng = Math.abs(((((back.lng - coords[0]) % 360) + 540) % 360) - 180);
  return dLng <= 12;
}

function collectProgressiveMapLabels(
  map: MapLibreMap,
  isMixedCase: boolean,
  showTrainStations: boolean,
  lodBias = 0
): ProgressiveLabelItem[] {
  if (!map.isStyleLoaded() || !map.getSource('openmaptiles')) return [];

  const canvasEl = map.getCanvas();
  const viewW = canvasEl.clientWidth || 1024;
  const viewH = canvasEl.clientHeight || 768;
  const zoom = map.getZoom() + lodBias;
  const pitch = map.getPitch();
  const items: ProgressiveLabelItem[] = [];
  const format = (raw: string) => (isMixedCase ? raw.trim() : normalizeAsciiUpper(raw.trim()));

  // 1. Places: cities/towns -> villages/suburbs -> neighborhoods/quarters as zoom increases
  const placeFeatures = map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' });
  for (const f of placeFeatures) {
    if (f.geometry.type !== 'Point') continue;
    const coords = f.geometry.coordinates as [number, number];
    if (!isCoordInCameraFrustum(map, coords, viewW, viewH, pitch)) continue;
    const rawName = String(f.properties?.name_en || f.properties?.name || '');
    if (!rawName) continue;
    const cls = String(f.properties?.class || '');
    const rank = Number(f.properties?.rank ?? 10);

    if ((cls === 'country' || cls === 'state') && zoom < 7.5) {
      items.push({
        name: format(rawName),
        kind: 'primary',
        priority: rank,
        coords,
      });
    } else if (cls === 'city' || cls === 'town') {
      items.push({
        name: format(rawName),
        kind: 'primary',
        priority: 10 + rank,
        coords,
      });
    } else if ((cls === 'village' || cls === 'borough') && zoom >= 10) {
      items.push({
        name: format(rawName),
        kind: 'primary',
        priority: 30 + rank,
        coords,
      });
    } else if ((cls === 'suburb' || cls === 'island') && zoom >= 11.2) {
      items.push({
        name: format(rawName),
        kind: 'neighborhood',
        priority: 45 + rank,
        coords,
      });
    } else if (
      (cls === 'neighbourhood' ||
        cls === 'quarter' ||
        cls === 'hamlet' ||
        cls === 'isolated_dwelling') &&
      zoom >= 12.2
    ) {
      items.push({
        name: format(rawName),
        kind: 'neighborhood',
        priority: 60 + rank,
        coords,
      });
    }
  }

  // 2. Airports at z >= 10.5
  if (zoom >= 10.5) {
    const airports = map.querySourceFeatures('openmaptiles', { sourceLayer: 'aerodrome_label' });
    for (const f of airports) {
      if (f.geometry.type !== 'Point') continue;
      const coords = f.geometry.coordinates as [number, number];
      if (!isCoordInCameraFrustum(map, coords, viewW, viewH, pitch)) continue;
      const iata = String(f.properties?.iata || '').trim();
      const rawName = String(f.properties?.name_en || f.properties?.name || '').trim();
      if (!iata && !rawName) continue;
      const label = iata ? `[A] ${format(rawName || iata)}` : `[A] ${format(rawName)}`;
      items.push({
        name: label,
        kind: 'airport',
        priority: 38,
        coords,
      });
    }
  }

  // 3. Major Train Stations (z >= 11.3, when enabled) and progressive non-transit Locations/POIs (z >= 13+)
  if (zoom >= 11.3) {
    const pois = map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' });
    const maxPoiRank = zoom >= 15.3 ? 28 : zoom >= 14.2 ? 15 : zoom >= 13.0 ? 7 : 0;

    for (const f of pois) {
      if (f.geometry.type !== 'Point') continue;
      const coords = f.geometry.coordinates as [number, number];
      if (!isCoordInCameraFrustum(map, coords, viewW, viewH, pitch)) continue;
      const rawName = String(f.properties?.name_en || f.properties?.name || '').trim();
      if (!rawName) continue;
      const cls = String(f.properties?.class || '');
      const rank = Number(f.properties?.rank ?? 20);

      if (TRANSIT_POI_CLASSES.has(cls)) {
        // Never allow minor subway/bus/light-rail stops to leak into general POIs
        if (showTrainStations && isMajorTrainStation(f.properties as Record<string, unknown>, rawName)) {
          let langCount = 0;
          for (const key of Object.keys(f.properties ?? {})) {
            if (key.startsWith('name:')) langCount++;
          }
          items.push({
            name: `[T] ${format(rawName)}`,
            kind: 'station',
            priority: 46 + Math.max(0, 12 - Math.min(12, Math.floor(langCount / 3))) + Math.min(rank, 10),
            coords,
          });
        }
      } else if (maxPoiRank > 0 && rank <= maxPoiRank) {
        items.push({
          name: format(rawName),
          kind: 'poi',
          priority: 80 + rank,
          coords,
        });
      }
    }
  }

  // 4. Progressive Street & Highway Names as user zooms in (z >= 13.0)
  if (zoom >= 13.0) {
    const streets = map.querySourceFeatures('openmaptiles', {
      sourceLayer: 'transportation_name',
    });

    const bestStreets = new Map<
      string,
      { name: string; priority: number; coords: [number, number]; visiblePx: number }
    >();

    for (const f of streets) {
      const cls = String(f.properties?.class || '');
      let classPriority = 0;
      if (cls === 'motorway' || cls === 'trunk') {
        classPriority = 71;
      } else if ((cls === 'primary' || cls === 'secondary') && zoom >= 13.5) {
        classPriority = cls === 'primary' ? 74 : 76;
      } else if (cls === 'tertiary' && zoom >= 14.2) {
        classPriority = 80;
      } else if (cls === 'minor' && zoom >= 14.8) {
        classPriority = 84;
      } else if (cls === 'service' && zoom >= 16.4) {
        classPriority = 92;
      } else {
        continue;
      }

      const rawName = String(
        f.properties?.name_en || f.properties?.name || f.properties?.ref || ''
      ).trim();
      if (!rawName) continue;

      const mid = findVisibleStreetMidpoint(map, f.geometry, viewW, viewH);
      if (!mid) continue;

      const labelText = format(compactStreetName(rawName));
      const prev = bestStreets.get(labelText);
      if (!prev || mid.visiblePx > prev.visiblePx) {
        bestStreets.set(labelText, {
          name: labelText,
          priority: classPriority,
          coords: mid.coords,
          visiblePx: mid.visiblePx,
        });
      }
    }

    for (const st of bestStreets.values()) {
      items.push({
        name: st.name,
        kind: 'street',
        priority: st.priority,
        coords: st.coords,
      });
    }
  }

  items.sort((a, b) => a.priority - b.priority);
  return items;
}

function plotCrosshairToU32(
  u32: Uint32Array,
  cols: number,
  rows: number,
  cx: number,
  cy: number,
  arm: number,
  fgAbgr: number,
  bgAbgr: number
): void {
  const put = (x: number, y: number, c: number) => {
    if (x >= 0 && x < cols && y >= 0 && y < rows) {
      u32[y * cols + x] = c;
    }
  };
  // 1-cell halo outline around crosshair arms & center ring
  for (let d = -arm; d <= arm; d++) {
    for (let t = -1; t <= 1; t++) {
      put(cx + d, cy + t, bgAbgr);
      put(cx + t, cy + d, bgAbgr);
    }
  }
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      put(cx + dx, cy + dy, bgAbgr);
    }
  }
  // Crisp 1-cell foreground arms & center dot
  for (let d = -arm; d <= arm; d++) {
    if (Math.abs(d) !== 1) {
      put(cx + d, cy, fgAbgr);
      put(cx, cy + d, fgAbgr);
    }
  }
}

function drawCrosshair2d(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  arm: number,
  fgHex: string,
  bgHex: string
): void {
  ctx.fillStyle = bgHex;
  ctx.fillRect(cx - arm - 1, cy - 2, arm * 2 + 3, 5);
  ctx.fillRect(cx - 2, cy - arm - 1, 5, arm * 2 + 3);
  ctx.fillRect(cx - 3, cy - 3, 7, 7);

  ctx.fillStyle = fgHex;
  ctx.fillRect(cx - arm, cy - 1, arm - 2, 3);
  ctx.fillRect(cx + 3, cy - 1, arm - 2, 3);
  ctx.fillRect(cx - 1, cy - arm, 3, arm - 2);
  ctx.fillRect(cx - 1, cy + 3, 3, arm - 2);
  ctx.fillRect(cx - 1, cy - 1, 3, 3);
}

function drawSmoothMarker2d(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fgHex: string,
  ringHex: string,
  withGlow = false
): void {
  ctx.save();
  if (withGlow) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = fgHex;
    ctx.globalAlpha = 0.2;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 1.8, 0, Math.PI * 2);
  ctx.fillStyle = ringHex;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = fgHex;
  ctx.fill();
  ctx.restore();
}

type PatchedGL = (WebGLRenderingContext | WebGL2RenderingContext) & {
  __pixelVectorPatched?: boolean;
  __bitmapsHardPixels?: boolean;
};

type PatchedProgram = WebGLProgram & {
  __bitmapsHardLoc?: WebGLUniformLocation | null;
};

function injectHardUniformDecl(source: string): string {
  const precisionRe = /precision\s+(highp|mediump|lowp)\s+float\s*;/;
  if (precisionRe.test(source)) {
    return source.replace(precisionRe, '$&\nuniform float u_bitmaps_hard;');
  }
  if (source.startsWith('#version')) {
    const nl = source.indexOf('\n');
    if (nl !== -1) {
      return `${source.slice(0, nl + 1)}uniform float u_bitmaps_hard;\n${source.slice(nl + 1)}`;
    }
  }
  return `uniform float u_bitmaps_hard;\n${source}`;
}

function setHardPixelShadersEnabled(map: MapLibreMap, enabled: boolean): void {
  const gl = (map.getCanvas().getContext('webgl2') ||
    map.getCanvas().getContext('webgl')) as PatchedGL | null;
  if (!gl) return;
  if (gl.__bitmapsHardPixels !== enabled) {
    gl.__bitmapsHardPixels = enabled;
    map.triggerRepaint();
  }
}

function installPixelVectorShaders(map: MapLibreMap, initialHard: boolean): void {
  const gl = (map.getCanvas().getContext('webgl2') ||
    map.getCanvas().getContext('webgl')) as PatchedGL | null;
  if (!gl || gl.__pixelVectorPatched) return;
  gl.__pixelVectorPatched = true;
  gl.__bitmapsHardPixels = initialHard;

  const origShaderSource = gl.shaderSource.bind(gl);
  gl.shaderSource = (shader: WebGLShader, source: string) => {
    let patched = source;
    if (patched.includes('blur2=')) {
      // Toggleable hard 1-bit pixel vectors for retro adapters vs smooth antialiased lines for NATIVE/Drafting
      let replaced = false;
      if (patched.includes('dash_alpha*opacity')) {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*\(alpha\*dash_alpha\*opacity\);/,
          'if(u_bitmaps_hard>0.5){alpha*=dash_alpha;if(alpha<0.46){discard;}alpha=1.0;$1=color*(alpha*opacity);}else{$1=color*(alpha*dash_alpha*opacity);}'
        );
        replaced = patched.includes('u_bitmaps_hard');
      } else if (patched.includes('(alpha*opacity)')) {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*\(alpha\*opacity\);/,
          'if(u_bitmaps_hard>0.5){if(alpha<0.46){discard;}alpha=1.0;}$1=color*(alpha*opacity);'
        );
        replaced = patched.includes('u_bitmaps_hard');
      } else {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*alpha\*opacity;/,
          'if(u_bitmaps_hard>0.5){if(alpha<0.46){discard;}alpha=1.0;}$1=color*alpha*opacity;'
        );
        replaced = patched.includes('u_bitmaps_hard');
      }
      if (replaced) {
        patched = injectHardUniformDecl(patched);
      }
    } else if (patched.includes('extrude_length') && patched.includes('antialiased_blur')) {
      patched = patched.replace(
        /(gl_FragColor|fragColor)=v_visibility\*opacity_t\*mix\(color\*opacity,stroke_color\*stroke_opacity,color_t\);/,
        'if(u_bitmaps_hard>0.5){if(extrude_length>1.0){discard;}opacity_t=1.0;color_t=step(0.5,color_t);}$1=v_visibility*opacity_t*mix(color*opacity,stroke_color*stroke_opacity,color_t);'
      );
      if (patched.includes('u_bitmaps_hard')) {
        patched = injectHardUniformDecl(patched);
      }
    }
    origShaderSource(shader, patched);
  };

  const origLinkProgram = gl.linkProgram.bind(gl);
  gl.linkProgram = (program: WebGLProgram) => {
    origLinkProgram(program);
    (program as PatchedProgram).__bitmapsHardLoc = gl.getUniformLocation(program, 'u_bitmaps_hard');
  };

  const origUseProgram = gl.useProgram.bind(gl);
  gl.useProgram = (program: WebGLProgram | null) => {
    origUseProgram(program);
    if (program) {
      const p = program as PatchedProgram;
      if (p.__bitmapsHardLoc === undefined) {
        p.__bitmapsHardLoc = gl.getUniformLocation(program, 'u_bitmaps_hard');
      }
      if (p.__bitmapsHardLoc) {
        gl.uniform1f(p.__bitmapsHardLoc, gl.__bitmapsHardPixels ? 1.0 : 0.0);
      }
    }
  };
}

export function MapView({
  stylePreset,
  displayMode,
  resolutionMode,
  ansiMode,
  crtScanlines: _crtScanlines = false,
  suspended = false,
  showTrainStations,
  showSlopeShading = false,
  showContours = false,
  colorScheme,
  pmtilesUrl,
  initialCenter = { lng: -74.006, lat: 40.7128 },
  initialZoom = 12,
  initialBearing = 0,
  initialPitch = 0,
  selectedPlace,
  savedPlaces,
  route,
  measurePoints,
  userLocation,
  userHeading,
  isNavigating,
  measureOpen = false,
  onMapClick,
  onMapCenterChange,
  onMapViewChange,
  onUserInteract,
  onSelectSavedPlace,
  mapRefOut,
}: MapViewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const vramStageRef = useRef<HTMLDivElement | null>(null);
  const hwCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hwGpuRef = useRef<RetroGpuPipeline | null>(null);
  const terrainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draftingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameViewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ansiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const basicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [mapNotice, setMapNotice] = useState<{ kind: 'error' | 'offline'; text: string; reloadable?: boolean } | null>(
    () => (typeof navigator !== 'undefined' && navigator.onLine === false ? { kind: 'offline', text: 'Offline — showing cached tiles' } : null)
  );

  const onMapClickRef = useRef(onMapClick);
  const onMapCenterChangeRef = useRef(onMapCenterChange);
  const onMapViewChangeRef = useRef(onMapViewChange);
  const onUserInteractRef = useRef(onUserInteract);
  const onSelectSavedPlaceRef = useRef(onSelectSavedPlace);
  const savedPlacesRef = useRef(savedPlaces);
  const selectedPlaceRef = useRef(selectedPlace);
  const userLocationRef = useRef(userLocation);
  const measureOpenRef = useRef(measureOpen);
  measureOpenRef.current = measureOpen;
  const stampCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const textWidthCacheRef = useRef<Map<string, number>>(new Map());
  const suppressClickUntilRef = useRef(0);
  const pendingScanPlotRef = useRef(false);
  const styleInitializedRef = useRef(false);
  const lastFittedRouteRef = useRef<RouteResult | null>(null);
  const lastJumpedPlaceIdRef = useRef<string | null>(null);
  const drawLabelsNowRef = useRef<(() => void) | null>(null);
  const clearLabelsNowRef = useRef<(() => void) | null>(null);

  const isFlightSimPreset =
    stylePreset === 'flightsim' ||
    stylePreset === 'battlehawks' ||
    stylePreset === 'f15' ||
    stylePreset === 'falcon4' ||
    stylePreset === 'owlfly2';
  const isFlightSimRef = useRef(isFlightSimPreset);
  isFlightSimRef.current = isFlightSimPreset;

  onMapClickRef.current = onMapClick;
  onMapCenterChangeRef.current = onMapCenterChange;
  onMapViewChangeRef.current = onMapViewChange;
  onUserInteractRef.current = onUserInteract;
  onSelectSavedPlaceRef.current = onSelectSavedPlace;
  savedPlacesRef.current = savedPlaces;
  selectedPlaceRef.current = selectedPlace;
  userLocationRef.current = userLocation;

  // Initialize MapLibre once with smooth pan/zoom inertia disabled (vintage discrete steps + VRAM BitBlt)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initMetrics = getFramebufferMetrics(
      resolutionMode,
      containerRef.current.clientWidth || window.innerWidth,
      containerRef.current.clientHeight || window.innerHeight
    );

    let map: MapLibreMap;
    try {
      const waitForPMTiles =
        stylePreset === 'pmtiles' && isValidPmtilesUrl(pmtilesUrl) && !isPMTilesProtocolReady();
      map = new maplibregl.Map({
        container: containerRef.current,
        style: waitForPMTiles
          ? { version: 8, sources: {}, layers: [] }
          : resolveMapStyle(
              stylePreset,
              displayMode,
              colorScheme,
              pmtilesUrl,
              resolutionMode,
              initMetrics.pixelRatio
            ),
        center: [initialCenter.lng, initialCenter.lat],
        zoom: initialZoom,
        bearing: initialBearing,
        pitch: initialPitch,
        dragPan: false,
        scrollZoom: false,
        doubleClickZoom: false,
        touchZoomRotate: false,
        keyboard: false,
        dragRotate: true,
        fadeDuration: 0,
        pixelRatio: initMetrics.pixelRatio,
        canvasContextAttributes: { antialias: false, preserveDrawingBuffer: true },
        attributionControl: false,
      });
    } catch {
      setMapNotice({
        kind: 'error',
        text: 'WebGL unavailable. Enable hardware acceleration and reload.',
        reloadable: true,
      });
      return;
    }

    installPixelVectorShaders(map, displayMode !== 'native' || resolutionMode !== 'native');

    const mapCanvas = map.getCanvas();
    const onWebglContextLost = (e: Event) => {
      e.preventDefault();
      setMapNotice({ kind: 'error', text: 'Graphics context paused — restoring map...', reloadable: true });
    };
    const onWebglContextRestored = () => {
      setMapNotice(null);
      map.resize();
      map.triggerRepaint();
    };
    mapCanvas.addEventListener('webglcontextlost', onWebglContextLost, false);
    mapCanvas.addEventListener('webglcontextrestored', onWebglContextRestored, false);

    const onOffline = () => {
      setMapNotice({ kind: 'offline', text: 'Offline — showing cached tiles' });
    };
    const onOnline = () => {
      setMapNotice((prev) => (prev?.kind === 'offline' ? null : prev));
      map.triggerRepaint();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    const enforceMercator = () => {
      if (map.isStyleLoaded()) {
        map.setProjection({ type: 'mercator' });
      }
    };
    map.on('style.load', enforceMercator);
    let consecutiveTileErrors = 0;
    map.on('error', (ev) => {
      if (ev?.error) {
        console.warn('[MapLibre]', ev.error.message || ev.error);
        consecutiveTileErrors += 1;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setMapNotice({ kind: 'offline', text: 'Offline — showing cached tiles' });
        } else if (consecutiveTileErrors >= 3) {
          setMapNotice((prev) =>
            prev?.kind === 'error'
              ? prev
              : { kind: 'offline', text: 'Map tiles temporarily unavailable' }
          );
        }
      }
    });
    map.on('idle', () => {
      consecutiveTileErrors = 0;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setMapNotice((prev) => (prev?.kind === 'offline' ? null : prev));
      }
    });

    map.on('movestart', (e) => {
      if (e.originalEvent) onUserInteractRef.current?.();
    });

    map.on('click', (e) => {
      if (performance.now() < suppressClickUntilRef.current) return;
      onUserInteractRef.current?.();
      // Bypass saved-place hit-testing while measuring so vertices can be placed near saved pins
      if (!measureOpenRef.current) {
        for (const sp of savedPlacesRef.current) {
          const pt = map.project([sp.coords.lng, sp.coords.lat]);
          if (Math.hypot(pt.x - e.point.x, pt.y - e.point.y) <= 14) {
            onSelectSavedPlaceRef.current(sp);
            return;
          }
        }
      }
      onMapClickRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });

    map.on('dblclick', (e) => {
      e.preventDefault();
      onUserInteractRef.current?.();
      const nextZoom = Math.min(19, Math.round((map.getZoom() + 1) * 2) / 2);
      pendingScanPlotRef.current = true;
      map.easeTo({ zoom: nextZoom, around: e.lngLat, duration: 0 });
    });

    let lastReportedLng = initialCenter.lng;
    let lastReportedLat = initialCenter.lat;
    let lastReportedZoom = initialZoom;
    let lastReportedBearing = initialBearing;
    let lastReportedPitch = initialPitch;
    let lastReportAt = 0;
    let viewReportTimer = 0;

    const emitViewChange = () => {
      const c = map.getCenter();
      const z = map.getZoom();
      const b = map.getBearing();
      const p = map.getPitch();
      if (
        Math.abs(c.lng - lastReportedLng) < 1e-5 &&
        Math.abs(c.lat - lastReportedLat) < 1e-5 &&
        Math.abs(z - lastReportedZoom) < 0.01 &&
        Math.abs(b - lastReportedBearing) < 0.25 &&
        Math.abs(p - lastReportedPitch) < 0.25
      ) {
        return;
      }
      lastReportedLng = c.lng;
      lastReportedLat = c.lat;
      lastReportedZoom = z;
      lastReportedBearing = b;
      lastReportedPitch = p;
      lastReportAt = performance.now();
      if (onMapViewChangeRef.current) {
        onMapViewChangeRef.current({ lng: c.lng, lat: c.lat, zoom: z, bearing: b, pitch: p });
      } else {
        onMapCenterChangeRef.current?.({ lng: c.lng, lat: c.lat });
      }
    };

    map.on('moveend', (e: { continuous?: boolean }) => {
      if (e?.continuous || isFlightSimRef.current) {
        const elapsed = performance.now() - lastReportAt;
        if (elapsed >= 600) {
          window.clearTimeout(viewReportTimer);
          viewReportTimer = 0;
          emitViewChange();
        } else if (!viewReportTimer) {
          viewReportTimer = window.setTimeout(() => {
            viewReportTimer = 0;
            emitViewChange();
          }, 600 - elapsed);
        }
        return;
      }
      window.clearTimeout(viewReportTimer);
      viewReportTimer = 0;
      emitViewChange();
    });

    mapRef.current = map;
    mapRefOut.current = map;

    return () => {
      window.clearTimeout(viewReportTimer);
      mapCanvas.removeEventListener('webglcontextlost', onWebglContextLost);
      mapCanvas.removeEventListener('webglcontextrestored', onWebglContextRestored);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      map.off('style.load', enforceMercator);
      map.remove();
      mapRef.current = null;
      mapRefOut.current = null;
      styleInitializedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update pixel ratio + map style together when mode/display/resolution/scheme/PMTiles changes (skip redundant mount pass)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const needsPMTiles = stylePreset === 'pmtiles' && isValidPmtilesUrl(pmtilesUrl);
    const waitingForProtocol = needsPMTiles && !isPMTilesProtocolReady();
    if (!styleInitializedRef.current) {
      styleInitializedRef.current = true;
      if (!waitingForProtocol) return;
    }

    const applyStyle = () => {
      const host = containerRef.current;
      const metrics = getFramebufferMetrics(
        resolutionMode,
        host?.clientWidth || window.innerWidth,
        host?.clientHeight || window.innerHeight
      );
      map.resize();
      map.setPixelRatio(metrics.pixelRatio);
      map.setStyle(
        resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, resolutionMode, metrics.pixelRatio)
      );
    };

    if (waitingForProtocol) {
      let cancelled = false;
      void ensurePMTilesProtocol()
        .then(() => {
          if (cancelled || mapRef.current !== map) return;
          applyStyle();
        })
        .catch(() => {
          if (cancelled || mapRef.current !== map) return;
          setMapNotice({
            kind: 'error',
            text: 'Failed to load PMTiles protocol handler.',
            reloadable: true,
          });
        });
      return () => {
        cancelled = true;
      };
    }

    applyStyle();
  }, [stylePreset, displayMode, resolutionMode, colorScheme, pmtilesUrl]);

  // Keep MapLibre canvas dimensions synchronized whenever the unified virtual screen resizes
  useEffect(() => {
    const map = mapRef.current;
    const host = containerRef.current;
    if (!map || !host) return;
    const syncSize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      const metrics = getFramebufferMetrics(resolutionMode, w, h);
      if (Math.abs(map.getPixelRatio() - metrics.pixelRatio) > 0.005) {
        map.setPixelRatio(metrics.pixelRatio);
      }
      map.resize();
    };
    const raf = window.requestAnimationFrame(syncSize);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    ro?.observe(host);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [resolutionMode, stylePreset, displayMode, suspended]);

  // Update hard-pixel WebGL shader mode & native smooth interaction handlers
  const isNativeSmooth =
    displayMode === 'native' && resolutionMode === 'native' && !ansiMode && stylePreset !== 'basic';

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // Keep WebGL anti-aliasing ON in ANSI mode so thin roads/coastlines provide continuous sub-pixel energy
    setHardPixelShadersEnabled(map, !isNativeSmooth && !ansiMode);

    if (isNativeSmooth && !isFlightSimPreset) {
      map.dragPan.enable();
      map.scrollZoom.enable();
      map.scrollZoom.setWheelZoomRate(1 / 300);
      map.doubleClickZoom.enable();
      map.touchZoomRotate.enable();
      map.keyboard.enable();
      const onSmoothKey = (e: KeyboardEvent) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          document.querySelector('.drawer')
        ) {
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const dx = e.key === 'ArrowLeft' ? -120 : e.key === 'ArrowRight' ? 120 : 0;
          const dy = e.key === 'ArrowUp' ? -120 : e.key === 'ArrowDown' ? 120 : 0;
          map.panBy([dx, dy], { duration: 120 });
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          map.zoomIn({ duration: 150 });
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          map.zoomOut({ duration: 150 });
        }
      };
      window.addEventListener('keydown', onSmoothKey);
      return () => window.removeEventListener('keydown', onSmoothKey);
    } else {
      map.dragPan.disable();
      map.scrollZoom.disable();
      map.doubleClickZoom.disable();
      map.touchZoomRotate.disable();
      map.keyboard.disable();
    }
  }, [displayMode, isNativeSmooth, isFlightSimPreset, ansiMode]);

  // Vintage Computer Input Controller (retro hardware modes only — native mode uses smooth 60fps MapLibre controls):
  // 1. VRAM BitBlt integer-grid drag (zero subpixel shimmer, zero inertial coasting)
  // 2. Discrete 0.5-zoom stepped wheel / pinch scrolling (zero fractional zoom jitter)
  // 3. Discrete 64px keyboard arrow steps
  useEffect(() => {
    const host = wrapperRef.current;
    const map = mapRef.current;
    if (!host || !map || isFlightSimPreset || isNativeSmooth) return;

    const pointers = new Map<number, { x: number; y: number }>();
    let dragStart: { x: number; y: number } | null = null;
    let cachedDragScale = { sx: 1, sy: 1 };
    let dragOffset = { dx: 0, dy: 0 };
    let dragging = false;
    let pinchStartDist = 0;

    let wheelAccum = 0;
    let lastWheelStepAt = 0;

    const getGrid = () =>
      getPixelGrid(
        displayMode,
        resolutionMode,
        stylePreset,
        host.clientWidth || window.innerWidth,
        host.clientHeight || window.innerHeight
      );

    const onPointerDown = (e: PointerEvent) => {
      // Allow right-click (button 2) or Ctrl+click through to MapLibre dragRotate
      if (e.pointerType === 'mouse' && (e.button !== 0 || e.ctrlKey)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY };
        const rect = host.getBoundingClientRect();
        cachedDragScale = {
          sx: rect.width / Math.max(1, host.clientWidth),
          sy: rect.height / Math.max(1, host.clientHeight),
        };
        dragOffset = { dx: 0, dy: 0 };
        dragging = false;
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dragging && vramStageRef.current) {
          vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
        }
        dragging = false;
        setIsPanning(false);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 2 && pinchStartDist > 20) {
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const ratio = dist / pinchStartDist;
        if (ratio >= 1.28 || ratio <= 0.78) {
          const delta = ratio >= 1.28 ? 0.5 : -0.5;
          pinchStartDist = dist;
          const midX = (pts[0].x + pts[1].x) / 2;
          const midY = (pts[0].y + pts[1].y) / 2;
          const rect = host.getBoundingClientRect();
          const sx = rect.width / Math.max(1, host.clientWidth);
          const sy = rect.height / Math.max(1, host.clientHeight);
          const around = map.unproject([(midX - rect.left) / sx, (midY - rect.top) / sy]);
          const nextZ = Math.max(2, Math.min(19, Math.round((map.getZoom() + delta) * 2) / 2));
          pendingScanPlotRef.current = true;
          map.easeTo({ zoom: nextZ, around, duration: 0 });
        }
        return;
      }

      if (pointers.size !== 1 || !dragStart) return;
      const rawDx = (e.clientX - dragStart.x) / cachedDragScale.sx;
      const rawDy = (e.clientY - dragStart.y) / cachedDragScale.sy;

      if (!dragging && Math.hypot(rawDx, rawDy) >= 4) {
        dragging = true;
        setIsPanning(true);
        onUserInteractRef.current?.();
      }

      if (dragging) {
        const g = getGrid();
        const dx = Math.round(rawDx / g.x) * g.x;
        const dy = Math.round(rawDy / g.y) * g.y;
        if (dx !== dragOffset.dx || dy !== dragOffset.dy) {
          dragOffset = { dx, dy };
          if (vramStageRef.current) {
            vramStageRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          }
        }
      }
    };

    const finishPointer = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);

      if (dragging && pointers.size === 0) {
        dragging = false;
        setIsPanning(false);
        suppressClickUntilRef.current = performance.now() + 110;
        const { dx, dy } = dragOffset;
        dragStart = null;
        dragOffset = { dx: 0, dy: 0 };

        if (dx !== 0 || dy !== 0) {
          const w = host.clientWidth;
          const h = host.clientHeight;
          const nextCenter = map.unproject([w / 2 - dx, h / 2 - dy]);
          pendingScanPlotRef.current = true;
          map.jumpTo({ center: nextCenter });
        } else if (vramStageRef.current) {
          vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
        }
      } else if (pointers.size === 0) {
        dragStart = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      onUserInteractRef.current?.();
      if (Math.abs(e.deltaY) < 0.4) return;

      wheelAccum += e.deltaY;
      const now = performance.now();
      const threshold = e.deltaMode === 1 ? 0.8 : 32;
      if (Math.abs(wheelAccum) < threshold) return;
      if (now - lastWheelStepAt < 135) {
        wheelAccum = 0;
        return;
      }

      const dir = wheelAccum > 0 ? -1 : 1;
      wheelAccum = 0;
      lastWheelStepAt = now;

      const curZ = map.getZoom();
      const nextZ = Math.max(2, Math.min(19, Math.round((curZ + dir * 0.5) * 2) / 2));
      if (nextZ === curZ) return;

      const rect = host.getBoundingClientRect();
      const sx = rect.width / Math.max(1, host.clientWidth);
      const sy = rect.height / Math.max(1, host.clientHeight);
      const around = map.unproject([(e.clientX - rect.left) / sx, (e.clientY - rect.top) / sy]);
      pendingScanPlotRef.current = true;
      map.easeTo({ zoom: nextZ, around, duration: 0 });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector('[role="dialog"], .drawer, .poster-modal')
      ) {
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -96 : e.key === 'ArrowRight' ? 96 : 0;
        const dy = e.key === 'ArrowUp' ? -96 : e.key === 'ArrowDown' ? 96 : 0;
        pendingScanPlotRef.current = true;
        map.panBy([dx, dy], { duration: 0 });
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        pendingScanPlotRef.current = true;
        map.jumpTo({ zoom: Math.min(19, Math.round((map.getZoom() + 0.5) * 2) / 2) });
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        pendingScanPlotRef.current = true;
        map.jumpTo({ zoom: Math.max(2, Math.round((map.getZoom() - 0.5) * 2) / 2) });
      }
    };

    host.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);
    host.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      host.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', finishPointer);
      host.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [displayMode, resolutionMode, stylePreset, isFlightSimPreset, isNativeSmooth]);

  // CalTopo-style Terrarium DEM Terrain Overlay (Multidirectional Hillshade, Slope Angle Shading, Marching-Squares Contours)
  const effectiveHillshade = stylePreset === 'topo';
  const effectiveContours = showContours;
  const showTerrainOverlay =
    !suspended &&
    !ansiMode &&
    stylePreset !== 'basic' &&
    !isFlightSimPreset &&
    (effectiveHillshade || showSlopeShading || effectiveContours);

  useEffect(() => {
    const map = mapRef.current;
    const canvas = terrainCanvasRef.current;
    if (!map || !canvas) return;
    if (!showTerrainOverlay) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let controller: AbortController | null = null;
    let debounceTimer = 0;
    let disposed = false;

    const bgHex = getEmulatorPalette(stylePreset, displayMode, colorScheme).bg;
    const isHexDark = (hex: string): boolean => {
      const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
      if (!m) return colorScheme === 'dark';
      const v = Number.parseInt(m[1], 16);
      const r = (v >> 16) & 255;
      const g = (v >> 8) & 255;
      const b = v & 255;
      return r * 0.299 + g * 0.587 + b * 0.114 < 128;
    };
    const effectiveTerrainScheme: ColorScheme =
      stylePreset === 'usgsimagery' || stylePreset === 'blueprint'
        ? 'dark'
        : stylePreset === 'usgstopo' ||
            stylePreset === 'usgsshaded' ||
            stylePreset === 'parchment' ||
            stylePreset === 'realmatlas' ||
            stylePreset === 'watercolor' ||
            stylePreset === 'woodcut'
          ? 'light'
          : isHexDark(bgHex)
            ? 'dark'
            : 'light';

    const triggerTerrainRender = (delayMs: number) => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        if (disposed || map.isMoving()) return;
        controller?.abort();
        controller = new AbortController();
        const sig = controller.signal;
        void import('../lib/elevation').then(async ({ renderCalTopoTerrainOverlay }) => {
          if (disposed || sig.aborted) return;
          await renderCalTopoTerrainOverlay(
            canvas,
            map,
            {
              showHillshade: effectiveHillshade,
              showSlopeShading,
              showContours: effectiveContours,
              colorScheme: effectiveTerrainScheme,
            },
            sig
          );
          if (!disposed && !sig.aborted && !map.isMoving()) {
            canvas.dataset.ready = '1';
          }
        });
      }, delayMs);
    };

    const onMoveStart = () => {
      window.clearTimeout(debounceTimer);
      controller?.abort();
      canvas.dataset.ready = '0';
    };
    const onMoveEnd = () => triggerTerrainRender(75);
    const onIdle = () => triggerTerrainRender(55);
    const onResize = () => triggerTerrainRender(100);

    canvas.dataset.ready = '0';
    triggerTerrainRender(0);
    map.on('movestart', onMoveStart);
    map.on('load', onIdle);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    map.on('resize', onResize);
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      window.clearTimeout(debounceTimer);
      controller?.abort();
      map.off('movestart', onMoveStart);
      map.off('load', onIdle);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      map.off('resize', onResize);
      window.removeEventListener('resize', onResize);
      void import('../lib/elevation').then((m) => m.releaseElevationBuffers()).catch(() => {});
    };
  }, [
    showTerrainOverlay,
    effectiveHillshade,
    showSlopeShading,
    effectiveContours,
    colorScheme,
    stylePreset,
    displayMode,
  ]);

  // Full-DPI Hand-Drafted Cartography Canvas (Quill & Parchment, Ink & Watercolor, Blueprint, Woodcut)
  // Zero heavy CPU work while panning/zooming (60fps GPU MapLibre base), then fades the perfected artwork in on settle!
  const showNativeDraftingOverlay = !suspended && isNativeSmooth && isDraftingPreset(stylePreset);

  useEffect(() => {
    const map = mapRef.current;
    const canvas = draftingCanvasRef.current;
    const host = containerRef.current;
    if (!map || !canvas || !host || !showNativeDraftingOverlay) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let fadeRafId = 0;
    let settleTimer = 0;
    let disposed = false;
    let renderDraftingFn: typeof import('../lib/draftingCanvas').renderDraftingMap | null = null;
    let releaseDraftingFn: (() => void) | null = null;

    canvas.dataset.ready = '0';

    const cancelPending = () => {
      window.clearTimeout(settleTimer);
      settleTimer = 0;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (fadeRafId) {
        window.cancelAnimationFrame(fadeRafId);
        fadeRafId = 0;
      }
    };

    const paintPerfected = () => {
      if (disposed || !renderDraftingFn || map.isMoving()) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      const dpr = getNativePixelRatio();
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      renderDraftingFn(
        ctx,
        map,
        w,
        h,
        dpr,
        stylePreset,
        colorScheme,
        route,
        false,
        measurePoints,
        () => {
          if (!disposed && !map.isMoving()) scheduleSettle(40);
        }
      );
      if (canvas.dataset.ready !== '1') {
        // Trigger compositor fade-in on the next frame after perfected pixels are painted
        fadeRafId = window.requestAnimationFrame(() => {
          fadeRafId = 0;
          if (!disposed && !map.isMoving()) {
            canvas.dataset.ready = '1';
          }
        });
      }
    };

    const scheduleSettle = (delayMs: number) => {
      cancelPending();
      if (delayMs <= 0) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          paintPerfected();
        });
        return;
      }
      settleTimer = window.setTimeout(() => {
        settleTimer = 0;
        if (disposed || map.isMoving()) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          paintPerfected();
        });
      }, delayMs);
    };

    const onMoveStart = () => {
      cancelPending();
      canvas.dataset.ready = '0';
    };

    const onMoveEnd = () => {
      scheduleSettle(95);
    };

    const onIdle = () => {
      if (!map.isMoving()) scheduleSettle(45);
    };

    const onSourceData = (e: { isSourceLoaded?: boolean }) => {
      if (e.isSourceLoaded && !map.isMoving()) {
        scheduleSettle(canvas.dataset.ready === '1' ? 110 : 50);
      }
    };

    const onResize = () => {
      canvas.dataset.ready = '0';
      scheduleSettle(60);
    };

    void import('../lib/draftingCanvas').then((mod) => {
      if (disposed) return;
      renderDraftingFn = mod.renderDraftingMap;
      releaseDraftingFn = mod.releaseDraftingBuffers;
      scheduleSettle(0);
    });
    map.on('movestart', onMoveStart);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    map.on('style.load', onIdle);
    map.on('sourcedata', onSourceData);
    map.on('resize', onResize);
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelPending();
      map.off('movestart', onMoveStart);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      map.off('style.load', onIdle);
      map.off('sourcedata', onSourceData);
      map.off('resize', onResize);
      window.removeEventListener('resize', onResize);
      releaseDraftingFn?.();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [showNativeDraftingOverlay, stylePreset, colorScheme, route, measurePoints]);

  // Classic Video Game Views Pixel-Tile & Isometric Canvas Overlay (12 iconic console & PC styles)
  // Renders cleanly at exact framebuffer resolution after pan/zoom settles, fading in over 60fps MapLibre base.
  const showClassicGameOverlay =
    !suspended &&
    !ansiMode &&
    isClassicGamePreset(stylePreset) &&
    (displayMode === 'svga' || displayMode === 'vga' || displayMode === 'native' || displayMode === 'ocs12');

  useEffect(() => {
    const map = mapRef.current;
    const canvas = gameViewCanvasRef.current;
    const host = containerRef.current;
    if (!map || !canvas || !host || !showClassicGameOverlay) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let fadeRafId = 0;
    let settleTimer = 0;
    let disposed = false;
    let renderGameFn: typeof import('../lib/gameViewCanvas').renderClassicGameMap | null = null;
    let releaseGameFn: (() => void) | null = null;

    canvas.dataset.ready = '0';

    const cancelPending = () => {
      window.clearTimeout(settleTimer);
      settleTimer = 0;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (fadeRafId) {
        window.cancelAnimationFrame(fadeRafId);
        fadeRafId = 0;
      }
    };

    const paintGame = () => {
      if (disposed || !renderGameFn || map.isMoving()) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      const metrics = getFramebufferMetrics(resolutionMode, w, h);
      const pw = metrics.cols;
      const ph = metrics.rows;
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      renderGameFn(ctx, map, w, h, metrics.pixelRatio, stylePreset, route, measurePoints);
      if (canvas.dataset.ready !== '1') {
        fadeRafId = window.requestAnimationFrame(() => {
          fadeRafId = 0;
          if (!disposed && !map.isMoving()) {
            canvas.dataset.ready = '1';
          }
        });
      }
    };

    const scheduleSettle = (delayMs: number) => {
      cancelPending();
      if (delayMs <= 0) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          paintGame();
        });
        return;
      }
      settleTimer = window.setTimeout(() => {
        settleTimer = 0;
        if (disposed || map.isMoving()) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          paintGame();
        });
      }, delayMs);
    };

    const onMoveStart = () => {
      cancelPending();
      canvas.dataset.ready = '0';
    };
    const onMoveEnd = () => scheduleSettle(85);
    const onIdle = () => {
      if (!map.isMoving()) scheduleSettle(40);
    };
    const onSourceData = (e: { isSourceLoaded?: boolean }) => {
      if (e.isSourceLoaded && !map.isMoving()) {
        scheduleSettle(canvas.dataset.ready === '1' ? 100 : 45);
      }
    };
    const onResize = () => {
      canvas.dataset.ready = '0';
      scheduleSettle(50);
    };

    void import('../lib/gameViewCanvas').then((mod) => {
      if (disposed) return;
      renderGameFn = mod.renderClassicGameMap;
      releaseGameFn = mod.releaseGameViewBuffers;
      scheduleSettle(0);
    });
    map.on('movestart', onMoveStart);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    map.on('style.load', onIdle);
    map.on('sourcedata', onSourceData);
    map.on('resize', onResize);
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelPending();
      map.off('movestart', onMoveStart);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      map.off('style.load', onIdle);
      map.off('sourcedata', onSourceData);
      map.off('resize', onResize);
      window.removeEventListener('resize', onResize);
      releaseGameFn?.();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [showClassicGameOverlay, stylePreset, resolutionMode, route, measurePoints]);

  // Unified GPU-Accelerated Pixel Framebuffer + Vintage 486 CRT Scanband Plotter (0 getImageData/putImageData!)
  const useUnifiedFramebuffer = !suspended && !ansiMode && stylePreset !== 'basic' && !isNativeSmooth;

  useEffect(() => {
    if (!useUnifiedFramebuffer && hwGpuRef.current) {
      hwGpuRef.current.dispose();
      hwGpuRef.current = null;
    }
  }, [useUnifiedFramebuffer]);

  // Guarantee GPU WebGL context & glyph stamp canvas cache release on MapView unmount
  useEffect(() => {
    const stamps = stampCacheRef.current;
    return () => {
      if (hwGpuRef.current) {
        hwGpuRef.current.dispose();
        hwGpuRef.current = null;
      }
      for (const c of stamps.values()) {
        c.width = 0;
        c.height = 0;
      }
      stamps.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const hwCanvas = hwCanvasRef.current;
    if (!map || !hwCanvas || !useUnifiedFramebuffer) return;

    if (!hwGpuRef.current) {
      hwGpuRef.current = createRetroGpuPipeline(hwCanvas);
    }
    const gpu = hwGpuRef.current;
    if (!gpu) return;

    const lut = getDisplayLut(displayMode);
    const activePal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
    const beamRgb = parseHexRgb(activePal.roadMajor);
    const gridTickHex =
      displayMode === 'mono'
        ? '#187818'
        : displayMode === 'amber'
          ? '#4a2900'
          : displayMode === 'plasma'
            ? '#5c1903'
            : displayMode === 'mac1bit'
              ? '#000000'
              : displayMode === 'stnlcd'
                ? '#306230'
                : displayMode === 'cga'
                  ? '#55ffff'
                  : displayMode === 'cgarg'
                    ? '#55ff55'
                    : displayMode === 'zxclash'
                      ? '#00d7d7'
                      : displayMode === 'vfd'
                        ? '#0a3831'
                        : displayMode === 'xyvector'
                          ? '#199e78'
                          : displayMode === 'ega'
                            ? '#00aaaa'
                            : colorScheme === 'dark'
                              ? '#1e382b'
                              : '#c9d4ce';
    const tickRgb = parseHexRgb(gridTickHex);

    let rafId = 0;
    let scanRafId = 0;
    let lastLivePlotAt = 0;
    let lastDirtyPlotAt = 0;
    let lastFlightLabelsAt = 0;
    let dirtyFrame = true;
    let pendingIdleRefresh = false;

    const syncLabels = (force: boolean) => {
      if (!isFlightSimPreset || force) {
        drawLabelsNowRef.current?.();
        return;
      }
      const now = performance.now();
      if (now - lastFlightLabelsAt >= 250) {
        lastFlightLabelsAt = now;
        drawLabelsNowRef.current?.();
      }
    };

    const runPlot = (animateScan: boolean, forceLabels = false) => {
      window.cancelAnimationFrame(scanRafId);
      scanRafId = 0;

      const src = map.getCanvas();
      const host = containerRef.current;
      const w = host?.clientWidth ?? hwCanvas.clientWidth;
      const h = host?.clientHeight ?? hwCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return;

      const metrics = getFramebufferMetrics(resolutionMode, w, h);
      if (Math.abs(map.getPixelRatio() - metrics.pixelRatio) > 0.005) {
        map.setPixelRatio(metrics.pixelRatio);
      }

      const cols = Math.max(32, src.width);
      const rows = Math.max(24, src.height);
      const isNativeRes = metrics.isNative;
      const nativeDpr = isNativeRes ? getNativePixelRatio() : 1;
      const tickStep =
        stylePreset === 'webmaps2005' || displayMode === 'native'
          ? 0
          : isNativeRes
            ? Math.round(64 * nativeDpr)
            : 32;

      hwCanvas.style.width = '100%';
      hwCanvas.style.height = '100%';

      if (vramStageRef.current) {
        vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
      }

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!animateScan || isFlightSimPreset || reducedMotion) {
        gpu.render(src, cols, rows, displayMode, lut, {
          tickStep,
          tickRgb,
          scanlines: false,
          beamY: -1,
          beamRgb,
          uploadSource: true,
        });
        syncLabels(forceLabels);
        return;
      }

      clearLabelsNowRef.current?.();
      const totalBands = 6;
      const bandRows = Math.ceil(rows / totalBands);
      let band = 0;

      const stepBand = () => {
        scanRafId = 0;
        const y0 = band * bandRows;
        const y1 = Math.min(rows, y0 + bandRows);
        const showBeam = band + 1 < totalBands && y1 < rows && stylePreset !== 'webmaps2005';
        // Upload source texture once on band 0 (avoids 5 redundant GPU texSubImage2D copies)
        gpu.render(src, cols, rows, displayMode, lut, {
          tickStep,
          tickRgb,
          scanlines: false,
          beamY: showBeam ? y1 - 1 : -1,
          beamRgb,
          clipY0: Math.max(0, y0 - 1),
          clipY1: y1,
          uploadSource: band === 0,
        });
        band += 1;
        if (band < totalBands) {
          scanRafId = window.requestAnimationFrame(stepBand);
        } else {
          drawLabelsNowRef.current?.();
          if (pendingIdleRefresh) {
            pendingIdleRefresh = false;
            rafId = window.requestAnimationFrame(() => {
              rafId = 0;
              runPlot(false, true);
            });
          }
        }
      };

      stepBand();
    };

    const schedulePlot = (animate: boolean, forceLabels = false) => {
      if (animate) {
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runPlot(true, true);
        });
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runPlot(false, forceLabels);
        });
      }
    };

    let trailingTimer = 0;

    const onStyleLoad = () => {
      dirtyFrame = true;
      lastDirtyPlotAt = 0;
    };

    const onStyleData = () => {
      dirtyFrame = true;
      schedulePlot(false, true);
    };

    const onSourceData = () => {
      dirtyFrame = true;
    };

    const onRender = () => {
      if (isFlightSimPreset || map.isMoving()) {
        const now = performance.now();
        if (now - lastLivePlotAt < 16) return;
        lastLivePlotAt = now;
        schedulePlot(false, false);
        return;
      }

      if (pendingScanPlotRef.current) {
        pendingScanPlotRef.current = false;
        dirtyFrame = false;
        schedulePlot(true, true);
        return;
      }

      if (dirtyFrame && !scanRafId) {
        const now = performance.now();
        const elapsed = now - lastDirtyPlotAt;
        if (elapsed < 65) {
          if (!trailingTimer) {
            trailingTimer = window.setTimeout(() => {
              trailingTimer = 0;
              if (dirtyFrame && !scanRafId) {
                lastDirtyPlotAt = performance.now();
                dirtyFrame = false;
                schedulePlot(false, true);
              }
            }, 65 - elapsed);
          }
          return;
        }
        lastDirtyPlotAt = now;
        dirtyFrame = false;
        schedulePlot(false, true);
      }
    };

    const onMoveEnd = (e: { continuous?: boolean }) => {
      if (isFlightSimPreset) return;
      if (e?.continuous) {
        const now = performance.now();
        if (now - lastLivePlotAt < 16) return;
        lastLivePlotAt = now;
        pendingScanPlotRef.current = false;
        schedulePlot(false, true);
        return;
      }
      pendingScanPlotRef.current = false;
      schedulePlot(true, true);
    };

    const onIdle = () => {
      dirtyFrame = false;
      if (scanRafId) {
        pendingIdleRefresh = true;
        return;
      }
      schedulePlot(false, true);
    };

    const onResize = () => {
      const host = containerRef.current;
      const rw = host?.clientWidth || window.innerWidth;
      const rh = host?.clientHeight || window.innerHeight;
      const nextRatio = getFramebufferMetrics(resolutionMode, rw, rh).pixelRatio;
      if (Math.abs(map.getPixelRatio() - nextRatio) > 0.005) {
        map.setPixelRatio(nextRatio);
      }
      dirtyFrame = true;
      runPlot(false, true);
    };

    if (map.isStyleLoaded()) {
      runPlot(false, true);
    }
    map.on('style.load', onStyleLoad);
    map.on('styledata', onStyleData);
    map.on('sourcedata', onSourceData);
    map.on('render', onRender);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    map.on('resize', onResize);
    window.addEventListener('resize', onResize);

    return () => {
      window.clearTimeout(trailingTimer);
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(scanRafId);
      map.off('style.load', onStyleLoad);
      map.off('styledata', onStyleData);
      map.off('sourcedata', onSourceData);
      map.off('render', onRender);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      map.off('resize', onResize);
      window.removeEventListener('resize', onResize);
    };
  }, [useUnifiedFramebuffer, displayMode, resolutionMode, stylePreset, colorScheme, isFlightSimPreset]);

  // HD-only labels: full-DPI 1-bit IBM PC BIOS bitmap glyphs (or mixed-case Arial/Georgia for 2005 Web Maps / Encarta 98)
  useEffect(() => {
    const map = mapRef.current;
    const canvas = labelsCanvasRef.current;
    if (!map || !canvas || suspended) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const {
      label: labelColor,
      subLabel: subLabelColor,
      transit: transitColor,
      halo: haloColor,
    } = getLabelColors(stylePreset, displayMode, colorScheme);
    const [hr, hg, hb] = parseHexRgb(haloColor);

    const isModernMixedCase =
      displayMode === 'native' ||
      (displayMode === 'svga' &&
        (stylePreset === 'webmaps2005' ||
          stylePreset === 'encarta98' ||
          stylePreset === 'streetatlas' ||
          stylePreset === 'topo' ||
          stylePreset === 'parchment' ||
          stylePreset === 'realmatlas' ||
          stylePreset === 'watercolor' ||
          stylePreset === 'woodcut'));

    const isSmoothAntialiasedLabels = displayMode === 'native' && resolutionMode === 'native';
    const computerFont = resolveComputerFont(displayMode, resolutionMode);
    const stampFontPx = computerFont?.fontSizePx ?? 16;

    // Exact 1:1 native int10h.org ROM font matching BOTH video hardware and resolution;
    // editorial/drafting typography only applies in modern NATIVE display mode.
    const fontSpec = computerFont
      ? getComputerCanvasFontSpec(computerFont)
      : stylePreset === 'realmatlas'
        ? '400 15px "IM Fell English", Georgia, serif'
        : stylePreset === 'parchment'
          ? 'italic 400 14.5px "IM Fell English", Georgia, "Palatino Linotype", serif'
          : stylePreset === 'woodcut' || stylePreset === 'ukiyoe'
            ? '700 14.5px Georgia, "Palatino Linotype", "Times New Roman", serif'
            : stylePreset === 'charcoal'
              ? 'italic 400 14px "IM Fell English", Georgia, serif'
              : stylePreset === 'risograph'
                ? '700 13px "Courier New", Consolas, monospace'
                : stylePreset === 'watercolor'
                  ? 'italic 600 13.5px "Palatino Linotype", Georgia, serif'
                  : stylePreset === 'blueprint'
                    ? '700 12.5px "Courier New", Consolas, monospace'
                    : stylePreset === 'encarta98'
                      ? '600 14px Georgia, "Palatino Linotype", "Times New Roman", serif'
                      : '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

    // Persistent 1-bit glyph stamp & text-width cache so clicks/GPS never wipe stamps or re-measure text
    const stampCache = stampCacheRef.current;
    const widthCache = textWidthCacheRef.current;
    const scratch = document.createElement('canvas');
    const scratchCtx = scratch.getContext('2d', { willReadFrequently: true });

    const measureCachedWidth = (text: string, fSpec: string): number => {
      const key = `${fSpec}|${text}`;
      let w = widthCache.get(key);
      if (w !== undefined) return w;
      ctx.font = fSpec;
      w = ctx.measureText(text).width;
      if (widthCache.size > 1200) widthCache.clear();
      widthCache.set(key, w);
      return w;
    };

    const get1BitStamp = (text: string, fgHex: string, stampScale: number): HTMLCanvasElement | null => {
      const cacheKey = `${fontSpec}|${haloColor}|${stampScale}:${fgHex}:${text}`;
      const cached = stampCache.get(cacheKey);
      if (cached) return cached;
      if (!scratchCtx) return null;
      const [lr, lg, lb] = parseHexRgb(fgHex);

      scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
      scratchCtx.font = fontSpec;
      const m = scratchCtx.measureText(text);
      const logicalW = Math.max(8, Math.ceil(m.width) + 6);
      const logicalH = Math.max(12, stampFontPx + 6);
      const sw = Math.max(8, Math.round(logicalW * stampScale));
      const sh = Math.max(12, Math.round(logicalH * stampScale));
      scratch.width = sw;
      scratch.height = sh;

      scratchCtx.setTransform(stampScale, 0, 0, stampScale, 0, 0);
      scratchCtx.clearRect(0, 0, logicalW, logicalH);
      scratchCtx.font = fontSpec;
      scratchCtx.textAlign = 'center';
      scratchCtx.textBaseline = 'middle';
      scratchCtx.fillStyle = '#ffffff';
      scratchCtx.fillText(text, logicalW / 2, logicalH / 2);

      const mask = scratchCtx.getImageData(0, 0, sw, sh);
      const md = mask.data;

      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const octx = out.getContext('2d');
      if (!octx) return null;
      const outImg = octx.createImageData(sw, sh);
      const od = outImg.data;

      // Pass 1: hard 1-bit halo (1px at 1x, 2px physical = 1 CSS px at native HiDPI)
      const haloR = stampScale >= 1.5 ? 2 : 1;
      for (let y = haloR; y < sh - haloR; y++) {
        for (let x = haloR; x < sw - haloR; x++) {
          const i = (y * sw + x) * 4;
          if (md[i + 3] >= 112) continue;
          const hit =
            md[i - 4 + 3] >= 112 ||
            md[i + 4 + 3] >= 112 ||
            md[i - sw * 4 + 3] >= 112 ||
            md[i + sw * 4 + 3] >= 112 ||
            (haloR > 1 &&
              (md[i - 8 + 3] >= 112 ||
                md[i + 8 + 3] >= 112 ||
                md[i - sw * 8 + 3] >= 112 ||
                md[i + sw * 8 + 3] >= 112 ||
                md[i - sw * 4 - 4 + 3] >= 112 ||
                md[i - sw * 4 + 4 + 3] >= 112 ||
                md[i + sw * 4 - 4 + 3] >= 112 ||
                md[i + sw * 4 + 4 + 3] >= 112));
          if (hit) {
            od[i] = hr;
            od[i + 1] = hg;
            od[i + 2] = hb;
            od[i + 3] = 255;
          }
        }
      }

      // Pass 2: 1-bit foreground glyph pixels
      for (let i = 0; i < md.length; i += 4) {
        if (md[i + 3] >= 112) {
          od[i] = lr;
          od[i + 1] = lg;
          od[i + 2] = lb;
          od[i + 3] = 255;
        }
      }

      octx.putImageData(outImg, 0, 0);
      if (stampCache.size >= 300) {
        const oldestKey = stampCache.keys().next().value;
        if (oldestKey !== undefined) stampCache.delete(oldestKey);
      }
      stampCache.set(cacheKey, out);
      return out;
    };

    let cachedLowResImg: ImageData | null = null;
    let cachedLowResU32: Uint32Array | null = null;
    let cachedLowResCols = 0;
    let cachedLowResRows = 0;

    const drawLabels = () => {
      const host = containerRef.current;
      const w = host?.clientWidth ?? canvas.clientWidth;
      const h = host?.clientHeight ?? canvas.clientHeight;
      if (!w || !h) return;

      const metrics = getFramebufferMetrics(resolutionMode, w, h);
      const isNativeRes = metrics.isNative;
      // Use exact 1:1 int10h.org ROM font stamps across ALL retro resolutions (including 320x200 8x8!)
      const isLowResGrid = false;
      const stampScale = isNativeRes ? getNativePixelRatio() : metrics.pixelRatio;
      const cols = isLowResGrid
        ? metrics.cols
        : Math.max(32, Math.round(w * stampScale));
      const rows = isLowResGrid
        ? metrics.rows
        : Math.max(24, Math.round(h * stampScale));

      canvas.style.width = '100%';
      canvas.style.height = '100%';
      if (canvas.width !== cols || canvas.height !== rows) {
        canvas.width = cols;
        canvas.height = rows;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = isSmoothAntialiasedLabels;
      ctx.clearRect(0, 0, cols, rows);

      if (
        ansiMode ||
        stylePreset === 'basic' ||
        !map.isStyleLoaded() ||
        !map.getSource('openmaptiles')
      ) {
        return;
      }

      const lodBias = getResolutionLodBias(resolutionMode);
      const sorted = collectProgressiveMapLabels(map, isModernMixedCase, showTrainStations, lodBias);
      const seen = new Set<string>();
      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const placedStations: Array<{ x: number; y: number }> = [];

      // When stepX > 1 or stepY > 1 (320x200, 640x350, 720x348, 640x480), plot directly into cols x rows
      // so every glyph dot, halo dot, and crosshair shares the exact CRT pixel lattice!
      if (isLowResGrid) {
        if (!cachedLowResImg || !cachedLowResU32 || cachedLowResCols !== cols || cachedLowResRows !== rows) {
          cachedLowResImg = ctx.createImageData(cols, rows);
          cachedLowResU32 = new Uint32Array(cachedLowResImg.data.buffer);
          cachedLowResCols = cols;
          cachedLowResRows = rows;
        } else {
          cachedLowResU32.fill(0);
        }
        const img = cachedLowResImg;
        const u32 = cachedLowResU32;
        const haloAbgr = hexToAbgr32(haloColor);

        const edgeX = Math.min(40, Math.round(w * 0.08));
        const edgeTop = Math.min(46, Math.round(h * 0.14));
        const edgeBot = Math.min(36, Math.round(h * 0.1));

        for (const item of sorted) {
          if (stylePreset === 'usgstopo' && item.kind !== 'station') continue;
          const upper = normalizeAsciiUpper(item.name);
          if (seen.has(upper)) continue;

          const pt = map.project(item.coords);
          if (pt.x < edgeX || pt.x > w - edgeX || pt.y < edgeTop || pt.y > h - edgeBot) continue;

          if (item.kind === 'station') {
            const nearSameHub = placedStations.some(
              (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
            );
            if (nearSameHub) continue;
          }

          const cellX = Math.round((pt.x / w) * cols);
          const cellY = Math.round((pt.y / h) * rows);
          const labelCellY = item.kind === 'station' ? cellY - 7 : cellY;

          const dims = measureBitmapTextCells(upper);
          if (dims.w === 0) continue;
          const padCellsX = item.kind === 'street' ? 3 : 5;
          const halfCellsH = item.kind === 'street' ? 5 : 6;
          const box = {
            x1: cellX - dims.w / 2 - padCellsX,
            y1: labelCellY - halfCellsH,
            x2: cellX + dims.w / 2 + padCellsX,
            y2: labelCellY + halfCellsH,
          };

          const overlaps = placed.some(
            (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
          );
          if (overlaps) continue;

          seen.add(upper);
          placed.push(box);

          if (item.kind === 'station') {
            placedStations.push({ x: pt.x, y: pt.y });
            const trAbgr = hexToAbgr32(transitColor);
            for (let dy = -2; dy <= 2; dy++) {
              const ny = cellY + dy;
              if (ny < 0 || ny >= rows) continue;
              for (let dx = -2; dx <= 2; dx++) {
                const nx = cellX + dx;
                if (nx < 0 || nx >= cols) continue;
                const isBorder = Math.abs(dx) === 2 || Math.abs(dy) === 2;
                u32[ny * cols + nx] = isBorder ? haloAbgr : trAbgr;
              }
            }
          }

          const fgHex =
            item.kind === 'station' || item.kind === 'airport'
              ? transitColor
              : item.kind === 'neighborhood' || item.kind === 'street' || item.kind === 'poi'
                ? subLabelColor
                : labelColor;

          plotBitmapText(u32, cols, rows, upper, cellX, labelCellY, hexToAbgr32(fgHex), haloAbgr);
        }

        // Plot grid-locked 1-bit crosshairs for saved places, live GPS, and selected place (via live refs)
        const pal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
        const savedAbgr = hexToAbgr32(pal.highway);
        const routeAbgr = hexToAbgr32(pal.routeLine);
        for (const sp of savedPlacesRef.current) {
          const pt = map.project([sp.coords.lng, sp.coords.lat]);
          plotCrosshairToU32(
            u32,
            cols,
            rows,
            Math.round((pt.x / w) * cols),
            Math.round((pt.y / h) * rows),
            4,
            savedAbgr,
            haloAbgr
          );
        }
        const liveUserLoc = userLocationRef.current;
        if (liveUserLoc) {
          const pt = map.project([liveUserLoc.lng, liveUserLoc.lat]);
          plotCrosshairToU32(
            u32,
            cols,
            rows,
            Math.round((pt.x / w) * cols),
            Math.round((pt.y / h) * rows),
            5,
            routeAbgr,
            haloAbgr
          );
        }
        const liveSel = selectedPlaceRef.current;
        if (liveSel) {
          const pt = map.project([liveSel.coords.lng, liveSel.coords.lat]);
          plotCrosshairToU32(
            u32,
            cols,
            rows,
            Math.round((pt.x / w) * cols),
            Math.round((pt.y / h) * rows),
            6,
            routeAbgr,
            haloAbgr
          );
        }

        ctx.putImageData(img, 0, 0);
        return;
      }

      // HD SCALED (1x1 CSS pixel grid): stamp exact 1:1 native ROM 1-bit bitmap glyphs
      ctx.font = fontSpec;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const item of sorted) {
        if (seen.has(item.name)) continue;
        // Official USGS US Topo tiles already render baked topo labels; only draw explicit transit stations if toggled
        if (stylePreset === 'usgstopo' && item.kind !== 'station') continue;
        // Keep hand-drafted cartographic sheets free of cluttered commercial shop POIs
        if (isDraftingPreset(stylePreset) && item.kind === 'poi') continue;

        const pt = map.project(item.coords);
        if (pt.x < 44 || pt.x > w - 44 || pt.y < 52 || pt.y > h - 42) continue;
        // Keep Blueprint title block, Ukiyo-e hanko seal, Risograph bar, and Parchment/Realm Atlas compass unobstructed
        if (stylePreset === 'blueprint' && pt.x > w - 310 && pt.y > h - 118) continue;
        if ((stylePreset === 'parchment' || stylePreset === 'realmatlas') && pt.x < 135 && pt.y > h - 135) continue;
        if (stylePreset === 'realmatlas' && pt.x > w - 295 && pt.y > h - 110) continue;
        if (stylePreset === 'ukiyoe' && pt.x > w - 108 && pt.y > h - 140) continue;
        if ((stylePreset === 'charcoal' || stylePreset === 'risograph') && pt.x > w - 250 && pt.y > h - 72) continue;

        if (item.kind === 'station') {
          const nearSameHub = placedStations.some(
            (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
          );
          if (nearSameHub) continue;
        }

        const snapX = Math.round(pt.x);
        const snapY = Math.round(pt.y);
        const labelY = item.kind === 'station' ? snapY - 12 : snapY;

        // Tolkien-style hierarchical calligraphy for Realm Atlas (Uncial Antiqua rubricated primary places, IM Fell English italics for towns/streets)
        const isRealmMajor =
          stylePreset === 'realmatlas' &&
          isSmoothAntialiasedLabels &&
          item.kind === 'primary';
        const itemFontSpec =
          stylePreset === 'realmatlas' && isSmoothAntialiasedLabels
            ? isRealmMajor
              ? '400 15.5px "Uncial Antiqua", "IM Fell English", Georgia, serif'
              : item.kind === 'street' || item.kind === 'neighborhood'
                ? 'italic 400 13px "IM Fell English", Georgia, serif'
                : '400 14.5px "IM Fell English", Georgia, serif'
            : isSmoothAntialiasedLabels && (item.kind === 'street' || item.kind === 'poi')
              ? fontSpec.replace(/\b(?:15|14\.5|14|13\.5|13|12\.5)px\b/, '11.5px')
              : fontSpec;
        const textW = measureCachedWidth(item.name, itemFontSpec);
        const padX = stampFontPx <= 10 ? (item.kind === 'street' ? 3 : 5) : (item.kind === 'street' ? 6 : 10);
        const halfH = isSmoothAntialiasedLabels
          ? item.kind === 'street' ? 8 : 11
          : Math.ceil(stampFontPx / 2) + (item.kind === 'street' ? 1 : 2);
        const box = {
          x1: snapX - textW / 2 - padX,
          y1: labelY - halfH,
          x2: snapX + textW / 2 + padX,
          y2: labelY + halfH,
        };

        const overlaps = placed.some(
          (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
        );
        if (overlaps) continue;

        seen.add(item.name);
        placed.push(box);
        if (item.kind === 'station') {
          placedStations.push({ x: pt.x, y: pt.y });
          ctx.setTransform(stampScale, 0, 0, stampScale, 0, 0);
          if (isSmoothAntialiasedLabels) {
            drawSmoothMarker2d(ctx, snapX, snapY, 2.8, transitColor, haloColor);
          } else {
            ctx.fillStyle = haloColor;
            ctx.fillRect(snapX - 3, snapY - 3, 6, 6);
            ctx.fillStyle = transitColor;
            ctx.fillRect(snapX - 2, snapY - 2, 4, 4);
          }
        }

        const fgHex =
          isRealmMajor
            ? '#8f1d14'
            : item.kind === 'station' || item.kind === 'airport'
              ? transitColor
              : item.kind === 'neighborhood' || item.kind === 'street' || item.kind === 'poi'
                ? subLabelColor
                : labelColor;

        // Tolkien-style miniature settlement ring/keep dot under major Realm Atlas cities
        if (isRealmMajor) {
          ctx.setTransform(stampScale, 0, 0, stampScale, 0, 0);
          ctx.fillStyle = '#f2e3bf';
          ctx.beginPath();
          ctx.arc(snapX, snapY + 11, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#8f1d14';
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.fillStyle = '#28160a';
          ctx.beginPath();
          ctx.arc(snapX, snapY + 11, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }

        if (isSmoothAntialiasedLabels) {
          ctx.setTransform(stampScale, 0, 0, stampScale, 0, 0);
          ctx.font = itemFontSpec;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = haloColor;
          ctx.strokeText(item.name, snapX, labelY);
          ctx.fillStyle = fgHex;
          ctx.fillText(item.name, snapX, labelY);
        } else {
          const stamp = get1BitStamp(item.name, fgHex, stampScale);
          if (stamp) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(
              stamp,
              Math.round(snapX * stampScale - stamp.width / 2),
              Math.round(labelY * stampScale - stamp.height / 2)
            );
          }
        }
      }

      // Plot smooth vector markers in NATIVE mode, or grid-locked 1-bit crosshairs in retro modes
      ctx.setTransform(stampScale, 0, 0, stampScale, 0, 0);
      const pal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
      for (const sp of savedPlacesRef.current) {
        const pt = map.project([sp.coords.lng, sp.coords.lat]);
        if (isSmoothAntialiasedLabels) {
          drawSmoothMarker2d(ctx, pt.x, pt.y, 4.5, pal.highway, haloColor);
        } else {
          drawCrosshair2d(ctx, Math.round(pt.x), Math.round(pt.y), 6, pal.highway, haloColor);
        }
      }
      const curUserLoc = userLocationRef.current;
      if (curUserLoc) {
        const pt = map.project([curUserLoc.lng, curUserLoc.lat]);
        if (isSmoothAntialiasedLabels) {
          drawSmoothMarker2d(ctx, pt.x, pt.y, 5.2, '#2d6a4f', '#ffffff', true);
        } else {
          drawCrosshair2d(ctx, Math.round(pt.x), Math.round(pt.y), 7, pal.routeLine, haloColor);
        }
      }
      const curSel = selectedPlaceRef.current;
      if (curSel) {
        const pt = map.project([curSel.coords.lng, curSel.coords.lat]);
        if (isSmoothAntialiasedLabels) {
          drawSmoothMarker2d(ctx, pt.x, pt.y, 5.5, pal.routeLine, haloColor, true);
        } else {
          drawCrosshair2d(ctx, Math.round(pt.x), Math.round(pt.y), 8, pal.routeLine, haloColor);
        }
      }
    };

    const clearLabels = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };

    let disposed = false;
    let labelRafId = 0;
    let lastMoveLabelDrawAt = 0;
    let anchorCenter: [number, number] | null = null;
    let anchorScreenX = 0;
    let anchorScreenY = 0;
    let anchorZoom = 0;
    let anchorBearing = 0;
    let anchorPitch = 0;

    const recordLabelAnchor = () => {
      const c = map.getCenter();
      const pt = map.project(c);
      anchorCenter = [c.lng, c.lat];
      anchorScreenX = pt.x;
      anchorScreenY = pt.y;
      anchorZoom = map.getZoom();
      anchorBearing = map.getBearing();
      anchorPitch = map.getPitch();
      canvas.style.transform = '';
      canvas.dataset.moving = '0';
    };

    const drawLabelsAnchored = () => {
      drawLabels();
      recordLabelAnchor();
    };

    const scheduleNativeLabels = () => {
      if (labelRafId) return;
      labelRafId = window.requestAnimationFrame(() => {
        labelRafId = 0;
        if (!disposed) drawLabelsAnchored();
      });
    };

    const onNativeMove = () => {
      // Pure 2D pan: shift already-rendered labels on the GPU compositor with zero JS feature queries!
      if (
        anchorCenter &&
        Math.abs(map.getZoom() - anchorZoom) < 0.002 &&
        Math.abs(map.getBearing() - anchorBearing) < 0.05 &&
        Math.abs(map.getPitch() - anchorPitch) < 0.05
      ) {
        const pNow = map.project(anchorCenter);
        const dx = pNow.x - anchorScreenX;
        const dy = pNow.y - anchorScreenY;
        canvas.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
        return;
      }

      // Zoom/rotate: softly dim stale labels and throttle redraws so scrolling stays locked at 60fps
      canvas.dataset.moving = '1';
      const now = performance.now();
      if (now - lastMoveLabelDrawAt >= 180) {
        lastMoveLabelDrawAt = now;
        scheduleNativeLabels();
      }
    };

    drawLabelsNowRef.current = drawLabelsAnchored;
    clearLabelsNowRef.current = clearLabels;

    if (document.fonts?.ready) {
      const loadTarget = computerFont
        ? document.fonts.load(fontSpec)
        : stylePreset === 'realmatlas' || stylePreset === 'parchment' || stylePreset === 'charcoal'
          ? Promise.all([
              document.fonts.load('400 15.5px "Uncial Antiqua"'),
              document.fonts.load('400 15px "IM Fell English"'),
              document.fonts.load('italic 400 13px "IM Fell English"'),
            ])
          : document.fonts.ready;
      Promise.resolve(loadTarget)
        .then(() => {
          if (disposed) return;
          // Clear any pre-font-load fallback stamps so int10h & OFL glyphs render crisply
          stampCache.clear();
          widthCache.clear();
          drawLabelsAnchored();
        })
        .catch(() => {});
    }
    drawLabelsAnchored();

    if (isNativeSmooth) {
      map.on('move', onNativeMove);
      map.on('moveend', scheduleNativeLabels);
      map.on('idle', scheduleNativeLabels);
      map.on('style.load', scheduleNativeLabels);
      map.on('resize', scheduleNativeLabels);
      window.addEventListener('resize', scheduleNativeLabels);
    }

    return () => {
      disposed = true;
      window.cancelAnimationFrame(labelRafId);
      canvas.style.transform = '';
      canvas.dataset.moving = '0';
      if (isNativeSmooth) {
        map.off('move', onNativeMove);
        map.off('moveend', scheduleNativeLabels);
        map.off('idle', scheduleNativeLabels);
        map.off('style.load', scheduleNativeLabels);
        map.off('resize', scheduleNativeLabels);
        window.removeEventListener('resize', scheduleNativeLabels);
      }
      if (drawLabelsNowRef.current === drawLabelsAnchored) drawLabelsNowRef.current = null;
      if (clearLabelsNowRef.current === clearLabels) clearLabelsNowRef.current = null;
    };
  }, [
    suspended,
    useUnifiedFramebuffer,
    isNativeSmooth,
    stylePreset,
    displayMode,
    resolutionMode,
    colorScheme,
    ansiMode,
    showTrainStations,
  ]);

  // Repaint lightweight pin/GPS crosshairs without tearing down stampCache when selection/GPS changes
  useEffect(() => {
    if (!suspended) drawLabelsNowRef.current?.();
  }, [suspended, selectedPlace, savedPlaces, userLocation]);

  // Live full-256-glyph CP437 ANSI ART renderer using authentic IBM VGA 8x16 ROM bitmaps
  useEffect(() => {
    const map = mapRef.current;
    const outCanvas = ansiCanvasRef.current;
    if (!map || !outCanvas || !ansiMode || suspended) return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
    const mipCanvas = document.createElement('canvas');
    const mipCtx = mipCanvas.getContext('2d', { alpha: false });
    const outCtx = outCanvas.getContext('2d', { alpha: false });
    if (!sampleCtx || !outCtx) return;

    const quantizer = getAnsiQuantizer(displayMode);

    const activePal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
    const baseBgRgb = parseHexRgb(activePal.bg);
    const quantizeHex = (hex: string): number => {
      const [r, g, b] = parseHexRgb(hex);
      return quantizeRgbToAnsiAbgr(quantizer, r, g, b);
    };

    const labelBgAbgr = quantizeHex(activePal.labelHalo);
    const ensureContrastFg = (fgHex: string): number => {
      const fg = quantizeHex(fgHex);
      if (fg !== labelBgAbgr) return fg;
      const white = quantizeRgbToAnsiAbgr(quantizer, 255, 255, 255);
      return white !== labelBgAbgr ? white : quantizeRgbToAnsiAbgr(quantizer, 0, 0, 0);
    };
    const primaryFgAbgr = ensureContrastFg(activePal.label);
    const subFgAbgr = ensureContrastFg(activePal.subLabel);
    const transitFgAbgr = ensureContrastFg(activePal.transit);
    const savedFgAbgr = ensureContrastFg(activePal.highway);
    const routeFgAbgr = ensureContrastFg(activePal.routeLine);
    const scanBeamAbgr = ensureContrastFg(activePal.roadMajor);

    let charBuf = new Uint8Array(0);
    let fgBuf = new Uint32Array(0);
    let bgBuf = new Uint32Array(0);
    let occupiedBuf = new Uint8Array(0);
    let cachedOutImg: ImageData | null = null;
    let cachedOutU32: Uint32Array | null = null;
    let cachedOutW = 0;
    let cachedOutH = 0;
    let cachedAnsiBeamImg: ImageData | null = null;
    let cachedAnsiBeamW = 0;

    let rafId = 0;
    let scanRafId = 0;
    let lastLivePlotAt = 0;
    let lastDirtyPlotAt = 0;
    let dirtyFrame = true;
    let pendingIdleRefresh = false;

    const captureAnsiFrame = (): { img: ImageData; pw: number; ph: number; rows: number } | null => {
      const host = containerRef.current;
      const src = map.getCanvas();
      const w = host?.clientWidth ?? outCanvas.clientWidth;
      const h = host?.clientHeight ?? outCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return null;

      // Lock every 8x16 IBM VGA CP437 character cell 1:1 onto the exact unified virtual screen grid!
      let cols: number;
      let cellCssW: number;
      if (w <= 1600) {
        cellCssW = 8;
        cols = Math.max(32, Math.ceil(w / 8));
      } else {
        cols = 200;
        cellCssW = w / cols;
      }
      const cellCssH = cellCssW * 2;
      const rows = Math.max(12, Math.ceil(h / cellCssH));
      const pw = cols * 8;
      const ph = rows * 16;

      outCanvas.style.width = `${cols * cellCssW}px`;
      outCanvas.style.height = `${rows * cellCssH}px`;
      if (outCanvas.width !== pw || outCanvas.height !== ph) {
        outCanvas.width = pw;
        outCanvas.height = ph;
      }

      if (sampleCanvas.width !== pw || sampleCanvas.height !== ph) {
        sampleCanvas.width = pw;
        sampleCanvas.height = ph;
      }

      // Area-averaged multi-step downsampling preserves thin 1px streets, rivers, and contours cleanly
      sampleCtx.fillStyle = activePal.bg;
      sampleCtx.fillRect(0, 0, pw, ph);
      const drawW = Math.max(1, Math.round((w / (cols * cellCssW)) * pw));
      const drawH = Math.max(1, Math.round((h / (rows * cellCssH)) * ph));
      sampleCtx.imageSmoothingEnabled = true;
      sampleCtx.imageSmoothingQuality = 'high';
      if (mipCtx && src.width > drawW * 2.2 && src.height > drawH * 2.2) {
        const midW = Math.max(drawW * 2, Math.round(src.width * 0.5));
        const midH = Math.max(drawH * 2, Math.round(src.height * 0.5));
        if (mipCanvas.width !== midW || mipCanvas.height !== midH) {
          mipCanvas.width = midW;
          mipCanvas.height = midH;
        }
        mipCtx.imageSmoothingEnabled = true;
        mipCtx.imageSmoothingQuality = 'high';
        mipCtx.drawImage(src, 0, 0, src.width, src.height, 0, 0, midW, midH);
        sampleCtx.drawImage(mipCanvas, 0, 0, midW, midH, 0, 0, drawW, drawH);
      } else {
        sampleCtx.drawImage(src, 0, 0, src.width, src.height, 0, 0, drawW, drawH);
      }
      const { data } = sampleCtx.getImageData(0, 0, pw, ph);

      const cellCount = cols * rows;
      if (charBuf.length !== cellCount) {
        charBuf = new Uint8Array(cellCount);
        fgBuf = new Uint32Array(cellCount);
        bgBuf = new Uint32Array(cellCount);
        occupiedBuf = new Uint8Array(cellCount);
      } else {
        occupiedBuf.fill(0);
      }

      // 1. Match every 8x16 cell across ALL 256 CP437 ROM glyphs (strokes, intersections, curves, and spatial fills)
      convertRgbaToCp437Grid(data, cols, rows, quantizer, baseBgRgb, charBuf, fgBuf, bgBuf);

      // 2. Stamp cartographic pins, saved places, GPS, stations, and progressive map labels into CP437 text cells
      const liveAnsiSel = selectedPlaceRef.current;
      if (liveAnsiSel) {
        const pt = map.project([liveAnsiSel.coords.lng, liveAnsiSel.coords.lat]);
        stampCp437Label(
          [0x10, 0x0f, 0x11], // ►☼◄
          Math.floor(pt.x / cellCssW),
          Math.floor(pt.y / cellCssH),
          cols,
          rows,
          routeFgAbgr,
          labelBgAbgr,
          charBuf,
          fgBuf,
          bgBuf,
          occupiedBuf,
          0,
          0
        );
      }

      const liveAnsiUser = userLocationRef.current;
      if (liveAnsiUser) {
        const pt = map.project([liveAnsiUser.lng, liveAnsiUser.lat]);
        stampCp437Label(
          [0x02], // ☻
          Math.floor(pt.x / cellCssW),
          Math.floor(pt.y / cellCssH),
          cols,
          rows,
          routeFgAbgr,
          labelBgAbgr,
          charBuf,
          fgBuf,
          bgBuf,
          occupiedBuf,
          0,
          0
        );
      }

      for (const sp of savedPlaces) {
        const pt = map.project([sp.coords.lng, sp.coords.lat]);
        const iconByte =
          sp.tag === 'home' ? 0x7f : sp.tag === 'work' ? 0x15 : sp.tag === 'favorite' ? 0x03 : 0x04;
        stampCp437Label(
          [iconByte], // ⌂ / § / ♥ / ♦
          Math.floor(pt.x / cellCssW),
          Math.floor(pt.y / cellCssH),
          cols,
          rows,
          savedFgAbgr,
          labelBgAbgr,
          charBuf,
          fgBuf,
          bgBuf,
          occupiedBuf,
          0,
          0
        );
      }

      if (map.isStyleLoaded() && map.getSource('openmaptiles')) {
        const isModernMixedCase =
          (displayMode === 'svga' || displayMode === 'native') &&
          (stylePreset === 'webmaps2005' ||
            stylePreset === 'encarta98' ||
            stylePreset === 'streetatlas' ||
            stylePreset === 'progis' ||
            stylePreset === 'desktopgis' ||
            stylePreset === 'opengis' ||
            stylePreset === 'topoquad' ||
            stylePreset === 'usgstopo' ||
            stylePreset === 'usgsshaded' ||
            stylePreset === 'usgsimagery' ||
            stylePreset === 'parchment' ||
            stylePreset === 'realmatlas' ||
            stylePreset === 'watercolor' ||
            stylePreset === 'woodcut');
        const lodBias = getResolutionLodBias(resolutionMode) - 0.2;
        const labels = collectProgressiveMapLabels(map, isModernMixedCase, showTrainStations, lodBias);
        const seen = new Set<string>();
        const placedStations: Array<{ x: number; y: number }> = [];

        for (const item of labels) {
          if (stylePreset === 'usgstopo' && item.kind !== 'station') continue;
          const dedupKey = normalizeAsciiUpper(item.name);
          if (seen.has(dedupKey)) continue;

          const pt = map.project(item.coords);
          if (pt.x < 36 || pt.x > w - 36 || pt.y < 48 || pt.y > h - 36) continue;

          if (item.kind === 'station') {
            const nearHub = placedStations.some(
              (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
            );
            if (nearHub) continue;
          }

          const cleanName = item.name.replace(/^\[[TA]\]\s*/, '');
          const nameBytes = encodeCp437String(cleanName, !isModernMixedCase);
          if (nameBytes.length === 0) continue;

          let seq: Uint8Array | number[] = nameBytes;
          if (item.kind === 'station') {
            seq = [0x0a, 0x20, ...nameBytes]; // ◙ STATION
          } else if (item.kind === 'airport') {
            seq = [0x1e, 0x20, ...nameBytes]; // ▲ AIRPORT
          } else if (item.kind === 'primary' && cols >= 64) {
            seq = [0xae, 0x20, ...nameBytes, 0x20, 0xaf]; // « CITY »
          }

          const fg =
            item.kind === 'station' || item.kind === 'airport'
              ? transitFgAbgr
              : item.kind === 'primary'
                ? primaryFgAbgr
                : subFgAbgr;

          const stamped = stampCp437Label(
            seq,
            Math.round(pt.x / cellCssW),
            Math.round(pt.y / cellCssH),
            cols,
            rows,
            fg,
            labelBgAbgr,
            charBuf,
            fgBuf,
            bgBuf,
            occupiedBuf,
            1,
            1
          );

          if (stamped) {
            seen.add(dedupKey);
            if (item.kind === 'station') {
              placedStations.push({ x: pt.x, y: pt.y });
            }
          }
        }
      }

      if (!cachedOutImg || !cachedOutU32 || cachedOutW !== pw || cachedOutH !== ph) {
        cachedOutImg = outCtx.createImageData(pw, ph);
        cachedOutU32 = new Uint32Array(cachedOutImg.data.buffer);
        cachedOutW = pw;
        cachedOutH = ph;
      }
      rasterizeCp437BufferToAbgr(charBuf, fgBuf, bgBuf, cols, rows, cachedOutU32);
      return { img: cachedOutImg, pw, ph, rows };
    };

    const runAnsiPlot = (animateScan: boolean) => {
      window.cancelAnimationFrame(scanRafId);
      scanRafId = 0;
      const captured = captureAnsiFrame();
      if (!captured) return;
      const { img, pw, ph, rows } = captured;

      if (vramStageRef.current) {
        vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
      }

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!animateScan || isFlightSimPreset || reducedMotion) {
        outCtx.putImageData(img, 0, 0);
        return;
      }

      // 6-band top-to-bottom DOS/BBS ANSI terminal redraw aligned to 16-scanline character rows
      const totalBands = 6;
      const bandCharRows = Math.max(1, Math.ceil(rows / totalBands));
      let band = 0;

      const stepBand = () => {
        scanRafId = 0;
        const y0 = band * bandCharRows * 16;
        const y1 = Math.min(ph, (band + 1) * bandCharRows * 16);
        if (y1 > y0) {
          outCtx.putImageData(img, 0, 0, 0, y0, pw, y1 - y0);
        }
        band += 1;
        if (band < totalBands && y1 < ph) {
          if (!cachedAnsiBeamImg || cachedAnsiBeamW !== pw) {
            cachedAnsiBeamImg = outCtx.createImageData(pw, 1);
            cachedAnsiBeamW = pw;
            new Uint32Array(cachedAnsiBeamImg.data.buffer).fill(scanBeamAbgr);
          }
          outCtx.putImageData(cachedAnsiBeamImg, 0, y1);
          scanRafId = window.requestAnimationFrame(stepBand);
        } else if (pendingIdleRefresh) {
          pendingIdleRefresh = false;
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            runAnsiPlot(false);
          });
        }
      };

      stepBand();
    };

    const scheduleAnsiPlot = (animate: boolean) => {
      if (animate) {
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runAnsiPlot(true);
        });
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runAnsiPlot(false);
        });
      }
    };

    let ansiTrailingTimer = 0;

    const onStyleLoad = () => {
      dirtyFrame = true;
      lastDirtyPlotAt = 0;
    };

    const onSourceData = () => {
      dirtyFrame = true;
    };

    const onRender = () => {
      if (isFlightSimPreset || map.isMoving()) {
        const now = performance.now();
        if (now - lastLivePlotAt < 110) return;
        lastLivePlotAt = now;
        scheduleAnsiPlot(false);
        return;
      }

      if (pendingScanPlotRef.current) {
        pendingScanPlotRef.current = false;
        dirtyFrame = false;
        scheduleAnsiPlot(true);
        return;
      }

      if (dirtyFrame && !scanRafId) {
        const now = performance.now();
        const elapsed = now - lastDirtyPlotAt;
        if (elapsed < 140) {
          if (!ansiTrailingTimer) {
            ansiTrailingTimer = window.setTimeout(() => {
              ansiTrailingTimer = 0;
              if (dirtyFrame && !scanRafId) {
                lastDirtyPlotAt = performance.now();
                dirtyFrame = false;
                scheduleAnsiPlot(false);
              }
            }, 140 - elapsed);
          }
          return;
        }
        lastDirtyPlotAt = now;
        dirtyFrame = false;
        scheduleAnsiPlot(false);
      }
    };

    const onMoveEnd = (e: { continuous?: boolean }) => {
      if (isFlightSimPreset) return;
      if (e?.continuous) {
        const now = performance.now();
        if (now - lastLivePlotAt < 110) return;
        lastLivePlotAt = now;
        pendingScanPlotRef.current = false;
        scheduleAnsiPlot(false);
        return;
      }
      pendingScanPlotRef.current = false;
      scheduleAnsiPlot(true);
    };

    const onIdle = () => {
      dirtyFrame = false;
      if (scanRafId) {
        pendingIdleRefresh = true;
        return;
      }
      scheduleAnsiPlot(false);
    };

    const onResize = () => {
      dirtyFrame = true;
      runAnsiPlot(false);
    };

    if (map.isStyleLoaded()) {
      runAnsiPlot(false);
    }
    map.on('style.load', onStyleLoad);
    map.on('sourcedata', onSourceData);
    map.on('render', onRender);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    map.on('resize', onResize);
    window.addEventListener('resize', onResize);

    return () => {
      window.clearTimeout(ansiTrailingTimer);
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(scanRafId);
      map.off('style.load', onStyleLoad);
      map.off('sourcedata', onSourceData);
      map.off('render', onRender);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      map.off('resize', onResize);
      window.removeEventListener('resize', onResize);
    };
  }, [
    suspended,
    ansiMode,
    stylePreset,
    displayMode,
    resolutionMode,
    colorScheme,
    isFlightSimPreset,
    showTrainStations,
  ]);

  // Harvard SYMAP / BASIC 132-column tractor-feed line printer mode (no double-overdraw, cleared label margins, sprocket holes)
  useEffect(() => {
    const map = mapRef.current;
    const outCanvas = basicCanvasRef.current;
    if (!map || !outCanvas || stylePreset !== 'basic' || ansiMode || suspended) return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
    const outCtx = outCanvas.getContext('2d', { alpha: false });
    if (!sampleCtx || !outCtx) return;

    let timerId = 0;
    let lines: string[] = [];
    let currentRow = 0;
    let lastPrintKey = '';

    const startPrintJob = (force = false) => {
      const src = map.getCanvas();
      const w = outCanvas.clientWidth;
      const h = outCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return;

      const c = map.getCenter();
      const printKey = `${c.lng.toFixed(5)},${c.lat.toFixed(5)},${map.getZoom().toFixed(2)},${map.getBearing().toFixed(1)},${map.getPitch().toFixed(1)},${w}x${h},${map.areTilesLoaded() ? 1 : 0}`;
      if (!force && printKey === lastPrintKey) return;
      lastPrintKey = printKey;

      window.clearInterval(timerId);
      if (vramStageRef.current) {
        vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
      }

      const dpr = window.devicePixelRatio || 1;
      outCanvas.width = Math.round(w * dpr);
      outCanvas.height = Math.round(h * dpr);
      outCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cellW = 8;
      const cellH = 14;
      const marginSprocket = 22;
      // Authentic 132-column mainframe/wide-carriage fanfold (or 80-col on narrow viewports)
      const maxCols = w >= 1120 ? 132 : w >= 700 ? 80 : Math.max(32, Math.floor((w - 44) / cellW));
      const cols = Math.min(maxCols, Math.max(32, Math.floor((w - marginSprocket * 2) / cellW)));
      const rows = Math.max(16, Math.floor(h / cellH));
      const sheetW = cols * cellW + marginSprocket * 2;
      const sheetX = Math.max(0, Math.floor((w - sheetW) / 2));

      // Dark platen backdrop outside the fanfold paper
      outCtx.fillStyle = '#1b1f1d';
      outCtx.fillRect(0, 0, w, h);

      const drawRowPaper = (rowIdx: number) => {
        const y = rowIdx * cellH;
        const isGreenBar = Math.floor(rowIdx / 3) % 2 === 1;
        outCtx.fillStyle = isGreenBar ? '#e4eedf' : '#f4f2e8';
        outCtx.fillRect(sheetX, y, sheetW, cellH);

        if (rowIdx % 3 === 0) {
          outCtx.fillStyle = 'rgba(45, 106, 79, 0.22)';
          outCtx.fillRect(sheetX, y, sheetW, 1);
        }

        // Left & right tractor-feed perforation borders & sprocket holes
        outCtx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        outCtx.fillRect(sheetX + marginSprocket - 3, y, 1, cellH);
        outCtx.fillRect(sheetX + sheetW - marginSprocket + 2, y, 1, cellH);

        if (rowIdx % 2 === 0) {
          outCtx.fillStyle = '#1b1f1d';
          outCtx.beginPath();
          outCtx.arc(sheetX + 10, y + cellH / 2, 3.2, 0, Math.PI * 2);
          outCtx.arc(sheetX + sheetW - 10, y + cellH / 2, 3.2, 0, Math.PI * 2);
          outCtx.fill();
        }
      };

      for (let r = 0; r < rows + 1; r++) {
        drawRowPaper(r);
      }

      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
      sampleCtx.drawImage(src, 0, 0, src.width, src.height, 0, 0, cols, rows);
      const { data } = sampleCtx.getImageData(0, 0, cols, rows);

      const grid: string[][] = [];
      for (let y = 0; y < rows; y++) {
        const rowChars: string[] = [];
        for (let x = 0; x < cols; x++) {
          const i = (y * cols + x) * 4;
          const luma = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
          const ink = 1 - luma;
          const idx = Math.min(SYMAP_RAMP.length - 1, Math.floor(ink * SYMAP_RAMP.length));
          rowChars.push(SYMAP_RAMP[idx]);
        }
        grid.push(rowChars);
      }

      // Stamp progressive uppercase labels (cities, neighborhoods, major train stations, POIs) with a 1-char blank margin
      const basicItems = collectProgressiveMapLabels(map, false, showTrainStations);
      const seen = new Set<string>();
      const occupiedRows = new Map<number, Array<[number, number]>>();

      for (const item of basicItems) {
        if (seen.has(item.name)) continue;
        const pt = map.project(item.coords);
        const r = Math.floor(pt.y / cellH);
        const relX = Math.round(((pt.x - sheetX - marginSprocket) / (cols * cellW)) * cols);
        const padded = ` ${item.name} `;
        const cStart = Math.floor(relX - padded.length / 2);
        const cEnd = cStart + padded.length;
        if (r >= 1 && r < rows - 1 && cStart >= 0 && cEnd < cols) {
          const checkRow = (rowIdx: number) =>
            (occupiedRows.get(rowIdx) ?? []).some(([s, e]) => !(cEnd < s || cStart > e));
          if (checkRow(r) || checkRow(r - 1) || checkRow(r + 1)) continue;
          seen.add(item.name);
          const rowSpans = occupiedRows.get(r) ?? [];
          rowSpans.push([cStart, cEnd]);
          occupiedRows.set(r, rowSpans);
          for (let k = 0; k < padded.length; k++) {
            grid[r][cStart + k] = padded[k];
          }
        }
      }

      lines = grid.map((r) => r.join(''));
      currentRow = 0;

      const basicFontSpec = (() => {
        const cf = resolveComputerFont(displayMode, resolutionMode);
        return cf ? getComputerCanvasFontSpec(cf) : '14px "IBM MDA 9x14", "IBM EGA 8x14", monospace';
      })();
      outCtx.font = basicFontSpec;
      outCtx.textBaseline = 'top';

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        for (let r = 0; r < lines.length; r++) {
          drawRowPaper(r);
          outCtx.font = basicFontSpec;
          outCtx.fillStyle = '#1f2421';
          outCtx.fillText(lines[r], sheetX + marginSprocket, r * cellH + 1);
        }
        return;
      }

      timerId = window.setInterval(() => {
        if (currentRow >= lines.length) {
          window.clearInterval(timerId);
          return;
        }
        // Redraw clean paper strip on current row (prevents double-overdraw & clears previous printhead bar)
        drawRowPaper(currentRow);
        outCtx.font = basicFontSpec;
        outCtx.fillStyle = '#1f2421';
        outCtx.fillText(lines[currentRow], sheetX + marginSprocket, currentRow * cellH + 1);

        // Draw active printhead guide bar on next row
        if (currentRow + 1 < lines.length) {
          drawRowPaper(currentRow + 1);
          outCtx.fillStyle = 'rgba(170, 0, 0, 0.25)';
          outCtx.fillRect(
            sheetX + marginSprocket,
            (currentRow + 1) * cellH + cellH - 2,
            cols * cellW,
            2
          );
        }

        currentRow += 1;
      }, 65);
    };

    const onIdle = () => startPrintJob(false);
    const onForcePrint = () => startPrintJob(true);
    map.on('idle', onIdle);
    map.on('resize', onForcePrint);
    window.addEventListener('resize', onForcePrint);
    if (map.isStyleLoaded()) {
      startPrintJob(true);
    }

    return () => {
      window.clearInterval(timerId);
      map.off('idle', onIdle);
      map.off('resize', onForcePrint);
      window.removeEventListener('resize', onForcePrint);
    };
  }, [stylePreset, ansiMode, colorScheme, showTrainStations, suspended, displayMode, resolutionMode]);

  // Render route polyline using palette-accurate colors & square/miter vector joins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const palette = getEmulatorPalette(stylePreset, displayMode, colorScheme);
    const routeHost = containerRef.current;
    const routeMetrics = getFramebufferMetrics(
      resolutionMode,
      routeHost?.clientWidth || window.innerWidth,
      routeHost?.clientHeight || window.innerHeight
    );
    const px =
      displayMode === 'native' && resolutionMode === 'native'
        ? 1
        : Math.max(1, 1.15 / Math.max(0.15, routeMetrics.pixelRatio));
    const isIndexedHw =
      displayMode === 'mono' ||
      displayMode === 'amber' ||
      displayMode === 'plasma' ||
      displayMode === 'stnlcd' ||
      displayMode === 'cga' ||
      displayMode === 'cgarg' ||
      displayMode === 'zxclash' ||
      displayMode === 'ega' ||
      displayMode === 'vfd' ||
      displayMode === 'xyvector';
    const casingWidth = Number(((isIndexedHw ? 3.1 : 5.1) * px).toFixed(2));
    const lineWidth = Number(((isIndexedHw ? 1.15 : 3.05) * px).toFixed(2));

    const syncRoute = () => {
      if (!map.isStyleLoaded()) return;

      const geojson: GeoJSON.FeatureCollection = route
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: route.geometry,
              },
            ],
          }
        : { type: 'FeatureCollection', features: [] };

      const existing = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
        if (map.getLayer(ROUTE_CASING_LAYER_ID)) {
          map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-color', palette.routeCasing);
          map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-width', casingWidth);
        }
        if (map.getLayer(ROUTE_LINE_LAYER_ID)) {
          map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-color', palette.routeLine);
          map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-width', lineWidth);
        }
      } else if (route) {
        map.addSource(ROUTE_SOURCE_ID, { type: 'geojson', data: geojson });
        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'miter', 'line-cap': 'square' },
          paint: {
            'line-color': palette.routeCasing,
            'line-width': casingWidth,
            'line-opacity': 1,
          },
        });
        map.addLayer({
          id: ROUTE_LINE_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'miter', 'line-cap': 'square' },
          paint: {
            'line-color': palette.routeLine,
            'line-width': lineWidth,
          },
        });
      }
    };

    syncRoute();
    map.on('style.load', syncRoute);

    if (route && route !== lastFittedRouteRef.current && !isNavigating) {
      lastFittedRouteRef.current = route;
      const bounds = new maplibregl.LngLatBounds();
      for (const [lng, lat] of route.geometry.coordinates) {
        bounds.extend([lng, lat]);
      }
      pendingScanPlotRef.current = true;
      map.fitBounds(bounds, {
        padding: { top: 90, bottom: 260, left: 60, right: 60 },
        maxZoom: 16,
        duration: 0,
      });
    } else if (!route) {
      lastFittedRouteRef.current = null;
    }

    return () => {
      map.off('style.load', syncRoute);
    };
  }, [route, stylePreset, displayMode, resolutionMode, colorScheme, isNavigating]);

  // Selected place camera jump (only when selectedPlace changes, never on mode/display switches)
  useEffect(() => {
    const map = mapRef.current;
    if (!selectedPlace) {
      lastJumpedPlaceIdRef.current = null;
      return;
    }
    if (
      !map ||
      isFlightSimPreset ||
      route ||
      selectedPlace.id === lastJumpedPlaceIdRef.current
    ) {
      return;
    }
    lastJumpedPlaceIdRef.current = selectedPlace.id;
    pendingScanPlotRef.current = true;
    map.jumpTo({
      center: [selectedPlace.coords.lng, selectedPlace.coords.lat],
      zoom: Math.max(map.getZoom(), 14),
    });
  }, [selectedPlace, stylePreset, isFlightSimPreset, route]);

  // Active turn-by-turn navigation camera follow (discrete stepped updates, zero rubbery subpixel tweening)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation || !isNavigating) return;
    map.jumpTo({
      center: [userLocation.lng, userLocation.lat],
      zoom: 17,
      pitch: 55,
      bearing: userHeading ?? map.getBearing(),
    });
  }, [userLocation, userHeading, isNavigating]);

  const activeBg = getEmulatorPalette(stylePreset, displayMode, colorScheme).bg;
  const activeGrid = getPixelGrid(displayMode, resolutionMode, stylePreset);
  const showCellMatrix =
    useUnifiedFramebuffer &&
    (displayMode === 'plasma' || displayMode === 'stnlcd') &&
    activeGrid.x >= 2;

  return (
    <div ref={wrapperRef} className={`map-container ${isPanning ? 'is-panning' : ''}`}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {!isNativeSmooth && (
        <div
          className="vram-backdrop"
          style={{ background: stylePreset === 'basic' && !ansiMode ? '#1b1f1d' : activeBg }}
          aria-hidden="true"
        />
      )}
      <div ref={vramStageRef} className="vram-stage" aria-hidden="true">
        {useUnifiedFramebuffer && (
          <>
            <canvas ref={hwCanvasRef} className="hw-quantizer-overlay" />
            {showCellMatrix && (
              <div
                className={`hw-cell-matrix hw-cell-${displayMode}`}
                style={
                  {
                    '--cell-x': `${activeGrid.x}px`,
                    '--cell-y': `${activeGrid.y}px`,
                  } as React.CSSProperties
                }
              />
            )}
          </>
        )}
        {showTerrainOverlay && (
          <canvas ref={terrainCanvasRef} className="terrain-dem-overlay" />
        )}
        {showNativeDraftingOverlay && (
          <canvas ref={draftingCanvasRef} className="drafting-paper-overlay" />
        )}
        {showClassicGameOverlay && (
          <canvas ref={gameViewCanvasRef} className="game-view-overlay" />
        )}
        {!ansiMode && stylePreset !== 'basic' && (
          <canvas ref={labelsCanvasRef} className="crisp-labels-overlay" />
        )}
        {ansiMode && <canvas ref={ansiCanvasRef} className="ansi-overlay" />}
        {stylePreset === 'basic' && !ansiMode && (
          <canvas ref={basicCanvasRef} className="basic-printer-overlay" />
        )}
      </div>
      {stylePreset === 'arcinfo' && !ansiMode && displayMode !== 'native' && !suspended && (
        <div className="arcinfo-chrome" aria-hidden="true">
          <span className="arc-tic tl">⊞</span>
          <span className="arc-tic tr">⊞</span>
          <span className="arc-tic bl">⊞</span>
          <span className="arc-tic br">⊞</span>
          <div className="arc-prompt">WORKSTATION: ARCS HYDRO ROADS BNDY_</div>
        </div>
      )}
      {mapNotice && !suspended && (
        <div
          className={`map-status-banner map-status-${mapNotice.kind}`}
          role={mapNotice.kind === 'error' ? 'alert' : 'status'}
          aria-live={mapNotice.kind === 'error' ? 'assertive' : 'polite'}
        >
          <span>{mapNotice.text}</span>
          {mapNotice.reloadable && (
            <button
              type="button"
              className="map-status-btn"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          )}
        </div>
      )}
      <div className="osm-attribution">
        {(stylePreset === 'usgstopo' || stylePreset === 'usgsimagery' || stylePreset === 'usgsshaded') && (
          <>
            <a href="https://apps.nationalmap.gov/" target="_blank" rel="noreferrer">USGS National Map</a>
            {' · '}
          </>
        )}
        © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
        {' · '}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a>
        {!(stylePreset === 'pmtiles' && pmtilesUrl) && (
          <>
            {' · '}
            <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a>
          </>
        )}
        {(showContours ||
          showSlopeShading ||
          measureOpen ||
          stylePreset === 'realmatlas' ||
          stylePreset === 'topo' ||
          stylePreset === 'topoquad' ||
          stylePreset === 'vfrchart' ||
          stylePreset === 'usgsimagery' ||
          stylePreset === 'usgsshaded') && (
          <>
            {' · '}
            <span>AWS/USGS Terrain</span>
          </>
        )}
      </div>
    </div>
  );
}
