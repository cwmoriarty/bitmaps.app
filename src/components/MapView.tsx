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
  convertRgbaToCp437Grid,
  encodeCp437String,
  quantizeRgbToAnsiAbgr,
  rasterizeCp437BufferToAbgr,
  stampCp437Label,
} from '../lib/cp437';
import {
  getEmulatorPalette,
  getLabelColors,
  getPixelGrid,
  getResolutionLodBias,
  getTargetPixelRatio,
  resolveMapStyle,
} from '../lib/mapStyles';
import type { ColorScheme } from '../lib/theme';
import type {
  DisplayMode,
  LngLat,
  MapStylePreset,
  Place,
  ResolutionMode,
  RouteResult,
  SavedPlace,
} from '../types/map';

interface MapViewProps {
  stylePreset: MapStylePreset;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  ansiMode: boolean;
  showTrainStations: boolean;
  colorScheme: ColorScheme;
  pmtilesUrl: string;
  initialCenter?: LngLat;
  initialZoom?: number;
  selectedPlace: Place | null;
  savedPlaces: SavedPlace[];
  route: RouteResult | null;
  userLocation: LngLat | null;
  userHeading: number | null;
  isNavigating: boolean;
  onMapClick: (coords: LngLat) => void;
  onMapCenterChange?: (coords: LngLat) => void;
  onMapViewChange?: (view: { lng: number; lat: number; zoom: number }) => void;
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

function buildZxIndexTables() {
  const indexLut = new Uint8Array(32768);
  const abgr = new Uint32Array(ZX_PALETTE_RGB.length);
  for (let i = 0; i < ZX_PALETTE_RGB.length; i++) {
    const [r, g, b] = ZX_PALETTE_RGB[i];
    abgr[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < ZX_PALETTE_RGB.length; i++) {
          const [pr, pg, pb] = ZX_PALETTE_RGB[i];
          const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        indexLut[(r5 << 10) | (g5 << 5) | b5] = best;
      }
    }
  }
  // Precompute pairwise RGB squared distances between all 15 ZX registers
  const pairDist = new Uint32Array(15 * 15);
  for (let i = 0; i < 15; i++) {
    for (let j = 0; j < 15; j++) {
      const [r1, g1, b1] = ZX_PALETTE_RGB[i];
      const [r2, g2, b2] = ZX_PALETTE_RGB[j];
      pairDist[i * 15 + j] = (r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2;
    }
  }
  return { indexLut, abgr, pairDist };
}

function buildVga256Palette(): Array<[number, number, number, string]> {
  const pal: Array<[number, number, number, string]> = [...EGA_PALETTE_RGB];
  // 16-step IBM VGA 6-bit DAC grayscale ramp (registers 16..31)
  const grays = [0, 20, 28, 36, 44, 52, 60, 68, 76, 88, 100, 116, 136, 160, 192, 252];
  for (const g of grays) {
    pal.push([g, g, g, '#000000']);
  }
  // 6x6x6 6-bit VGA DAC color cube (registers 32..247, 6-bit stepped values)
  const steps = [0, 52, 100, 152, 204, 252];
  for (const r of steps) {
    for (const g of steps) {
      for (const b of steps) {
        pal.push([r, g, b, '#000000']);
      }
    }
  }
  return pal;
}

const VGA_256_PALETTE = buildVga256Palette();
const MONO_LUT = buildFourToneLumaLut([
  [0, 0, 0],
  [24, 120, 24],
  [54, 212, 54],
  [125, 255, 125],
]);
const AMBER_LUT = buildFourToneLumaLut([
  [8, 4, 0],
  [74, 41, 0],
  [184, 107, 0],
  [255, 176, 0],
]);
const PLASMA_LUT = buildFourToneLumaLut([
  [20, 4, 1],
  [92, 25, 3],
  [184, 55, 8],
  [255, 90, 20],
]);
const STN_LCD_LUT = buildRgb555Lut(STN_LCD_PALETTE_RGB);
const CGA_LUT = buildRgb555Lut(CGA_PALETTE_RGB);
const CGARG_LUT = buildRgb555Lut(CGARG_PALETTE_RGB);
const EGA_LUT = buildRgb555Lut(EGA_PALETTE_RGB);
const OCS_12BIT_LUT = buildOcs12BitLut();
const VFD_LUT = buildVfdDualLut();
const XYVECTOR_LUT = buildRgb555Lut(XYVECTOR_PALETTE_RGB);
const VGA_256_LUT = buildRgb555Lut(VGA_256_PALETTE);
const ZX_TABLES = buildZxIndexTables();

// 1984 Bill Atkinson 1-bit error-diffusion ditherer (retains 6/8 of quantization error for crisp edges + halftone fills)
function applyAtkinson1BitDither(
  rgba: Uint8ClampedArray,
  u32: Uint32Array,
  cols: number,
  rows: number
): void {
  const len = cols * rows;
  const luma = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const off = i << 2;
    luma[i] = (rgba[off] * 77 + rgba[off + 1] * 150 + rgba[off + 2] * 29) >> 8;
  }
  const WHITE = 0xffffffff;
  const BLACK = 0xff000000;
  for (let y = 0; y < rows; y++) {
    const rowOff = y * cols;
    for (let x = 0; x < cols; x++) {
      const idx = rowOff + x;
      const oldVal = luma[idx];
      const newVal = oldVal >= 128 ? 255 : 0;
      u32[idx] = newVal === 255 ? WHITE : BLACK;
      const err8 = (oldVal - newVal) >> 3;
      if (err8 === 0) continue;
      if (x + 1 < cols) luma[idx + 1] += err8;
      if (x + 2 < cols) luma[idx + 2] += err8;
      if (y + 1 < rows) {
        if (x > 0) luma[idx + cols - 1] += err8;
        luma[idx + cols] += err8;
        if (x + 1 < cols) luma[idx + cols + 1] += err8;
      }
      if (y + 2 < rows) {
        luma[idx + cols * 2] += err8;
      }
    }
  }
}

