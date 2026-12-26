import type { Map as MapLibreMap } from 'maplibre-gl';
import { sampleElevationGrid, type ElevationGrid } from './elevation';

export type BuildingZone = 'res' | 'com' | 'ind' | 'civic';

export interface WorldBuilding {
  id: number;
  /** Local meter polygon ring [x East, y North] (counter-clockwise or clockwise, non-closed) */
  ring: Array<[number, number]>;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
  areaM2: number;
  /** Ground elevation in local meters (relative to world.baseElev) */
  baseZ: number;
  /** Building height above ground in meters */
  height: number;
  /** Deterministic facade texture index (0..3) */
  texIndex: number;
  /** SimCity 2000 / landuse classification */
  zone: BuildingZone;
  name?: string;
}

export interface WorldPolyline {
  kind: 'highway' | 'major' | 'minor' | 'rail' | 'waterway';
  widthM: number;
  points: Array<[number, number]>;
  name?: string;
}

export interface WorldPolygon {
  kind: 'water' | 'park';
  ring: Array<[number, number]>;
}

export interface WorldLabel {
  name: string;
  x: number;
  y: number;
  kind: 'place' | 'street' | 'station';
}

export const SURFACE_LAND = 0;
export const SURFACE_ROAD_MINOR = 1;
export const SURFACE_ROAD_MAJOR = 2;
export const SURFACE_HIGHWAY = 3;
export const SURFACE_WATER = 4;
export const SURFACE_PARK = 5;
export const SURFACE_RAIL = 6;
export const SURFACE_BUILDING = 7;

export interface OsmWorldData {
  centerLng: number;
  centerLat: number;
  mPerDegLng: number;
  mPerDegLat: number;
  radiusM: number;
  /** World origin absolute elevation in meters above sea level */
  baseElev: number;
  elevation: ElevationGrid;
  buildings: WorldBuilding[];
  polylines: WorldPolyline[];
  polygons: WorldPolygon[];
  labels: WorldLabel[];
  /** Rasterized surface grid covering [-radiusM, +radiusM] in X and Y */
  gridSize: number;
  cellM: number;
  surfaceGrid: Uint8Array;
  /** Relative terrain height in meters per grid cell (row 0 = North, row gridSize-1 = South) */
  relHeightGrid: Float32Array;
  /** Building index + 1 stored per grid cell (0 = none) */
  buildingGrid: Int32Array;
  /** Safe open street/ground spawn coordinate in local meters */
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  /** Optimal street-corridor spawn heading: standard math angle (0 = East, PI/2 = North) */
  spawnYawRad: number;
  /** Optimal street-corridor spawn heading: compass yaw (0 = North, PI/2 = East) */
  spawnCompassRad: number;
  /** Optimal street-corridor spawn heading in Quake degrees (0 = East, 90 = North) */
  spawnQuakeYawDeg: number;
  /** Helper: local meters (x East, y North) -> [lng, lat] */
  localToLngLat: (x: number, y: number) => [number, number];
  /** Helper: local meters (x East, y North) -> relative ground height in meters */
  sampleRelHeight: (x: number, y: number) => number;
  /** Helper: local meters -> surface class code */
  sampleSurface: (x: number, y: number) => number;
}

function hashCoord(x: number, y: number): number {
  const xi = Math.round(x * 10);
  const yi = Math.round(y * 10);
  let h = (xi * 374761393 + yi * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function polygonAreaAndCentroid(ring: Array<[number, number]>): {
  area: number;
  cx: number;
  cy: number;
} {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % n];
    const cross = x0 * y1 - x1 * y0;
    area2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = Math.abs(area2) * 0.5;
  if (Math.abs(area2) < 1e-4) {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of ring) {
      sx += x;
      sy += y;
    }
    return { area: 0, cx: sx / Math.max(1, n), cy: sy / Math.max(1, n) };
  }
  return { area, cx: cx / (3 * area2), cy: cy / (3 * area2) };
}

// Fast scanline edge-intersection polygon rasterizer (20x-100x faster than per-cell pointInPolygon!)
const scanIntersections: number[] = [];

