import { useCallback, useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { getComputerCanvasFontSpec, resolveComputerFont } from '../lib/int10hFonts';
import { getFramebufferMetrics, getVirtualScreenMetrics } from '../lib/mapStyles';
import type { DisplayMode, ResolutionMode } from '../types/map';
import { TouchGamePad } from './TouchGamePad';
import { slopeDegreesToCalTopoRgba } from '../lib/elevation';
import {
  extractOsmWorld,
  SURFACE_BUILDING,
  SURFACE_HIGHWAY,
  SURFACE_PARK,
  SURFACE_RAIL,
  SURFACE_ROAD_MAJOR,
  SURFACE_ROAD_MINOR,
  SURFACE_WATER,
  type BuildingZone,
  type OsmWorldData,
  type WorldBuilding,
} from '../lib/osmWorld';

interface SimCity2000ModeProps {
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  initialCenter: { lng: number; lat: number };
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  onExit: () => void;
  onOpenMenu: () => void;
  onMoveCenter?: (lng: number, lat: number, bearing: number) => void;
}

interface Sc2kCity {
  size: number;
  corners: Int16Array; // (size+1)*(size+1) integer elevation levels (max 1-step adjacent diff)
  surf: Uint8Array;
  buildingAt: Int32Array;
  buildings: WorldBuilding[];
  waterLevel: number;
  minElevLevel: number;
  maxElevLevel: number;
  popEstimate: number;
  cityName: string;
  baseElev: number;
  world: OsmWorldData;
}

interface QueryResult {
  gx: number;
  gy: number;
  title: string;
  zone: string;
  elevM: number;
  slopeDeg: number;
  heightM?: number;
}

const TILE_GRID = 56;
const ELEV_METERS_PER_LEVEL = 3.2;

function buildSc2kCity(world: OsmWorldData): Sc2kCity {
  const N = TILE_GRID;
  const corners = new Int16Array((N + 1) * (N + 1));

  // Sample Terrarium DEM onto (N+1)x(N+1) tile corners in SC2K integer elevation tiers
  const rawLevels = new Float32Array((N + 1) * (N + 1));
  let minRaw = Infinity;
  let waterSum = 0;
  let waterCount = 0;

  for (let cy = 0; cy <= N; cy++) {
    const my = world.radiusM - (cy / N) * (world.radiusM * 2);
    for (let cx = 0; cx <= N; cx++) {
      const mx = -world.radiusM + (cx / N) * (world.radiusM * 2);
      const relH = world.sampleRelHeight(mx, my);
      const lvl = relH / ELEV_METERS_PER_LEVEL;
      rawLevels[cy * (N + 1) + cx] = lvl;
      if (lvl < minRaw) minRaw = lvl;
      if (world.sampleSurface(mx, my) === SURFACE_WATER) {
        waterSum += lvl;
        waterCount++;
      }
    }
  }

  // Shift so lowest corner is >= 1 (level 0 reserved for deep water cutaway)
  const shift = 1 - Math.floor(minRaw);
  for (let i = 0; i < corners.length; i++) {
    corners[i] = Math.max(1, Math.min(18, Math.round(rawLevels[i] + shift)));
  }

  // Classic SimCity 2000 terrain constraint: adjacent corners differ by at most 1 level
  // so every tile resolves to one of the classic flat/ramp/corner/saddle SC2K tiles!
  for (let pass = 0; pass < 16; pass++) {
    let changed = false;
    for (let cy = 0; cy <= N; cy++) {
      for (let cx = 0; cx <= N; cx++) {
        const idx = cy * (N + 1) + cx;
        let v = corners[idx];
        const neighbors = [
          cx > 0 ? corners[idx - 1] : v,
          cx < N ? corners[idx + 1] : v,
          cy > 0 ? corners[idx - (N + 1)] : v,
          cy < N ? corners[idx + (N + 1)] : v,
        ];
        const minN = Math.min(...neighbors);
        if (v > minN + 1) {
          v = minN + 1;
          corners[idx] = v;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  // Resample surface & buildings onto N x N SC2K tiles
  const surf = new Uint8Array(N * N);
  const buildingAt = new Int32Array(N * N);
  const seenBuildings = new Set<number>();

  for (let ty = 0; ty < N; ty++) {
    const my = world.radiusM - ((ty + 0.5) / N) * (world.radiusM * 2);
    const srcY = Math.max(0, Math.min(world.gridSize - 1, Math.floor(((ty + 0.5) / N) * world.gridSize)));
    for (let tx = 0; tx < N; tx++) {
      const mx = -world.radiusM + ((tx + 0.5) / N) * (world.radiusM * 2);
      const srcX = Math.max(0, Math.min(world.gridSize - 1, Math.floor(((tx + 0.5) / N) * world.gridSize)));
      const srcIdx = srcY * world.gridSize + srcX;
      const dstIdx = ty * N + tx;
      surf[dstIdx] = world.surfaceGrid[srcIdx];
      const bId = world.buildingGrid[srcIdx];
      buildingAt[dstIdx] = bId;
      if (bId > 0) seenBuildings.add(bId);
      void mx;
      void my;
    }
  }

  // Flatten water tiles gently
  const waterLevel = waterCount > 0 ? Math.max(1, Math.round(waterSum / waterCount + shift)) : 0;
  let minElevLevel = 99;
  let maxElevLevel = 0;
  for (let i = 0; i < corners.length; i++) {
    if (corners[i] < minElevLevel) minElevLevel = corners[i];
    if (corners[i] > maxElevLevel) maxElevLevel = corners[i];
  }

  // Estimate classic SC2K population from OSM building footprints & floors
  let floorAreaSum = 0;
  for (const bId of seenBuildings) {
    const b = world.buildings[bId - 1];
    if (!b) continue;
    const floors = Math.max(1, Math.round(b.height / 3.4));
    floorAreaSum += b.areaM2 * floors;
  }
  const popEstimate = Math.max(120, Math.round(floorAreaSum * 0.045));
  const cityName =
    world.labels.find((l) => l.kind === 'place')?.name ||
    world.labels.find((l) => l.kind === 'station')?.name ||
    'New Bitmaps';

  return {
    size: N,
    corners,
    surf,
    buildingAt,
    buildings: world.buildings,
    waterLevel,
    minElevLevel,
    maxElevLevel,
    popEstimate,
    cityName,
    baseElev: world.baseElev,
    world,
  };
}

function rotateTileCoord(tx: number, ty: number, size: number, rot: number): [number, number] {
  const max = size - 1;
  switch (rot & 3) {
    case 1: return [max - ty, tx];
    case 2: return [max - tx, max - ty];
    case 3: return [ty, max - tx];
    default: return [tx, ty];
  }
}

function unrotateTileCoord(rx: number, ry: number, size: number, rot: number): [number, number] {
  const max = size - 1;
  switch (rot & 3) {
    case 1: return [ry, max - rx];
    case 2: return [max - rx, max - ry];
    case 3: return [max - ry, rx];
    default: return [rx, ry];
  }
}

function rotateCornerCoord(cx: number, cy: number, size: number, rot: number): [number, number] {
  switch (rot & 3) {
    case 1: return [size - cy, cx];
    case 2: return [size - cx, size - cy];
    case 3: return [cy, size - cx];
    default: return [cx, cy];
  }
}

const ZONE_PALETTES: Record<BuildingZone, { left: string; right: string; roof: string; win: string; label: string }> = {
  res: { left: '#c9a67d', right: '#9b7b57', roof: '#8f4739', win: '#ffe999', label: 'Residential' },
  com: { left: '#9fb4c8', right: '#6c8298', roof: '#b7c1cb', win: '#d9f2ff', label: 'Commercial' },
  ind: { left: '#b59d6d', right: '#867048', roof: '#6f6b64', win: '#e6c57a', label: 'Industrial' },
  civic: { left: '#d8d2c3', right: '#a9a292', roof: '#4e786c', win: '#f8f0c8', label: 'Civic' },
};

interface Sc2kBuildingStyle {
  left: string;
  right: string;
  roof: string;
  win: string;
  winDark: string;
  kind:
    | 'artdeco'
    | 'glass'
    | 'slate'
    | 'granite'
    | 'obsidian'
    | 'brickloft'
    | 'stucco'
    | 'gable'
    | 'factory'
    | 'warehouse'
    | 'dome'
    | 'atrium';
}

const COM_STYLES: readonly Sc2kBuildingStyle[] = [
  { left: '#d9ceb8', right: '#a49880', roof: '#c4ba9e', win: '#fff1b8', winDark: '#5b5548', kind: 'artdeco' },
  { left: '#5b90a4', right: '#366173', roof: '#7c8f99', win: '#c8f0ff', winDark: '#244554', kind: 'glass' },
  { left: '#96aec2', right: '#657d94', roof: '#b5c0ca', win: '#e2f4ff', winDark: '#3f5266', kind: 'slate' },
  { left: '#c4927c', right: '#8f6350', roof: '#a88474', win: '#ffe7a6', winDark: '#52382e', kind: 'granite' },
  { left: '#6a7482', right: '#434b57', roof: '#7c848e', win: '#ffd878', winDark: '#282e38', kind: 'obsidian' },
];

const RES_STYLES: readonly Sc2kBuildingStyle[] = [
  { left: '#ba6c54', right: '#8c4b39', roof: '#6e5248', win: '#ffeb9e', winDark: '#472820', kind: 'brickloft' },
  { left: '#ddd2bc', right: '#afa48e', roof: '#9c6854', win: '#fff0b5', winDark: '#5e5648', kind: 'stucco' },
  { left: '#c9b38c', right: '#9b8662', roof: '#8c4434', win: '#ffe999', winDark: '#4d4132', kind: 'gable' },
  { left: '#a8b89b', right: '#7b8c6e', roof: '#605b54', win: '#fff2ba', winDark: '#424d3b', kind: 'gable' },
];

const IND_STYLES: readonly Sc2kBuildingStyle[] = [
  { left: '#a6967e', right: '#786a56', roof: '#7b8085', win: '#e8c978', winDark: '#3f3a32', kind: 'factory' },
  { left: '#a87d5c', right: '#7a583d', roof: '#6e6a62', win: '#e8c87a', winDark: '#3e2d20', kind: 'warehouse' },
];

const CIVIC_STYLES: readonly Sc2kBuildingStyle[] = [
  { left: '#e3ded0', right: '#b2aca0', roof: '#4e8c78', win: '#fff3c4', winDark: '#585c56', kind: 'dome' },
  { left: '#d4dade', right: '#9fa8b0', roof: '#5282a8', win: '#d8f2ff', winDark: '#405262', kind: 'atrium' },
];

function pickBuildingStyle(b: WorldBuilding): Sc2kBuildingStyle {
  const h = (b.id * 2654435761) >>> 0;
  if (b.zone === 'civic') return CIVIC_STYLES[h % CIVIC_STYLES.length];
  if (b.zone === 'ind') return IND_STYLES[h % IND_STYLES.length];
  if (b.zone === 'res') {
    if (b.height >= 16) return RES_STYLES[h % 2]; // Brick loft or cream mid-rise
    return RES_STYLES[h % RES_STYLES.length];
  }
  // Commercial: mix limestone Art Deco, teal glass, granite, dark obsidian, and slate towers
  // Also slip occasional brick lofts / cream mid-rises into shorter commercial parcels for organic skyline
  if (b.height < 14 && (h & 3) === 0) return RES_STYLES[0];
  return COM_STYLES[h % COM_STYLES.length];
}

export function SimCity2000Mode({
  mapRef,
  initialCenter,
  displayMode,
  resolutionMode,
  onExit,
  onOpenMenu,
  onMoveCenter,
}: SimCity2000ModeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const cityRef = useRef<Sc2kCity | null>(null);
  const mountCenterRef = useRef(initialCenter);
  const holdTimersRef = useRef<Map<string, number>>(new Map());
  const cachedSizeRef = useRef<{ w: number; h: number }>({ w: 640, h: 480 });
  const bldgMergeBufRef = useRef<Uint8Array>(new Uint8Array(0));

  useEffect(() => {
    const timers = holdTimersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearInterval(id);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const syncSize = () => {
      const r = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        cachedSizeRef.current = {
          w: Math.max(320, Math.round(r.width)),
          h: Math.max(240, Math.round(r.height)),
        };
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const camRef = useRef({
    panX: 0,
    panY: 0,
    zoom: 1.0,
    rot: 0, // 0..3 (90 deg steps)
  });

  const [tool, setTool] = useState<'pan' | 'query'>('pan');
  const [showContours, setShowContours] = useState(false);
  const [xrayMode, setXrayMode] = useState(false);
  const [rotDeg, setRotDeg] = useState(0);
  const [zoomUi, setZoomUi] = useState(1.0);
  const [status, setStatus] = useState('Surveying OSM city & DEM terrain...');
  const [queryInfo, setQueryInfo] = useState<QueryResult | null>(null);
  const [cityHeader, setCityHeader] = useState({
    name: 'New Bitmaps',
    pop: 0,
    elevRange: '0m',
    buildings: 0,
  });
  const [renderTick, setRenderTick] = useState(0);

  const loadCityAt = useCallback(
    async (lng: number, lat: number) => {
      let map = mapRef.current;
      for (let i = 0; !map && i < 20; i++) {
        await new Promise((r) => setTimeout(r, 75));
        map = mapRef.current;
      }
      if (!map) return;
      setStatus('Surveying OSM city & DEM terrain...');
      try {
        const world = await extractOsmWorld(map, lng, lat, {
          radiusM: 260,
          gridSize: 128,
          maxBuildings: 360,
          targetZoom: 15.2,
        });
        const city = buildSc2kCity(world);
        cityRef.current = city;
        camRef.current.panX = 0;
        camRef.current.panY = 0;
        // Render isometric minimap ONCE per loaded city using a single ImageData putImageData
        const mm = minimapRef.current;
        if (mm) {
          const mctx = mm.getContext('2d');
          if (mctx) {
            const N = city.size;
            const ms = 112;
            mm.width = ms;
            mm.height = ms;
            const img = mctx.createImageData(ms, ms);
            const u32 = new Uint32Array(img.data.buffer);
            const isRoadLikeM = (s: number) =>
              s === SURFACE_ROAD_MINOR || s === SURFACE_ROAD_MAJOR || s === SURFACE_HIGHWAY;
            for (let py = 0; py < ms; py++) {
              const ty = Math.min(N - 1, Math.floor((py / ms) * N));
              const rowOff = py * ms;
              for (let px = 0; px < ms; px++) {
                const tx = Math.min(N - 1, Math.floor((px / ms) * N));
                const idx = ty * N + tx;
                const s = city.surf[idx];
                const bId = city.buildingAt[idx];
                let col = 0xff5ca08f; // open land #8fa05c (ABGR)
                if (s === SURFACE_WATER) col = 0xffa86e2d;
                else if (bId > 0) {
                  const z = city.buildings[bId - 1]?.zone;
                  col = z === 'com' ? 0xffd6824d : z === 'ind' ? 0xff48b8d4 : z === 'civic' ? 0xffd8d8d8 : 0xff4ca84c;
                } else if (isRoadLikeM(s)) col = 0xff3c3838;
                else if (s === SURFACE_PARK) col = 0xff408c52;
                u32[rowOff + px] = col;
              }
            }
            mctx.putImageData(img, 0, 0);
          }
        }

        const minM = Math.round(world.baseElev + (city.minElevLevel - 1) * ELEV_METERS_PER_LEVEL);
        const maxM = Math.round(world.baseElev + (city.maxElevLevel - 1) * ELEV_METERS_PER_LEVEL);
        setCityHeader({
          name: city.cityName,
          pop: city.popEstimate,
          elevRange: `${minM}–${maxM}m`,
          buildings: city.buildings.length,
        });
        setStatus('');
        setRenderTick((t) => t + 1);
      } catch (err) {
        setStatus(`Survey failed: ${(err as Error)?.message || 'try again'}`);
      }
    },
    [mapRef]
  );

  useEffect(() => {
    void loadCityAt(mountCenterRef.current.lng, mountCenterRef.current.lat);
  }, [loadCityAt]);

  // Isometric projection helper (view space -> screen px)
  const getIsoProjector = useCallback((width: number, height: number, size: number) => {
    const cam = camRef.current;
    const tileW = 46 * cam.zoom;
    const tileH = 23 * cam.zoom;
    const elevH = 11 * cam.zoom;
    const centerX = width * 0.5 + cam.panX;
    const centerY = height * 0.52 - size * tileH * 0.5 + cam.panY + size * tileH * 0.5;
    const halfN = size * 0.5;
    const project = (rx: number, ry: number, elevLvl: number): [number, number] => {
      const dx = rx - halfN;
      const dy = ry - halfN;
      return [
        centerX + (dx - dy) * (tileW * 0.5),
        centerY + (dx + dy) * (tileH * 0.5) - (elevLvl - 1) * elevH,
      ];
    };
    return { tileW, tileH, elevH, project, centerX, centerY, halfN };
  }, []);

  // Main Iso City 94 Isometric Renderer
  const drawCity = useCallback(() => {
    const canvas = canvasRef.current;
    const city = cityRef.current;
    if (!canvas) return;
    const { w, h } = cachedSizeRef.current;
    const isNativeRes = resolutionMode === 'native';
    const target = isNativeRes
      ? getFramebufferMetrics('native', w, h)
      : (() => {
          const vs = getVirtualScreenMetrics(resolutionMode, w, h);
          return { cols: vs.width, rows: vs.height, isNative: false };
        })();
    if (canvas.width !== target.cols || canvas.height !== target.rows) {
      canvas.width = target.cols;
      canvas.height = target.rows;
    }
    canvas.style.imageRendering = target.isNative ? 'auto' : 'pixelated';

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.imageSmoothingEnabled = target.isNative;
    ctx.scale(target.cols / w, target.rows / h);

    // Classic SC2K midnight blue-black void backdrop
    ctx.fillStyle = '#182430';
    ctx.fillRect(0, 0, w, h);

    if (!city) {
      ctx.restore();
      return;
    }

    const N = city.size;
    const cam = camRef.current;
    const rot = cam.rot;
    const { tileW, tileH, elevH, project } = getIsoProjector(w, h, N);

    const getCornerElev = (rx: number, ry: number): number => {
      const [cx, cy] = rotateCornerCoord(rx, ry, N, rot);
      return city.corners[cy * (N + 1) + cx];
    };

    const getSurfAt = (rx: number, ry: number): number => {
      if (rx < 0 || ry < 0 || rx >= N || ry >= N) return 0;
      const [tx, ty] = unrotateTileCoord(rx, ry, N, rot);
      return city.surf[ty * N + tx];
    };

    const isRoadLike = (s: number) =>
      s === SURFACE_ROAD_MINOR || s === SURFACE_ROAD_MAJOR || s === SURFACE_HIGHWAY;

    // Reuse preallocated merge buffer to avoid allocating N*N bytes on every pan frame
    let bldgMerge = bldgMergeBufRef.current;
    if (bldgMerge.length !== N * N) {
      bldgMerge = new Uint8Array(N * N);
      bldgMergeBufRef.current = bldgMerge;
    } else {
      bldgMerge.fill(0);
    }
    if (!xrayMode) {
      const getBIdAtView = (rx: number, ry: number): number => {
        const [tx, ty] = unrotateTileCoord(rx, ry, N, rot);
        return city.buildingAt[ty * N + tx];
      };
      for (let ry = 0; ry < N - 1; ry++) {
        for (let rx = 0; rx < N - 1; rx++) {
          const idx00 = ry * N + rx;
          const idx10 = ry * N + (rx + 1);
          const idx01 = (ry + 1) * N + rx;
          const idx11 = (ry + 1) * N + (rx + 1);
          if (bldgMerge[idx00] || bldgMerge[idx10] || bldgMerge[idx01] || bldgMerge[idx11]) continue;
          const id00 = getBIdAtView(rx, ry);
          if (id00 <= 0) continue;
          const id10 = getBIdAtView(rx + 1, ry);
          const id01 = getBIdAtView(rx, ry + 1);
          const id11 = getBIdAtView(rx + 1, ry + 1);
          if (id10 <= 0 || id01 <= 0 || id11 <= 0) continue;
          const b0 = city.buildings[id00 - 1];
          const b1 = city.buildings[id10 - 1];
          const b2 = city.buildings[id01 - 1];
          const b3 = city.buildings[id11 - 1];
          if (!b0 || !b1 || !b2 || !b3) continue;
          const sameFootprint = id00 === id10 && id00 === id01 && id00 === id11;
          const sameTallZone =
            b0.zone === b1.zone &&
            b0.zone === b2.zone &&
            b0.zone === b3.zone &&
            b0.height >= 15 &&
            Math.max(b0.height, b1.height, b2.height, b3.height) -
              Math.min(b0.height, b1.height, b2.height, b3.height) <= 10;
          if (!sameFootprint && !sameTallZone) continue;
          // Ensure gentle terrain across 2x2 footprint
          const eMin = Math.min(
            getCornerElev(rx, ry),
            getCornerElev(rx + 2, ry),
            getCornerElev(rx, ry + 2),
            getCornerElev(rx + 2, ry + 2)
          );
          const eMax = Math.max(
            getCornerElev(rx, ry),
            getCornerElev(rx + 2, ry),
            getCornerElev(rx, ry + 2),
            getCornerElev(rx + 2, ry + 2)
          );
          if (eMax - eMin > 1) continue;
          bldgMerge[idx00] = 1;
          bldgMerge[idx10] = 1;
          bldgMerge[idx01] = 1;
          bldgMerge[idx11] = 2; // Draw unified 2x2 structure when painter reaches front-most tile (rx+1, ry+1)
        }
      }
    }

    // Helper: draw a crisp isometric box prism given 4 base corners (TL, TR, BR, BL) and height in px
    const drawIsoPrism = (
      bTL: [number, number],
      bTR: [number, number],
      bBR: [number, number],
      bBL: [number, number],
      heightPx: number,
      leftCol: string,
      rightCol: string,
      roofCol: string,
      drawOutline = true
    ): {
      tTL: [number, number];
      tTR: [number, number];
      tBR: [number, number];
      tBL: [number, number];
    } => {
      const tTL: [number, number] = [bTL[0], bTL[1] - heightPx];
      const tTR: [number, number] = [bTR[0], bTR[1] - heightPx];
      const tBR: [number, number] = [bBR[0], bBR[1] - heightPx];
      const tBL: [number, number] = [bBL[0], bBL[1] - heightPx];

      ctx.fillStyle = leftCol;
      ctx.beginPath();
      ctx.moveTo(bBL[0], bBL[1]);
      ctx.lineTo(bBR[0], bBR[1]);
      ctx.lineTo(tBR[0], tBR[1]);
      ctx.lineTo(tBL[0], tBL[1]);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = rightCol;
      ctx.beginPath();
      ctx.moveTo(bBR[0], bBR[1]);
      ctx.lineTo(bTR[0], bTR[1]);
      ctx.lineTo(tTR[0], tTR[1]);
      ctx.lineTo(tBR[0], tBR[1]);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = roofCol;
      ctx.beginPath();
      ctx.moveTo(tTL[0], tTL[1]);
      ctx.lineTo(tTR[0], tTR[1]);
      ctx.lineTo(tBR[0], tBR[1]);
      ctx.lineTo(tBL[0], tBL[1]);
      ctx.closePath();
      ctx.fill();

      if (drawOutline) {
        ctx.strokeStyle = 'rgba(18, 22, 26, 0.58)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(bBL[0], bBL[1]);
        ctx.lineTo(bBR[0], bBR[1]);
        ctx.lineTo(bTR[0], bTR[1]);
        ctx.lineTo(tTR[0], tTR[1]);
        ctx.lineTo(tTL[0], tTL[1]);
        ctx.lineTo(tBL[0], tBL[1]);
        ctx.closePath();
        ctx.stroke();
        // Front vertical corner crease
        ctx.beginPath();
        ctx.moveTo(bBR[0], bBR[1]);
        ctx.lineTo(tBR[0], tBR[1]);
        ctx.stroke();
      }
      return { tTL, tTR, tBR, tBL };
    };

    const drawFacadeWindows = (
      bBL: [number, number],
      bBR: [number, number],
      bTR: [number, number],
      tBL: [number, number],
      tBR: [number, number],
      tTR: [number, number],
      heightPx: number,
      style: Sc2kBuildingStyle,
      seed: number,
      colsPerFace: number
    ) => {
      if (heightPx < 12 || tileW < 22) return;
      const floors = Math.min(12, Math.max(1, Math.floor(heightPx / (6.2 * cam.zoom))));
      if (style.kind === 'glass' || style.kind === 'obsidian') {
        // Horizontal glass curtain-wall spandrel bands
        ctx.lineWidth = Math.max(1.2, 2.1 * cam.zoom);
        for (let fl = 0; fl < floors; fl++) {
          const fy = (fl + 0.5) / floors;
          const yL = bBL[1] + (tBL[1] - bBL[1]) * fy;
          const yC = bBR[1] + (tBR[1] - bBR[1]) * fy;
          const yR = bTR[1] + (tTR[1] - bTR[1]) * fy;
          ctx.strokeStyle = ((fl + seed) % 3 === 0) ? style.win : style.winDark;
          ctx.beginPath();
          ctx.moveTo(bBL[0] + (bBR[0] - bBL[0]) * 0.08, yL + (yC - yL) * 0.08);
          ctx.lineTo(bBL[0] + (bBR[0] - bBL[0]) * 0.92, yL + (yC - yL) * 0.92);
          ctx.stroke();
          ctx.strokeStyle = style.winDark;
          ctx.beginPath();
          ctx.moveTo(bBR[0] + (bTR[0] - bBR[0]) * 0.08, yC + (yR - yC) * 0.08);
          ctx.lineTo(bBR[0] + (bTR[0] - bBR[0]) * 0.92, yC + (yR - yC) * 0.92);
          ctx.stroke();
        }
        return;
      }

      const wSize = Math.max(1.6, 2.3 * cam.zoom);
      for (let fl = 0; fl < floors; fl++) {
        const fy = (fl + 0.5) / floors;
        const yL = bBL[1] + (tBL[1] - bBL[1]) * fy;
        const yC = bBR[1] + (tBR[1] - bBR[1]) * fy;
        const yR = bTR[1] + (tTR[1] - bTR[1]) * fy;
        for (let col = 1; col <= colsPerFace; col++) {
          const ct = col / (colsPerFace + 1);
          const litL = ((seed + fl * 7 + col * 13) & 3) !== 0;
          const litR = ((seed + fl * 11 + col * 5) & 3) === 0;
          const wxL = bBL[0] + (bBR[0] - bBL[0]) * ct;
          const wyL = yL + (yC - yL) * ct;
          ctx.fillStyle = litL ? style.win : style.winDark;
          ctx.fillRect(wxL - wSize * 0.5, wyL - wSize * 0.5, wSize, wSize * 1.15);

          const wxR = bBR[0] + (bTR[0] - bBR[0]) * ct;
          const wyR = yC + (yR - yC) * ct;
          ctx.fillStyle = litR ? style.win : style.winDark;
          ctx.fillRect(wxR - wSize * 0.5, wyR - wSize * 0.5, wSize, wSize * 1.15);
        }
      }
    };

    const drawSc2kBuilding = (
      b: WorldBuilding,
      bTL: [number, number],
      bTR: [number, number],
      bBR: [number, number],
      bBL: [number, number],
      is2x2: boolean
    ) => {
      const style = pickBuildingStyle(b);
      const scaleMult = is2x2 ? 1.25 : 1.0;
      const bHeightPx = Math.max(
        tileH * 0.65,
        Math.min(tileH * (is2x2 ? 6.8 : 4.6), b.height * 2.05 * cam.zoom * scaleMult)
      );
      const insetPt = (p: [number, number], center: [number, number], t: number): [number, number] => [
        p[0] + (center[0] - p[0]) * t,
        p[1] + (center[1] - p[1]) * t,
      ];
      const baseCx = (bTL[0] + bTR[0] + bBR[0] + bBL[0]) * 0.25;
      const cols = is2x2 ? 4 : 2;

      // Ground concrete plinth for large 2x2 buildings
      if (is2x2) {
        ctx.fillStyle = '#7e8388';
        ctx.beginPath();
        ctx.moveTo(bTL[0], bTL[1]);
        ctx.lineTo(bTR[0], bTR[1]);
        ctx.lineTo(bBR[0], bBR[1]);
        ctx.lineTo(bBL[0], bBL[1]);
        ctx.closePath();
        ctx.fill();
      }

      if (style.kind === 'gable' && !is2x2 && b.height < 13) {
        // Classic SC2K pitched-roof residential house
        const { tTL, tTR, tBR, tBL } = drawIsoPrism(bTL, bTR, bBR, bBL, bHeightPx, style.left, style.right, style.roof);
        drawFacadeWindows(bBL, bBR, bTR, tBL, tBR, tTR, bHeightPx, style, b.id, 2);
        const peak: [number, number] = [baseCx, (tTL[1] + tBR[1]) * 0.5 - tileH * 0.45];
        ctx.fillStyle = style.roof;
        ctx.beginPath();
        ctx.moveTo(tBL[0], tBL[1]);
        ctx.lineTo(tBR[0], tBR[1]);
        ctx.lineTo(peak[0], peak[1]);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#5e2e24';
        ctx.beginPath();
        ctx.moveTo(tBR[0], tBR[1]);
        ctx.lineTo(tTR[0], tTR[1]);
        ctx.lineTo(peak[0], peak[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,24,28,0.55)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(tBL[0], tBL[1]);
        ctx.lineTo(peak[0], peak[1]);
        ctx.lineTo(tTR[0], tTR[1]);
        ctx.moveTo(tBR[0], tBR[1]);
        ctx.lineTo(peak[0], peak[1]);
        ctx.stroke();
        return;
      }

      if (style.kind === 'artdeco' && (is2x2 || b.height >= 20)) {
        // Stepped 3-tier Art Deco skyscraper + radio spire
        const h1 = bHeightPx * 0.58;
        const h2 = bHeightPx * 0.28;
        const h3 = bHeightPx * 0.16;
        const tier1 = drawIsoPrism(bTL, bTR, bBR, bBL, h1, style.left, style.right, style.roof);
        drawFacadeWindows(bBL, bBR, bTR, tier1.tBL, tier1.tBR, tier1.tTR, h1, style, b.id, cols);

        const c1: [number, number] = [baseCx, (tier1.tTL[1] + tier1.tBR[1]) * 0.5];
        const mTL = insetPt(tier1.tTL, c1, 0.24);
        const mTR = insetPt(tier1.tTR, c1, 0.24);
        const mBR = insetPt(tier1.tBR, c1, 0.24);
        const mBL = insetPt(tier1.tBL, c1, 0.24);
        const tier2 = drawIsoPrism(mTL, mTR, mBR, mBL, h2, style.left, style.right, style.roof);
        drawFacadeWindows(mBL, mBR, mTR, tier2.tBL, tier2.tBR, tier2.tTR, h2, style, b.id + 3, Math.max(2, cols - 1));

        const c2: [number, number] = [baseCx, (tier2.tTL[1] + tier2.tBR[1]) * 0.5];
        const sTL = insetPt(tier2.tTL, c2, 0.42);
        const sTR = insetPt(tier2.tTR, c2, 0.42);
        const sBR = insetPt(tier2.tBR, c2, 0.42);
        const sBL = insetPt(tier2.tBL, c2, 0.42);
        const tier3 = drawIsoPrism(sTL, sTR, sBR, sBL, h3, '#e4dac4', '#b0a48c', '#c8c0ac');
        const spireBaseY = (tier3.tTL[1] + tier3.tBR[1]) * 0.5;
        ctx.strokeStyle = '#ece6d4';
        ctx.lineWidth = Math.max(1.2, 1.5 * cam.zoom);
        ctx.beginPath();
        ctx.moveTo(baseCx, spireBaseY);
        ctx.lineTo(baseCx, spireBaseY - tileH * (is2x2 ? 1.15 : 0.72));
        ctx.stroke();
        return;
      }

      if (style.kind === 'dome') {
        // Classical Civic Hall with copper-verdigris dome
        const baseH = bHeightPx * 0.72;
        const { tTL, tBR, tBL, tTR } = drawIsoPrism(bTL, bTR, bBR, bBL, baseH, style.left, style.right, '#c9c4b6');
        drawFacadeWindows(bBL, bBR, bTR, tBL, tBR, tTR, baseH, style, b.id, cols);
        const domeCy = (tTL[1] + tBR[1]) * 0.5;
        const domeR = tileW * (is2x2 ? 0.34 : 0.2);
        ctx.fillStyle = '#4c8c78';
        ctx.beginPath();
        ctx.arc(baseCx, domeCy, domeR, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#6db39c';
        ctx.beginPath();
        ctx.arc(baseCx - domeR * 0.22, domeCy - domeR * 0.28, domeR * 0.42, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = '#26473d';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(baseCx, domeCy, domeR, Math.PI, 0);
        ctx.stroke();
        return;
      }

      // Standard prism body + archetype rooftop details
      const { tTL, tTR, tBR, tBL } = drawIsoPrism(bTL, bTR, bBR, bBL, bHeightPx, style.left, style.right, style.roof);
      drawFacadeWindows(bBL, bBR, bTR, tBL, tBR, tTR, bHeightPx, style, b.id, cols);

      const roofCy = (tTL[1] + tBR[1]) * 0.5;
      if (style.kind === 'glass' && (is2x2 || b.height >= 22)) {
        // Helipad circle + H on glass skyscraper roof
        const hr = tileW * (is2x2 ? 0.22 : 0.12);
        ctx.strokeStyle = '#f2e8a0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(baseCx, roofCy, hr, hr * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (style.kind === 'brickloft' && (b.id & 1) === 0) {
        // Iconic wooden rooftop water tower
        const wtX = baseCx + tileW * 0.08;
        const wtY = roofCy - tileH * 0.1;
        ctx.fillStyle = '#382a1e';
        ctx.fillRect(wtX - 2, wtY - 2, 4, 4);
        ctx.fillStyle = '#8c623d';
        ctx.fillRect(wtX - 3.5 * cam.zoom, wtY - 8 * cam.zoom, 7 * cam.zoom, 6 * cam.zoom);
        ctx.fillStyle = '#5c4028';
        ctx.beginPath();
        ctx.moveTo(wtX - 4 * cam.zoom, wtY - 8 * cam.zoom);
        ctx.lineTo(wtX, wtY - 12 * cam.zoom);
        ctx.lineTo(wtX + 4 * cam.zoom, wtY - 8 * cam.zoom);
        ctx.closePath();
        ctx.fill();
      } else if (style.kind === 'factory') {
        // Industrial smokestack
        const sx = baseCx - tileW * 0.1;
        const sh = tileH * (is2x2 ? 1.25 : 0.78);
        ctx.fillStyle = '#7c4838';
        ctx.fillRect(sx - 2.5 * cam.zoom, roofCy - sh, 5 * cam.zoom, sh);
        ctx.fillStyle = '#d4d0c8';
        ctx.fillRect(sx - 2.5 * cam.zoom, roofCy - sh + 2, 5 * cam.zoom, 2 * cam.zoom);
      } else if (b.height >= 16) {
        // Mechanical penthouse box on roof
        const cR: [number, number] = [baseCx, roofCy];
        const pTL = insetPt(tTL, cR, 0.55);
        const pTR = insetPt(tTR, cR, 0.55);
        const pBR = insetPt(tBR, cR, 0.55);
        const pBL = insetPt(tBL, cR, 0.55);
        drawIsoPrism(pTL, pTR, pBR, pBL, tileH * 0.28, '#7e8894', '#58626e', '#9aa4b0', false);
      }
    };

    // Draw isometric earth cutaway pedestal along the two front-facing borders (rx = N-1 and ry = N-1)
    const drawSkirt = (pA: [number, number], pB: [number, number], shade: string) => {
      const drop = elevH * 3.5;
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(pA[0], pA[1]);
      ctx.lineTo(pB[0], pB[1]);
      ctx.lineTo(pB[0], pB[1] + drop);
      ctx.lineTo(pA[0], pA[1] + drop);
      ctx.closePath();
      ctx.fill();
    };

    // Painter's order: back-to-front along isometric diagonal (rx + ry)
    for (let sum = 0; sum <= (N - 1) * 2; sum++) {
      const rxMin = Math.max(0, sum - (N - 1));
      const rxMax = Math.min(N - 1, sum);
      for (let rx = rxMin; rx <= rxMax; rx++) {
        const ry = sum - rx;
        const [tx, ty] = unrotateTileCoord(rx, ry, N, rot);
        const tileIdx = ty * N + tx;
        const surf = city.surf[tileIdx];

        const eTL = getCornerElev(rx, ry);
        const eTR = getCornerElev(rx + 1, ry);
        const eBR = getCornerElev(rx + 1, ry + 1);
        const eBL = getCornerElev(rx, ry + 1);

        const pTL = project(rx, ry, eTL);
        const pTR = project(rx + 1, ry, eTR);
        const pBR = project(rx + 1, ry + 1, eBR);
        const pBL = project(rx, ry + 1, eBL);

        // Quick frustum cull per tile
        const maxY = Math.max(pTL[1], pTR[1], pBR[1], pBL[1]);
        const minY = Math.min(pTL[1], pTR[1], pBR[1], pBL[1]);
        if (maxY < -140 || minY > h + 80 || pTR[0] < -80 || pBL[0] > w + 80) continue;

        // Compute SC2K slope lighting (sun from upper-left!)
        const slopeX = (eTR + eBR - (eTL + eBL)) * 0.5;
        const slopeY = (eBL + eBR - (eTL + eTR)) * 0.5;
        const isSloped = eTL !== eTR || eTR !== eBR || eBR !== eBL;
        const sunDot = -slopeX * 0.7 - slopeY * 0.35;

        // Base tile terrain color (classic warm SC2K olive-tan / sunlit green / deep SC2K blue water)
        let fill = '#96a868'; // SC2K pastoral green-tan
        if (surf === SURFACE_WATER) {
          fill = '#2d6ea8';
        } else if (surf === SURFACE_PARK) {
          fill = sunDot > 0.1 ? '#6fa452' : sunDot < -0.1 ? '#4d7c38' : '#5e9044';
        } else if (isRoadLike(surf)) {
          fill = '#8d9298'; // Light concrete sidewalk edge around asphalt road
        } else if (surf === SURFACE_RAIL) {
          fill = '#7c7264';
        } else if (surf === SURFACE_BUILDING) {
          fill = '#8d9184';
        } else {
          // Natural terrain with classic SC2K directional slope shading
          fill =
            sunDot > 0.25 ? '#b7c27c' :
            sunDot > 0.05 ? '#a2b26e' :
            sunDot < -0.25 ? '#6d7c4c' :
            sunDot < -0.05 ? '#809158' :
            '#94a564';
        }

        // In SLOPES mode, tint steep terrain tiles with CalTopo avalanche slope angle bands!
        if (showContours && isSloped && surf !== SURFACE_WATER) {
          const mx = -city.world.radiusM + ((tx + 0.5) / N) * (city.world.radiusM * 2);
          const my = city.world.radiusM - ((ty + 0.5) / N) * (city.world.radiusM * 2);
          const dzx = (city.world.sampleRelHeight(mx + 6, my) - city.world.sampleRelHeight(mx - 6, my)) / 12;
          const dzy = (city.world.sampleRelHeight(mx, my + 6) - city.world.sampleRelHeight(mx, my - 6)) / 12;
          const deg = (Math.atan(Math.hypot(dzx, dzy)) * 180) / Math.PI;
          if (deg >= 27) {
            const [sr, sg, sb] = slopeDegreesToCalTopoRgba(deg);
            fill = `rgb(${sr}, ${sg}, ${sb})`;
          }
        }

        // Render tile diamond (split into 2 shaded triangles if sloped for authentic SC2K faceted hills!)
        if (isSloped && surf !== SURFACE_WATER) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.moveTo(pTL[0], pTL[1]);
          ctx.lineTo(pTR[0], pTR[1]);
          ctx.lineTo(pBR[0], pBR[1]);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = eBL > eTR ? '#a8b674' : '#768652';
          if (surf === SURFACE_PARK) ctx.fillStyle = eBL > eTR ? '#6c9c4e' : '#4a7636';
          if (isRoadLike(surf)) ctx.fillStyle = '#52565c';
          ctx.beginPath();
          ctx.moveTo(pTL[0], pTL[1]);
          ctx.lineTo(pBR[0], pBR[1]);
          ctx.lineTo(pBL[0], pBL[1]);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.moveTo(pTL[0], pTL[1]);
          ctx.lineTo(pTR[0], pTR[1]);
          ctx.lineTo(pBR[0], pBR[1]);
          ctx.lineTo(pBL[0], pBL[1]);
          ctx.closePath();
          ctx.fill();
        }

        // Subtle SC2K grid bevel / elevation contour edges
        ctx.strokeStyle =
          showContours && isSloped
            ? 'rgba(255, 226, 92, 0.72)'
            : surf === SURFACE_WATER
              ? 'rgba(72, 146, 206, 0.45)'
              : 'rgba(32, 42, 24, 0.24)';
        ctx.lineWidth = showContours && isSloped ? 1.4 : 0.7;
        ctx.beginPath();
        ctx.moveTo(pTL[0], pTL[1]);
        ctx.lineTo(pTR[0], pTR[1]);
        ctx.lineTo(pBR[0], pBR[1]);
        ctx.lineTo(pBL[0], pBL[1]);
        ctx.closePath();
        ctx.stroke();

        // Tile center point
        const pcx = (pTL[0] + pTR[0] + pBR[0] + pBL[0]) * 0.25;
        const pcy = (pTL[1] + pTR[1] + pBR[1] + pBL[1]) * 0.25;

        // Water shimmer highlight
        if (surf === SURFACE_WATER && ((tx + ty) & 3) === 0) {
          ctx.strokeStyle = 'rgba(182, 224, 255, 0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pcx - tileW * 0.14, pcy);
          ctx.lineTo(pcx + tileW * 0.14, pcy);
          ctx.stroke();
        }

        // Auto-connecting SC2K roads, highways, and rail (clean asphalt + sidewalks, no yellow X-mark clutter!)
        if (isRoadLike(surf) || surf === SURFACE_RAIL) {
          const midN: [number, number] = [(pTL[0] + pTR[0]) * 0.5, (pTL[1] + pTR[1]) * 0.5];
          const midE: [number, number] = [(pTR[0] + pBR[0]) * 0.5, (pTR[1] + pBR[1]) * 0.5];
          const midS: [number, number] = [(pBR[0] + pBL[0]) * 0.5, (pBR[1] + pBL[1]) * 0.5];
          const midW: [number, number] = [(pBL[0] + pTL[0]) * 0.5, (pBL[1] + pTL[1]) * 0.5];

          const checkMatch = (nrx: number, nry: number) => {
            const ns = getSurfAt(nrx, nry);
            return surf === SURFACE_RAIL ? ns === SURFACE_RAIL : isRoadLike(ns);
          };
          const conN = checkMatch(rx, ry - 1);
          const conE = checkMatch(rx + 1, ry);
          const conS = checkMatch(rx, ry + 1);
          const conW = checkMatch(rx - 1, ry);
          const conCount = (conN ? 1 : 0) + (conE ? 1 : 0) + (conS ? 1 : 0) + (conW ? 1 : 0);

          if (surf === SURFACE_RAIL) {
            // Narrow dark gravel rail bed + crisp twin steel tracks
            ctx.strokeStyle = '#52463a';
            ctx.lineWidth = Math.max(2, tileW * 0.11);
            ctx.lineCap = 'butt';
            ctx.beginPath();
            if (conN) { ctx.moveTo(pcx, pcy); ctx.lineTo(midN[0], midN[1]); }
            if (conE) { ctx.moveTo(pcx, pcy); ctx.lineTo(midE[0], midE[1]); }
            if (conS) { ctx.moveTo(pcx, pcy); ctx.lineTo(midS[0], midS[1]); }
            if (conW) { ctx.moveTo(pcx, pcy); ctx.lineTo(midW[0], midW[1]); }
            if (conCount === 0) { ctx.moveTo(midW[0], midW[1]); ctx.lineTo(midE[0], midE[1]); }
            ctx.stroke();

            ctx.strokeStyle = '#adb5bf';
            ctx.lineWidth = Math.max(0.9, tileW * 0.025);
            ctx.setLineDash([Math.max(2, tileW * 0.08), Math.max(1.5, tileW * 0.05)]);
            ctx.beginPath();
            if (conN && conS) { ctx.moveTo(midN[0], midN[1]); ctx.lineTo(midS[0], midS[1]); }
            else if (conE && conW) { ctx.moveTo(midW[0], midW[1]); ctx.lineTo(midE[0], midE[1]); }
            else {
              if (conN) { ctx.moveTo(pcx, pcy); ctx.lineTo(midN[0], midN[1]); }
              if (conE) { ctx.moveTo(pcx, pcy); ctx.lineTo(midE[0], midE[1]); }
              if (conS) { ctx.moveTo(pcx, pcy); ctx.lineTo(midS[0], midS[1]); }
              if (conW) { ctx.moveTo(pcx, pcy); ctx.lineTo(midW[0], midW[1]); }
            }
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            const isHwy = surf === SURFACE_HIGHWAY;
            // Fill central asphalt pad (wider on intersections & highways, leaving crisp sidewalk curb on edges)
            const asphaltInset = conCount >= 3 || isHwy ? 0.14 : 0.24;
            const aPt = (p: [number, number]): [number, number] => [
              p[0] + (pcx - p[0]) * asphaltInset,
              p[1] + (pcy - p[1]) * asphaltInset,
            ];
            const aTL = aPt(pTL), aTR = aPt(pTR), aBR = aPt(pBR), aBL = aPt(pBL);
            ctx.fillStyle = isHwy ? '#3c4048' : '#4a4e56';
            ctx.beginPath();
            ctx.moveTo(aTL[0], aTL[1]);
            ctx.lineTo(aTR[0], aTR[1]);
            ctx.lineTo(aBR[0], aBR[1]);
            ctx.lineTo(aBL[0], aBL[1]);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = isHwy ? '#3c4048' : '#4a4e56';
            ctx.lineWidth = Math.max(3, tileW * (isHwy ? 0.34 : 0.26));
            ctx.lineCap = 'butt';
            ctx.beginPath();
            if (conN) { ctx.moveTo(pcx, pcy); ctx.lineTo(midN[0], midN[1]); }
            if (conE) { ctx.moveTo(pcx, pcy); ctx.lineTo(midE[0], midE[1]); }
            if (conS) { ctx.moveTo(pcx, pcy); ctx.lineTo(midS[0], midS[1]); }
            if (conW) { ctx.moveTo(pcx, pcy); ctx.lineTo(midW[0], midW[1]); }
            ctx.stroke();

            // Subtle dashed yellow lane stripe ONLY on straight / 2-way road segments (clean intersections!)
            const isStraightNS = conN && conS && !conE && !conW;
            const isStraightEW = conE && conW && !conN && !conS;
            if (isStraightNS || isStraightEW) {
              ctx.strokeStyle = isHwy ? '#ebd05a' : '#c9bc78';
              ctx.lineWidth = Math.max(0.8, tileW * 0.024);
              ctx.setLineDash([Math.max(2, tileW * 0.09), Math.max(2, tileW * 0.09)]);
              ctx.beginPath();
              if (isStraightNS) {
                ctx.moveTo(midN[0], midN[1]);
                ctx.lineTo(midS[0], midS[1]);
              } else {
                ctx.moveTo(midW[0], midW[1]);
                ctx.lineTo(midE[0], midE[1]);
              }
              ctx.stroke();
              ctx.setLineDash([]);
            } else if (conCount === 3 || conCount === 4) {
              // Subtle SC2K white intersection dot/stop-mark instead of noisy yellow X
              ctx.fillStyle = 'rgba(215, 220, 224, 0.35)';
              ctx.fillRect(pcx - 1, pcy - 1, 2, 2);
            }
          }
        }

        // Park trees (classic SC2K crisp pixel foliage clusters)
        if (surf === SURFACE_PARK && !xrayMode && ((tx * 7 + ty * 13) % 3 !== 0)) {
          const treeH = tileH * 0.58;
          ctx.fillStyle = '#4c3824';
          ctx.fillRect(pcx - 1, pcy - treeH * 0.4, 2, treeH * 0.5);
          ctx.fillStyle = '#2d6828';
          ctx.beginPath();
          ctx.arc(pcx, pcy - treeH * 0.55, tileW * 0.12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#4a9036';
          ctx.beginPath();
          ctx.arc(pcx - tileW * 0.03, pcy - treeH * 0.65, tileW * 0.08, 0, Math.PI * 2);
          ctx.fill();
        }

        // Isometric SC2K Building Sprite (supports unified 2x2 landmarks + 12 architectural archetypes!)
        const bId = city.buildingAt[tileIdx];
        const mergeState = bldgMerge[ry * N + rx];
        if (bId > 0 && !xrayMode && mergeState !== 1) {
          const b = city.buildings[bId - 1];
          if (b) {
            const lerpPt = (a: [number, number], bPt: [number, number], t: number): [number, number] => [
              a[0] + (bPt[0] - a[0]) * t,
              a[1] + (bPt[1] - a[1]) * t,
            ];
            if (mergeState === 2 && rx > 0 && ry > 0) {
              // Unified 2x2 skyscraper footprint spanning [rx-1..rx+1] x [ry-1..ry+1]
              const qTL = project(rx - 1, ry - 1, getCornerElev(rx - 1, ry - 1));
              const qTR = project(rx + 1, ry - 1, getCornerElev(rx + 1, ry - 1));
              const qBR = project(rx + 1, ry + 1, getCornerElev(rx + 1, ry + 1));
              const qBL = project(rx - 1, ry + 1, getCornerElev(rx - 1, ry + 1));
              const qCenter: [number, number] = [
                (qTL[0] + qTR[0] + qBR[0] + qBL[0]) * 0.25,
                (qTL[1] + qTR[1] + qBR[1] + qBL[1]) * 0.25,
              ];
              const inset2 = 0.08;
              drawSc2kBuilding(
                b,
                lerpPt(qTL, qCenter, inset2),
                lerpPt(qTR, qCenter, inset2),
                lerpPt(qBR, qCenter, inset2),
                lerpPt(qBL, qCenter, inset2),
                true
              );
            } else {
              const inset1 = 0.13;
              const center1: [number, number] = [pcx, pcy];
              drawSc2kBuilding(
                b,
                lerpPt(pTL, center1, inset1),
                lerpPt(pTR, center1, inset1),
                lerpPt(pBR, center1, inset1),
                lerpPt(pBL, center1, inset1),
                false
              );
            }
          }
        }

        // Selected query highlight diamond
        if (queryInfo && queryInfo.gx === tx && queryInfo.gy === ty) {
          ctx.strokeStyle = '#ffec3d';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(pTL[0], pTL[1]);
          ctx.lineTo(pTR[0], pTR[1]);
          ctx.lineTo(pBR[0], pBR[1]);
          ctx.lineTo(pBL[0], pBL[1]);
          ctx.closePath();
          ctx.stroke();
        }

        // Front cutaway earth cliffs along outer edge
        if (ry === N - 1) drawSkirt(pBL, pBR, '#6e4e34');
        if (rx === N - 1) drawSkirt(pBR, pTR, '#4d3522');
      }
    }

    // Draw OSM neighborhood/street signs hovering cleanly above the isometric terrain
    // (strictly avoiding left toolbar, bottom-right minimap, top-right query box, and overlapping signs)
    const sc2kFont = resolveComputerFont(displayMode, resolutionMode);
    const signFontPx = sc2kFont?.fontSizePx ?? 10;
    const plaqueH = Math.max(14, signFontPx + 4);
    ctx.font = sc2kFont ? getComputerCanvasFontSpec(sc2kFont) : 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placedSignBoxes: Array<[number, number, number, number]> = [];
    for (const lbl of city.world.labels) {
      if (placedSignBoxes.length >= 8) break;
      const gx = ((lbl.x + city.world.radiusM) / (city.world.radiusM * 2)) * N;
      const gy = ((city.world.radiusM - lbl.y) / (city.world.radiusM * 2)) * N;
      if (gx < 2 || gx > N - 2 || gy < 2 || gy > N - 2) continue;
      const [rx, ry] = rotateTileCoord(Math.floor(gx), Math.floor(gy), N, rot);
      const lvl = getCornerElev(rx, ry);
      const [sx, sy] = project(rx + 0.5, ry + 0.5, lvl + 2.5);
      const text = lbl.name.toUpperCase().slice(0, 22);
      const tw = Math.ceil(ctx.measureText(text).width) + 10;
      const x0 = Math.round(sx - tw * 0.5);
      const y0 = Math.round(sy - plaqueH * 0.5);
      const x1 = x0 + tw;
      const y1 = y0 + plaqueH;
      if (x0 < 12 || x1 > w - 12 || y0 < 48 || y1 > h - 18) continue;
      // Avoid left SC2K tool palette
      if (x0 < 118 && y0 < 340) continue;
      // Avoid bottom-right CITY MAP minimap frame
      if (x1 > w - 172 && y1 > h - 178) continue;
      // Avoid top-right TILE QUERY dialog when open
      if (queryInfo && x1 > w - 260 && y0 < 192) continue;
      let overlaps = false;
      for (const [bx0, by0, bx1, by1] of placedSignBoxes) {
        if (x0 < bx1 + 8 && x1 > bx0 - 8 && y0 < by1 + 6 && y1 > by0 - 6) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      placedSignBoxes.push([x0, y0, x1, y1]);

      // Classic SC2K sign plaque with hard 2px shadow
      ctx.fillStyle = 'rgba(18, 26, 22, 0.45)';
      ctx.fillRect(x0 + 2, y0 + 2, tw, plaqueH);
      ctx.fillStyle = 'rgba(246, 240, 214, 0.94)';
      ctx.fillRect(x0, y0, tw, plaqueH);
      ctx.strokeStyle = '#2d3b32';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, tw - 1, plaqueH - 1);
      ctx.fillStyle = '#18241d';
      ctx.fillText(text, Math.round(sx), Math.round(y0 + plaqueH * 0.5));
    }

    ctx.restore();
  }, [displayMode, getIsoProjector, queryInfo, resolutionMode, showContours, xrayMode]);

  useEffect(() => {
    drawCity();
    const onResize = () => drawCity();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [drawCity, renderTick]);

  // Pan, zoom, keyboard, and SC2K tile Query interactions (rAF-throttled for smooth 60fps panning)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let panRafId = 0;
    const scheduleDraw = () => {
      if (panRafId) return;
      panRafId = window.requestAnimationFrame(() => {
        panRafId = 0;
        drawCity();
      });
    };

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
    };

    const onMove = (e: MouseEvent) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (tool === 'pan' || moved) {
        camRef.current.panX += dx;
        camRef.current.panY += dy;
        startX = e.clientX;
        startY = e.clientY;
        scheduleDraw();
      }
    };

    const onUp = (e: MouseEvent) => {
      const wasClick = dragging && !moved;
      dragging = false;
      if (wasClick && tool === 'query' && cityRef.current) {
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const city = cityRef.current;
        const N = city.size;
        const rot = camRef.current.rot;
        const { project } = getIsoProjector(rect.width, rect.height, N);

        // Find nearest tile center to click
        let bestDist = Infinity;
        let bestTx = 0;
        let bestTy = 0;
        for (let rx = 0; rx < N; rx++) {
          for (let ry = 0; ry < N; ry++) {
            const [cx, cy] = rotateCornerCoord(rx, ry, N, rot);
            const lvl = city.corners[cy * (N + 1) + cx];
            const [px, py] = project(rx + 0.5, ry + 0.5, lvl);
            const d = Math.hypot(px - sx, py - sy);
            if (d < bestDist) {
              bestDist = d;
              const [tx, ty] = unrotateTileCoord(rx, ry, N, rot);
              bestTx = tx;
              bestTy = ty;
            }
          }
        }

        const idx = bestTy * N + bestTx;
        const bId = city.buildingAt[idx];
        const b = bId > 0 ? city.buildings[bId - 1] : null;
        const s = city.surf[idx];
        const mx = -city.world.radiusM + ((bestTx + 0.5) / N) * (city.world.radiusM * 2);
        const my = city.world.radiusM - ((bestTy + 0.5) / N) * (city.world.radiusM * 2);
        const relH = city.world.sampleRelHeight(mx, my);
        const hx = city.world.sampleRelHeight(mx + 5, my) - city.world.sampleRelHeight(mx - 5, my);
        const hy = city.world.sampleRelHeight(mx, my + 5) - city.world.sampleRelHeight(mx, my - 5);
        const slopeDeg = Math.round((Math.atan(Math.hypot(hx / 10, hy / 10)) * 180) / Math.PI);

        const zoneLabel = b
          ? ZONE_PALETTES[b.zone].label
          : s === SURFACE_WATER
            ? 'Water'
            : s === SURFACE_HIGHWAY
              ? 'Highway'
              : s === SURFACE_ROAD_MAJOR || s === SURFACE_ROAD_MINOR
                ? 'Road'
                : s === SURFACE_RAIL
                  ? 'Rail'
                  : s === SURFACE_PARK
                    ? 'Parkland'
                    : 'Open Land';

        setQueryInfo({
          gx: bestTx,
          gy: bestTy,
          title: b?.name || zoneLabel,
          zone: zoneLabel,
          elevM: Math.round(city.baseElev + relH),
          slopeDeg,
          heightM: b ? Math.round(b.height) : undefined,
        });
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camRef.current.zoom = Math.max(0.5, Math.min(2.2, camRef.current.zoom * factor));
      setZoomUi(Number(camRef.current.zoom.toFixed(2)));
      scheduleDraw();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (document.querySelector('.drawer')) return;
      const step = 36;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onExit();
        return;
      }
      if (e.key === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); e.stopPropagation(); camRef.current.panX += step; scheduleDraw(); }
      else if (e.key === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); e.stopPropagation(); camRef.current.panX -= step; scheduleDraw(); }
      else if (e.key === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); e.stopPropagation(); camRef.current.panY += step; scheduleDraw(); }
      else if (e.key === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); e.stopPropagation(); camRef.current.panY -= step; scheduleDraw(); }
      else if (e.code === 'KeyQ') {
        e.preventDefault();
        e.stopPropagation();
        camRef.current.rot = (camRef.current.rot + 3) & 3;
        setRotDeg(camRef.current.rot * 90);
        scheduleDraw();
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        camRef.current.rot = (camRef.current.rot + 1) & 3;
        setRotDeg(camRef.current.rot * 90);
        scheduleDraw();
      }
    };

    let touchDragging = false;
    let touchMoved = false;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchLastX = 0;
    let touchLastY = 0;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        touchDragging = false;
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        pinchStartZoom = camRef.current.zoom;
        return;
      }
      if (e.touches.length !== 1) return;
      touchDragging = true;
      touchMoved = false;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchLastX = touchStartX;
      touchLastY = touchStartY;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const nextZoom = Math.max(0.5, Math.min(2.2, pinchStartZoom * (dist / pinchStartDist)));
        camRef.current.zoom = nextZoom;
        setZoomUi(Number(nextZoom.toFixed(2)));
        scheduleDraw();
        return;
      }
      if (!touchDragging || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 6) {
        touchMoved = true;
      }
      camRef.current.panX += t.clientX - touchLastX;
      camRef.current.panY += t.clientY - touchLastY;
      touchLastX = t.clientX;
      touchLastY = t.clientY;
      scheduleDraw();
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (touchDragging && !touchMoved && tool === 'query' && e.changedTouches[0]) {
        const ct = e.changedTouches[0];
        onUp({ clientX: ct.clientX, clientY: ct.clientY } as MouseEvent);
      }
      touchDragging = false;
      if (e.touches.length < 2) pinchStartDist = 0;
    };

    canvas.addEventListener('mousedown', onDown);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    canvas.addEventListener('touchend', onTouchEnd);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(panRafId);
      canvas.removeEventListener('mousedown', onDown);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [drawCity, getIsoProjector, onExit, tool]);

  const handleRotate = (delta: number) => {
    camRef.current.rot = (camRef.current.rot + delta + 4) & 3;
    setRotDeg(camRef.current.rot * 90);
    setRenderTick((t) => t + 1);
  };

  const handleZoom = (mult: number) => {
    camRef.current.zoom = Math.max(0.5, Math.min(2.2, camRef.current.zoom * mult));
    setZoomUi(Number(camRef.current.zoom.toFixed(2)));
    setRenderTick((t) => t + 1);
  };

  const handleLoadPanCenter = () => {
    const city = cityRef.current;
    if (!city) return;
    // Invert current isometric pan offset back into world meters so SURVEY loads the panned neighborhood
    const cam = camRef.current;
    const tileW = 46 * cam.zoom;
    const tileH = 23 * cam.zoom;
    const dx = -cam.panX / tileW - cam.panY / tileH;
    const dy = cam.panX / tileW - cam.panY / tileH;
    const N = city.size;
    const rx = Math.max(0, Math.min(N - 1, Math.round(N * 0.5 + dx)));
    const ry = Math.max(0, Math.min(N - 1, Math.round(N * 0.5 + dy)));
    const [tx, ty] = unrotateTileCoord(rx, ry, N, cam.rot);
    const tileM = (city.world.radiusM * 2) / N;
    const localX = -city.world.radiusM + (tx + 0.5) * tileM;
    const localY = city.world.radiusM - (ty + 0.5) * tileM;
    const [lng, lat] = city.world.localToLngLat(localX, localY);
    onMoveCenter?.(lng, lat, rotDeg);
    void loadCityAt(lng, lat);
  };

  return (
    <div className="game-mode-root sc2k-mode">
      <canvas ref={canvasRef} className="sc2k-canvas" style={{ cursor: tool === 'query' ? 'help' : 'grab' }} />

      {/* Classic SimCity 2000 Title Bar */}
      <div className="sc2k-titlebar">
        <button type="button" className="sc2k-btn" onClick={onOpenMenu}>
          MENU
        </button>
        <span className="sc2k-city-title">
          ISO CITY 94 · {cityHeader.name} · JAN 1996 · POP {cityHeader.pop.toLocaleString()} · $20,000 · {cityHeader.elevRange}
        </span>
        <div className="sc2k-title-actions">
          <button type="button" className="sc2k-btn" onClick={handleLoadPanCenter}>
            SURVEY
          </button>
          <button type="button" className="sc2k-btn" onClick={onExit}>
            EXIT 2D
          </button>
        </div>
      </div>

      {/* Classic SC2K Floating Tool Palette */}
      <div className="sc2k-toolbar" role="toolbar" aria-label="Iso City Tools">
        <button
          type="button"
          className={`sc2k-tool${tool === 'pan' ? ' active' : ''}`}
          aria-pressed={tool === 'pan'}
          onClick={() => setTool('pan')}
          title="Pan city"
        >
          PAN
        </button>
        <button
          type="button"
          className={`sc2k-tool${tool === 'query' ? ' active' : ''}`}
          aria-pressed={tool === 'query'}
          onClick={() => setTool('query')}
          title="Query tile elevation & OSM info"
        >
          QUERY ?
        </button>
        <button type="button" className="sc2k-tool" onClick={() => handleZoom(1.25)} title="Zoom in">
          ZOOM +
        </button>
        <button type="button" className="sc2k-tool" onClick={() => handleZoom(0.8)} title="Zoom out">
          ZOOM -
        </button>
        <button type="button" className="sc2k-tool" onClick={() => handleRotate(-1)} title="Rotate 90° CCW">
          ROT ↺
        </button>
        <button type="button" className="sc2k-tool" onClick={() => handleRotate(1)} title="Rotate 90° CW">
          ROT ↻
        </button>
        <button
          type="button"
          className={`sc2k-tool${showContours ? ' active' : ''}`}
          aria-pressed={showContours}
          onClick={() => setShowContours((v) => !v)}
          title="Highlight terrain elevation slopes"
        >
          SLOPES
        </button>
        <button
          type="button"
          className={`sc2k-tool${xrayMode ? ' active' : ''}`}
          aria-pressed={xrayMode}
          onClick={() => setXrayMode((v) => !v)}
          title="Hide buildings to inspect terrain & roads"
        >
          FLAT
        </button>
        <div className="sc2k-tool-meta">
          {rotDeg}° · {Math.round(zoomUi * 100)}%
        </div>
      </div>

      {/* SC2K Tile Query Dialog */}
      {queryInfo && (
        <div className="sc2k-query-box">
          <div className="sc2k-query-head">
            <span>TILE QUERY ({queryInfo.gx}, {queryInfo.gy})</span>
            <button type="button" className="sc2k-btn" onClick={() => setQueryInfo(null)}>
              ×
            </button>
          </div>
          <div className="sc2k-query-body">
            <div><strong>{queryInfo.title}</strong></div>
            <div>ZONE: {queryInfo.zone}</div>
            <div>ELEV: {queryInfo.elevM}m (3DEP)</div>
            <div>SLOPE: {queryInfo.slopeDeg}°</div>
            {queryInfo.heightM !== undefined && <div>HEIGHT: {queryInfo.heightM}m</div>}
          </div>
        </div>
      )}

      {/* Iso City Touch D-pad with continuous pan hold (scoped to component ref, cleaned on unmount) */}
      <TouchGamePad
        onKeyState={(code, down) => {
          const timers = holdTimersRef.current;
          const prev = timers.get(code);
          if (prev !== undefined) {
            window.clearInterval(prev);
            timers.delete(code);
          }
          if (down) {
            const fire = () => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
            fire();
            if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD') {
              timers.set(code, window.setInterval(fire, 65));
            }
          }
        }}
        actions={[
          { label: 'ROT ↺', code: 'KeyQ' },
          { label: 'ROT ↻', code: 'KeyE' },
        ]}
      />

      <div className="sc2k-minimap-frame">
        <div className="sc2k-minimap-head">CITY MAP ({cityHeader.buildings} BLDG)</div>
        <canvas ref={minimapRef} className="sc2k-minimap-canvas" />
      </div>

      {status && (
        <div className="game-overlay-status" role="status">
          <div>{status}</div>
          <div className="game-overlay-hint">DRAG TO PAN · WHEEL ZOOM · Q/E ROTATE 90° · QUERY ? FOR 3DEP/OSM INFO</div>
        </div>
      )}

      <div className="game-attribution">© OpenStreetMap · © OpenMapTiles · OpenFreeMap · AWS/USGS Terrain</div>
    </div>
  );
}