// 1982 ZX Spectrum 8x8 pixel attribute-clash pass (at most 2 colors — PAPER & INK — allowed per 8x8 cell!)
function applyZxAttributeClash(
  rgba: Uint8ClampedArray,
  u32: Uint32Array,
  cols: number,
  rows: number
): void {
  const { indexLut, abgr, pairDist } = ZX_TABLES;
  const indices = new Uint8Array(cols * rows);
  for (let i = 0, len = indices.length; i < len; i++) {
    const off = i << 2;
    const key = ((rgba[off] >> 3) << 10) | ((rgba[off + 1] >> 3) << 5) | (rgba[off + 2] >> 3);
    indices[i] = indexLut[key];
  }

  const hist = new Uint8Array(15);
  for (let by = 0; by < rows; by += 8) {
    const yEnd = Math.min(rows, by + 8);
    for (let bx = 0; bx < cols; bx += 8) {
      const xEnd = Math.min(cols, bx + 8);
      hist.fill(0);
      for (let y = by; y < yEnd; y++) {
        const ro = y * cols;
        for (let x = bx; x < xEnd; x++) {
          hist[indices[ro + x]]++;
        }
      }

      let paper = 0;
      let ink = 0;
      let c1 = 0;
      let c2 = 0;
      for (let i = 0; i < 15; i++) {
        const cnt = hist[i];
        if (cnt > c1) {
          c2 = c1;
          ink = paper;
          c1 = cnt;
          paper = i;
        } else if (cnt > c2) {
          c2 = cnt;
          ink = i;
        }
      }

      const paperAbgr = abgr[paper];
      const inkAbgr = abgr[ink];
      for (let y = by; y < yEnd; y++) {
        const ro = y * cols;
        for (let x = bx; x < xEnd; x++) {
          const c = indices[ro + x];
          if (c === paper) {
            u32[ro + x] = paperAbgr;
          } else if (c === ink) {
            u32[ro + x] = inkAbgr;
          } else {
            u32[ro + x] =
              pairDist[c * 15 + paper] <= pairDist[c * 15 + ink] ? paperAbgr : inkAbgr;
          }
        }
      }
    }
  }
}

// Calligraphic XY Storage-Tube / Quadrascan beam-dwell bloom at road intersections and vertices
function applyXyVectorBeamBloom(u32: Uint32Array, cols: number, rows: number): void {
  const BG = hexToAbgr32('#020706');
  const HALO = hexToAbgr32('#7dffe8');
  const CORE = hexToAbgr32('#eafffb');
  const lit = new Uint8Array(cols * rows);
  for (let i = 0, len = u32.length; i < len; i++) {
    if (u32[i] !== BG) lit[i] = 1;
  }
  for (let y = 1; y < rows - 1; y++) {
    const ro = y * cols;
    for (let x = 1; x < cols - 1; x++) {
      const idx = ro + x;
      if (!lit[idx]) continue;
      const neighbors =
        lit[idx - cols - 1] +
        lit[idx - cols] +
        lit[idx - cols + 1] +
        lit[idx - 1] +
        lit[idx + 1] +
        lit[idx + cols - 1] +
        lit[idx + cols] +
        lit[idx + cols + 1];
      if (neighbors >= 4) {
        u32[idx] = CORE;
        if (!lit[idx - 1]) u32[idx - 1] = HALO;
        if (!lit[idx + 1]) u32[idx + 1] = HALO;
        if (!lit[idx - cols]) u32[idx - cols] = HALO;
        if (!lit[idx + cols]) u32[idx + cols] = HALO;
      }
    }
  }
}

const MONO_ANSI_QUANTIZER = buildAnsiPaletteQuantizer([
  [0, 0, 0],
  [24, 120, 24],
  [54, 212, 54],
  [125, 255, 125],
]);
const AMBER_ANSI_QUANTIZER = buildAnsiPaletteQuantizer([
  [8, 4, 0],
  [74, 41, 0],
  [184, 107, 0],
  [255, 176, 0],
]);
const PLASMA_ANSI_QUANTIZER = buildAnsiPaletteQuantizer([
  [20, 4, 1],
  [92, 25, 3],
  [184, 55, 8],
  [255, 90, 20],
]);
const MAC1BIT_ANSI_QUANTIZER = buildAnsiPaletteQuantizer([
  [0, 0, 0],
  [255, 255, 255],
]);
const STN_LCD_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  STN_LCD_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const CGA_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  CGA_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const CGARG_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  CGARG_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const ZX_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  ZX_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const EGA_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  EGA_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const VFD_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  VFD_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const XYVECTOR_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  XYVECTOR_PALETTE_RGB.map(([r, g, b]) => [r, g, b] as const)
);
const SVGA_ANSI_QUANTIZER = buildAnsiPaletteQuantizer(
  VGA_256_PALETTE.map(([r, g, b]) => [r, g, b] as const)
);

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

function clipSegmentToBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): [number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, x0 - minX],
    [dx, maxX - x0],
    [-dy, y0 - minY],
    [dy, maxY - y0],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 < t1 ? [t0, t1] : null;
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
        const [t0, t1] = clipped;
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
  viewH: number
): boolean {
  const pt = map.project(coords);
  if (pt.x < 16 || pt.x > viewW - 16 || pt.y < 16 || pt.y > viewH - 16) return false;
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
  const items: ProgressiveLabelItem[] = [];
  const format = (raw: string) => (isMixedCase ? raw.trim() : normalizeAsciiUpper(raw.trim()));

  // 1. Places: cities/towns -> villages/suburbs -> neighborhoods/quarters as zoom increases
  const placeFeatures = map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' });
  for (const f of placeFeatures) {
    if (f.geometry.type !== 'Point') continue;
    const coords = f.geometry.coordinates as [number, number];
    if (!isCoordInCameraFrustum(map, coords, viewW, viewH)) continue;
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
      if (!isCoordInCameraFrustum(map, coords, viewW, viewH)) continue;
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
      if (!isCoordInCameraFrustum(map, coords, viewW, viewH)) continue;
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

function installPixelVectorShaders(map: MapLibreMap): void {
  const gl = (map.getCanvas().getContext('webgl2') ||
    map.getCanvas().getContext('webgl')) as
    | ((WebGLRenderingContext | WebGL2RenderingContext) & { __pixelVectorPatched?: boolean })
    | null;
  if (!gl || gl.__pixelVectorPatched) return;
  gl.__pixelVectorPatched = true;

  const origShaderSource = gl.shaderSource.bind(gl);
  gl.shaderSource = (shader: WebGLShader, source: string) => {
    let patched = source;
    if (patched.includes('blur2=')) {
      // Eliminate MapLibre SDF line edge & dash feathering for hard 1-bit pixel vectors
      if (patched.includes('dash_alpha*opacity')) {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*\(alpha\*dash_alpha\*opacity\);/,
          'alpha*=dash_alpha;if(alpha<0.46){discard;}alpha=1.0;$1=color*(alpha*opacity);'
        );
      } else if (patched.includes('(alpha*opacity)')) {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*\(alpha\*opacity\);/,
          'if(alpha<0.46){discard;}alpha=1.0;$1=color*(alpha*opacity);'
        );
      } else {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*alpha\*opacity;/,
          'if(alpha<0.46){discard;}alpha=1.0;$1=color*alpha*opacity;'
        );
      }
    } else if (patched.includes('extrude_length') && patched.includes('antialiased_blur')) {
      // Eliminate circle marker outer smoothstep feathering
      patched = patched.replace(
        /(gl_FragColor|fragColor)=v_visibility\*opacity_t\*mix\(color\*opacity,stroke_color\*stroke_opacity,color_t\);/,
        'if(extrude_length>1.0){discard;}opacity_t=1.0;color_t=step(0.5,color_t);$1=v_visibility*opacity_t*mix(color*opacity,stroke_color*stroke_opacity,color_t);'
      );
    }
    origShaderSource(shader, patched);
  };
}