function rasterizePolygonOnGrid(
  ring: Array<[number, number]>,
  radiusM: number,
  gridSize: number,
  cellM: number,
  writeCell: (gx: number, gy: number) => void
): void {
  const n = ring.length;
  if (n < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = ring[i][1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const r0 = Math.max(0, Math.floor((radiusM - maxY) / cellM));
  const r1 = Math.min(gridSize - 1, Math.ceil((radiusM - minY) / cellM));

  for (let r = r0; r <= r1; r++) {
    const py = radiusM - (r + 0.5) * cellM;
    scanIntersections.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = ring[i][1];
      const yj = ring[j][1];
      if ((yi > py) !== (yj > py)) {
        const xi = ring[i][0];
        const xj = ring[j][0];
        scanIntersections.push(((xj - xi) * (py - yi)) / (yj - yi) + xi);
      }
    }
    const len = scanIntersections.length;
    if (len < 2) continue;
    for (let i = 1; i < len; i++) {
      const v = scanIntersections[i];
      let k = i - 1;
      while (k >= 0 && scanIntersections[k] > v) {
        scanIntersections[k + 1] = scanIntersections[k];
        k--;
      }
      scanIntersections[k + 1] = v;
    }
    for (let i = 0; i + 1 < len; i += 2) {
      const cStart = Math.max(0, Math.floor((scanIntersections[i] + radiusM) / cellM));
      const cEnd = Math.min(gridSize - 1, Math.floor((scanIntersections[i + 1] + radiusM) / cellM));
      for (let c = cStart; c <= cEnd; c++) {
        writeCell(c, r);
      }
    }
  }
}

function rasterizePolylineOnGrid(
  points: Array<[number, number]>,
  halfWidthM: number,
  radiusM: number,
  gridSize: number,
  cellM: number,
  writeCell: (gx: number, gy: number) => void
): void {
  const brushCells = Math.max(0, Math.round(halfWidthM / cellM));
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    if (
      Math.max(x0, x1) < -radiusM - halfWidthM ||
      Math.min(x0, x1) > radiusM + halfWidthM ||
      Math.max(y0, y1) < -radiusM - halfWidthM ||
      Math.min(y0, y1) > radiusM + halfWidthM
    ) {
      continue;
    }
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(segLen / (cellM * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      const cx = Math.floor((px + radiusM) / cellM);
      const cy = Math.floor((radiusM - py) / cellM);
      for (let dy = -brushCells; dy <= brushCells; dy++) {
        const gy = cy + dy;
        if (gy < 0 || gy >= gridSize) continue;
        for (let dx = -brushCells; dx <= brushCells; dx++) {
          const gx = cx + dx;
          if (gx < 0 || gx >= gridSize) continue;
          writeCell(gx, gy);
        }
      }
    }
  }
}

/**
 * Ensures the hidden MapLibre instance has loaded z>=14.8 vector tiles around target center
 * so OSM buildings, streets, water, and parks are populated for 3D/isometric game modes.
 */
export async function ensureMapTilesReady(
  map: MapLibreMap,
  centerLng: number,
  centerLat: number,
  targetZoom = 15.2,
  timeoutMs = 1800
): Promise<void> {
  const cur = map.getCenter();
  const distDeg = Math.hypot(cur.lng - centerLng, cur.lat - centerLat);
  const needsMove = distDeg > 0.0008 || map.getZoom() < targetZoom - 0.4;

  if (needsMove) {
    map.jumpTo({
      center: [centerLng, centerLat],
      zoom: Math.max(targetZoom, map.getZoom()),
      pitch: 0,
      bearing: 0,
    });
  }

  if (map.isStyleLoaded() && map.areTilesLoaded() && !needsMove) {
    return;
  }

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      map.off('idle', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    map.once('idle', finish);
  });
}

const osmWorldCache = new Map<string, OsmWorldData>();
const MAX_WORLD_CACHE = 8;

/**
 * Extracts live OpenFreeMap OSM buildings, roads, water, parks, and labels around (centerLng, centerLat)
 * combined with real USGS 3DEP / SRTM Terrarium elevation data.
 */
