import type { Map as MapLibreMap } from 'maplibre-gl';
import type { ColorScheme } from './theme';

const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const TILE_SIZE = 256;
const MAX_CACHED_TILES = 96;

const tileCache = new Map<string, Float32Array>();
const inFlight = new Map<string, Promise<Float32Array | null>>();

export function lngLatToTileFrac(
  lng: number,
  lat: number,
  z: number
): { tx: number; ty: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const tx = ((lng + 180) / 360) * n;
  const ty =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

export function decodeTerrariumRgb(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

function getCachedTile(key: string): Float32Array | undefined {
  const hit = tileCache.get(key);
  if (!hit) return undefined;
  // Touch LRU
  tileCache.delete(key);
  tileCache.set(key, hit);
  return hit;
}

function setCachedTile(key: string, data: Float32Array): void {
  if (tileCache.size >= MAX_CACHED_TILES) {
    const oldest = tileCache.keys().next().value;
    if (oldest !== undefined) tileCache.delete(oldest);
  }
  tileCache.set(key, data);
}

let decodeCanvas: HTMLCanvasElement | null = null;
let decodeCtx: CanvasRenderingContext2D | null = null;

function ensureDecodeCtx(): CanvasRenderingContext2D | null {
  if (decodeCtx) return decodeCtx;
  if (typeof document === 'undefined') return null;
  decodeCanvas = document.createElement('canvas');
  decodeCanvas.width = TILE_SIZE;
  decodeCanvas.height = TILE_SIZE;
  decodeCtx = decodeCanvas.getContext('2d', { willReadFrequently: true });
  return decodeCtx;
}

export function fetchTerrariumTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<Float32Array | null> {
  const cz = Math.max(0, Math.min(15, Math.round(z)));
  const n = 2 ** cz;
  const wx = ((x % n) + n) % n;
  if (y < 0 || y >= n) return Promise.resolve(null);
  if (signal?.aborted) return Promise.resolve(null);

  const key = `${cz}/${wx}/${y}`;
  const cached = getCachedTile(key);
  if (cached) return Promise.resolve(cached);

  const pending = inFlight.get(key);
  if (pending) return pending;

  const url = `${TERRARIUM_URL}/${cz}/${wx}/${y}.png`;

  const decodeSource = (src: CanvasImageSource): Float32Array | null => {
    const ctx = ensureDecodeCtx();
    if (!ctx) return null;
    ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    ctx.drawImage(src, 0, 0, TILE_SIZE, TILE_SIZE);
    const rgba = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
    const elev = new Float32Array(TILE_SIZE * TILE_SIZE);
    for (let i = 0; i < elev.length; i++) {
      const off = i << 2;
      elev[i] = decodeTerrariumRgb(rgba[off], rgba[off + 1], rgba[off + 2]);
    }
    setCachedTile(key, elev);
    return elev;
  };

  const p: Promise<Float32Array | null> = (async () => {
    if (typeof fetch === 'function' && typeof createImageBitmap === 'function') {
      try {
        const timeoutSig =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(6000)
            : undefined;
        const fetchSignal =
          signal && timeoutSig && typeof AbortSignal.any === 'function'
            ? AbortSignal.any([signal, timeoutSig])
            : signal ?? timeoutSig;
        const res = await fetch(url, { mode: 'cors', signal: fetchSignal });
        if (!res.ok) return null;
        const blob = await res.blob();
        if (signal?.aborted) return null;
        const bmp = await createImageBitmap(blob);
        try {
          return decodeSource(bmp);
        } finally {
          bmp.close();
        }
      } catch {
        return null;
      }
    }

    return new Promise<Float32Array | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      const timer = setTimeout(() => resolve(null), 6000);
      img.onload = () => {
        clearTimeout(timer);
        try {
          resolve(decodeSource(img));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, p);
  return p;
}

export function sampleCachedElevationMeters(
  lng: number,
  lat: number,
  z: number
): number | null {
  const cz = Math.max(0, Math.min(15, Math.round(z)));
  const n = 2 ** cz;
  const { tx, ty } = lngLatToTileFrac(lng, lat, cz);
  const pxGlobal = tx * TILE_SIZE;
  const pyGlobal = ty * TILE_SIZE;

  const x0 = Math.floor(pxGlobal);
  const y0 = Math.floor(pyGlobal);
  const fx = pxGlobal - x0;
  const fy = pyGlobal - y0;

  const readPx = (gx: number, gy: number): number | null => {
    const tileX = ((Math.floor(gx / TILE_SIZE) % n) + n) % n;
    const tileY = Math.floor(gy / TILE_SIZE);
    if (tileY < 0 || tileY >= n) return null;
    const tile = tileCache.get(`${cz}/${tileX}/${tileY}`);
    if (!tile) return null;
    const lx = ((gx % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const ly = ((gy % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    return tile[ly * TILE_SIZE + lx];
  };

  const v00 = readPx(x0, y0);
  if (v00 === null) return null;
  const v10 = readPx(x0 + 1, y0) ?? v00;
  const v01 = readPx(x0, y0 + 1) ?? v00;
  const v11 = readPx(x0 + 1, y0 + 1) ?? v00;

  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fy;
}

export interface ElevationGrid {
  cols: number;
  rows: number;
  west: number;
  south: number;
  east: number;
  north: number;
  cellMetersX: number;
  cellMetersY: number;
  heights: Float32Array; // row 0 = north (maxLat), row rows-1 = south (minLat)
  minElev: number;
  maxElev: number;
  sampleAtLngLat: (lng: number, lat: number) => number;
  sampleAtLocalMeters: (mx: number, my: number, centerLng: number, centerLat: number) => number;
  sampleSlopeDegAt: (col: number, row: number) => number;
}

export async function sampleElevationGrid(opts: {
  west: number;
  south: number;
  east: number;
  north: number;
  cols: number;
  rows: number;
  zoom?: number;
}): Promise<ElevationGrid> {
  const { west, south, east, north, cols, rows } = opts;
  const midLat = (south + north) * 0.5;
  const spanMetersX = Math.max(
    1,
    Math.abs(east - west) * 111320 * Math.max(0.15, Math.cos((midLat * Math.PI) / 180))
  );
  const spanMetersY = Math.max(1, Math.abs(north - south) * 110540);
  const cellMetersX = spanMetersX / Math.max(1, cols - 1);
  const cellMetersY = spanMetersY / Math.max(1, rows - 1);

  const z =
    opts.zoom !== undefined
      ? Math.max(4, Math.min(14, Math.round(opts.zoom)))
      : spanMetersX < 1800
        ? 14
        : spanMetersX < 6000
          ? 13
          : spanMetersX < 20000
            ? 12
            : 11;

  const nw = lngLatToTileFrac(west, north, z);
  const se = lngLatToTileFrac(east, south, z);
  const minTx = Math.floor(nw.tx);
  const maxTx = Math.floor(se.tx);
  const minTy = Math.floor(nw.ty);
  const maxTy = Math.floor(se.ty);

  const tilePromises: Array<Promise<Float32Array | null>> = [];
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (tilePromises.length < 25) {
        tilePromises.push(fetchTerrariumTile(z, tx, ty));
      }
    }
  }
  await Promise.all(tilePromises);

  const heights = new Float32Array(cols * rows);
  let minElev = Infinity;
  let maxElev = -Infinity;

  // Precompute Mercator tile coordinates per row/col instead of calling log/tan/cos 16,384 times
  const nTilesGrid = 1 << z;
  const colTileX = new Float64Array(cols);
  for (let c = 0; c < cols; c++) {
    const lng = west + (east - west) * (c / Math.max(1, cols - 1));
    colTileX[c] = ((lng + 180) / 360) * nTilesGrid * TILE_SIZE;
  }
  let gLastTx = -1;
  let gLastTy = -1;
  let gLastTile: Float32Array | null = null;
  const readGridPx = (gx: number, gy: number): number | null => {
    const tx = ((Math.floor(gx / TILE_SIZE) % nTilesGrid) + nTilesGrid) % nTilesGrid;
    const ty = Math.floor(gy / TILE_SIZE);
    if (ty < 0 || ty >= nTilesGrid) return null;
    if (tx !== gLastTx || ty !== gLastTy) {
      gLastTx = tx;
      gLastTy = ty;
      gLastTile = tileCache.get(`${z}/${tx}/${ty}`) ?? null;
    }
    if (!gLastTile) return null;
    const lx = ((gx % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const ly = ((gy % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    return gLastTile[ly * TILE_SIZE + lx];
  };

  for (let r = 0; r < rows; r++) {
    const tLat = r / Math.max(1, rows - 1);
    const lat = north + (south - north) * tLat;
    const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
    const rad = (clampedLat * Math.PI) / 180;
    const pyGlobal = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * nTilesGrid * TILE_SIZE;
    const y0 = Math.floor(pyGlobal);
    const fy = pyGlobal - y0;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const pxGlobal = colTileX[c];
      const x0 = Math.floor(pxGlobal);
      const fx = pxGlobal - x0;
      const v00 = readGridPx(x0, y0);
      let h = 0;
      if (v00 !== null) {
        const v10 = readGridPx(x0 + 1, y0) ?? v00;
        const v01 = readGridPx(x0, y0 + 1) ?? v00;
        const v11 = readGridPx(x0 + 1, y0 + 1) ?? v00;
        const top = v00 + (v10 - v00) * fx;
        const bot = v01 + (v11 - v01) * fx;
        h = top + (bot - top) * fy;
      }
      heights[rowOff + c] = h;
      if (h < minElev) minElev = h;
      if (h > maxElev) maxElev = h;
    }
  }

  if (!Number.isFinite(minElev)) {
    minElev = 0;
    maxElev = 0;
  }

  const sampleAtLngLat = (lng: number, lat: number): number => {
    const u = ((lng - west) / Math.max(1e-9, east - west)) * (cols - 1);
    const v = ((north - lat) / Math.max(1e-9, north - south)) * (rows - 1);
    const c0 = Math.max(0, Math.min(cols - 1, Math.floor(u)));
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(v)));
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const fc = Math.max(0, Math.min(1, u - c0));
    const fr = Math.max(0, Math.min(1, v - r0));
    const h00 = heights[r0 * cols + c0];
    const h10 = heights[r0 * cols + c1];
    const h01 = heights[r1 * cols + c0];
    const h11 = heights[r1 * cols + c1];
    const top = h00 + (h10 - h00) * fc;
    const bot = h01 + (h11 - h01) * fc;
    return top + (bot - top) * fr;
  };

  const sampleAtLocalMeters = (
    mx: number,
    my: number,
    centerLng: number,
    centerLat: number
  ): number => {
    const mPerDegLat = 110540;
    const mPerDegLng = 111320 * Math.max(0.15, Math.cos((centerLat * Math.PI) / 180));
    const lng = centerLng + mx / mPerDegLng;
    const lat = centerLat + my / mPerDegLat;
    return sampleAtLngLat(lng, lat);
  };

  const sampleSlopeDegAt = (col: number, row: number): number => {
    const cL = Math.max(0, col - 1);
    const cR = Math.min(cols - 1, col + 1);
    const rU = Math.max(0, row - 1);
    const rD = Math.min(rows - 1, row + 1);
    const dzdx = (heights[row * cols + cR] - heights[row * cols + cL]) / (Math.max(1, cR - cL) * cellMetersX);
    const dzdy = (heights[rU * cols + col] - heights[rD * cols + col]) / (Math.max(1, rD - rU) * cellMetersY);
    return (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
  };

  return {
    cols,
    rows,
    west,
    south,
    east,
    north,
    cellMetersX,
    cellMetersY,
    heights,
    minElev,
    maxElev,
    sampleAtLngLat,
    sampleAtLocalMeters,
    sampleSlopeDegAt,
  };
}

/**
 * CalTopo-style Slope Angle Shading RGBA ramp (degrees -> [R, G, B, A]).
 * Matches standard backcountry avalanche terrain slope angle bands (27° through 51°+).
 */
export function slopeDegreesToCalTopoRgba(deg: number): [number, number, number, number] {
  if (deg < 27) return [0, 0, 0, 0];
  if (deg < 30) return [244, 224, 77, 138]; // 27-29° yellow
  if (deg < 32) return [245, 159, 42, 154]; // 30-31° orange
  if (deg < 35) return [238, 91, 43, 168]; // 32-34° red-orange
  if (deg < 46) return [217, 38, 38, 182]; // 35-45° crimson avalanche prime
  if (deg < 51) return [147, 51, 234, 188]; // 46-50° purple
  return [59, 91, 219, 196]; // 51°+ steep cliff blue
}

export interface CalTopoOverlayOptions {
  showHillshade: boolean;
  showSlopeShading: boolean;
  showContours: boolean;
  colorScheme: ColorScheme;
}

// Reusable scratch canvas + ImageData + viewport memo key for CalTopo terrain overlay
let rasterCanvas: HTMLCanvasElement | null = null;
let rasterCtx: CanvasRenderingContext2D | null = null;
let rasterImg: ImageData | null = null;
let lastOverlayKey = '';

function ensureRasterScratch(cols: number, rows: number): { ctx: CanvasRenderingContext2D; img: ImageData } | null {
  if (typeof document === 'undefined') return null;
  if (!rasterCanvas) {
    rasterCanvas = document.createElement('canvas');
    rasterCanvas.width = cols;
    rasterCanvas.height = rows;
    rasterCtx = rasterCanvas.getContext('2d');
    rasterImg = rasterCtx ? rasterCtx.createImageData(cols, rows) : null;
  } else if (rasterCanvas.width !== cols || rasterCanvas.height !== rows) {
    rasterCanvas.width = cols;
    rasterCanvas.height = rows;
    rasterCtx = rasterCanvas.getContext('2d');
    rasterImg = rasterCtx ? rasterCtx.createImageData(cols, rows) : null;
  }
  return rasterCtx && rasterImg ? { ctx: rasterCtx, img: rasterImg } : null;
}

export function clearTerrainOverlayCache(): void {
  lastOverlayKey = '';
}

export function releaseElevationBuffers(): void {
  lastOverlayKey = '';
  if (rasterCanvas) {
    rasterCanvas.width = 0;
    rasterCanvas.height = 0;
    rasterCanvas = null;
    rasterCtx = null;
    rasterImg = null;
  }
  if (decodeCanvas) {
    decodeCanvas.width = 0;
    decodeCanvas.height = 0;
    decodeCanvas = null;
    decodeCtx = null;
  }
}

/**
 * Computes and renders CalTopo-style terrain overlays directly from AWS Terrarium DEM tiles:
 * - Multidirectional Horn-gradient hillshade
 * - Slope Angle Shading (27°–51°+ avalanche terrain bands)
 * - Marching-squares elevation contours (auto-interval with bold 5x index contours)
 */
export async function renderCalTopoTerrainOverlay(
  canvas: HTMLCanvasElement,
  map: MapLibreMap,
  opts: CalTopoOverlayOptions,
  signal?: AbortSignal
): Promise<void> {
  const ctx = canvas.getContext('2d');
  const mapCanvas = map.getCanvas();
  const w = mapCanvas.clientWidth;
  const h = mapCanvas.clientHeight;
  if (!ctx || !w || !h) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  const mc = map.getCenter();
  const overlayKey = `${pw}x${ph}|${mc.lng.toFixed(5)},${mc.lat.toFixed(5)}|${map.getZoom().toFixed(2)}|${map.getBearing().toFixed(1)}|${map.getPitch().toFixed(1)}|${opts.showHillshade ? 1 : 0}${opts.showSlopeShading ? 1 : 0}${opts.showContours ? 1 : 0}|${opts.colorScheme}`;
  if (overlayKey === lastOverlayKey && canvas.width === pw && canvas.height === ph) {
    return;
  }
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!opts.showHillshade && !opts.showSlopeShading && !opts.showContours) {
    return;
  }

  const zoom = map.getZoom();
  const bounds = map.getBounds();
  // Step DEM zoom down dynamically when viewport spans >25 tiles so ultra-wide screens never suffer flat cutoffs
  let demZ = Math.max(4, Math.min(14, Math.floor(zoom) + 1));
  let nw = lngLatToTileFrac(bounds.getWest(), bounds.getNorth(), demZ);
  let se = lngLatToTileFrac(bounds.getEast(), bounds.getSouth(), demZ);
  let minTx = Math.floor(nw.tx);
  let maxTx = Math.floor(se.tx);
  let minTy = Math.floor(nw.ty);
  let maxTy = Math.floor(se.ty);
  while (demZ > 4 && (maxTx - minTx + 1) * (maxTy - minTy + 1) > 25) {
    demZ -= 1;
    nw = lngLatToTileFrac(bounds.getWest(), bounds.getNorth(), demZ);
    se = lngLatToTileFrac(bounds.getEast(), bounds.getSouth(), demZ);
    minTx = Math.floor(nw.tx);
    maxTx = Math.floor(se.tx);
    minTy = Math.floor(nw.ty);
    maxTy = Math.floor(se.ty);
  }

  const fetches: Array<Promise<Float32Array | null>> = [];
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (fetches.length < 30) {
        fetches.push(fetchTerrariumTile(demZ, tx, ty, signal));
      }
    }
  }
  await Promise.all(fetches);
  if (signal?.aborted) return;

  // Adaptive screen grid (~280x180 samples) for crisp contours & fast <6ms computation
  const step = Math.max(3, Math.ceil(Math.max(w, h) / 280));
  const cols = Math.ceil(w / step) + 1;
  const rows = Math.ceil(h / step) + 1;
  const elev = new Float32Array(cols * rows);
  let minE = Infinity;
  let maxE = -Infinity;

  // Fast linear Mercator sampling when flat/north-up (avoids ~50,000 map.unproject() matrix inversions);
  // falls back to per-point map.unproject() whenever tilted or rotated.
  const isFlatNorthUp = Math.abs(map.getPitch()) < 0.1 && Math.abs(map.getBearing()) < 0.1;
  if (isFlatNorthUp) {
    const nTiles = 2 ** demZ;
    const tl = map.unproject([0, 0]);
    const br = map.unproject([w, h]);
    const tfTL = lngLatToTileFrac(tl.lng, tl.lat, demZ);
    const tfBR = lngLatToTileFrac(br.lng, br.lat, demZ);
    const pxTLx = tfTL.tx * TILE_SIZE;
    const pxTLy = tfTL.ty * TILE_SIZE;
    const pxSpanX = (tfBR.tx - tfTL.tx) * TILE_SIZE;
    const pxSpanY = (tfBR.ty - tfTL.ty) * TILE_SIZE;

    let lastTx = -1;
    let lastTy = -1;
    let lastTile: Float32Array | null = null;
    const readCachedPx = (gx: number, gy: number): number | null => {
      const tileX = ((Math.floor(gx / TILE_SIZE) % nTiles) + nTiles) % nTiles;
      const tileY = Math.floor(gy / TILE_SIZE);
      if (tileY < 0 || tileY >= nTiles) return null;
      if (tileX !== lastTx || tileY !== lastTy) {
        lastTx = tileX;
        lastTy = tileY;
        lastTile = tileCache.get(`${demZ}/${tileX}/${tileY}`) ?? null;
      }
      if (!lastTile) return null;
      const lx = ((gx % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
      const ly = ((gy % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
      return lastTile[ly * TILE_SIZE + lx];
    };

    for (let r = 0; r < rows; r++) {
      const sy = Math.min(h, r * step);
      const pyGlobal = pxTLy + (sy / h) * pxSpanY;
      const y0 = Math.floor(pyGlobal);
      const fy = pyGlobal - y0;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const sx = Math.min(w, c * step);
        const pxGlobal = pxTLx + (sx / w) * pxSpanX;
        const x0 = Math.floor(pxGlobal);
        const fx = pxGlobal - x0;
        const v00 = readCachedPx(x0, y0);
        let zVal = 0;
        if (v00 !== null) {
          const v10 = readCachedPx(x0 + 1, y0) ?? v00;
          const v01 = readCachedPx(x0, y0 + 1) ?? v00;
          const v11 = readCachedPx(x0 + 1, y0 + 1) ?? v00;
          const top = v00 + (v10 - v00) * fx;
          const bot = v01 + (v11 - v01) * fx;
          zVal = top + (bot - top) * fy;
        }
        elev[rowOff + c] = zVal;
        if (zVal < minE) minE = zVal;
        if (zVal > maxE) maxE = zVal;
      }
    }
  } else {
    // Fast 16x12 coarse control-grid bilinear unprojection (~221 unproject calls instead of ~50,000)
    const gxN = 16;
    const gyN = 12;
    const gLng = new Float64Array((gxN + 1) * (gyN + 1));
    const gLat = new Float64Array((gxN + 1) * (gyN + 1));
    for (let gy = 0; gy <= gyN; gy++) {
      const sy = (gy / gyN) * h;
      for (let gx = 0; gx <= gxN; gx++) {
        const sx = (gx / gxN) * w;
        const ll = map.unproject([sx, sy]);
        const gi = gy * (gxN + 1) + gx;
        gLng[gi] = ll.lng;
        gLat[gi] = ll.lat;
      }
    }
    const stride = gxN + 1;
    for (let r = 0; r < rows; r++) {
      const sy = Math.min(h, r * step);
      const uy = (sy / Math.max(1, h)) * gyN;
      const y0 = Math.min(gyN - 1, Math.floor(uy));
      const fy = uy - y0;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const sx = Math.min(w, c * step);
        const ux = (sx / Math.max(1, w)) * gxN;
        const x0 = Math.min(gxN - 1, Math.floor(ux));
        const fx = ux - x0;
        const i00 = y0 * stride + x0;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;
        const lng =
          (gLng[i00] + (gLng[i10] - gLng[i00]) * fx) * (1 - fy) +
          (gLng[i01] + (gLng[i11] - gLng[i01]) * fx) * fy;
        const lat =
          (gLat[i00] + (gLat[i10] - gLat[i00]) * fx) * (1 - fy) +
          (gLat[i01] + (gLat[i11] - gLat[i01]) * fx) * fy;
        const zVal = sampleCachedElevationMeters(lng, lat, demZ) ?? 0;
        elev[rowOff + c] = zVal;
        if (zVal < minE) minE = zVal;
        if (zVal > maxE) maxE = zVal;
      }
    }
  }

  // Measure exact geodesic meters per sample step via map.unproject
  // (avoids 256px vs MapLibre 512px tile-scale 2x error and stays exact under any latitude/zoom/rotation)
  const midX = w * 0.5;
  const midY = h * 0.5;
  const llC = map.unproject([midX, midY]);
  const llX = map.unproject([midX + step, midY]);
  const llY = map.unproject([midX, midY + step]);
  const cosLat = Math.max(0.15, Math.cos((llC.lat * Math.PI) / 180));
  const cellMX = Math.max(
    0.5,
    Math.hypot((llX.lng - llC.lng) * 111320 * cosLat, (llX.lat - llC.lat) * 110540)
  );
  const cellMY = Math.max(
    0.5,
    Math.hypot((llY.lng - llC.lng) * 111320 * cosLat, (llY.lat - llC.lat) * 110540)
  );
  const inv8CellX = 1 / (8 * cellMX);
  const inv8CellY = 1 / (8 * cellMY);

  // 1. Multidirectional Hillshade + CalTopo Slope Angle Shading raster
  if (opts.showHillshade || opts.showSlopeShading) {
    const scratch = ensureRasterScratch(cols, rows);
    if (scratch && rasterCanvas) {
      const { ctx: rCtx, img } = scratch;
      const d = img.data;
      d.fill(0);
      const isDark = opts.colorScheme === 'dark';

      // Multidirectional sun vectors (NW 315°, W 270°, N 360°, SW 225° at 38° elevation)
      const sinAlt = Math.sin((38 * Math.PI) / 180);
      const cosAlt = Math.cos((38 * Math.PI) / 180);
      const suns: ReadonlyArray<[number, number, number]> = [
        [Math.cos((315 * Math.PI) / 180) * cosAlt, Math.sin((315 * Math.PI) / 180) * cosAlt, 0.45],
        [Math.cos((270 * Math.PI) / 180) * cosAlt, Math.sin((270 * Math.PI) / 180) * cosAlt, 0.25],
        [Math.cos((360 * Math.PI) / 180) * cosAlt, Math.sin((360 * Math.PI) / 180) * cosAlt, 0.18],
        [Math.cos((225 * Math.PI) / 180) * cosAlt, Math.sin((225 * Math.PI) / 180) * cosAlt, 0.12],
      ];

      for (let r = 1; r < rows - 1; r++) {
        const rPrev = (r - 1) * cols;
        const rCur = r * cols;
        const rNext = (r + 1) * cols;
        for (let c = 1; c < cols - 1; c++) {
          // Horn's 3x3 weighted gradient
          const dzdx =
            (elev[rPrev + c + 1] +
              2 * elev[rCur + c + 1] +
              elev[rNext + c + 1] -
              (elev[rPrev + c - 1] + 2 * elev[rCur + c - 1] + elev[rNext + c - 1])) *
            inv8CellX;
          const dzdy =
            (elev[rPrev + c - 1] +
              2 * elev[rPrev + c] +
              elev[rPrev + c + 1] -
              (elev[rNext + c - 1] + 2 * elev[rNext + c] + elev[rNext + c + 1])) *
            inv8CellY;

          const gradMag = Math.hypot(dzdx, dzdy);
          const off = (rCur + c) << 2;

          let outR = 0;
          let outG = 0;
          let outB = 0;
          let outA = 0;

          if (opts.showHillshade && gradMag > 0.015) {
            const invLen = 1 / Math.hypot(dzdx, dzdy, 1);
            const nx = -dzdx * invLen;
            const ny = -dzdy * invLen;
            const nz = invLen;
            let shade = 0;
            for (const [sx, sy, weight] of suns) {
              shade += Math.max(0, nx * sx + ny * sy + nz * sinAlt) * weight;
            }
            const delta = shade - 0.62;
            if (delta < 0) {
              // Shadow side
              outR = isDark ? 0 : 28;
              outG = isDark ? 0 : 38;
              outB = isDark ? 6 : 34;
              outA = Math.min(115, Math.round(-delta * 215));
            } else {
              // Sunlit highlight side
              outR = 255;
              outG = isDark ? 250 : 252;
              outB = isDark ? 236 : 240;
              outA = Math.min(isDark ? 52 : 66, Math.round(delta * 155));
            }
          }

          if (opts.showSlopeShading) {
            const slopeDeg = (Math.atan(gradMag) * 180) / Math.PI;
            if (slopeDeg >= 27) {
              if (slopeDeg < 30) { outR = 244; outG = 224; outB = 77; outA = 138; }
              else if (slopeDeg < 32) { outR = 245; outG = 159; outB = 42; outA = 154; }
              else if (slopeDeg < 35) { outR = 238; outG = 91; outB = 43; outA = 168; }
              else if (slopeDeg < 46) { outR = 217; outG = 38; outB = 38; outA = 182; }
              else if (slopeDeg < 51) { outR = 147; outG = 51; outB = 234; outA = 188; }
              else { outR = 59; outG = 91; outB = 219; outA = 196; }
            }
          }

          d[off] = outR;
          d[off + 1] = outG;
          d[off + 2] = outB;
          d[off + 3] = outA;
        }
      }

      rCtx.putImageData(img, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(rasterCanvas, 0, 0, cols - 1, rows - 1, 0, 0, (cols - 1) * step, (rows - 1) * step);
      ctx.restore();
    }
  }

  // 2. Marching-Squares Elevation Contours (auto interval + bold 5x index contours + inline elevation labels)
  if (opts.showContours && maxE - minE >= 4) {
    const baseInterval =
      zoom >= 14.5 ? 10 : zoom >= 13 ? 20 : zoom >= 11.5 ? 40 : zoom >= 10 ? 100 : 250;
    const niceSteps = [10, 20, 40, 50, 100, 200, 250, 500];
    let effectiveStep = baseInterval;
    const spanE = maxE - Math.max(1, minE);
    for (const s of niceSteps) {
      if (s >= baseInterval && spanE / s <= 58) {
        effectiveStep = s;
        break;
      }
      if (s > effectiveStep) effectiveStep = s;
    }
    const firstLevel = Math.ceil(Math.max(1, minE) / effectiveStep) * effectiveStep;
    const lastLevel = Math.floor(maxE / effectiveStep) * effectiveStep;

    const isDark = opts.colorScheme === 'dark';
    const minorStroke = isDark ? 'rgba(196, 176, 138, 0.36)' : 'rgba(130, 88, 46, 0.4)';
    const indexStroke = isDark ? 'rgba(232, 206, 156, 0.72)' : 'rgba(110, 68, 28, 0.78)';

    const interp = (a: number, b: number, level: number): number => {
      const denom = b - a;
      if (Math.abs(denom) < 1e-6) return 0.5;
      return Math.max(0, Math.min(1, (level - a) / denom));
    };

    const labelCandidates: Array<{ x: number; y: number; angle: number; text: string }> = [];

    // Cell-outer Marching Squares: visit every cell ONCE and test only the 0-2 levels inside [cellMin, cellMax] (30x-50x faster!)
    const minorPath = new Path2D();
    const indexPath = new Path2D();
    let indexSegCount = 0;

    for (let r = 0; r < rows - 1; r++) {
      const y0 = r * step;
      const y1 = y0 + step;
      const r0 = r * cols;
      const r1 = r0 + cols;
      for (let c = 0; c < cols - 1; c++) {
        const v0 = elev[r0 + c];
        const v1 = elev[r0 + c + 1];
        const v2 = elev[r1 + c + 1];
        const v3 = elev[r1 + c];

        let cMin = v0;
        let cMax = v0;
        if (v1 < cMin) cMin = v1; else if (v1 > cMax) cMax = v1;
        if (v2 < cMin) cMin = v2; else if (v2 > cMax) cMax = v2;
        if (v3 < cMin) cMin = v3; else if (v3 > cMax) cMax = v3;

        if (cMax < firstLevel || cMin > lastLevel) continue;

        const lvlStart = Math.max(firstLevel, Math.ceil(cMin / effectiveStep) * effectiveStep);
        const lvlEnd = Math.min(lastLevel, Math.floor(cMax / effectiveStep) * effectiveStep);
        if (lvlStart > lvlEnd) continue;

        const x0 = c * step;
        const x1 = x0 + step;

        for (let level = lvlStart; level <= lvlEnd; level += effectiveStep) {
          const mask =
            (v0 >= level ? 8 : 0) |
            (v1 >= level ? 4 : 0) |
            (v2 >= level ? 2 : 0) |
            (v3 >= level ? 1 : 0);
          if (mask === 0 || mask === 15) continue;

          const isIndex = Math.round(level / effectiveStep) % 5 === 0;
          const path = isIndex ? indexPath : minorPath;
          const tx = x0 + interp(v0, v1, level) * step;
          const ry = y0 + interp(v1, v2, level) * step;
          const bx = x0 + interp(v3, v2, level) * step;
          const ly = y0 + interp(v0, v3, level) * step;

          const seg = (ax: number, ay: number, ex: number, ey: number) => {
            path.moveTo(ax, ay);
            path.lineTo(ex, ey);
            if (isIndex && (indexSegCount++ % 18 === 9)) {
              const mx = (ax + ex) * 0.5;
              const my = (ay + ey) * 0.5;
              if (
                mx > 70 &&
                mx < w - 90 &&
                my > 74 &&
                my < h - 64 &&
                !(mx < 420 && my < 90)
              ) {
                let ang = Math.atan2(ey - ay, ex - ax);
                if (ang > Math.PI * 0.5) ang -= Math.PI;
                if (ang < -Math.PI * 0.5) ang += Math.PI;
                labelCandidates.push({ x: mx, y: my, angle: ang, text: `${Math.round(level)}m` });
              }
            }
          };

          switch (mask) {
            case 1:
            case 14:
              seg(x0, ly, bx, y1);
              break;
            case 2:
            case 13:
              seg(bx, y1, x1, ry);
              break;
            case 3:
            case 12:
              seg(x0, ly, x1, ry);
              break;
            case 4:
            case 11:
              seg(tx, y0, x1, ry);
              break;
            case 5:
              seg(x0, ly, tx, y0);
              seg(bx, y1, x1, ry);
              break;
            case 6:
            case 9:
              seg(tx, y0, bx, y1);
              break;
            case 7:
            case 8:
              seg(x0, ly, tx, y0);
              break;
            case 10:
              seg(x0, ly, bx, y1);
              seg(tx, y0, x1, ry);
              break;
          }
        }
      }
    }

    ctx.strokeStyle = minorStroke;
    ctx.lineWidth = 0.75;
    ctx.stroke(minorPath);
    ctx.strokeStyle = indexStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke(indexPath);

    // Stamp well-spaced inline contour elevation labels along 5x index contours
    if (labelCandidates.length > 0) {
      const placed: Array<[number, number]> = [];
      ctx.save();
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = isDark ? 'rgba(18, 24, 19, 0.92)' : 'rgba(244, 240, 228, 0.92)';
      ctx.fillStyle = isDark ? '#e8d29e' : '#6e441c';
      for (const cand of labelCandidates) {
        if (placed.length >= 24) break;
        let tooClose = false;
        for (const [px, py] of placed) {
          if (Math.hypot(cand.x - px, cand.y - py) < 128) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        placed.push([cand.x, cand.y]);
        ctx.save();
        ctx.translate(cand.x, cand.y);
        ctx.rotate(cand.angle);
        ctx.strokeText(cand.text, 0, 0);
        ctx.fillText(cand.text, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // 3. Compact Slope Angle Legend (bottom-center-right, only when slope shading is active)
  if (opts.showSlopeShading && w >= 420) {
    const isDark = opts.colorScheme === 'dark';
    const bands: ReadonlyArray<[string, string]> = [
      ['27°', '#f4e04d'],
      ['30°', '#f59f2a'],
      ['32°', '#ee5b2b'],
      ['35°', '#d92626'],
      ['46°', '#9333ea'],
      ['51°+', '#3b5bdb'],
    ];
    const swW = 30;
    const barW = bands.length * swW + 12;
    const barH = 26;
    const bx = Math.max(14, w - barW - 68);
    const by = h - barH - 40;
    ctx.save();
    ctx.fillStyle = isDark ? 'rgba(18, 22, 19, 0.86)' : 'rgba(246, 243, 234, 0.9)';
    ctx.fillRect(bx, by, barW, barH);
    ctx.strokeStyle = isDark ? 'rgba(168, 184, 172, 0.35)' : 'rgba(60, 56, 48, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, barW - 1, barH - 1);
    ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i < bands.length; i++) {
      const [lbl, col] = bands[i];
      const sx = bx + 6 + i * swW;
      ctx.fillStyle = col;
      ctx.fillRect(sx, by + 4, swW - 2, 7);
      ctx.fillStyle = isDark ? '#dce6de' : '#262420';
      ctx.fillText(lbl, sx + (swW - 2) * 0.5, by + 13);
    }
    ctx.restore();
  }

  lastOverlayKey = overlayKey;
}
