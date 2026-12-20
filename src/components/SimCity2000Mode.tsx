import { useCallback, useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { DisplayMode, ResolutionMode } from '../types/map';
import {
  ensureMapTilesReady,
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

export function SimCity2000Mode({
  mapRef,
  initialCenter,
  onExit,
  onOpenMenu,
  onMoveCenter,
}: SimCity2000ModeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const cityRef = useRef<Sc2kCity | null>(null);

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
  const [status, setStatus] = useState('Surveying OSM city & 3DEP terrain for SimCity 2000...');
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
      setStatus('Surveying OSM city & 3DEP terrain...');
      await ensureMapTilesReady(map, lng, lat, 15.2);
      const world = await extractOsmWorld(map, lng, lat, {
        radiusM: 260,
        gridSize: 128,
        maxBuildings: 360,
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
        buildings: city.buildings.length,
      });
      setStatus('');
      setRenderTick((t) => t + 1);
    },
    [mapRef]
  );

  useEffect(() => {
    void loadCityAt(initialCenter.lng, initialCenter.lat);
  }, [initialCenter.lat, initialCenter.lng, loadCityAt]);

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

  // Main SimCity 2000 Isometric Renderer
  const drawCity = useCallback(() => {
    const canvas = canvasRef.current;
    const city = cityRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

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
          fill = '#5c6066';
        } else if (surf === SURFACE_RAIL) {
          fill = '#7a6c58';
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

        // Auto-connecting roads, highways, and rail lines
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

          const isHwy = surf === SURFACE_HIGHWAY;
          ctx.strokeStyle = surf === SURFACE_RAIL ? '#4d3a2c' : isHwy ? '#3c4048' : '#43464c';
          ctx.lineWidth = Math.max(2, tileW * (isHwy ? 0.24 : 0.16));
          ctx.lineCap = 'round';
          ctx.beginPath();
          if (conN) { ctx.moveTo(pcx, pcy); ctx.lineTo(midN[0], midN[1]); }
          if (conE) { ctx.moveTo(pcx, pcy); ctx.lineTo(midE[0], midE[1]); }
          if (conS) { ctx.moveTo(pcx, pcy); ctx.lineTo(midS[0], midS[1]); }
          if (conW) { ctx.moveTo(pcx, pcy); ctx.lineTo(midW[0], midW[1]); }
          if (!conN && !conE && !conS && !conW) {
            ctx.moveTo(midW[0], midW[1]); ctx.lineTo(midE[0], midE[1]);
          }
          ctx.stroke();

          // Center yellow lane dashes on roads/highways or steel rails
          ctx.strokeStyle = surf === SURFACE_RAIL ? '#b5bbc4' : isHwy ? '#f0c83c' : '#d6c478';
          ctx.lineWidth = Math.max(1, tileW * 0.035);
          ctx.beginPath();
          if (conN) { ctx.moveTo(pcx, pcy); ctx.lineTo(midN[0], midN[1]); }
          if (conE) { ctx.moveTo(pcx, pcy); ctx.lineTo(midE[0], midE[1]); }
          if (conS) { ctx.moveTo(pcx, pcy); ctx.lineTo(midS[0], midS[1]); }
          if (conW) { ctx.moveTo(pcx, pcy); ctx.lineTo(midW[0], midW[1]); }
          ctx.stroke();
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

        // Isometric SC2K Building Sprite (skip when underground/X-ray mode enabled)
        const bId = city.buildingAt[tileIdx];
        if (bId > 0 && !xrayMode) {
          const b = city.buildings[bId - 1];
          if (b) {
            const pal = ZONE_PALETTES[b.zone];
            const bHeightPx = Math.max(tileH * 0.65, Math.min(tileH * 5.2, b.height * 2.1 * cam.zoom));
            const inset = 0.14;
            const lerpPt = (a: [number, number], bPt: [number, number], t: number): [number, number] => [
              a[0] + (bPt[0] - a[0]) * t,
              a[1] + (bPt[1] - a[1]) * t,
            ];
            const baseAvgY = pcy;
            // Base diamond slightly inset inside tile
            const bTL: [number, number] = lerpPt(pTL, [pcx, baseAvgY], inset);
            const bTR: [number, number] = lerpPt(pTR, [pcx, baseAvgY], inset);
            const bBR: [number, number] = lerpPt(pBR, [pcx, baseAvgY], inset);
            const bBL: [number, number] = lerpPt(pBL, [pcx, baseAvgY], inset);

            // Top diamond shifted straight up by bHeightPx
            const tTL: [number, number] = [bTL[0], bTL[1] - bHeightPx];
            const tTR: [number, number] = [bTR[0], bTR[1] - bHeightPx];
            const tBR: [number, number] = [bBR[0], bBR[1] - bHeightPx];
            const tBL: [number, number] = [bBL[0], bBL[1] - bHeightPx];

            // Left sunlit facade (bBL -> bBR -> tBR -> tBL)
            ctx.fillStyle = pal.left;
            ctx.beginPath();
            ctx.moveTo(bBL[0], bBL[1]);
            ctx.lineTo(bBR[0], bBR[1]);
            ctx.lineTo(tBR[0], tBR[1]);
            ctx.lineTo(tBL[0], tBL[1]);
            ctx.closePath();
            ctx.fill();

            // Right shaded facade (bBR -> bTR -> tTR -> tBR)
            ctx.fillStyle = pal.right;
            ctx.beginPath();
            ctx.moveTo(bBR[0], bBR[1]);
            ctx.lineTo(bTR[0], bTR[1]);
            ctx.lineTo(tTR[0], tTR[1]);
            ctx.lineTo(tBR[0], tBR[1]);
            ctx.closePath();
            ctx.fill();

            // Rooftop (pitched gable for short residential, flat parapet + penthouse for commercial/tall)
            if (b.zone === 'res' && b.height < 11) {
              const peak: [number, number] = [pcx, (tTL[1] + tBR[1]) * 0.5 - tileH * 0.42];
              ctx.fillStyle = pal.roof;
              ctx.beginPath();
              ctx.moveTo(tBL[0], tBL[1]);
              ctx.lineTo(tBR[0], tBR[1]);
              ctx.lineTo(peak[0], peak[1]);
              ctx.closePath();
              ctx.fill();
              ctx.fillStyle = '#6d3428';
              ctx.beginPath();
              ctx.moveTo(tBR[0], tBR[1]);
              ctx.lineTo(tTR[0], tTR[1]);
              ctx.lineTo(peak[0], peak[1]);
              ctx.closePath();
              ctx.fill();
            } else {
              ctx.fillStyle = pal.roof;
              ctx.beginPath();
              ctx.moveTo(tTL[0], tTL[1]);
              ctx.lineTo(tTR[0], tTR[1]);
              ctx.lineTo(tBR[0], tBR[1]);
              ctx.lineTo(tBL[0], tBL[1]);
              ctx.closePath();
              ctx.fill();

              // Crisp rooftop mechanical box on tall buildings
              if (b.height >= 16) {
                const pH = tileH * 0.25;
                ctx.fillStyle = '#6c7682';
                ctx.fillRect(pcx - tileW * 0.08, (tTL[1] + tBR[1]) * 0.5 - pH, tileW * 0.16, pH);
              }
            }

            // Facade window rows on buildings tall enough to see clearly
            if (bHeightPx >= 14 && tileW >= 24) {
              const floors = Math.min(8, Math.max(1, Math.floor(bHeightPx / (6.5 * cam.zoom))));
              ctx.fillStyle = pal.win;
              for (let fl = 0; fl < floors; fl++) {
                const fy = (fl + 0.5) / floors;
                const yL = bBL[1] + (tBL[1] - bBL[1]) * fy;
                const yC = bBR[1] + (tBR[1] - bBR[1]) * fy;
                const yR = bTR[1] + (tTR[1] - bTR[1]) * fy;
                for (let col = 1; col <= 2; col++) {
                  const ct = col / 3;
                  const wxL = bBL[0] + (bBR[0] - bBL[0]) * ct;
                  const wyL = yL + (yC - yL) * ct;
                  ctx.fillRect(wxL - 1.2, wyL - 1.2, Math.max(1.5, 2.2 * cam.zoom), Math.max(1.5, 2.2 * cam.zoom));
                  const wxR = bBR[0] + (bTR[0] - bBR[0]) * ct;
                  const wyR = yC + (yR - yC) * ct;
                  ctx.fillRect(wxR - 1.2, wyR - 1.2, Math.max(1.5, 2.2 * cam.zoom), Math.max(1.5, 2.2 * cam.zoom));
                }
              }
            }

            // Crisp dark SC2K pixel silhouette outline
            ctx.strokeStyle = 'rgba(20, 24, 28, 0.55)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(bBL[0], bBL[1]);
            ctx.lineTo(bBR[0], bBR[1]);
            ctx.lineTo(bTR[0], bTR[1]);
            ctx.lineTo(tTR[0], tTR[1]);
            ctx.lineTo(tTL[0], tTL[1]);
            ctx.lineTo(tBL[0], tBL[1]);
            ctx.closePath();
            ctx.stroke();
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
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    let drawnLabels = 0;
    for (const lbl of city.world.labels) {
      if (drawnLabels >= 8) break;
      const gx = ((lbl.x + city.world.radiusM) / (city.world.radiusM * 2)) * N;
      const gy = ((city.world.radiusM - lbl.y) / (city.world.radiusM * 2)) * N;
      if (gx < 2 || gx > N - 2 || gy < 2 || gy > N - 2) continue;
      const [rx, ry] = rotateTileCoord(Math.floor(gx), Math.floor(gy), N, rot);
      const lvl = getCornerElev(rx, ry);
      const [sx, sy] = project(rx + 0.5, ry + 0.5, lvl + 2.5);
      if (sx < 60 || sx > w - 60 || sy < 50 || sy > h - 40) continue;
      const text = lbl.name.toUpperCase().slice(0, 22);
      const tw = ctx.measureText(text).width + 8;
      ctx.fillStyle = 'rgba(245, 240, 212, 0.92)';
      ctx.fillRect(sx - tw * 0.5, sy - 9, tw, 14);
      ctx.strokeStyle = '#2d3b32';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - tw * 0.5, sy - 9, tw, 14);
      ctx.fillStyle = '#18241d';
      ctx.fillText(text, sx, sy + 1.5);
      drawnLabels++;
    }

    ctx.restore();

    // Update SC2K minimap
    const mm = minimapRef.current;
    if (mm) {
      const mctx = mm.getContext('2d');
      if (mctx) {
        const ms = 112;
        mm.width = ms;
        mm.height = ms;
        const scale = ms / N;
        for (let ty = 0; ty < N; ty++) {
          for (let tx = 0; tx < N; tx++) {
            const s = city.surf[ty * N + tx];
            const bId = city.buildingAt[ty * N + tx];
            if (s === SURFACE_WATER) mctx.fillStyle = '#2d6ea8';
            else if (bId > 0) {
              const z = city.buildings[bId - 1]?.zone;
              mctx.fillStyle = z === 'com' ? '#4d82d6' : z === 'ind' ? '#d4b848' : z === 'civic' ? '#d8d8d8' : '#4ca84c';
            } else if (isRoadLike(s)) mctx.fillStyle = '#38383c';
            else if (s === SURFACE_PARK) mctx.fillStyle = '#528c40';
            else mctx.fillStyle = '#8fa05c';
            mctx.fillRect(Math.floor(tx * scale), Math.floor(ty * scale), Math.ceil(scale), Math.ceil(scale));
          }
        }
      }
    }
  }, [getIsoProjector, queryInfo, showContours, xrayMode]);

  useEffect(() => {
    drawCity();
    const onResize = () => drawCity();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [drawCity, renderTick]);

  // Pan, zoom, keyboard, and SC2K tile Query interactions
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;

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
        drawCity();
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
      drawCity();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const step = 36;
      if (e.key === 'Escape') {
        onExit();
        return;
      }
      if (e.key === 'ArrowLeft' || e.code === 'KeyA') { camRef.current.panX += step; drawCity(); }
      else if (e.key === 'ArrowRight' || e.code === 'KeyD') { camRef.current.panX -= step; drawCity(); }
      else if (e.key === 'ArrowUp' || e.code === 'KeyW') { camRef.current.panY += step; drawCity(); }
      else if (e.key === 'ArrowDown' || e.code === 'KeyS') { camRef.current.panY -= step; drawCity(); }
      else if (e.code === 'KeyQ') {
        camRef.current.rot = (camRef.current.rot + 3) & 3;
        setRotDeg(camRef.current.rot * 90);
        drawCity();
      } else if (e.code === 'KeyE') {
        camRef.current.rot = (camRef.current.rot + 1) & 3;
        setRotDeg(camRef.current.rot * 90);
        drawCity();
      }
    };

    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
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
    // Translate current pan offset back to approximate meters and survey a fresh SC2K neighborhood there
    const [lng, lat] = city.world.localToLngLat(0, 0);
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
          SIMCITY 2000 · {cityHeader.name} · JAN 1996 · POP {cityHeader.pop.toLocaleString()} · $20,000 · {cityHeader.elevRange}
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
      <div className="sc2k-toolbar" role="toolbar" aria-label="SimCity 2000 Tools">
        <button
          type="button"
          className={`sc2k-tool${tool === 'pan' ? ' active' : ''}`}
          onClick={() => setTool('pan')}
          title="Pan city"
        >
          PAN
        </button>
        <button
          type="button"
          className={`sc2k-tool${tool === 'query' ? ' active' : ''}`}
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
          onClick={() => setShowContours((v) => !v)}
          title="Highlight terrain elevation slopes"
        >
          SLOPES
        </button>
        <button
          type="button"
          className={`sc2k-tool${xrayMode ? ' active' : ''}`}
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

      {/* SC2K Minimap */}
      <div className="sc2k-minimap-frame">
        <div className="sc2k-minimap-head">CITY MAP ({cityHeader.buildings} BLDG)</div>
        <canvas ref={minimapRef} className="sc2k-minimap-canvas" />
      </div>

      {status && (
        <div className="game-overlay-status">
          <div>{status}</div>
          <div className="game-overlay-hint">DRAG TO PAN · WHEEL ZOOM · Q/E ROTATE 90° · QUERY ? FOR 3DEP/OSM INFO</div>
        </div>
      )}
    </div>
  );
}