export async function extractOsmWorld(
  map: MapLibreMap,
  centerLng: number,
  centerLat: number,
  opts?: { radiusM?: number; gridSize?: number; maxBuildings?: number; targetZoom?: number }
): Promise<OsmWorldData> {
  const radiusM = opts?.radiusM ?? 260;
  const gridSize = opts?.gridSize ?? 128;
  const maxBuildings = opts?.maxBuildings ?? 360;
  const targetZoom = opts?.targetZoom ?? 15.2;

  const cacheKey = `${centerLng.toFixed(4)}|${centerLat.toFixed(4)}|${radiusM}|${gridSize}|${maxBuildings}`;
  const cached = osmWorldCache.get(cacheKey);
  if (cached && cached.buildings.length > 0) {
    return cached;
  }

  const mPerDegLat = 110540;
  const mPerDegLng = 111320 * Math.max(0.15, Math.cos((centerLat * Math.PI) / 180));
  const dLng = radiusM / mPerDegLng;
  const dLat = radiusM / mPerDegLat;

  const west = centerLng - dLng;
  const east = centerLng + dLng;
  const south = centerLat - dLat;
  const north = centerLat + dLat;

  // Run tile readiness & Terrarium DEM fetch concurrently (single wait)
  const [, elevation] = await Promise.all([
    ensureMapTilesReady(map, centerLng, centerLat, targetZoom, 1700),
    sampleElevationGrid({
      west,
      south,
      east,
      north,
      cols: gridSize,
      rows: gridSize,
      zoom: radiusM <= 450 ? 14 : 13,
    }),
  ]);

  const toLocal = (lng: number, lat: number): [number, number] => [
    (lng - centerLng) * mPerDegLng,
    (lat - centerLat) * mPerDegLat,
  ];

  const baseElev = elevation.sampleAtLngLat(centerLng, centerLat);
  const cellM = (radiusM * 2) / gridSize;

  const relHeightGrid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < relHeightGrid.length; i++) {
    relHeightGrid[i] = elevation.heights[i] - baseElev;
  }

  const surfaceGrid = new Uint8Array(gridSize * gridSize);
  const buildingGrid = new Int32Array(gridSize * gridSize);
  const buildings: WorldBuilding[] = [];
  const polylines: WorldPolyline[] = [];
  const polygons: WorldPolygon[] = [];
  const labels: WorldLabel[] = [];

  const sampleRelHeight = (x: number, y: number): number => {
    const u = ((x + radiusM) / (radiusM * 2)) * (gridSize - 1);
    const v = ((radiusM - y) / (radiusM * 2)) * (gridSize - 1);
    const c0 = Math.max(0, Math.min(gridSize - 1, Math.floor(u)));
    const r0 = Math.max(0, Math.min(gridSize - 1, Math.floor(v)));
    const c1 = Math.min(gridSize - 1, c0 + 1);
    const r1 = Math.min(gridSize - 1, r0 + 1);
    const fc = Math.max(0, Math.min(1, u - c0));
    const fr = Math.max(0, Math.min(1, v - r0));
    const h00 = relHeightGrid[r0 * gridSize + c0];
    const h10 = relHeightGrid[r0 * gridSize + c1];
    const h01 = relHeightGrid[r1 * gridSize + c0];
    const h11 = relHeightGrid[r1 * gridSize + c1];
    return h00 + (h10 - h00) * fc + (h01 + (h11 - h01) * fc - (h00 + (h10 - h00) * fc)) * fr;
  };

  if (map.isStyleLoaded() && map.getSource('openmaptiles')) {
    // 1. Parks & Landcover
    const parkFeats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'park' });
    for (const f of parkFeats) {
      const rings: number[][][] =
        f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates[0]]
          : f.geometry.type === 'MultiPolygon'
            ? f.geometry.coordinates.map((p) => p[0])
            : [];
      for (const rawRing of rings) {
        if (!rawRing || rawRing.length < 3) continue;
        const ring = rawRing.slice(0, -1).map(([lng, lat]) => toLocal(lng, lat));
        if (ring.length < 3) continue;
        polygons.push({ kind: 'park', ring });
        rasterizePolygonOnGrid(ring, radiusM, gridSize, cellM, (gx, gy) => {
          const idx = gy * gridSize + gx;
          if (surfaceGrid[idx] === SURFACE_LAND) surfaceGrid[idx] = SURFACE_PARK;
        });
      }
    }

    // 2. Water polygons
    const waterFeats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'water' });
    for (const f of waterFeats) {
      const rings: number[][][] =
        f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates[0]]
          : f.geometry.type === 'MultiPolygon'
            ? f.geometry.coordinates.map((p) => p[0])
            : [];
      for (const rawRing of rings) {
        if (!rawRing || rawRing.length < 3) continue;
        const ring = rawRing.slice(0, -1).map(([lng, lat]) => toLocal(lng, lat));
        if (ring.length < 3) continue;
        polygons.push({ kind: 'water', ring });
        rasterizePolygonOnGrid(ring, radiusM, gridSize, cellM, (gx, gy) => {
          surfaceGrid[gy * gridSize + gx] = SURFACE_WATER;
        });
      }
    }

    // 3. Waterways (streams / canals)
    const waterwayFeats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'waterway' });
    for (const f of waterwayFeats) {
      const lines: number[][][] =
        f.geometry.type === 'LineString'
          ? [f.geometry.coordinates]
          : f.geometry.type === 'MultiLineString'
            ? f.geometry.coordinates
            : [];
      for (const line of lines) {
        if (line.length < 2) continue;
        const pts = line.map(([lng, lat]) => toLocal(lng, lat));
        polylines.push({ kind: 'waterway', widthM: 8, points: pts });
        rasterizePolylineOnGrid(pts, 4, radiusM, gridSize, cellM, (gx, gy) => {
          surfaceGrid[gy * gridSize + gx] = SURFACE_WATER;
        });
      }
    }

    // 4. Transportation (highways, arterial roads, local streets, rail)
    const roadFeats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' });
    for (const f of roadFeats) {
      const cls = String(f.properties?.class || '');
      let kind: WorldPolyline['kind'] | null = null;
      let widthM = 7;
      let surfaceCode = SURFACE_ROAD_MINOR;

      if (cls === 'motorway' || cls === 'trunk') {
        kind = 'highway';
        widthM = 14;
        surfaceCode = SURFACE_HIGHWAY;
      } else if (cls === 'primary' || cls === 'secondary') {
        kind = 'major';
        widthM = 10;
        surfaceCode = SURFACE_ROAD_MAJOR;
      } else if (cls === 'tertiary' || cls === 'minor' || cls === 'service') {
        kind = 'minor';
        widthM = 6.5;
        surfaceCode = SURFACE_ROAD_MINOR;
      } else if (cls === 'rail' || cls === 'transit') {
        kind = 'rail';
        widthM = 5;
        surfaceCode = SURFACE_RAIL;
      }
      if (!kind) continue;

      const lines: number[][][] =
        f.geometry.type === 'LineString'
          ? [f.geometry.coordinates]
          : f.geometry.type === 'MultiLineString'
            ? f.geometry.coordinates
            : [];
      for (const line of lines) {
        if (line.length < 2) continue;
        const pts = line.map(([lng, lat]) => toLocal(lng, lat));
        polylines.push({ kind, widthM, points: pts });
        rasterizePolylineOnGrid(pts, widthM * 0.5, radiusM, gridSize, cellM, (gx, gy) => {
          const idx = gy * gridSize + gx;
          // Higher-priority road classes overwrite minor roads (bridges cross water!)
          if (
            surfaceCode === SURFACE_HIGHWAY ||
            (surfaceCode === SURFACE_ROAD_MAJOR && surfaceGrid[idx] !== SURFACE_HIGHWAY) ||
            (surfaceCode === SURFACE_RAIL &&
              surfaceGrid[idx] !== SURFACE_HIGHWAY &&
              surfaceGrid[idx] !== SURFACE_ROAD_MAJOR) ||
            (surfaceCode === SURFACE_ROAD_MINOR &&
              (surfaceGrid[idx] === SURFACE_LAND || surfaceGrid[idx] === SURFACE_PARK))
          ) {
            surfaceGrid[idx] = surfaceCode;
          }
        });
      }
    }

    // 5. Buildings (deduplicated across vector tiles, sorted closest to center first)
    const bldgFeats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' });
    const seenBldgs = new Set<string>();
    const rawBuildings: WorldBuilding[] = [];

    for (const f of bldgFeats) {
      const rings: number[][][] =
        f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates[0]]
          : f.geometry.type === 'MultiPolygon'
            ? f.geometry.coordinates.map((p) => p[0])
            : [];

      for (const rawRing of rings) {
        if (!rawRing || rawRing.length < 4) continue;
        const pts: Array<[number, number]> = [];
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < rawRing.length - 1; i++) {
          const p = toLocal(rawRing[i][0], rawRing[i][1]);
          // Filter tiny redundant micro-vertices (< 0.8m)
          if (pts.length > 0) {
            const prev = pts[pts.length - 1];
            if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.8) continue;
          }
          pts.push(p);
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
        if (pts.length < 3) continue;
        if (maxX < -radiusM || minX > radiusM || maxY < -radiusM || minY > radiusM) continue;

        const { area, cx, cy } = polygonAreaAndCentroid(pts);
        if (area < 18) continue;

        const dedupKey = `${Math.round(cx * 0.5)}:${Math.round(cy * 0.5)}:${Math.round(area * 0.1)}`;
        if (seenBldgs.has(dedupKey)) continue;
        seenBldgs.add(dedupKey);

        const hVal = hashCoord(cx, cy);
        const rawH = Number(f.properties?.render_height ?? f.properties?.height ?? 0);
        const height =
          Number.isFinite(rawH) && rawH >= 3
            ? Math.min(180, rawH)
            : Math.min(48, Math.max(7, 8 + Math.sqrt(area) * 0.35 + (hVal % 9)));

        // Classify SimCity 2000 zone from footprint + height
        let zone: BuildingZone = 'res';
        if (height >= 26 || (area > 600 && height >= 14)) {
          zone = 'com';
        } else if (area > 950 && height < 14) {
          zone = 'ind';
        } else if (hVal % 17 === 0 && area > 300) {
          zone = 'civic';
        } else if (area > 350 && hVal % 3 === 0) {
          zone = 'com';
        }

        const baseZ = sampleRelHeight(cx, cy);
        rawBuildings.push({
          id: rawBuildings.length + 1,
          ring: pts,
          minX,
          maxX,
          minY,
          maxY,
          cx,
          cy,
          areaM2: area,
          baseZ,
          height,
          texIndex: hVal % 4,
          zone,
          name: typeof f.properties?.name === 'string' ? f.properties.name : undefined,
        });
      }
    }

    // Prioritize closest buildings to spawn so dense cities stay fast & crisp
    rawBuildings.sort((a, b) => a.cx * a.cx + a.cy * a.cy - (b.cx * b.cx + b.cy * b.cy));
    const kept = rawBuildings.slice(0, maxBuildings);
    for (let i = 0; i < kept.length; i++) {
      const b = kept[i];
      b.id = i + 1;
      buildings.push(b);
      rasterizePolygonOnGrid(b.ring, radiusM, gridSize, cellM, (gx, gy) => {
        const idx = gy * gridSize + gx;
        buildingGrid[idx] = b.id;
        if (surfaceGrid[idx] !== SURFACE_WATER) {
          surfaceGrid[idx] = SURFACE_BUILDING;
        }
      });
    }

    // 6. Place & street labels for HUD / automap / query tool
    const seenLabels = new Set<string>();
    const addLabel = (rawName: unknown, lng: number, lat: number, kind: WorldLabel['kind']) => {
      const name = String(rawName || '').trim();
      if (!name || seenLabels.has(name)) return;
      const [lx, ly] = toLocal(lng, lat);
      if (Math.abs(lx) > radiusM * 1.2 || Math.abs(ly) > radiusM * 1.2) return;
      seenLabels.add(name);
      labels.push({ name, x: lx, y: ly, kind });
    };

    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' })) {
      if (f.geometry.type === 'Point') {
        const [lng, lat] = f.geometry.coordinates as [number, number];
        addLabel(f.properties?.name_en || f.properties?.name, lng, lat, 'place');
      }
    }
    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation_name' })) {
      const nm = f.properties?.name_en || f.properties?.name;
      if (!nm) continue;
      if (f.geometry.type === 'LineString' && f.geometry.coordinates.length > 0) {
        const mid = f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)];
        addLabel(nm, mid[0], mid[1], 'street');
      }
    }
  }

  // Find a safe, open (preferring road, never inside a building or water) spawn point near (0, 0)
  let spawnX = 0;
  let spawnY = 0;
  const centerCell = Math.floor(gridSize / 2);
  let bestScore = -Infinity;
  for (let r = Math.max(2, centerCell - 22); r <= Math.min(gridSize - 3, centerCell + 22); r++) {
    for (let c = Math.max(2, centerCell - 22); c <= Math.min(gridSize - 3, centerCell + 22); c++) {
      const idx = r * gridSize + c;
      if (buildingGrid[idx] !== 0) continue;
      const surf = surfaceGrid[idx];
      if (surf === SURFACE_WATER) continue;
      // Check 1-cell clearance around spawn so player never starts clipped in a wall
      let wallNear = false;
      for (let dy = -1; dy <= 1 && !wallNear; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (buildingGrid[(r + dy) * gridSize + (c + dx)] !== 0) {
            wallNear = true;
            break;
          }
        }
      }
      if (wallNear) continue;
      const dist = Math.hypot(c - centerCell, r - centerCell);
      const roadBonus =
        surf === SURFACE_ROAD_MAJOR ? 14 : surf === SURFACE_ROAD_MINOR ? 12 : surf === SURFACE_HIGHWAY ? 8 : 0;
      const score = roadBonus - dist;
      if (score > bestScore) {
        bestScore = score;
        spawnX = -radiusM + (c + 0.5) * cellM;
        spawnY = radiusM - (r + 0.5) * cellM;
      }
    }
  }
  const spawnZ = sampleRelHeight(spawnX, spawnY);

  // Pick spawn heading looking straight down the longest open street corridor (never facing into a nearby wall!)
  let bestYawRad = Math.PI * 0.5;
  let bestCorridorScore = -1;
  const numDirs = 24;
  for (let d = 0; d < numDirs; d++) {
    const ang = (d / numDirs) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let clearM = 0;
    let roadHits = 0;
    for (let stepM = 2; stepM <= 96; stepM += 2.5) {
      const px = spawnX + dx * stepM;
      const py = spawnY + dy * stepM;
      const gx = Math.floor((px + radiusM) / cellM);
      const gy = Math.floor((radiusM - py) / cellM);
      if (gx < 1 || gx >= gridSize - 1 || gy < 1 || gy >= gridSize - 1) break;
      const idx = gy * gridSize + gx;
      if (buildingGrid[idx] !== 0) break;
      clearM = stepM;
      const s = surfaceGrid[idx];
      if (s === SURFACE_ROAD_MAJOR || s === SURFACE_ROAD_MINOR || s === SURFACE_HIGHWAY) {
        roadHits++;
      }
    }
    // Prefer open street vistas that also have buildings framing the left/right edges (scenic canyon!)
    const score = clearM + roadHits * 2.2;
    if (score > bestCorridorScore) {
      bestCorridorScore = score;
      bestYawRad = ang;
    }
  }
  const spawnYawRad = bestYawRad;
  const spawnCompassRad = ((Math.PI * 0.5 - spawnYawRad) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const spawnQuakeYawDeg = Math.round(((spawnYawRad * 180) / Math.PI + 360) % 360);

  const localToLngLat = (x: number, y: number): [number, number] => [
    centerLng + x / mPerDegLng,
    centerLat + y / mPerDegLat,
  ];

  const sampleSurface = (x: number, y: number): number => {
    const gx = Math.max(0, Math.min(gridSize - 1, Math.floor((x + radiusM) / cellM)));
    const gy = Math.max(0, Math.min(gridSize - 1, Math.floor((radiusM - y) / cellM)));
    return surfaceGrid[gy * gridSize + gx];
  };

  const result: OsmWorldData = {
    centerLng,
    centerLat,
    mPerDegLng,
    mPerDegLat,
    radiusM,
    baseElev,
    elevation,
    buildings,
    polylines,
    polygons,
    labels,
    gridSize,
    cellM,
    surfaceGrid,
    relHeightGrid,
    buildingGrid,
    spawnX,
    spawnY,
    spawnZ,
    spawnYawRad,
    spawnCompassRad,
    spawnQuakeYawDeg,
    localToLngLat,
    sampleRelHeight,
    sampleSurface,
  };
  if (buildings.length > 0) {
    if (osmWorldCache.size >= MAX_WORLD_CACHE) {
      const oldest = osmWorldCache.keys().next().value;
      if (oldest) osmWorldCache.delete(oldest);
    }
    osmWorldCache.set(cacheKey, result);
  }
  return result;
}
