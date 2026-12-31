import { useCallback, useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { getComputerCanvasFontSpec, resolveComputerFont } from '../lib/int10hFonts';
import { getFramebufferMetrics, getVirtualScreenMetrics } from '../lib/mapStyles';
import type { DisplayMode, ResolutionMode } from '../types/map';
import { TouchGamePad } from './TouchGamePad';
import { slopeDegreesToCalTopoRgba } from '../lib/elevation';
import {
  extractOsmWorld,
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

interface Sc2kTreeCluster {
  x: number;
  y: number;
  baseZ: number;
  seed: number;
}

interface Sc2kVehicle {
  points: Array<[number, number]>;
  segLengths: number[];
  totalLen: number;
  offset: number;
  speedMps: number;
  elevated: boolean;
  color: string;
}

interface Sc2kCity {
  size: number;
  corners: Int16Array; // (size+1)*(size+1) classic SC2K integer elevation tiers
  minElevLevel: number;
  maxElevLevel: number;
  popEstimate: number;
  rci: { r: number; c: number; i: number };
  cityName: string;
  baseElev: number;
  world: OsmWorldData;
  trees: Sc2kTreeCluster[];
  vehicles: Sc2kVehicle[];
}

interface QueryResult {
  buildingId?: number;
  x: number;
  y: number;
  title: string;
  zone: string;
  elevM: number;
  slopeDeg: number;
  heightM?: number;
  areaM2?: number;
  floors?: number;
}

const TILE_GRID = 64;
const SURVEY_RADIUS_M = 520; // 1.04 km x 1.04 km recognizable city section
const ELEV_METERS_PER_LEVEL = 4.0;
const BASE_TILE_W = 36;
const BASE_TILE_H = 18;
const ELEV_PX_PER_LEVEL = 10;

const ZONE_LABELS: Record<BuildingZone, string> = {
  res: 'Residential',
  com: 'Commercial',
  ind: 'Industrial',
  civic: 'Civic',
};

interface Sc2kArchStyle {
  sun: string;
  mid: string;
  shade: string;
  roof: string;
  roofShade: string;
  winLit: string;
  winDark: string;
  kind: 'artdeco' | 'glass' | 'granite' | 'obsidian' | 'brick' | 'stucco' | 'house' | 'factory' | 'warehouse' | 'civic';
}

const COM_ARCH: readonly Sc2kArchStyle[] = [
  { sun: '#e4d8c0', mid: '#c6b89e', shade: '#92856e', roof: '#cdc3ac', roofShade: '#9e9580', winLit: '#fff2b0', winDark: '#4f4a3f', kind: 'artdeco' },
  { sun: '#6ca4bc', mid: '#4e839b', shade: '#2f5a70', roof: '#8a9ca6', roofShade: '#60727c', winLit: '#d4f6ff', winDark: '#1f4152', kind: 'glass' },
  { sun: '#c99b84', mid: '#ab7d68', shade: '#7b5444', roof: '#b59282', roofShade: '#846558', winLit: '#ffe9a8', winDark: '#473026', kind: 'granite' },
  { sun: '#a2b8cc', mid: '#8098ae', shade: '#556c82', roof: '#bcc6d0', roofShade: '#8894a0', winLit: '#e6f6ff', winDark: '#35485c', kind: 'glass' },
  { sun: '#727e8c', mid: '#56616e', shade: '#38404a', roof: '#858e98', roofShade: '#5d656e', winLit: '#ffd872', winDark: '#232830', kind: 'obsidian' },
];

const RES_ARCH: readonly Sc2kArchStyle[] = [
  { sun: '#c87c60', mid: '#aa624a', shade: '#7a4230', roof: '#8e4c3a', roofShade: '#5e3024', winLit: '#ffec9e', winDark: '#42261e', kind: 'brick' },
  { sun: '#e4d9c3', mid: '#c6baa2', shade: '#948872', roof: '#a86a52', roofShade: '#764634', winLit: '#fff0b2', winDark: '#524b3e', kind: 'stucco' },
  { sun: '#d6be96', mid: '#b89f78', shade: '#877250', roof: '#9c4c38', roofShade: '#683022', winLit: '#ffea98', winDark: '#473b2c', kind: 'house' },
  { sun: '#b8c4a8', mid: '#98a688', shade: '#6b785e', roof: '#64625e', roofShade: '#42403d', winLit: '#fff2ba', winDark: '#3c4536', kind: 'house' },
];

const IND_ARCH: readonly Sc2kArchStyle[] = [
  { sun: '#b2a48c', mid: '#948670', shade: '#6a5e4c', roof: '#868a8e', roofShade: '#5e6266', winLit: '#e8cc7c', winDark: '#3a352e', kind: 'factory' },
  { sun: '#b68a68', mid: '#966e4f', shade: '#6a4b34', roof: '#7a756c', roofShade: '#524e48', winLit: '#e8ca78', winDark: '#38281c', kind: 'warehouse' },
];

const CIVIC_ARCH: readonly Sc2kArchStyle[] = [
  { sun: '#ebe6d8', mid: '#cfc9ba', shade: '#9c9688', roof: '#4e8e7a', roofShade: '#346656', winLit: '#fff4c4', winDark: '#4e524c', kind: 'civic' },
  { sun: '#dce2e6', mid: '#bcc4ca', shade: '#8a949c', roof: '#5282a8', roofShade: '#385d7a', winLit: '#daf2ff', winDark: '#3a4c5c', kind: 'civic' },
];

function pickArchStyle(b: WorldBuilding): Sc2kArchStyle {
  const h = (b.id * 2654435761) >>> 0;
  if (b.zone === 'civic') return CIVIC_ARCH[h % CIVIC_ARCH.length];
  if (b.zone === 'ind') return IND_ARCH[h % IND_ARCH.length];
  if (b.zone === 'res') {
    if (b.height >= 13 || b.areaM2 >= 260) return RES_ARCH[h % 2];
    return RES_ARCH[2 + (h % 2)];
  }
  if (b.height < 13 && (h & 3) === 0) return RES_ARCH[0];
  return COM_ARCH[h % COM_ARCH.length];
}

function pointInRing(px: number, py: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function buildSc2kCity(world: OsmWorldData): Sc2kCity {
  const N = TILE_GRID;
  const corners = new Int16Array((N + 1) * (N + 1));
  const rawLevels = new Float32Array((N + 1) * (N + 1));
  let minRaw = Infinity;

  for (let cy = 0; cy <= N; cy++) {
    const my = world.radiusM - (cy / N) * (world.radiusM * 2);
    for (let cx = 0; cx <= N; cx++) {
      const mx = -world.radiusM + (cx / N) * (world.radiusM * 2);
      const lvl = world.sampleRelHeight(mx, my) / ELEV_METERS_PER_LEVEL;
      rawLevels[cy * (N + 1) + cx] = lvl;
      if (lvl < minRaw) minRaw = lvl;
    }
  }

  const shift = 1 - Math.floor(minRaw);
  for (let i = 0; i < corners.length; i++) {
    corners[i] = Math.max(1, Math.min(18, Math.round(rawLevels[i] + shift)));
  }

  // Classic SC2K terrain rule: adjacent tile corners differ by at most 1 elevation tier
  for (let pass = 0; pass < 16; pass++) {
    let changed = false;
    for (let cy = 0; cy <= N; cy++) {
      for (let cx = 0; cx <= N; cx++) {
        const idx = cy * (N + 1) + cx;
        let v = corners[idx];
        const minN = Math.min(
          cx > 0 ? corners[idx - 1] : v,
          cx < N ? corners[idx + 1] : v,
          cy > 0 ? corners[idx - (N + 1)] : v,
          cy < N ? corners[idx + (N + 1)] : v
        );
        if (v > minN + 1) {
          v = minN + 1;
          corners[idx] = v;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  let minElevLevel = 99;
  let maxElevLevel = 0;
  for (let i = 0; i < corners.length; i++) {
    if (corners[i] < minElevLevel) minElevLevel = corners[i];
    if (corners[i] > maxElevLevel) maxElevLevel = corners[i];
  }

  // Seed lush SC2K tree clusters inside real OSM park tiles (never on roads, water, or buildings)
  const trees: Sc2kTreeCluster[] = [];
  for (let ty = 0; ty < N; ty++) {
    const my = world.radiusM - ((ty + 0.5) / N) * (world.radiusM * 2);
    for (let tx = 0; tx < N; tx++) {
      const mx = -world.radiusM + ((tx + 0.5) / N) * (world.radiusM * 2);
      const s = world.sampleSurface(mx, my);
      if (s !== SURFACE_PARK) continue;
      const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
      if (hash % 5 === 0) continue; // Keep occasional open grassy meadows
      const jx = (((hash & 255) / 255) - 0.5) * 8;
      const jy = ((((hash >> 8) & 255) / 255) - 0.5) * 8;
      const x = mx + jx;
      const y = my + jy;
      if (world.sampleSurface(x, y) !== SURFACE_PARK) continue;
      trees.push({ x, y, baseZ: world.sampleRelHeight(x, y), seed: hash });
    }
  }

  // Build deterministic SC2K pixel traffic along real OSM highways & arterial streets
  const vehicles: Sc2kVehicle[] = [];
  const carColors = ['#e03828', '#f2d038', '#3884e0', '#eef0f2', '#e88830', '#48b868'];
  for (let i = 0; i < world.polylines.length && vehicles.length < 72; i++) {
    const pl = world.polylines[i];
    if (pl.kind !== 'highway' && pl.kind !== 'major') continue;
    if (pl.points.length < 2) continue;
    const segLengths: number[] = [];
    let totalLen = 0;
    for (let k = 0; k < pl.points.length - 1; k++) {
      const d = Math.hypot(pl.points[k + 1][0] - pl.points[k][0], pl.points[k + 1][1] - pl.points[k][1]);
      segLengths.push(d);
      totalLen += d;
    }
    if (totalLen < 45) continue;
    const count = pl.kind === 'highway' ? Math.min(3, Math.floor(totalLen / 110) + 1) : 1;
    for (let c = 0; c < count && vehicles.length < 72; c++) {
      vehicles.push({
        points: pl.points,
        segLengths,
        totalLen,
        offset: ((i * 37 + c * 71) % 100) / 100,
        speedMps: pl.kind === 'highway' ? 24 : 13,
        elevated: pl.kind === 'highway',
        color: carColors[(i + c * 3) % carColors.length],
      });
    }
  }

  // Compute real population & R/C/I demand mix from OSM building footprints & floors
  let floorAreaSum = 0;
  let rSum = 0;
  let cSum = 0;
  let iSum = 0;
  for (const b of world.buildings) {
    const floors = Math.max(1, Math.round(b.height / 3.4));
    const gfa = b.areaM2 * floors;
    floorAreaSum += gfa;
    if (b.zone === 'res') rSum += gfa;
    else if (b.zone === 'com' || b.zone === 'civic') cSum += gfa;
    else iSum += gfa;
  }
  const totalZone = Math.max(1, rSum + cSum + iSum);
  const popEstimate = Math.max(250, Math.round(floorAreaSum * 0.042));
  const cityName =
    world.labels.find((l) => l.kind === 'place')?.name ||
    world.labels.find((l) => l.kind === 'station')?.name ||
    'New Bitmaps';

  return {
    size: N,
    corners,
    minElevLevel,
    maxElevLevel,
    popEstimate,
    rci: {
      r: Math.max(0.18, Math.min(1, (rSum / totalZone) * 1.45 + 0.15)),
      c: Math.max(0.18, Math.min(1, (cSum / totalZone) * 1.45 + 0.15)),
      i: Math.max(0.14, Math.min(1, (iSum / totalZone) * 2.2 + 0.2)),
    },
    cityName,
    baseElev: world.baseElev,
    world,
    trees,
    vehicles,
  };
}

function rotateContinuous(ux: number, uy: number, N: number, rot: number): [number, number] {
  switch (rot & 3) {
    case 1: return [N - uy, ux];
    case 2: return [N - ux, N - uy];
    case 3: return [uy, N - ux];
    default: return [ux, uy];
  }
}

function unrotateContinuous(rx: number, ry: number, N: number, rot: number): [number, number] {
  switch (rot & 3) {
    case 1: return [ry, N - rx];
    case 2: return [N - rx, N - ry];
    case 3: return [N - ry, rx];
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
  const simTimeRef = useRef(0);

  useEffect(() => {
    const timers = holdTimersRef.current;
    return () => {
      for (const id of timers.values()) window.clearInterval(id);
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
    zoom: 1.25, // Fills screen edge-to-edge with wide urban skyline like real SC2K
    rot: 0,
  });

  const [tool, setTool] = useState<'pan' | 'query'>('pan');
  const [showContours, setShowContours] = useState(false);
  const [xrayMode, setXrayMode] = useState(false);
  const [rotDeg, setRotDeg] = useState(0);
  const [zoomUi, setZoomUi] = useState(1.25);
  const [status, setStatus] = useState('Surveying OSM city & DEM terrain...');
  const [queryInfo, setQueryInfo] = useState<QueryResult | null>(null);
  const [cityHeader, setCityHeader] = useState({
    name: 'New Bitmaps',
    pop: 0,
    elevRange: '0m',
    buildings: 0,
    rci: { r: 0.6, c: 0.7, i: 0.4 },
  });
  const [renderTick, setRenderTick] = useState(0);

  const getIsoProjector = useCallback((width: number, height: number, size: number) => {
    const cam = camRef.current;
    const tileW = BASE_TILE_W * cam.zoom;
    const tileH = BASE_TILE_H * cam.zoom;
    const elevH = ELEV_PX_PER_LEVEL * cam.zoom;
    const centerX = width * 0.5 + cam.panX;
    const centerY = height * 0.52 + cam.panY;
    const halfN = size * 0.5;
    const rot = cam.rot;

    const projectGrid = (rx: number, ry: number, elevLvl: number): [number, number] => {
      const dx = rx - halfN;
      const dy = ry - halfN;
      return [
        centerX + (dx - dy) * (tileW * 0.5),
        centerY + (dx + dy) * (tileH * 0.5) - (elevLvl - 1) * elevH,
      ];
    };

    const projectWorld = (
      xM: number,
      yM: number,
      relElevM: number,
      radiusM: number,
      elevShift: number
    ): [number, number] => {
      const ux = ((xM + radiusM) / (radiusM * 2)) * size;
      const uy = ((radiusM - yM) / (radiusM * 2)) * size;
      const [rx, ry] = rotateContinuous(ux, uy, size, rot);
      const lvl = relElevM / ELEV_METERS_PER_LEVEL + elevShift;
      return projectGrid(rx, ry, lvl);
    };

    return { tileW, tileH, elevH, projectGrid, projectWorld, centerX, centerY, halfN };
  }, []);

  const drawMinimap = useCallback(() => {
    const mm = minimapRef.current;
    const city = cityRef.current;
    if (!mm || !city) return;
    const mctx = mm.getContext('2d');
    if (!mctx) return;
    const ms = 120;
    if (mm.width !== ms || mm.height !== ms) {
      mm.width = ms;
      mm.height = ms;
    }

    const N = city.world.gridSize;
    const rot = camRef.current.rot;
    const img = mctx.createImageData(ms, ms);
    const u32 = new Uint32Array(img.data.buffer);
    const isRoadM = (s: number) =>
      s === SURFACE_ROAD_MINOR || s === SURFACE_ROAD_MAJOR || s === SURFACE_HIGHWAY;

    for (let py = 0; py < ms; py++) {
      const ry = (py / ms) * N;
      const rowOff = py * ms;
      for (let px = 0; px < ms; px++) {
        const rx = (px / ms) * N;
        const [ux, uy] = unrotateContinuous(rx, ry, N, rot);
        const gx = Math.max(0, Math.min(N - 1, Math.floor(ux)));
        const gy = Math.max(0, Math.min(N - 1, Math.floor(uy)));
        const idx = gy * N + gx;
        const s = city.world.surfaceGrid[idx];
        const bId = city.world.buildingGrid[idx];
        // ABGR little-endian packed colors matching warm SC2K minimap
        let col = 0xff6da1bf; // warm SC2K tan #bfa16d
        if (s === SURFACE_WATER) col = 0xff964c1a; // deep cobalt water #1a4c96
        else if (bId > 0) {
          const z = city.world.buildings[bId - 1]?.zone;
          col =
            z === 'com'
              ? 0xfff8a858 // Commercial bright blue #58a8f8
              : z === 'ind'
                ? 0xff38c4e0 // Industrial gold #e0c438
                : z === 'civic'
                  ? 0xfff0ece4 // Civic ivory
                  : 0xff44a844; // Residential green #44a844
        } else if (isRoadM(s)) col = 0xff3c3a38;
        else if (s === SURFACE_RAIL) col = 0xff44586e;
        else if (s === SURFACE_PARK) col = 0xff3a8e4e;
        u32[rowOff + px] = col;
      }
    }
    mctx.putImageData(img, 0, 0);

    // Draw live white camera viewport indicator box on minimap
    const { w, h } = cachedSizeRef.current;
    const cam = camRef.current;
    const tileW = BASE_TILE_W * cam.zoom;
    const tileH = BASE_TILE_H * cam.zoom;
    const dxCenter = -cam.panX / tileW - cam.panY / tileH;
    const dyCenter = cam.panX / tileW - cam.panY / tileH;
    const rxCenter = city.size * 0.5 + dxCenter;
    const ryCenter = city.size * 0.5 + dyCenter;
    const spanX = (w / tileW) * 0.65;
    const spanY = (h / tileH) * 0.65;
    const mx = (rxCenter / city.size) * ms;
    const my = (ryCenter / city.size) * ms;
    const mw = Math.max(8, (spanX / city.size) * ms);
    const mh = Math.max(8, (spanY / city.size) * ms);
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.5;
    mctx.strokeRect(
      Math.max(1, Math.min(ms - mw - 1, mx - mw * 0.5)),
      Math.max(1, Math.min(ms - mh - 1, my - mh * 0.5)),
      Math.min(ms - 2, mw),
      Math.min(ms - 2, mh)
    );
  }, []);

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
          radiusM: SURVEY_RADIUS_M,
          gridSize: 128,
          maxBuildings: 900,
          targetZoom: 14.5,
        });
        const city = buildSc2kCity(world);
        cityRef.current = city;
        camRef.current.panX = 0;
        camRef.current.panY = 0;

        const minM = Math.round(world.baseElev + (city.minElevLevel - 1) * ELEV_METERS_PER_LEVEL);
        const maxM = Math.round(world.baseElev + (city.maxElevLevel - 1) * ELEV_METERS_PER_LEVEL);
        setCityHeader({
          name: city.cityName,
          pop: city.popEstimate,
          elevRange: `${minM}–${maxM}m`,
          buildings: world.buildings.length,
          rci: city.rci,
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

  // Main Map-Accurate SimCity 2000 SVGA Isometric Renderer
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

    // Classic SimCity 2000 dark void backdrop (visible only when zoomed far out)
    ctx.fillStyle = '#0e1722';
    ctx.fillRect(0, 0, w, h);

    if (!city) {
      ctx.restore();
      return;
    }

    const N = city.size;
    const cam = camRef.current;
    const rot = cam.rot;
    const radiusM = city.world.radiusM;
    const { tileW, tileH, elevH, projectGrid, projectWorld } = getIsoProjector(w, h, N);
    const pxPerMeterH = (ELEV_PX_PER_LEVEL / ELEV_METERS_PER_LEVEL) * cam.zoom * 0.92;

    const getCornerElev = (rx: number, ry: number): number => {
      const [cx, cy] = rotateCornerCoord(rx, ry, N, rot);
      return city.corners[cy * (N + 1) + cx];
    };

    // Estimate exact elevation shift so vector layers align seamlessly with tiled corners
    const sampleGridElevLevel = (xM: number, yM: number): number => {
      const ux = Math.max(0, Math.min(N, ((xM + radiusM) / (radiusM * 2)) * N));
      const uy = Math.max(0, Math.min(N, ((radiusM - yM) / (radiusM * 2)) * N));
      const [rx, ry] = rotateContinuous(ux, uy, N, rot);
      const x0 = Math.max(0, Math.min(N - 1, Math.floor(rx)));
      const y0 = Math.max(0, Math.min(N - 1, Math.floor(ry)));
      const fx = rx - x0;
      const fy = ry - y0;
      const e00 = getCornerElev(x0, y0);
      const e10 = getCornerElev(x0 + 1, y0);
      const e01 = getCornerElev(x0, y0 + 1);
      const e11 = getCornerElev(x0 + 1, y0 + 1);
      return e00 + (e10 - e00) * fx + (e01 + (e11 - e01) * fx - (e00 + (e10 - e00) * fx)) * fy;
    };

    const projectLocal = (xM: number, yM: number, extraHeightPx = 0): [number, number] => {
      const ux = ((xM + radiusM) / (radiusM * 2)) * N;
      const uy = ((radiusM - yM) / (radiusM * 2)) * N;
      const [rx, ry] = rotateContinuous(ux, uy, N, rot);
      const lvl = sampleGridElevLevel(xM, yM);
      const p = projectGrid(rx, ry, lvl);
      return [p[0], p[1] - extraHeightPx];
    };
    void projectWorld;

    // -------------------------------------------------------------------------
    // 1. Classic 1994 SimCity 2000 Warm Tan-Ochre Faceted Isometric Terrain Grid
    // -------------------------------------------------------------------------
    for (let sum = 0; sum <= (N - 1) * 2; sum++) {
      const rxMin = Math.max(0, sum - (N - 1));
      const rxMax = Math.min(N - 1, sum);
      for (let rx = rxMin; rx <= rxMax; rx++) {
        const ry = sum - rx;
        const eTL = getCornerElev(rx, ry);
        const eTR = getCornerElev(rx + 1, ry);
        const eBR = getCornerElev(rx + 1, ry + 1);
        const eBL = getCornerElev(rx, ry + 1);

        const pTL = projectGrid(rx, ry, eTL);
        const pTR = projectGrid(rx + 1, ry, eTR);
        const pBR = projectGrid(rx + 1, ry + 1, eBR);
        const pBL = projectGrid(rx, ry + 1, eBL);

        if (
          Math.max(pTL[1], pTR[1], pBR[1], pBL[1]) < -60 ||
          Math.min(pTL[1], pTR[1], pBR[1], pBL[1]) > h + 80 ||
          pTR[0] < -60 ||
          pBL[0] > w + 60
        ) {
          continue;
        }

        const isSloped = eTL !== eTR || eTR !== eBR || eBR !== eBL;
        const slopeX = (eTR + eBR - (eTL + eBL)) * 0.5;
        const slopeY = (eBL + eBR - (eTL + eTR)) * 0.5;
        const sunDot = -slopeX * 0.72 - slopeY * 0.35;

        // Authentic 1994 Maxis SC2K golden-tan/ochre pastoral terrain palette
        let fill =
          sunDot > 0.25
            ? '#d9c08e'
            : sunDot > 0.05
              ? '#ccb17c'
              : sunDot < -0.25
                ? '#967a4b'
                : sunDot < -0.05
                  ? '#aa8d5b'
                  : ((rx + ry) & 1) === 0
                    ? '#bfa26e'
                    : '#b99c68';

        if (showContours && isSloped) {
          const [ux, uy] = unrotateContinuous(rx + 0.5, ry + 0.5, N, rot);
          const mx = -radiusM + (ux / N) * (radiusM * 2);
          const my = radiusM - (uy / N) * (radiusM * 2);
          const dzx = (city.world.sampleRelHeight(mx + 6, my) - city.world.sampleRelHeight(mx - 6, my)) / 12;
          const dzy = (city.world.sampleRelHeight(mx, my + 6) - city.world.sampleRelHeight(mx, my - 6)) / 12;
          const deg = (Math.atan(Math.hypot(dzx, dzy)) * 180) / Math.PI;
          if (deg >= 24) {
            const [sr, sg, sb] = slopeDegreesToCalTopoRgba(deg);
            fill = `rgb(${sr}, ${sg}, ${sb})`;
          }
        }

        if (isSloped) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.moveTo(pTL[0], pTL[1]);
          ctx.lineTo(pTR[0], pTR[1]);
          ctx.lineTo(pBR[0], pBR[1]);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = showContours ? fill : eBL > eTR ? '#d2b886' : '#9c8050';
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

        ctx.strokeStyle =
          showContours && isSloped ? 'rgba(255, 232, 92, 0.78)' : 'rgba(72, 54, 28, 0.22)';
        ctx.lineWidth = showContours && isSloped ? 1.3 : 0.65;
        ctx.beginPath();
        ctx.moveTo(pTL[0], pTL[1]);
        ctx.lineTo(pTR[0], pTR[1]);
        ctx.lineTo(pBR[0], pBR[1]);
        ctx.lineTo(pBL[0], pBL[1]);
        ctx.closePath();
        ctx.stroke();

        // Front cutaway earth bedrock strata along city borders
        if (ry === N - 1) {
          const drop = elevH * 3.8;
          ctx.fillStyle = '#735334';
          ctx.beginPath();
          ctx.moveTo(pBL[0], pBL[1]);
          ctx.lineTo(pBR[0], pBR[1]);
          ctx.lineTo(pBR[0], pBR[1] + drop);
          ctx.lineTo(pBL[0], pBL[1] + drop);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#4e3620';
          ctx.beginPath();
          ctx.moveTo(pBL[0], pBL[1] + drop * 0.55);
          ctx.lineTo(pBR[0], pBR[1] + drop * 0.55);
          ctx.lineTo(pBR[0], pBR[1] + drop);
          ctx.lineTo(pBL[0], pBL[1] + drop);
          ctx.closePath();
          ctx.fill();
        }
        if (rx === N - 1) {
          const drop = elevH * 3.8;
          ctx.fillStyle = '#523922';
          ctx.beginPath();
          ctx.moveTo(pBR[0], pBR[1]);
          ctx.lineTo(pTR[0], pTR[1]);
          ctx.lineTo(pTR[0], pTR[1] + drop);
          ctx.lineTo(pBR[0], pBR[1] + drop);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#362414';
          ctx.beginPath();
          ctx.moveTo(pBR[0], pBR[1] + drop * 0.55);
          ctx.lineTo(pTR[0], pTR[1] + drop * 0.55);
          ctx.lineTo(pTR[0], pTR[1] + drop);
          ctx.lineTo(pBR[0], pBR[1] + drop);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Build exact elevated outer perimeter path of the 64x64 city diamond to clip real OSM vectors cleanly!
    ctx.save();
    ctx.beginPath();
    for (let rx = 0; rx <= N; rx++) {
      const p = projectGrid(rx, 0, getCornerElev(rx, 0));
      if (rx === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    }
    for (let ry = 1; ry <= N; ry++) {
      const p = projectGrid(N, ry, getCornerElev(N, ry));
      ctx.lineTo(p[0], p[1]);
    }
    for (let rx = N - 1; rx >= 0; rx--) {
      const p = projectGrid(rx, N, getCornerElev(rx, N));
      ctx.lineTo(p[0], p[1]);
    }
    for (let ry = N - 1; ry >= 1; ry--) {
      const p = projectGrid(0, ry, getCornerElev(0, ry));
      ctx.lineTo(p[0], p[1]);
    }
    ctx.closePath();
    ctx.clip();

    // -------------------------------------------------------------------------
    // 2. Exact Real OSM Parks & Water Polygons (SC2K Emerald Turf & Cobalt Bay)
    // -------------------------------------------------------------------------
    const parkPolys = city.world.polygons.filter((p) => p.kind === 'park');
    if (parkPolys.length > 0) {
      ctx.fillStyle = '#52943a';
      ctx.strokeStyle = '#3b7028';
      ctx.lineWidth = Math.max(1, 1.2 * cam.zoom);
      ctx.beginPath();
      for (const poly of parkPolys) {
        if (poly.ring.length < 3) continue;
        const p0 = projectLocal(poly.ring[0][0], poly.ring[0][1]);
        ctx.moveTo(p0[0], p0[1]);
        for (let k = 1; k < poly.ring.length; k++) {
          const pk = projectLocal(poly.ring[k][0], poly.ring[k][1]);
          ctx.lineTo(pk[0], pk[1]);
        }
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
    }

    const waterPolys = city.world.polygons.filter((p) => p.kind === 'water');
    if (waterPolys.length > 0) {
      // Classic SC2K stepped tan shoreline embankment rim
      ctx.fillStyle = '#8b7044';
      ctx.beginPath();
      for (const poly of waterPolys) {
        if (poly.ring.length < 3) continue;
        const p0 = projectLocal(poly.ring[0][0], poly.ring[0][1]);
        ctx.moveTo(p0[0], p0[1]);
        for (let k = 1; k < poly.ring.length; k++) {
          const pk = projectLocal(poly.ring[k][0], poly.ring[k][1]);
          ctx.lineTo(pk[0], pk[1]);
        }
        ctx.closePath();
      }
      ctx.fill();

      // Depressed cobalt-blue SC2K water surface (+2.5px recessed bank drop)
      const bankDrop = 2.6 * cam.zoom;
      ctx.save();
      ctx.beginPath();
      for (const poly of waterPolys) {
        if (poly.ring.length < 3) continue;
        const p0 = projectLocal(poly.ring[0][0], poly.ring[0][1], -bankDrop);
        ctx.moveTo(p0[0], p0[1]);
        for (let k = 1; k < poly.ring.length; k++) {
          const pk = projectLocal(poly.ring[k][0], poly.ring[k][1], -bankDrop);
          ctx.lineTo(pk[0], pk[1]);
        }
        ctx.closePath();
      }
      ctx.fillStyle = '#245ca8';
      ctx.fill();
      ctx.strokeStyle = '#6298d4';
      ctx.lineWidth = Math.max(1, 1.1 * cam.zoom);
      ctx.stroke();

      // Crisp SC2K horizontal water shimmer ripples clipped inside water polygons
      ctx.clip();
      const waveSpacing = Math.max(6, Math.round(9 * cam.zoom));
      const shimmerShift = Math.round(simTimeRef.current * 8) % 24;
      ctx.strokeStyle = 'rgba(116, 178, 240, 0.42)';
      ctx.lineWidth = Math.max(1, 1.2 * cam.zoom);
      ctx.beginPath();
      for (let wy = 0; wy < h; wy += waveSpacing) {
        const xOff = ((wy * 7 + shimmerShift) % 36) - 18;
        for (let wx = xOff; wx < w; wx += 44) {
          ctx.moveTo(wx, wy);
          ctx.lineTo(wx + 14 * cam.zoom, wy);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Waterways (canals / rivers)
    const waterways = city.world.polylines.filter((pl) => pl.kind === 'waterway');
    if (waterways.length > 0) {
      ctx.strokeStyle = '#245ca8';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, 5.5 * cam.zoom);
      ctx.beginPath();
      for (const pl of waterways) {
        if (pl.points.length < 2) continue;
        const p0 = projectLocal(pl.points[0][0], pl.points[0][1]);
        ctx.moveTo(p0[0], p0[1]);
        for (let k = 1; k < pl.points.length; k++) {
          const pk = projectLocal(pl.points[k][0], pl.points[k][1]);
          ctx.lineTo(pk[0], pk[1]);
        }
      }
      ctx.stroke();
    }

    // -------------------------------------------------------------------------
    // 3. Exact Real OSM Roads, Railroads & Elevated SC2K Concrete Highways
    // -------------------------------------------------------------------------
    const tracePolylines = (kind: 'minor' | 'major' | 'rail' | 'highway', extraLiftPx = 0) => {
      ctx.beginPath();
      for (const pl of city.world.polylines) {
        if (pl.kind !== kind || pl.points.length < 2) continue;
        const p0 = projectLocal(pl.points[0][0], pl.points[0][1], extraLiftPx);
        ctx.moveTo(p0[0], p0[1]);
        for (let k = 1; k < pl.points.length; k++) {
          const pk = projectLocal(pl.points[k][0], pl.points[k][1], extraLiftPx);
          ctx.lineTo(pk[0], pk[1]);
        }
      }
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Minor streets (SC2K light concrete sidewalk curb + charcoal asphalt)
    tracePolylines('minor');
    ctx.strokeStyle = '#b4b0a4';
    ctx.lineWidth = Math.max(3.5, 6.2 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#4c5056';
    ctx.lineWidth = Math.max(2.2, 4.0 * cam.zoom);
    ctx.stroke();

    // Major arterials (wider sidewalks + charcoal asphalt + classic SC2K dashed yellow center stripe)
    tracePolylines('major');
    ctx.strokeStyle = '#c4c0b4';
    ctx.lineWidth = Math.max(5.5, 9.4 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#3e4248';
    ctx.lineWidth = Math.max(3.8, 6.6 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#ebd052';
    ctx.lineWidth = Math.max(0.8, 1.15 * cam.zoom);
    ctx.setLineDash([Math.max(3, 5 * cam.zoom), Math.max(3, 5 * cam.zoom)]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Railroads (gravel ballast + cross-ties + twin steel rails)
    tracePolylines('rail');
    ctx.strokeStyle = '#6c5a44';
    ctx.lineWidth = Math.max(3.2, 5.4 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#34281c';
    ctx.lineWidth = Math.max(2.2, 3.8 * cam.zoom);
    ctx.setLineDash([Math.max(1.5, 2.2 * cam.zoom), Math.max(2.5, 3.8 * cam.zoom)]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#cfd4da';
    ctx.lineWidth = Math.max(1.0, 1.5 * cam.zoom);
    ctx.stroke();

    // Iconic SimCity 2000 Elevated Concrete Highways (drop shadow + piers + raised grey deck + dual lanes!)
    const hwyLift = 5.5 * cam.zoom;
    // Shadow cast on ground beneath highway deck
    ctx.save();
    ctx.translate(4 * cam.zoom, 3 * cam.zoom);
    tracePolylines('highway', 0);
    ctx.strokeStyle = 'rgba(18, 22, 28, 0.38)';
    ctx.lineWidth = Math.max(7, 13 * cam.zoom);
    ctx.stroke();
    ctx.restore();

    // Concrete support piers along elevated highways
    ctx.strokeStyle = '#6e747c';
    ctx.lineWidth = Math.max(2, 3.4 * cam.zoom);
    ctx.beginPath();
    for (const pl of city.world.polylines) {
      if (pl.kind !== 'highway' || pl.points.length < 2) continue;
      let accum = 0;
      for (let k = 0; k < pl.points.length - 1; k++) {
        const a = pl.points[k];
        const b = pl.points[k + 1];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        accum += segLen;
        if (accum >= 38) {
          accum = 0;
          const mx = (a[0] + b[0]) * 0.5;
          const my = (a[1] + b[1]) * 0.5;
          const pGround = projectLocal(mx, my, 0);
          ctx.moveTo(pGround[0], pGround[1]);
          ctx.lineTo(pGround[0], pGround[1] - hwyLift);
        }
      }
    }
    ctx.stroke();

    // Raised concrete parapet deck + dual asphalt + amber divider
    tracePolylines('highway', hwyLift);
    ctx.strokeStyle = '#262a30';
    ctx.lineWidth = Math.max(8, 14.5 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#c4c8ce';
    ctx.lineWidth = Math.max(6.8, 12.6 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#383c42';
    ctx.lineWidth = Math.max(5.0, 9.6 * cam.zoom);
    ctx.stroke();
    ctx.strokeStyle = '#ecc848';
    ctx.lineWidth = Math.max(1.0, 1.6 * cam.zoom);
    ctx.stroke();

    // Tiny moving SC2K pixel cars cruising along highways & arterials
    const carSz = Math.max(2, Math.round(2.6 * cam.zoom));
    for (const v of city.vehicles) {
      const dist = ((v.offset * v.totalLen + simTimeRef.current * v.speedMps) % v.totalLen + v.totalLen) % v.totalLen;
      let acc = 0;
      for (let k = 0; k < v.segLengths.length; k++) {
        const sl = v.segLengths[k];
        if (acc + sl >= dist) {
          const t = sl > 0 ? (dist - acc) / sl : 0;
          const vx = v.points[k][0] + (v.points[k + 1][0] - v.points[k][0]) * t;
          const vy = v.points[k][1] + (v.points[k + 1][1] - v.points[k][1]) * t;
          const vp = projectLocal(vx, vy, v.elevated ? hwyLift : 0);
          if (vp[0] >= -4 && vp[0] <= w + 4 && vp[1] >= -4 && vp[1] <= h + 4) {
            ctx.fillStyle = '#181a1e';
            ctx.fillRect(Math.round(vp[0]) - 1, Math.round(vp[1]), carSz + 1, carSz);
            ctx.fillStyle = v.color;
            ctx.fillRect(Math.round(vp[0]) - 1, Math.round(vp[1]) - 1, carSz, Math.max(2, carSz - 1));
          }
          break;
        }
        acc += sl;
      }
    }

    // -------------------------------------------------------------------------
    // 4. Real OSM Buildings + SC2K Park Trees Sorted Back-to-Front
    // -------------------------------------------------------------------------
    type DrawItem =
      | { kind: 'bldg'; depth: number; b: WorldBuilding }
      | { kind: 'tree'; depth: number; t: Sc2kTreeCluster };

    const drawQueue: DrawItem[] = [];

    if (!xrayMode) {
      for (const b of city.world.buildings) {
        const ux = ((b.cx + radiusM) / (radiusM * 2)) * N;
        const uy = ((radiusM - b.cy) / (radiusM * 2)) * N;
        const [rx, ry] = rotateContinuous(ux, uy, N, rot);
        drawQueue.push({ kind: 'bldg', depth: rx + ry, b });
      }
      for (const t of city.trees) {
        const ux = ((t.x + radiusM) / (radiusM * 2)) * N;
        const uy = ((radiusM - t.y) / (radiusM * 2)) * N;
        const [rx, ry] = rotateContinuous(ux, uy, N, rot);
        drawQueue.push({ kind: 'tree', depth: rx + ry, t });
      }
      drawQueue.sort((a, b) => a.depth - b.depth);
    }

    // Helper: draw an extruded real OSM footprint polygon in crisp 1994 SC2K architectural style
    const drawExtrudedPolygon = (
      basePts: Array<[number, number]>,
      heightPx: number,
      style: Sc2kArchStyle,
      seed: number,
      drawWindows: boolean,
      drawOutline: boolean
    ): Array<[number, number]> => {
      const n = basePts.length;
      const topPts: Array<[number, number]> = new Array(n);
      for (let i = 0; i < n; i++) {
        topPts[i] = [basePts[i][0], basePts[i][1] - heightPx];
      }

      // Compute signed 2D screen area so outward normals are always right regardless of CW/CCW or 90° rotation
      let signedArea2 = 0;
      for (let i = 0; i < n; i++) {
        const a = basePts[i];
        const b = basePts[(i + 1) % n];
        signedArea2 += a[0] * b[1] - b[0] * a[1];
      }
      const orientSign = signedArea2 >= 0 ? 1 : -1;

      // Collect camera-facing wall edges sorted back-to-front by edge midpoint screen Y
      const frontWalls: Array<{ i: number; j: number; midY: number; nx: number; ny: number; len: number }> = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = basePts[i];
        const b = basePts[j];
        const ex = b[0] - a[0];
        const ey = b[1] - a[1];
        const len = Math.hypot(ex, ey);
        if (len < 0.75) continue;
        // Outward normal in screen space (y down)
        const nx = (ey / len) * orientSign;
        const ny = (-ex / len) * orientSign;
        if (ny > 0.02) {
          frontWalls.push({ i, j, midY: (a[1] + b[1]) * 0.5, nx, ny, len });
        }
      }
      frontWalls.sort((a, b) => a.midY - b.midY);

      const floors = Math.min(18, Math.max(1, Math.floor(heightPx / (5.8 * cam.zoom))));
      const wPx = Math.max(1.4, 2.2 * cam.zoom);

      for (const wall of frontWalls) {
        const b0 = basePts[wall.i];
        const b1 = basePts[wall.j];
        const t0 = topPts[wall.i];
        const t1 = topPts[wall.j];

        // Classic SC2K upper-left directional sun (-0.82, -0.57)
        const sunDot = wall.nx * -0.82 + wall.ny * -0.57;
        const wallCol = sunDot > 0.22 ? style.sun : sunDot < -0.22 ? style.shade : style.mid;

        ctx.fillStyle = wallCol;
        ctx.beginPath();
        ctx.moveTo(b0[0], b0[1]);
        ctx.lineTo(b1[0], b1[1]);
        ctx.lineTo(t1[0], t1[1]);
        ctx.lineTo(t0[0], t0[1]);
        ctx.closePath();
        ctx.fill();

        // Perspective-aligned SC2K pixel window grid / glass curtain wall bands
        if (drawWindows && heightPx >= 10 && wall.len >= 6.5 * cam.zoom) {
          if (style.kind === 'glass' || style.kind === 'obsidian') {
            ctx.lineWidth = Math.max(1.0, 1.9 * cam.zoom);
            for (let fl = 0; fl < floors; fl++) {
              const fy = (fl + 0.5) / floors;
              const y0 = b0[1] + (t0[1] - b0[1]) * fy;
              const y1 = b1[1] + (t1[1] - b1[1]) * fy;
              ctx.strokeStyle =
                sunDot > 0 && ((fl + seed) % 3 === 0) ? style.winLit : style.winDark;
              ctx.beginPath();
              ctx.moveTo(b0[0] + (b1[0] - b0[0]) * 0.06, y0 + (y1 - y0) * 0.06);
              ctx.lineTo(b0[0] + (b1[0] - b0[0]) * 0.94, y0 + (y1 - y0) * 0.94);
              ctx.stroke();
            }
          } else {
            const bays = Math.min(12, Math.max(1, Math.floor(wall.len / (5.2 * cam.zoom))));
            for (let fl = 0; fl < floors; fl++) {
              const fy = (fl + 0.52) / floors;
              const y0 = b0[1] + (t0[1] - b0[1]) * fy;
              const y1 = b1[1] + (t1[1] - b1[1]) * fy;
              for (let col = 1; col <= bays; col++) {
                const ct = col / (bays + 1);
                const wx = b0[0] + (b1[0] - b0[0]) * ct;
                const wy = y0 + (y1 - y0) * ct;
                const lit = sunDot >= -0.1 ? ((seed + fl * 7 + col * 13) & 3) !== 0 : ((seed + fl * 11 + col * 5) & 3) === 0;
                ctx.fillStyle = lit ? style.winLit : style.winDark;
                ctx.fillRect(wx - wPx * 0.5, wy - wPx * 0.55, wPx, wPx * 1.15);
              }
            }
          }
        }

        if (drawOutline) {
          ctx.strokeStyle = 'rgba(20, 22, 26, 0.58)';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(b0[0], b0[1]);
          ctx.lineTo(b1[0], b1[1]);
          ctx.lineTo(t1[0], t1[1]);
          ctx.lineTo(t0[0], t0[1]);
          ctx.closePath();
          ctx.stroke();
        }
      }

      // Roof deck fill + crisp parapet border
      ctx.fillStyle = style.roof;
      ctx.beginPath();
      ctx.moveTo(topPts[0][0], topPts[0][1]);
      for (let i = 1; i < n; i++) ctx.lineTo(topPts[i][0], topPts[i][1]);
      ctx.closePath();
      ctx.fill();

      if (drawOutline) {
        ctx.strokeStyle = 'rgba(20, 22, 26, 0.72)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }

      return topPts;
    };

    for (const item of drawQueue) {
      if (item.kind === 'tree') {
        const pt = projectLocal(item.t.x, item.t.y);
        if (pt[0] < -20 || pt[0] > w + 20 || pt[1] < -20 || pt[1] > h + 20) continue;
        const r = Math.max(2.4, 4.4 * cam.zoom);
        // Ground shadow
        ctx.fillStyle = 'rgba(20, 32, 16, 0.35)';
        ctx.beginPath();
        ctx.ellipse(pt[0] + r * 0.45, pt[1] + r * 0.15, r * 0.9, r * 0.48, 0, 0, Math.PI * 2);
        ctx.fill();
        // Trunk
        ctx.fillStyle = '#5a3e24';
        ctx.fillRect(pt[0] - 1, pt[1] - r * 0.8, 2, r * 0.9);
        // 3-tone SC2K pixel tree cluster
        ctx.fillStyle = '#265c20';
        ctx.beginPath();
        ctx.arc(pt[0], pt[1] - r * 1.0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3f8430';
        ctx.beginPath();
        ctx.arc(pt[0] - r * 0.2, pt[1] - r * 1.2, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#62ad44';
        ctx.beginPath();
        ctx.arc(pt[0] - r * 0.35, pt[1] - r * 1.38, r * 0.36, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      const b = item.b;
      const n = b.ring.length;
      if (n < 3) continue;

      // Project exact OSM building footprint on leveled DEM terrain
      const basePts: Array<[number, number]> = new Array(n);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      const lvlCenter = sampleGridElevLevel(b.cx, b.cy);
      const centerBase = projectLocal(b.cx, b.cy);
      for (let i = 0; i < n; i++) {
        const ux = ((b.ring[i][0] + radiusM) / (radiusM * 2)) * N;
        const uy = ((radiusM - b.ring[i][1]) / (radiusM * 2)) * N;
        const [rx, ry] = rotateContinuous(ux, uy, N, rot);
        const p = projectGrid(rx, ry, lvlCenter);
        basePts[i] = p;
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }

      const heightPx = Math.max(5 * cam.zoom, Math.min(185 * cam.zoom, b.height * pxPerMeterH));
      if (maxX < -60 || minX > w + 60 || maxY < -20 || minY - heightPx > h + 40) continue;

      const style = pickArchStyle(b);

      // 45° isometric cast shadow onto warm SC2K ground (sun from upper-left -> shadow down-right)
      const shDx = heightPx * 0.42;
      const shDy = heightPx * 0.16;
      ctx.fillStyle = 'rgba(20, 24, 30, 0.27)';
      ctx.beginPath();
      ctx.moveTo(basePts[0][0] + shDx, basePts[0][1] + shDy);
      for (let i = 1; i < n; i++) {
        ctx.lineTo(basePts[i][0] + shDx, basePts[i][1] + shDy);
      }
      ctx.closePath();
      ctx.fill();

      const isTallTower = b.height >= 34 && b.areaM2 >= 210;
      const isSmallHouse = style.kind === 'house' && b.height <= 12 && b.areaM2 < 260;

      if (isTallTower) {
        // Stepped SimCity 2000 Art Deco / Modernist skyscraper preserving exact OSM footprint!
        const h1 = heightPx * 0.74;
        const h2 = heightPx * 0.26;
        const tier1Top = drawExtrudedPolygon(basePts, h1, style, b.id, true, true);
        const roofCenter1: [number, number] = [centerBase[0], centerBase[1] - h1];
        const tier2Base: Array<[number, number]> = tier1Top.map((p) => [
          p[0] + (roofCenter1[0] - p[0]) * 0.26,
          p[1] + (roofCenter1[1] - p[1]) * 0.26,
        ]);
        const tier2Top = drawExtrudedPolygon(tier2Base, h2, style, b.id + 5, true, true);
        const roofCenter2: [number, number] = [centerBase[0], centerBase[1] - h1 - h2];

        // Broadcast spire or helipad on tall towers
        if (style.kind === 'artdeco' || style.kind === 'granite') {
          ctx.strokeStyle = '#efe9d8';
          ctx.lineWidth = Math.max(1.1, 1.4 * cam.zoom);
          ctx.beginPath();
          ctx.moveTo(roofCenter2[0], roofCenter2[1]);
          ctx.lineTo(roofCenter2[0], roofCenter2[1] - Math.min(26 * cam.zoom, heightPx * 0.24));
          ctx.stroke();
        } else if (style.kind === 'glass' && tier2Top.length >= 4) {
          const hr = Math.max(3, Math.min(9 * cam.zoom, Math.sqrt(b.areaM2) * 0.16 * cam.zoom));
          ctx.strokeStyle = '#f2e89a';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(roofCenter2[0], roofCenter2[1], hr, hr * 0.5, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (isSmallHouse) {
        // Pitched terracotta / slate residential house on exact OSM footprint
        const topPts = drawExtrudedPolygon(basePts, heightPx * 0.78, style, b.id, true, true);
        const apex: [number, number] = [centerBase[0], centerBase[1] - heightPx * 1.15];
        for (let i = 0; i < n; i++) {
          const a = topPts[i];
          const bPt = topPts[(i + 1) % n];
          const sunFacet = a[0] + bPt[0] < apex[0] * 2;
          ctx.fillStyle = sunFacet ? style.roof : style.roofShade;
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(bPt[0], bPt[1]);
          ctx.lineTo(apex[0], apex[1]);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(24, 22, 20, 0.5)';
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          ctx.moveTo(topPts[i][0], topPts[i][1]);
          ctx.lineTo(apex[0], apex[1]);
        }
        ctx.stroke();
      } else {
        const topPts = drawExtrudedPolygon(basePts, heightPx, style, b.id, true, true);
        const roofCy = centerBase[1] - heightPx;

        // Signature SC2K rooftop landmarks (civic dome, factory smokestack, brick water tower, HVAC penthouse)
        if (style.kind === 'civic' && b.areaM2 >= 260) {
          const dr = Math.max(4, Math.min(13 * cam.zoom, Math.sqrt(b.areaM2) * 0.24 * cam.zoom));
          ctx.fillStyle = '#4c8e7a';
          ctx.beginPath();
          ctx.arc(centerBase[0], roofCy, dr, Math.PI, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#70b8a0';
          ctx.beginPath();
          ctx.arc(centerBase[0] - dr * 0.22, roofCy - dr * 0.25, dr * 0.42, Math.PI, 0);
          ctx.fill();
          ctx.strokeStyle = '#24473c';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.arc(centerBase[0], roofCy, dr, Math.PI, 0);
          ctx.stroke();
        } else if (style.kind === 'factory' && b.areaM2 >= 300) {
          const sh = Math.max(10, 16 * cam.zoom);
          const sx = centerBase[0] - 4 * cam.zoom;
          ctx.fillStyle = '#844838';
          ctx.fillRect(sx - 2 * cam.zoom, roofCy - sh, 4 * cam.zoom, sh);
          ctx.fillStyle = '#ece8e0';
          ctx.fillRect(sx - 2 * cam.zoom, roofCy - sh + 2 * cam.zoom, 4 * cam.zoom, 2 * cam.zoom);
        } else if (style.kind === 'brick' && (b.id & 3) === 0 && b.height >= 12) {
          // Iconic rooftop wooden water tower
          const wtX = centerBase[0] + 3 * cam.zoom;
          ctx.fillStyle = '#3c2b1e';
          ctx.fillRect(wtX - 1.5, roofCy - 2, 3, 3);
          ctx.fillStyle = '#8e643e';
          ctx.fillRect(wtX - 3 * cam.zoom, roofCy - 7 * cam.zoom, 6 * cam.zoom, 5 * cam.zoom);
          ctx.fillStyle = '#5c4028';
          ctx.beginPath();
          ctx.moveTo(wtX - 3.5 * cam.zoom, roofCy - 7 * cam.zoom);
          ctx.lineTo(wtX, roofCy - 10.5 * cam.zoom);
          ctx.lineTo(wtX + 3.5 * cam.zoom, roofCy - 7 * cam.zoom);
          ctx.closePath();
          ctx.fill();
        } else if (b.height >= 16 && topPts.length >= 4) {
          // Crisp HVAC mechanical penthouse box
          const pBase: Array<[number, number]> = topPts.map((p) => [
            p[0] + (centerBase[0] - p[0]) * 0.62,
            p[1] + (roofCy - p[1]) * 0.62,
          ]);
          drawExtrudedPolygon(pBase, Math.max(3, 4.5 * cam.zoom), {
            ...style,
            sun: '#9aa2ac',
            mid: '#7c848e',
            shade: '#565e68',
            roof: '#aeb6c0',
          }, b.id, false, false);
        }
      }

      // Highlight queried building's exact real OSM footprint & roofline in bright SC2K yellow
      if (queryInfo?.buildingId === b.id) {
        ctx.strokeStyle = '#ffec3d';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(basePts[0][0], basePts[0][1]);
        for (let i = 1; i < n; i++) ctx.lineTo(basePts[i][0], basePts[i][1]);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(basePts[0][0], basePts[0][1] - heightPx);
        for (let i = 1; i < n; i++) ctx.lineTo(basePts[i][0], basePts[i][1] - heightPx);
        ctx.closePath();
        ctx.stroke();
      }
    }

    // Highlight queried non-building ground spot
    if (queryInfo && !queryInfo.buildingId) {
      const qp = projectLocal(queryInfo.x, queryInfo.y);
      ctx.strokeStyle = '#ffec3d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(qp[0], qp[1] - tileH * 0.45);
      ctx.lineTo(qp[0] + tileW * 0.45, qp[1]);
      ctx.lineTo(qp[0], qp[1] + tileH * 0.45);
      ctx.lineTo(qp[0] - tileW * 0.45, qp[1]);
      ctx.closePath();
      ctx.stroke();
    }

    ctx.restore(); // End city diamond clip

    // -------------------------------------------------------------------------
    // 5. Classic SC2K Floating Place & Street Plaques (zero HUD overlap)
    // -------------------------------------------------------------------------
    const sc2kFont = resolveComputerFont(displayMode, resolutionMode);
    const signFontPx = sc2kFont?.fontSizePx ?? 10;
    const plaqueH = Math.max(14, signFontPx + 4);
    ctx.font = sc2kFont ? getComputerCanvasFontSpec(sc2kFont) : 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placedSignBoxes: Array<[number, number, number, number]> = [];
    for (const lbl of city.world.labels) {
      if (placedSignBoxes.length >= 9) break;
      if (Math.abs(lbl.x) > radiusM * 0.92 || Math.abs(lbl.y) > radiusM * 0.92) continue;
      const [sx, sy] = projectLocal(lbl.x, lbl.y, 26 * cam.zoom);
      const text = lbl.name.toUpperCase().slice(0, 22);
      const tw = Math.ceil(ctx.measureText(text).width) + 10;
      const x0 = Math.round(sx - tw * 0.5);
      const y0 = Math.round(sy - plaqueH * 0.5);
      const x1 = x0 + tw;
      const y1 = y0 + plaqueH;
      if (x0 < 12 || x1 > w - 12 || y0 < 48 || y1 > h - 22) continue;
      if (x0 < 118 && y0 < 360) continue; // Left SC2K tool palette
      if (x1 > w - 165 && y1 > h - 175) continue; // Bottom-right mini-map
      if (queryInfo && x1 > w - 260 && y0 < 210) continue; // Top-right query box
      let overlaps = false;
      for (const [bx0, by0, bx1, by1] of placedSignBoxes) {
        if (x0 < bx1 + 10 && x1 > bx0 - 10 && y0 < by1 + 8 && y1 > by0 - 8) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      placedSignBoxes.push([x0, y0, x1, y1]);

      ctx.fillStyle = 'rgba(16, 20, 24, 0.48)';
      ctx.fillRect(x0 + 2, y0 + 2, tw, plaqueH);
      ctx.fillStyle = 'rgba(248, 242, 214, 0.94)';
      ctx.fillRect(x0, y0, tw, plaqueH);
      ctx.strokeStyle = '#2c3034';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, tw - 1, plaqueH - 1);
      ctx.fillStyle = '#181e22';
      ctx.fillText(text, Math.round(sx), Math.round(y0 + plaqueH * 0.5));
    }

    ctx.restore();
    drawMinimap();
  }, [displayMode, drawMinimap, getIsoProjector, queryInfo, resolutionMode, showContours, xrayMode]);

  useEffect(() => {
    drawCity();
    const onResize = () => drawCity();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [drawCity, renderTick]);

  // Lightweight SC2K live traffic + water ripple pulse (~5 fps, paused under reduced motion)
  useEffect(() => {
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const id = window.setInterval(() => {
      if (!cityRef.current || document.hidden) return;
      simTimeRef.current += 0.2;
      drawCity();
    }, 200);
    return () => window.clearInterval(id);
  }, [drawCity]);

  // Pan, zoom, keyboard, and exact real-building Query interactions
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

    const runQueryAt = (clientX: number, clientY: number) => {
      const city = cityRef.current;
      if (!city) return;
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const N = city.size;
      const cam = camRef.current;
      const { tileW, tileH, centerX, centerY } = getIsoProjector(rect.width, rect.height, N);

      // Invert screen click back into continuous local meters (x, y)
      const dx = (sx - centerX) / tileW + (sy - centerY) / tileH;
      const dy = -(sx - centerX) / tileW + (sy - centerY) / tileH;
      const rx = N * 0.5 + dx;
      const ry = N * 0.5 + dy;
      const [ux, uy] = unrotateContinuous(rx, ry, N, cam.rot);
      const radiusM = city.world.radiusM;
      const mx = Math.max(-radiusM, Math.min(radiusM, -radiusM + (ux / N) * (radiusM * 2)));
      const my = Math.max(-radiusM, Math.min(radiusM, radiusM - (uy / N) * (radiusM * 2)));

      // Check real OSM building polygons (including small tolerance around extruded click)
      let hitBldg: WorldBuilding | undefined;
      for (const b of city.world.buildings) {
        if (mx < b.minX - 6 || mx > b.maxX + 6 || my < b.minY - 6 || my > b.maxY + 6) continue;
        if (pointInRing(mx, my, b.ring)) {
          hitBldg = b;
          break;
        }
      }
      if (!hitBldg) {
        let bestD = 16;
        for (const b of city.world.buildings) {
          const d = Math.hypot(b.cx - mx, b.cy - my);
          if (d < bestD) {
            bestD = d;
            hitBldg = b;
          }
        }
      }

      const qx = hitBldg ? hitBldg.cx : mx;
      const qy = hitBldg ? hitBldg.cy : my;
      const relH = city.world.sampleRelHeight(qx, qy);
      const hx = city.world.sampleRelHeight(qx + 5, qy) - city.world.sampleRelHeight(qx - 5, qy);
      const hy = city.world.sampleRelHeight(qx, qy + 5) - city.world.sampleRelHeight(qx, qy - 5);
      const slopeDeg = Math.round((Math.atan(Math.hypot(hx / 10, hy / 10)) * 180) / Math.PI);
      const s = city.world.sampleSurface(qx, qy);

      const zoneLabel = hitBldg
        ? ZONE_LABELS[hitBldg.zone]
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
        buildingId: hitBldg?.id,
        x: qx,
        y: qy,
        title: hitBldg?.name || zoneLabel,
        zone: zoneLabel,
        elevM: Math.round(city.baseElev + relH),
        slopeDeg,
        heightM: hitBldg ? Math.round(hitBldg.height) : undefined,
        areaM2: hitBldg ? Math.round(hitBldg.areaM2) : undefined,
        floors: hitBldg ? Math.max(1, Math.round(hitBldg.height / 3.4)) : undefined,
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
      if (wasClick && tool === 'query') {
        runQueryAt(e.clientX, e.clientY);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camRef.current.zoom = Math.max(0.45, Math.min(2.8, camRef.current.zoom * factor));
      setZoomUi(Number(camRef.current.zoom.toFixed(2)));
      scheduleDraw();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (document.querySelector('.drawer')) return;
      const step = 42;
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
    let pinchStartZoom = 1.5;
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
        const nextZoom = Math.max(0.45, Math.min(2.8, pinchStartZoom * (dist / pinchStartDist)));
        camRef.current.zoom = nextZoom;
        setZoomUi(Number(nextZoom.toFixed(2)));
        scheduleDraw();
        return;
      }
      if (!touchDragging || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 6) touchMoved = true;
      camRef.current.panX += t.clientX - touchLastX;
      camRef.current.panY += t.clientY - touchLastY;
      touchLastX = t.clientX;
      touchLastY = t.clientY;
      scheduleDraw();
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (touchDragging && !touchMoved && tool === 'query' && e.changedTouches[0]) {
        runQueryAt(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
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
    camRef.current.zoom = Math.max(0.45, Math.min(2.8, camRef.current.zoom * mult));
    setZoomUi(Number(camRef.current.zoom.toFixed(2)));
    setRenderTick((t) => t + 1);
  };

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const city = cityRef.current;
    if (!city) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const fy = (e.clientY - rect.top) / Math.max(1, rect.height);
    const dx = (fx - 0.5) * city.size;
    const dy = (fy - 0.5) * city.size;
    const tileW = BASE_TILE_W * camRef.current.zoom;
    const tileH = BASE_TILE_H * camRef.current.zoom;
    camRef.current.panX = -(dx - dy) * (tileW * 0.5);
    camRef.current.panY = -(dx + dy) * (tileH * 0.5);
    setRenderTick((t) => t + 1);
  };

  const handleLoadPanCenter = () => {
    const city = cityRef.current;
    if (!city) return;
    const cam = camRef.current;
    const tileW = BASE_TILE_W * cam.zoom;
    const tileH = BASE_TILE_H * cam.zoom;
    const dx = -cam.panX / tileW - cam.panY / tileH;
    const dy = cam.panX / tileW - cam.panY / tileH;
    const N = city.size;
    const rx = Math.max(0, Math.min(N, N * 0.5 + dx));
    const ry = Math.max(0, Math.min(N, N * 0.5 + dy));
    const [ux, uy] = unrotateContinuous(rx, ry, N, cam.rot);
    const localX = -city.world.radiusM + (ux / N) * (city.world.radiusM * 2);
    const localY = city.world.radiusM - (uy / N) * (city.world.radiusM * 2);
    const [lng, lat] = city.world.localToLngLat(localX, localY);
    onMoveCenter?.(lng, lat, rotDeg);
    void loadCityAt(lng, lat);
  };

  return (
    <div className="game-mode-root sc2k-mode">
      <canvas ref={canvasRef} className="sc2k-canvas" style={{ cursor: tool === 'query' ? 'help' : 'grab' }} />

      {/* Classic 1994 SimCity 2000 Pinstripe Title Bar */}
      <div className="sc2k-titlebar">
        <button type="button" className="sc2k-btn" onClick={onOpenMenu}>
          MENU
        </button>
        <span className="sc2k-city-title">
          {cityHeader.name} · Jan 1994 · Pop {cityHeader.pop.toLocaleString()} · $20,000 · {cityHeader.elevRange}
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

      {/* Iconic 1994 SC2K 2-Column Floating Tool Palette + Live R/C/I Demand Meter */}
      <div className="sc2k-toolbar" role="toolbar" aria-label="Iso City Tools">
        <div className="sc2k-toolbar-head">CITY TOOLS</div>
        <div className="sc2k-tool-grid">
          <button
            type="button"
            className={`sc2k-tool${tool === 'pan' ? ' active' : ''}`}
            aria-pressed={tool === 'pan'}
            onClick={() => setTool('pan')}
            title="Pan city"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M7 1l2 2H8v3h3V5l2 2-2 2V8H8v3h1l-2 2-2-2h1V8H3v1L1 7l2-2v1h3V3H5z" />
            </svg>
            <span>PAN</span>
          </button>
          <button
            type="button"
            className={`sc2k-tool${tool === 'query' ? ' active' : ''}`}
            aria-pressed={tool === 'query'}
            onClick={() => setTool('query')}
            title="Query building or terrain"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M5 3h4v1h1v2H9v1H8v2H6V6h2V4H5v1H4V4h1V3zm1 8h2v2H6v-2z" />
            </svg>
            <span>QUERY</span>
          </button>
          <button type="button" className="sc2k-tool" onClick={() => handleZoom(1.25)} title="Zoom in">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M6 2h2v4h4v2H8v4H6V8H2V6h4V2z" />
            </svg>
            <span>IN</span>
          </button>
          <button type="button" className="sc2k-tool" onClick={() => handleZoom(0.8)} title="Zoom out">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M2 6h10v2H2V6z" />
            </svg>
            <span>OUT</span>
          </button>
          <button type="button" className="sc2k-tool" onClick={() => handleRotate(-1)} title="Rotate 90° CCW">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M5 2L2 5l3 3V6h4v4H5v2h6V4H5V2z" />
            </svg>
            <span>CCW</span>
          </button>
          <button type="button" className="sc2k-tool" onClick={() => handleRotate(1)} title="Rotate 90° CW">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M9 2l3 3-3 3V6H5v4h4v2H3V4h6V2z" />
            </svg>
            <span>CW</span>
          </button>
          <button
            type="button"
            className={`sc2k-tool${showContours ? ' active' : ''}`}
            aria-pressed={showContours}
            onClick={() => setShowContours((v) => !v)}
            title="Elevation slopes"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M1 11l4-7 3 4 2-3 3 6H1z" />
            </svg>
            <span>SLOPE</span>
          </button>
          <button
            type="button"
            className={`sc2k-tool${xrayMode ? ' active' : ''}`}
            aria-pressed={xrayMode}
            onClick={() => setXrayMode((v) => !v)}
            title="Hide buildings to inspect roads & terrain"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path fill="currentColor" d="M7 2l6 5-6 5-6-5 6-5zm0 2L3.5 7 7 10l3.5-3L7 4z" />
            </svg>
            <span>FLAT</span>
          </button>
        </div>

        {/* Classic SC2K R / C / I Demand Bar Widget */}
        <div className="sc2k-rci" aria-label="Residential Commercial Industrial Mix">
          <div className="sc2k-rci-bars">
            <div className="sc2k-rci-col">
              <div className="sc2k-rci-bar sc2k-rci-r" style={{ height: `${Math.round(cityHeader.rci.r * 28)}px` }} />
            </div>
            <div className="sc2k-rci-col">
              <div className="sc2k-rci-bar sc2k-rci-c" style={{ height: `${Math.round(cityHeader.rci.c * 28)}px` }} />
            </div>
            <div className="sc2k-rci-col">
              <div className="sc2k-rci-bar sc2k-rci-i" style={{ height: `${Math.round(cityHeader.rci.i * 28)}px` }} />
            </div>
          </div>
          <div className="sc2k-rci-labels">
            <span>R</span>
            <span>C</span>
            <span>I</span>
          </div>
        </div>

        <div className="sc2k-tool-meta">
          {rotDeg}° · {Math.round(zoomUi * 100)}%
        </div>
      </div>

      {/* SC2K Building & Terrain Query Dialog */}
      {queryInfo && (
        <div className="sc2k-query-box">
          <div className="sc2k-query-head">
            <span>QUERY</span>
            <button type="button" className="sc2k-btn" onClick={() => setQueryInfo(null)} aria-label="Close query">
              ×
            </button>
          </div>
          <div className="sc2k-query-body">
            <div><strong>{queryInfo.title}</strong></div>
            <div>ZONE: {queryInfo.zone}</div>
            {queryInfo.heightM !== undefined && (
              <div>HEIGHT: {queryInfo.heightM}m ({queryInfo.floors}F)</div>
            )}
            {queryInfo.areaM2 !== undefined && <div>AREA: {queryInfo.areaM2.toLocaleString()} m²</div>}
            <div>ELEV: {queryInfo.elevM}m (3DEP)</div>
            <div>SLOPE: {queryInfo.slopeDeg}°</div>
          </div>
        </div>
      )}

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
        <div className="sc2k-minimap-head">CITY MAP ({cityHeader.buildings})</div>
        <canvas
          ref={minimapRef}
          className="sc2k-minimap-canvas"
          onClick={handleMinimapClick}
          title="Click to jump camera"
        />
      </div>

      {status && <div className="game-overlay-status">{status}</div>}

      <div className="game-attribution">
        © OpenStreetMap · © OpenMapTiles · OpenFreeMap · AWS/USGS Terrain
      </div>
    </div>
  );
}