export function MapView({
  stylePreset,
  displayMode,
  resolutionMode,
  ansiMode,
  showTrainStations,
  colorScheme,
  pmtilesUrl,
  initialCenter = { lng: -74.006, lat: 40.7128 },
  initialZoom = 12,
  selectedPlace,
  savedPlaces,
  route,
  userLocation,
  userHeading,
  isNavigating,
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
  const ansiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const basicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const onMapClickRef = useRef(onMapClick);
  const onMapCenterChangeRef = useRef(onMapCenterChange);
  const onMapViewChangeRef = useRef(onMapViewChange);
  const onUserInteractRef = useRef(onUserInteract);
  const onSelectSavedPlaceRef = useRef(onSelectSavedPlace);
  const savedPlacesRef = useRef(savedPlaces);
  const suppressClickUntilRef = useRef(0);
  const pendingScanPlotRef = useRef(false);
  const drawLabelsNowRef = useRef<(() => void) | null>(null);
  const clearLabelsNowRef = useRef<(() => void) | null>(null);

  onMapClickRef.current = onMapClick;
  onMapCenterChangeRef.current = onMapCenterChange;
  onMapViewChangeRef.current = onMapViewChange;
  onUserInteractRef.current = onUserInteract;
  onSelectSavedPlaceRef.current = onSelectSavedPlace;
  savedPlacesRef.current = savedPlaces;

  const isFlightSimPreset =
    stylePreset === 'flightsim' ||
    stylePreset === 'battlehawks' ||
    stylePreset === 'f15' ||
    stylePreset === 'falcon4' ||
    stylePreset === 'owlfly2';

  // Initialize MapLibre once with smooth pan/zoom inertia disabled (vintage discrete steps + VRAM BitBlt)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, resolutionMode),
      center: [initialCenter.lng, initialCenter.lat],
      zoom: initialZoom,
      pitch: 0,
      dragPan: false,
      scrollZoom: false,
      doubleClickZoom: false,
      touchZoomRotate: false,
      keyboard: false,
      dragRotate: true,
      fadeDuration: 0,
      pixelRatio: getTargetPixelRatio(displayMode, resolutionMode, stylePreset),
      canvasContextAttributes: { antialias: false, preserveDrawingBuffer: true },
      attributionControl: false,
    });

    installPixelVectorShaders(map);

    map.on('movestart', (e) => {
      if (e.originalEvent) onUserInteractRef.current?.();
    });

    map.on('click', (e) => {
      if (performance.now() < suppressClickUntilRef.current) return;
      onUserInteractRef.current?.();
      // Hit-test grid-locked saved place crosshairs first
      for (const sp of savedPlacesRef.current) {
        const pt = map.project([sp.coords.lng, sp.coords.lat]);
        if (Math.hypot(pt.x - e.point.x, pt.y - e.point.y) <= 14) {
          onSelectSavedPlaceRef.current(sp);
          return;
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

    map.on('moveend', () => {
      const c = map.getCenter();
      onMapCenterChangeRef.current?.({ lng: c.lng, lat: c.lat });
      onMapViewChangeRef.current?.({ lng: c.lng, lat: c.lat, zoom: map.getZoom() });
    });

    mapRef.current = map;
    mapRefOut.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      mapRefOut.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update map style when preset, displayMode, resolutionMode, scheme, or PMTiles URL changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const applyProj = () => {
      if (map.isStyleLoaded()) {
        map.setProjection({ type: 'mercator' });
      }
    };
    map.setStyle(resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, resolutionMode));
    map.once('style.load', applyProj);
    return () => {
      map.off('style.load', applyProj);
    };
  }, [stylePreset, displayMode, resolutionMode, colorScheme, pmtilesUrl]);

  // Update pixel ratio when displayMode, resolutionMode, or stylePreset changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setPixelRatio(getTargetPixelRatio(displayMode, resolutionMode, stylePreset));
  }, [displayMode, resolutionMode, stylePreset]);

  // Vintage Computer Input Controller:
  // 1. VRAM BitBlt integer-grid drag (zero subpixel shimmer, zero inertial coasting)
  // 2. Discrete 0.5-zoom stepped wheel / pinch scrolling (zero fractional zoom jitter)
  // 3. Discrete 64px keyboard arrow steps
  useEffect(() => {
    const host = wrapperRef.current;
    const map = mapRef.current;
    if (!host || !map || isFlightSimPreset) return;

    const pointers = new Map<number, { x: number; y: number }>();
    let dragStart: { x: number; y: number } | null = null;
    let dragOffset = { dx: 0, dy: 0 };
    let dragging = false;
    let pinchStartDist = 0;

    let wheelAccum = 0;
    let lastWheelStepAt = 0;

    const getGrid = () => getPixelGrid(displayMode, resolutionMode, stylePreset);

    const onPointerDown = (e: PointerEvent) => {
      // Allow right-click (button 2) or Ctrl+click through to MapLibre dragRotate
      if (e.pointerType === 'mouse' && (e.button !== 0 || e.ctrlKey)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY };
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
          const around = map.unproject([midX - rect.left, midY - rect.top]);
          const nextZ = Math.max(2, Math.min(19, Math.round((map.getZoom() + delta) * 2) / 2));
          pendingScanPlotRef.current = true;
          map.easeTo({ zoom: nextZ, around, duration: 0 });
        }
        return;
      }

      if (pointers.size !== 1 || !dragStart) return;
      const rawDx = e.clientX - dragStart.x;
      const rawDy = e.clientY - dragStart.y;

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
      const around = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
      pendingScanPlotRef.current = true;
      map.easeTo({ zoom: nextZ, around, duration: 0 });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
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
  }, [displayMode, resolutionMode, stylePreset, isFlightSimPreset]);

  // Unified Pixel Framebuffer + Vintage 486 CRT Scanband Plotter
  const useUnifiedFramebuffer = !ansiMode && stylePreset !== 'basic';

  useEffect(() => {
    const map = mapRef.current;
    const hwCanvas = hwCanvasRef.current;
    if (!map || !hwCanvas || !useUnifiedFramebuffer) return;

    const ctx = hwCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const lut =
      displayMode === 'mono'
        ? MONO_LUT
        : displayMode === 'amber'
          ? AMBER_LUT
          : displayMode === 'plasma'
            ? PLASMA_LUT
            : displayMode === 'stnlcd'
              ? STN_LCD_LUT
              : displayMode === 'cga'
                ? CGA_LUT
                : displayMode === 'cgarg'
                  ? CGARG_LUT
                  : displayMode === 'ega'
                    ? EGA_LUT
                    : displayMode === 'ocs12'
                      ? OCS_12BIT_LUT
                      : displayMode === 'vfd'
                        ? VFD_LUT
                        : displayMode === 'xyvector'
                          ? XYVECTOR_LUT
                          : displayMode === 'vga'
                            ? VGA_256_LUT
                            : null; // SVGA = 24-bit VESA TrueColor; mac1bit & zxclash run custom passes
    const activePal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
    const scanBeamAbgr = hexToAbgr32(activePal.roadMajor);
    const gridTickAbgr =
      displayMode === 'mono'
        ? hexToAbgr32('#187818')
        : displayMode === 'amber'
          ? hexToAbgr32('#4a2900')
          : displayMode === 'plasma'
            ? hexToAbgr32('#5c1903')
            : displayMode === 'mac1bit'
              ? hexToAbgr32('#000000')
              : displayMode === 'stnlcd'
                ? hexToAbgr32('#306230')
                : displayMode === 'cga'
                  ? hexToAbgr32('#55ffff')
                  : displayMode === 'cgarg'
                    ? hexToAbgr32('#55ff55')
                    : displayMode === 'zxclash'
                      ? hexToAbgr32('#00d7d7')
                      : displayMode === 'vfd'
                        ? hexToAbgr32('#0a3831')
                        : displayMode === 'xyvector'
                          ? hexToAbgr32('#199e78')
                          : displayMode === 'ega'
                            ? hexToAbgr32('#00aaaa')
                            : hexToAbgr32(colorScheme === 'dark' ? '#1e382b' : '#c9d4ce');

    let rafId = 0;
    let scanRafId = 0;
    let lastLivePlotAt = 0;
    const scratch = document.createElement('canvas');
    const sctx = scratch.getContext('2d', { willReadFrequently: true });

    const captureQuantizedFrame = (): { img: ImageData; cols: number; rows: number } | null => {
      const src = map.getCanvas();
      const host = containerRef.current;
      const w = host?.clientWidth ?? hwCanvas.clientWidth;
      const h = host?.clientHeight ?? hwCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height || !sctx) return null;

      const curGrid = getPixelGrid(displayMode, resolutionMode, stylePreset);
      const targetRatio = getTargetPixelRatio(displayMode, resolutionMode, stylePreset);
      const isHiDpi = targetRatio > 1;
      const cols = isHiDpi
        ? Math.min(src.width, Math.round(w * targetRatio))
        : Math.max(32, Math.floor(w / curGrid.x));
      const rows = isHiDpi
        ? Math.min(src.height, Math.round(h * targetRatio))
        : Math.max(24, Math.floor(h / curGrid.y));

      hwCanvas.style.width = isHiDpi ? `${w}px` : `${cols * curGrid.x}px`;
      hwCanvas.style.height = isHiDpi ? `${h}px` : `${rows * curGrid.y}px`;

      if (hwCanvas.width !== cols || hwCanvas.height !== rows) {
        hwCanvas.width = cols;
        hwCanvas.height = rows;
      }

      if (scratch.width !== cols || scratch.height !== rows) {
        scratch.width = cols;
        scratch.height = rows;
      }
      sctx.imageSmoothingEnabled = false;
      sctx.clearRect(0, 0, cols, rows);

      if (curGrid.x !== curGrid.y && !isHiDpi) {
        // Rectangular CRT pixels (e.g. Hercules 720x348 2x3 aspect): nearest-neighbor vertical step
        const copyW = Math.min(cols, src.width);
        const srcH = Math.min(src.height, Math.round((rows * curGrid.y) / curGrid.x));
        sctx.drawImage(src, 0, 0, copyW, srcH, 0, 0, copyW, rows);
      } else {
        const copyW = Math.min(cols, src.width);
        const copyH = Math.min(rows, src.height);
        sctx.drawImage(src, 0, 0, copyW, copyH, 0, 0, copyW, copyH);
      }

      const img = sctx.getImageData(0, 0, cols, rows);
      const data = img.data;
      const u32 = new Uint32Array(data.buffer);

      if (displayMode === 'mac1bit') {
        applyAtkinson1BitDither(data, u32, cols, rows);
      } else if (displayMode === 'zxclash') {
        applyZxAttributeClash(data, u32, cols, rows);
      } else if (lut) {
        for (let i = 0, len = u32.length; i < len; i++) {
          const off = i << 2;
          const idx = ((data[off] >> 3) << 10) | ((data[off + 1] >> 3) << 5) | (data[off + 2] >> 3);
          u32[i] = lut[idx];
        }
        if (displayMode === 'xyvector') {
          applyXyVectorBeamBloom(u32, cols, rows);
        }
      }

      const isHandDrawn = stylePreset === 'parchment' || stylePreset === 'watercolor';

      if (isHandDrawn) {
        // Subtle 1-bit rag/cotton paper fiber stipple + hand-ruled cartographic neatline border
        const inkAbgr = hexToAbgr32(activePal.waterLine);
        const fleckAbgr =
          stylePreset === 'parchment'
            ? hexToAbgr32(colorScheme === 'dark' ? '#332619' : '#d6c39b')
            : hexToAbgr32(colorScheme === 'dark' ? '#242a34' : '#e6e0d2');
        const bgRefAbgr = hexToAbgr32(activePal.bg);

        for (let gy = 0; gy < rows; gy++) {
          const rowOff = gy * cols;
          for (let gx = 0; gx < cols; gx++) {
            if (u32[rowOff + gx] === bgRefAbgr) {
              const h = (((gx * 73856093) ^ (gy * 19349663)) >>> 0) & 127;
              if (h === 0) u32[rowOff + gx] = fleckAbgr;
            }
          }
        }

        if (stylePreset === 'parchment' && cols > 24 && rows > 24) {
          // Double-ruled antiquarian neatline frame with alternating 16-cell degree scale bars
          const m1 = 3;
          const m2 = 6;
          for (let x = m1; x < cols - m1; x++) {
            u32[m1 * cols + x] = inkAbgr;
            u32[(rows - 1 - m1) * cols + x] = inkAbgr;
          }
          for (let x = m2; x < cols - m2; x++) {
            u32[m2 * cols + x] = inkAbgr;
            u32[(rows - 1 - m2) * cols + x] = inkAbgr;
            if (((x >> 4) & 1) === 0) {
              for (let d = m1 + 1; d < m2; d++) {
                u32[d * cols + x] = inkAbgr;
                u32[(rows - 1 - d) * cols + x] = inkAbgr;
              }
            }
          }
          for (let y = m1; y < rows - m1; y++) {
            u32[y * cols + m1] = inkAbgr;
            u32[y * cols + (cols - 1 - m1)] = inkAbgr;
          }
          for (let y = m2; y < rows - m2; y++) {
            u32[y * cols + m2] = inkAbgr;
            u32[y * cols + (cols - 1 - m2)] = inkAbgr;
            if (((y >> 4) & 1) === 0) {
              for (let d = m1 + 1; d < m2; d++) {
                u32[y * cols + d] = inkAbgr;
                u32[y * cols + (cols - 1 - d)] = inkAbgr;
              }
            }
          }
        } else if (stylePreset === 'watercolor' && cols > 20 && rows > 20) {
          // Hand-ruled fountain-pen sketchbook border with architectural overshot corner cross-ticks
          const m = 5;
          for (let x = 2; x < cols - 2; x++) {
            if (x % 37 !== 19) {
              u32[m * cols + x] = inkAbgr;
              u32[(rows - 1 - m) * cols + x] = inkAbgr;
            }
          }
          for (let y = 2; y < rows - 2; y++) {
            if (y % 31 !== 14) {
              u32[y * cols + m] = inkAbgr;
              u32[y * cols + (cols - 1 - m)] = inkAbgr;
            }
          }
        }
      } else if (stylePreset !== 'webmaps2005') {
        const tickX = isHiDpi ? Math.round(64 * targetRatio) : Math.max(8, Math.round(64 / curGrid.x));
        const tickY = isHiDpi ? Math.round(64 * targetRatio) : Math.max(8, Math.round(64 / curGrid.y));
        for (let gy = tickY; gy < rows; gy += tickY) {
          const rowOff = gy * cols;
          for (let gx = tickX; gx < cols; gx += tickX) {
            u32[rowOff + gx] = gridTickAbgr;
          }
        }
      }

      return { img, cols, rows };
    };

    const runPlot = (animateScan: boolean) => {
      window.cancelAnimationFrame(scanRafId);
      const captured = captureQuantizedFrame();
      if (!captured) return;
      const { img, cols, rows } = captured;

      if (vramStageRef.current) {
        vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
      }

      if (!animateScan || isFlightSimPreset) {
        ctx.putImageData(img, 0, 0);
        if (!isFlightSimPreset) {
          drawLabelsNowRef.current?.();
        } else {
          drawLabelsNowRef.current?.();
        }
        return;
      }

      // Authentic 1990s 486 VGA top-to-bottom 6-band raster plot (~95ms total), then stamp 1-bit labels
      clearLabelsNowRef.current?.();
      const totalBands = 6;
      const bandRows = Math.ceil(rows / totalBands);
      let band = 0;

      const stepBand = () => {
        const y0 = band * bandRows;
        const y1 = Math.min(rows, y0 + bandRows);
        if (y1 > y0) {
          ctx.putImageData(img, 0, 0, 0, y0, cols, y1 - y0);
        }
        band += 1;
        if (band < totalBands) {
          // Draw crisp 1-row CRT raster plot cursor line along active scan edge
          if (
            y1 < rows &&
            stylePreset !== 'webmaps2005' &&
            stylePreset !== 'parchment' &&
            stylePreset !== 'watercolor'
          ) {
            const beamImg = ctx.createImageData(cols, 1);
            new Uint32Array(beamImg.data.buffer).fill(scanBeamAbgr);
            ctx.putImageData(beamImg, 0, y1);
          }
          scanRafId = window.requestAnimationFrame(stepBand);
        } else {
          drawLabelsNowRef.current?.();
        }
      };

      stepBand();
    };

    const onRender = () => {
      // During flight sim or right-click dragRotate, step at a steady 15 FPS DOS workstation clock
      if (isFlightSimPreset || map.isMoving()) {
        const now = performance.now();
        if (now - lastLivePlotAt < 66) return;
        lastLivePlotAt = now;
        if (!rafId) {
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            runPlot(false);
          });
        }
        return;
      }

      if (pendingScanPlotRef.current) {
        pendingScanPlotRef.current = false;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runPlot(true);
        });
      }
    };

    const onMoveEnd = () => {
      if (!isFlightSimPreset) {
        pendingScanPlotRef.current = true;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          pendingScanPlotRef.current = false;
          runPlot(true);
        });
      }
    };

    const onIdle = () => {
      // Refresh cleanly in place once network vector tiles settle
      if (!rafId && !scanRafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runPlot(false);
        });
      }
    };

    const onResize = () => runPlot(false);

    runPlot(false);
    map.on('render', onRender);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    window.addEventListener('resize', onResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(scanRafId);
      map.off('render', onRender);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      window.removeEventListener('resize', onResize);
    };
  }, [useUnifiedFramebuffer, displayMode, resolutionMode, stylePreset, colorScheme, isFlightSimPreset]);

  // HD-only labels: full-DPI 1-bit IBM PC BIOS bitmap glyphs (or mixed-case Arial/Georgia for 2005 Web Maps / Encarta 98)
  useEffect(() => {
    const map = mapRef.current;
    const canvas = labelsCanvasRef.current;
    if (!map || !canvas) return;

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
      displayMode === 'svga' &&
      (stylePreset === 'webmaps2005' ||
        stylePreset === 'encarta98' ||
        stylePreset === 'streetatlas' ||
        stylePreset === 'parchment' ||
        stylePreset === 'watercolor');

    // Exact 1:1 native ROM bitmap sizes (16px for 8x16/9x16 fonts, 14px for EGA 8x14) — zero fractional scaling
    const fontSpec =
      displayMode === 'mono' ||
      displayMode === 'amber' ||
      displayMode === 'cga' ||
      displayMode === 'cgarg' ||
      displayMode === 'zxclash'
        ? '16px "IBM QBasic 9x16", monospace'
        : displayMode === 'ega' || displayMode === 'stnlcd'
          ? '14px "IBM EGA 8x14", monospace'
          : displayMode === 'svga' && (stylePreset === 'webmaps2005' || stylePreset === 'streetatlas')
            ? '700 16px Arial, Helvetica, sans-serif'
            : displayMode === 'svga' && (stylePreset === 'encarta98' || stylePreset === 'parchment')
              ? '700 16px Georgia, "Palatino Linotype", "Times New Roman", serif'
              : displayMode === 'svga' && stylePreset === 'watercolor'
                ? '700 16px "Trebuchet MS", Georgia, serif'
                : '16px "IBM VGA 8x16", monospace';

    // Offscreen 1-bit glyph stamp cache so BIOS bitmap labels have ZERO grayscale anti-aliasing
    const stampCache = new Map<string, HTMLCanvasElement>();
    const scratch = document.createElement('canvas');
    const scratchCtx = scratch.getContext('2d', { willReadFrequently: true });

    const get1BitStamp = (text: string, fgHex: string): HTMLCanvasElement | null => {
      const cacheKey = `${fgHex}:${text}`;
      const cached = stampCache.get(cacheKey);
      if (cached) return cached;
      if (!scratchCtx) return null;
      const [lr, lg, lb] = parseHexRgb(fgHex);

      scratchCtx.font = fontSpec;
      const m = scratchCtx.measureText(text);
      const sw = Math.max(8, Math.ceil(m.width) + 6);
      const sh = 24;
      scratch.width = sw;
      scratch.height = sh;

      scratchCtx.clearRect(0, 0, sw, sh);
      scratchCtx.font = fontSpec;
      scratchCtx.textAlign = 'center';
      scratchCtx.textBaseline = 'middle';
      scratchCtx.fillStyle = '#ffffff';
      scratchCtx.fillText(text, Math.floor(sw / 2), Math.floor(sh / 2));

      const mask = scratchCtx.getImageData(0, 0, sw, sh);
      const md = mask.data;

      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const octx = out.getContext('2d');
      if (!octx) return null;
      const outImg = octx.createImageData(sw, sh);
      const od = outImg.data;

      // Pass 1: 1px 8-neighbor hard 1-bit halo
      for (let y = 1; y < sh - 1; y++) {
        for (let x = 1; x < sw - 1; x++) {
          const i = (y * sw + x) * 4;
          if (md[i + 3] >= 112) continue;
          if (
            md[i - 4 + 3] >= 112 ||
            md[i + 4 + 3] >= 112 ||
            md[i - sw * 4 + 3] >= 112 ||
            md[i + sw * 4 + 3] >= 112
          ) {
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
      stampCache.set(cacheKey, out);
      return out;
    };

    const drawLabels = () => {
      const host = containerRef.current;
      const w = host?.clientWidth ?? canvas.clientWidth;
      const h = host?.clientHeight ?? canvas.clientHeight;
      if (!w || !h) return;

      const curGrid = getPixelGrid(displayMode, resolutionMode, stylePreset);
      const stepX = curGrid.x;
      const stepY = curGrid.y;
      const isLowResGrid = stepX > 1 || stepY > 1;
      const cols = Math.max(32, Math.floor(w / stepX));
      const rows = Math.max(24, Math.floor(h / stepY));

      canvas.style.width = `${cols * stepX}px`;
      canvas.style.height = `${rows * stepY}px`;
      if (canvas.width !== cols || canvas.height !== rows) {
        canvas.width = cols;
        canvas.height = rows;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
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
        const img = ctx.createImageData(cols, rows);
        const u32 = new Uint32Array(img.data.buffer);
        const haloAbgr = hexToAbgr32(haloColor);

        for (const item of sorted) {
          const upper = normalizeAsciiUpper(item.name);
          if (seen.has(upper)) continue;

          const pt = map.project(item.coords);
          if (pt.x < 40 || pt.x > w - 40 || pt.y < 50 || pt.y > h - 40) continue;

          if (item.kind === 'station') {
            const nearSameHub = placedStations.some(
              (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
            );
            if (nearSameHub) continue;
          }

          const cellX = Math.round(pt.x / stepX);
          const cellY = Math.round(pt.y / stepY);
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

        // Plot grid-locked 1-bit crosshairs for saved places, live GPS, and selected place
        const pal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
        const savedAbgr = hexToAbgr32(pal.highway);
        const routeAbgr = hexToAbgr32(pal.routeLine);
        for (const sp of savedPlaces) {
          const pt = map.project([sp.coords.lng, sp.coords.lat]);
          plotCrosshairToU32(u32, cols, rows, Math.round(pt.x / stepX), Math.round(pt.y / stepY), 4, savedAbgr, haloAbgr);
        }
        if (userLocation) {
          const pt = map.project([userLocation.lng, userLocation.lat]);
          plotCrosshairToU32(u32, cols, rows, Math.round(pt.x / stepX), Math.round(pt.y / stepY), 5, routeAbgr, haloAbgr);
        }
        if (selectedPlace) {
          const pt = map.project([selectedPlace.coords.lng, selectedPlace.coords.lat]);
          plotCrosshairToU32(u32, cols, rows, Math.round(pt.x / stepX), Math.round(pt.y / stepY), 6, routeAbgr, haloAbgr);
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

        const pt = map.project(item.coords);
        if (pt.x < 40 || pt.x > w - 40 || pt.y < 50 || pt.y > h - 40) continue;

        if (item.kind === 'station') {
          const nearSameHub = placedStations.some(
            (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
          );
          if (nearSameHub) continue;
        }

        const snapX = Math.round(pt.x);
        const snapY = Math.round(pt.y);
        const labelY = item.kind === 'station' ? snapY - 12 : snapY;

        const metrics = ctx.measureText(item.name);
        const padX = item.kind === 'street' ? 6 : 10;
        const halfH = item.kind === 'street' ? 8 : 11;
        const box = {
          x1: snapX - metrics.width / 2 - padX,
          y1: labelY - halfH,
          x2: snapX + metrics.width / 2 + padX,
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
          ctx.fillStyle = haloColor;
          ctx.fillRect(snapX - 3, snapY - 3, 6, 6);
          ctx.fillStyle = transitColor;
          ctx.fillRect(snapX - 2, snapY - 2, 4, 4);
        }

        const fgHex =
          item.kind === 'station' || item.kind === 'airport'
            ? transitColor
            : item.kind === 'neighborhood' || item.kind === 'street' || item.kind === 'poi'
              ? subLabelColor
              : labelColor;

        const stamp = get1BitStamp(item.name, fgHex);
        if (stamp) {
          ctx.drawImage(
            stamp,
            Math.round(snapX - stamp.width / 2),
            Math.round(labelY - stamp.height / 2)
          );
        }
      }

      // Plot grid-locked 1-bit crosshairs in HD SCALED (1x1 pixel grid)
      const pal = getEmulatorPalette(stylePreset, displayMode, colorScheme);
      for (const sp of savedPlaces) {
        const pt = map.project([sp.coords.lng, sp.coords.lat]);
        drawCrosshair2d(ctx, Math.round(pt.x), Math.round(pt.y), 6, pal.highway, haloColor);
      }
      if (userLocation) {
        const pt = map.project([userLocation.lng, userLocation.lat]);
        drawCrosshair2d(ctx, Math.round(pt.x), Math.round(pt.y), 7, pal.routeLine, haloColor);
      }
      if (selectedPlace) {
        const pt = map.project([selectedPlace.coords.lng, selectedPlace.coords.lat]);
        drawCrosshair2d(ctx, Math.round(pt.x), Math.round(pt.y), 8, pal.routeLine, haloColor);
      }
    };

    const clearLabels = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };

    drawLabelsNowRef.current = drawLabels;
    clearLabelsNowRef.current = clearLabels;

    if (document.fonts?.ready) {
      document.fonts.ready.then(drawLabels).catch(() => {});
    }
    drawLabels();

    return () => {
      if (drawLabelsNowRef.current === drawLabels) drawLabelsNowRef.current = null;
      if (clearLabelsNowRef.current === clearLabels) clearLabelsNowRef.current = null;
    };
  }, [
    useUnifiedFramebuffer,
    stylePreset,
    displayMode,
    resolutionMode,
    colorScheme,
    ansiMode,
    showTrainStations,
    selectedPlace,
    savedPlaces,
    userLocation,
  ]);

  // Live full-256-glyph CP437 ANSI ART renderer using authentic IBM VGA 8x16 ROM bitmaps
  useEffect(() => {
    const map = mapRef.current;
    const outCanvas = ansiCanvasRef.current;
    if (!map || !outCanvas || !ansiMode) return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const outCtx = outCanvas.getContext('2d');
    if (!sampleCtx || !outCtx) return;

    const quantizer =
      displayMode === 'mono'
        ? MONO_ANSI_QUANTIZER
        : displayMode === 'amber'
          ? AMBER_ANSI_QUANTIZER
          : displayMode === 'plasma'
            ? PLASMA_ANSI_QUANTIZER
            : displayMode === 'mac1bit'
              ? MAC1BIT_ANSI_QUANTIZER
              : displayMode === 'stnlcd'
                ? STN_LCD_ANSI_QUANTIZER
                : displayMode === 'cga'
                  ? CGA_ANSI_QUANTIZER
                  : displayMode === 'cgarg'
                    ? CGARG_ANSI_QUANTIZER
                    : displayMode === 'zxclash'
                      ? ZX_ANSI_QUANTIZER
                      : displayMode === 'vfd'
                        ? VFD_ANSI_QUANTIZER
                        : displayMode === 'xyvector'
                          ? XYVECTOR_ANSI_QUANTIZER
                          : displayMode === 'svga' || displayMode === 'ocs12'
                            ? SVGA_ANSI_QUANTIZER
                            : EGA_ANSI_QUANTIZER;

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

    let rafId = 0;
    let scanRafId = 0;
    let lastLivePlotAt = 0;

    const captureAnsiFrame = (): { img: ImageData; pw: number; ph: number; rows: number } | null => {
      const host = containerRef.current;
      const src = map.getCanvas();
      const w = host?.clientWidth ?? outCanvas.clientWidth;
      const h = host?.clientHeight ?? outCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return null;

      const scaleX =
        resolutionMode === '256x192' || resolutionMode === '320x200'
          ? 4
          : resolutionMode === '800x600' || resolutionMode === '1024x768'
            ? 1
            : 2;
      const scaleY = resolutionMode === '800x600' || resolutionMode === '1024x768' ? 1 : 2;
      const cellCssW = 8 * scaleX;
      const cellCssH = 16 * scaleY;
      const cols = Math.max(20, Math.ceil(w / cellCssW));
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

      sampleCtx.imageSmoothingEnabled = false;
      sampleCtx.fillStyle = activePal.bg;
      sampleCtx.fillRect(0, 0, pw, ph);
      const drawW = Math.round((w / (cols * cellCssW)) * pw);
      const drawH = Math.round((h / (rows * cellCssH)) * ph);
      sampleCtx.drawImage(src, 0, 0, drawW, drawH);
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
      if (selectedPlace) {
        const pt = map.project([selectedPlace.coords.lng, selectedPlace.coords.lat]);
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

      if (userLocation) {
        const pt = map.project([userLocation.lng, userLocation.lat]);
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
          displayMode === 'svga' &&
          (stylePreset === 'webmaps2005' ||
            stylePreset === 'encarta98' ||
            stylePreset === 'streetatlas' ||
            stylePreset === 'parchment' ||
            stylePreset === 'watercolor');
        const lodBias = getResolutionLodBias(resolutionMode) - 0.2;
        const labels = collectProgressiveMapLabels(map, isModernMixedCase, showTrainStations, lodBias);
        const seen = new Set<string>();
        const placedStations: Array<{ x: number; y: number }> = [];

        for (const item of labels) {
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

          const nameBytes = encodeCp437String(item.name, !isModernMixedCase);
          if (nameBytes.length === 0) continue;

          let seq: Uint8Array | number[] = nameBytes;
          if (item.kind === 'station') {
            seq = [0x0a, 0x20, ...nameBytes]; // ◙ STATION
          } else if (item.kind === 'airport') {
            seq = [0x1e, 0x20, ...nameBytes]; // ▲ AIRPORT
          } else if (item.kind === 'primary' && cols >= 64) {
            seq = [0xab, 0x20, ...nameBytes, 0x20, 0xbb]; // « CITY »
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

      const img = outCtx.createImageData(pw, ph);
      const outU32 = new Uint32Array(img.data.buffer);
      rasterizeCp437BufferToAbgr(charBuf, fgBuf, bgBuf, cols, rows, outU32);
      return { img, pw, ph, rows };
    };

    const runAnsiPlot = (animateScan: boolean) => {
      window.cancelAnimationFrame(scanRafId);
      const captured = captureAnsiFrame();
      if (!captured) return;
      const { img, pw, ph, rows } = captured;

      if (vramStageRef.current) {
        vramStageRef.current.style.transform = 'translate3d(0, 0, 0)';
      }

      if (!animateScan || isFlightSimPreset) {
        outCtx.putImageData(img, 0, 0);
        return;
      }

      // 6-band top-to-bottom DOS/BBS ANSI terminal redraw aligned to 16-scanline character rows
      const totalBands = 6;
      const bandCharRows = Math.max(1, Math.ceil(rows / totalBands));
      let band = 0;

      const stepBand = () => {
        const y0 = band * bandCharRows * 16;
        const y1 = Math.min(ph, (band + 1) * bandCharRows * 16);
        if (y1 > y0) {
          outCtx.putImageData(img, 0, 0, 0, y0, pw, y1 - y0);
        }
        band += 1;
        if (band < totalBands && y1 < ph) {
          const beamImg = outCtx.createImageData(pw, 1);
          new Uint32Array(beamImg.data.buffer).fill(scanBeamAbgr);
          outCtx.putImageData(beamImg, 0, y1);
          scanRafId = window.requestAnimationFrame(stepBand);
        }
      };

      stepBand();
    };

    const onRender = () => {
      if (isFlightSimPreset || map.isMoving()) {
        const now = performance.now();
        if (now - lastLivePlotAt < 66) return;
        lastLivePlotAt = now;
        if (!rafId) {
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            runAnsiPlot(false);
          });
        }
        return;
      }

      if (pendingScanPlotRef.current) {
        pendingScanPlotRef.current = false;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runAnsiPlot(true);
        });
      }
    };

    const onMoveEnd = () => {
      if (!isFlightSimPreset) {
        pendingScanPlotRef.current = true;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          pendingScanPlotRef.current = false;
          runAnsiPlot(true);
        });
      }
    };

    const onIdle = () => {
      if (!rafId && !scanRafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          runAnsiPlot(false);
        });
      }
    };

    const onResize = () => runAnsiPlot(false);

    runAnsiPlot(false);
    map.on('render', onRender);
    map.on('moveend', onMoveEnd);
    map.on('idle', onIdle);
    window.addEventListener('resize', onResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(scanRafId);
      map.off('render', onRender);
      map.off('moveend', onMoveEnd);
      map.off('idle', onIdle);
      window.removeEventListener('resize', onResize);
    };
  }, [
    ansiMode,
    stylePreset,
    displayMode,
    resolutionMode,
    colorScheme,
    isFlightSimPreset,
    showTrainStations,
    selectedPlace,
    savedPlaces,
    userLocation,
  ]);

  // Harvard SYMAP / BASIC 132-column tractor-feed line printer mode (no double-overdraw, cleared label margins, sprocket holes)
  useEffect(() => {
    const map = mapRef.current;
    const outCanvas = basicCanvasRef.current;
    if (!map || !outCanvas || stylePreset !== 'basic' || ansiMode) return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const outCtx = outCanvas.getContext('2d');
    if (!sampleCtx || !outCtx) return;

    let timerId = 0;
    let lines: string[] = [];
    let currentRow = 0;

    const startPrintJob = () => {
      window.clearInterval(timerId);
      const src = map.getCanvas();
      const w = outCanvas.clientWidth;
      const h = outCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return;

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
      sampleCtx.drawImage(src, 0, 0, cols, rows);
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
        seen.add(item.name);
        const pt = map.project(item.coords);
        const r = Math.floor(pt.y / cellH);
        const relX = Math.round(((pt.x - sheetX - marginSprocket) / (cols * cellW)) * cols);
        const padded = ` ${item.name} `;
        const cStart = Math.floor(relX - padded.length / 2);
        const cEnd = cStart + padded.length;
        if (r >= 1 && r < rows - 1 && cStart >= 0 && cEnd < cols) {
          const rowSpans = occupiedRows.get(r) ?? [];
          if (rowSpans.some(([s, e]) => !(cEnd < s || cStart > e))) continue;
          rowSpans.push([cStart, cEnd]);
          occupiedRows.set(r, rowSpans);
          for (let k = 0; k < padded.length; k++) {
            grid[r][cStart + k] = padded[k];
          }
        }
      }

      lines = grid.map((r) => r.join(''));
      currentRow = 0;

      outCtx.font = `14px "Courier New", Courier, monospace`;
      outCtx.textBaseline = 'top';

      timerId = window.setInterval(() => {
        if (currentRow >= lines.length) {
          window.clearInterval(timerId);
          return;
        }
        // Redraw clean paper strip on current row (prevents double-overdraw & clears previous printhead bar)
        drawRowPaper(currentRow);
        outCtx.font = `14px "Courier New", Courier, monospace`;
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

    const onIdle = () => startPrintJob();
    map.on('idle', onIdle);
    window.addEventListener('resize', onIdle);
    if (map.loaded()) {
      startPrintJob();
    }

    return () => {
      window.clearInterval(timerId);
      map.off('idle', onIdle);
      window.removeEventListener('resize', onIdle);
    };
  }, [stylePreset, showTrainStations]);

  // Render route polyline using palette-accurate colors & square/miter vector joins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const palette = getEmulatorPalette(stylePreset, displayMode, colorScheme);
    const px = 1 / getTargetPixelRatio(displayMode, resolutionMode, stylePreset);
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

    if (route && !isNavigating) {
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
    }

    return () => {
      map.off('style.load', syncRoute);
    };
  }, [route, stylePreset, displayMode, resolutionMode, colorScheme, isNavigating]);

  // Selected place camera jump (discrete non-jitter jump + CRT scanband plot; crosshairs plot directly on pixel grid)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPlace || stylePreset === 'basic' || route) return;
    pendingScanPlotRef.current = true;
    map.jumpTo({
      center: [selectedPlace.coords.lng, selectedPlace.coords.lat],
      zoom: Math.max(map.getZoom(), 14),
    });
  }, [selectedPlace, stylePreset, route]);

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
      {(stylePreset !== 'basic' || ansiMode) && (
        <>
          <div className="vram-backdrop" style={{ background: activeBg }} aria-hidden="true" />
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
                <canvas ref={labelsCanvasRef} className="crisp-labels-overlay" />
              </>
            )}
            {ansiMode && <canvas ref={ansiCanvasRef} className="ansi-overlay" />}
          </div>
        </>
      )}
      {stylePreset === 'basic' && !ansiMode && (
        <>
          <canvas ref={labelsCanvasRef} className="crisp-labels-overlay" aria-hidden="true" />
          <canvas ref={basicCanvasRef} className="basic-printer-overlay" aria-hidden="true" />
        </>
      )}
      {stylePreset === 'arcinfo' && !ansiMode && (
        <div className="arcinfo-chrome" aria-hidden="true">
          <span className="arc-tic tl">⊞</span>
          <span className="arc-tic tr">⊞</span>
          <span className="arc-tic bl">⊞</span>
          <span className="arc-tic br">⊞</span>
          <div className="arc-prompt">Arcplot: ARCS HYDRO ROADS BNDY_</div>
        </div>
      )}
      <div className="osm-attribution">
        © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
      </div>
    </div>
  );
}
