/**
 * Runtime OSM + Terrarium DEM -> Quake 1 BSP v29 binary compiler.
 *
 * Compiles live OpenStreetMap footprints + AWS Terrarium DEM elevation from
 * `OsmWorldData` into a valid binary Quake 1 BSP v29 (`maps/bitmaps.bsp`)
 * consumable directly by Triang3l/WebQuake:
 * - Accurate WebQuake face winding (clockwise from front, matching gl.cullFace(gl.FRONT))
 * - Subdivided surfaces guaranteeing extents <= 224 Quake units (<= 15x15 luxels)
 *   so WebQuake's 1024x1024 lightmap atlas never overflows
 * - Baked directional sunlight + ambient lightmaps across terrain & buildings
 * - True 2D spatial KD-tree for both render BSP nodes/leafs (hull 0) and
 *   player-expanded solid collision clipnodes (hull 1 & hull 2) so the player
 *   walks up real DEM hills and collides solidly with buildings
 * - Clean-room procedural Quake-style miptex textures + swirling *water + sky1
 */

import {
  SURFACE_HIGHWAY,
  SURFACE_PARK,
  SURFACE_ROAD_MAJOR,
  SURFACE_ROAD_MINOR,
  SURFACE_WATER,
  type OsmWorldData,
} from './osmWorld';
import {
  getQuakeTexturePack,
  quantizeRgbaToPalette,
  type ProceduralTexture,
  type QuakeTexturePack,
} from './quakeTextures';

export const QUAKE_UNITS_PER_METER = 24;

const BSP_VERSION = 29;
const GRID_CELLS = 18; // 18x18 terrain grid
const CELL_QU = 224;   // <= 224 ensures every terrain cell fits in <= 15x15 lightmap luxels
const HALF_QU = (GRID_CELLS * CELL_QU) / 2; // 2016 Quake units (~84m radius, 168m x 168m arena)
const MAX_FACE_SPAN_QU = 144;
const MAX_BUILDINGS = 64;
const PLAYER_RADIUS_QU = 16;
const PLAYER_FOOT_QU = 24;
const PLAYER_HEAD_QU = 32;

const CONTENTS_EMPTY = -1;
const CONTENTS_SOLID = -2;

const TEX_IDX = {
  mossyStone: 0,
  stoneBrick: 1,
  gothicWin: 2,
  rustWall: 3,
  ironBase: 4,
  woodEaves: 5,
  doorWood: 6,
  roofSlate: 7,
  roadCobble: 8,
  groundMoss: 9,
  water: 10,
  lavaGrate: 11,
  sky: 12,
  flame: 13,
} as const;

type Vec3 = [number, number, number];

interface BspPlane {
  nx: number;
  ny: number;
  nz: number;
  dist: number;
  type: number;
}

interface BspTexinfo {
  s: [number, number, number, number];
  t: [number, number, number, number];
  texIdx: number;
  flags: number;
}

interface BspFace {
  planeNum: number;
  side: number;
  firstEdge: number;
  numEdges: number;
  texinfo: number;
  styles: [number, number, number, number];
  lightOfs: number;
  centerX: number;
  centerY: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  isSky: boolean;
}

interface BspNode {
  planeNum: number;
  child0: number;
  child1: number;
  mins: [number, number, number];
  maxs: [number, number, number];
  firstFace: number;
  numFaces: number;
}

interface BspLeaf {
  contents: number;
  visOfs: number;
  mins: [number, number, number];
  maxs: [number, number, number];
  firstMarkSurface: number;
  numMarkSurfaces: number;
  markSurfaces: number[];
}

interface BspClipnode {
  planeNum: number;
  child0: number;
  child1: number;
}

interface BuildingBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  baseZ: number;
  groundAvg: number;
  topZ: number;
  wallTexIdx: number;
}

export interface CompiledQuakeBsp {
  buffer: ArrayBuffer;
  spawnQu: Vec3;
  spawnYawDeg: number;
  buildingCount: number;
  faceCount: number;
  surfedgeCount: number;
  leafCount: number;
  clipnodeCount: number;
  unitsPerMeter: number;
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function clampInt16(v: number): number {
  const r = Math.round(v);
  return r < -32767 ? -32767 : r > 32767 ? 32767 : r;
}

let cachedMipTextureLump: Uint8Array | null = null;
let cachedMipTextureReal = false;

function buildMipTextureLump(
  textures: ProceduralTexture[],
  palette: Uint8Array,
  isRealPack: boolean
): Uint8Array {
  if (cachedMipTextureLump && cachedMipTextureReal === isRealPack) return cachedMipTextureLump;
  const count = textures.length;
  const headerSize = 4 + count * 4;
  const mipBlocks: Uint8Array[] = [];

  for (const tex of textures) {
    const w = tex.width;
    const h = tex.height;
    const isSky = tex.name.toLowerCase().startsWith('sky');
    // Quantize texture into the 256-color Quake palette
    // Allow fullbrights on gothic windows, glowing molten lava grates, and torch flames
    const indexed = quantizeRgbaToPalette(
      tex.rgba,
      palette,
      tex.name === 'gothic_win' || tex.name === 'torch_flame' || tex.name === '*lava'
    );
    // For sky (256x128), WebQuake reads 32768 bytes starting at offsets[0]
    const mip0Len = w * h;
    const mip1Len = Math.max(1, (w >> 1) * (h >> 1));
    const mip2Len = Math.max(1, (w >> 2) * (h >> 2));
    const mip3Len = Math.max(1, (w >> 3) * (h >> 3));
    const blockLen = (40 + mip0Len + mip1Len + mip2Len + mip3Len + 3) & ~3;

    const block = new Uint8Array(blockLen);
    const view = new DataView(block.buffer);
    for (let i = 0; i < Math.min(15, tex.name.length); i++) {
      block[i] = tex.name.charCodeAt(i) & 0x7f;
    }
    view.setUint32(16, w, true);
    view.setUint32(20, h, true);
    const ofs0 = 40;
    const ofs1 = ofs0 + mip0Len;
    const ofs2 = ofs1 + mip1Len;
    const ofs3 = ofs2 + mip2Len;
    view.setUint32(24, ofs0, true);
    view.setUint32(28, ofs1, true);
    view.setUint32(32, ofs2, true);
    view.setUint32(36, ofs3, true);

    // Copy mip 0 (ensure sky foreground transparent black stays exact index 0)
    if (isSky) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const r = tex.rgba[i * 4];
          const g = tex.rgba[i * 4 + 1];
          const b = tex.rgba[i * 4 + 2];
          block[ofs0 + i] = x < 128 && r === 0 && g === 0 && b === 0 ? 0 : indexed[i];
        }
      }
    } else {
      block.set(indexed.subarray(0, mip0Len), ofs0);
    }

    // Average 2x2 texels in RGB space and snap back to nearest Quake palette index
    // so distant mip levels eliminate moire sparkle while preserving palette tones.
    const writeDown = (srcOfs: number, dstOfs: number, sw: number, sh: number) => {
      const dw = Math.max(1, sw >> 1);
      const dh = Math.max(1, sh >> 1);
      const maxSearch = isSky ? 256 : 224;
      for (let y = 0; y < dh; y++) {
        const y0 = y * 2;
        const y1 = Math.min(sh - 1, y0 + 1);
        for (let x = 0; x < dw; x++) {
          const x0 = x * 2;
          const x1 = Math.min(sw - 1, x0 + 1);
          const p00 = block[srcOfs + y0 * sw + x0] * 3;
          const p10 = block[srcOfs + y0 * sw + x1] * 3;
          const p01 = block[srcOfs + y1 * sw + x0] * 3;
          const p11 = block[srcOfs + y1 * sw + x1] * 3;
          const ar = (palette[p00] + palette[p10] + palette[p01] + palette[p11]) >> 2;
          const ag = (palette[p00 + 1] + palette[p10 + 1] + palette[p01 + 1] + palette[p11 + 1]) >> 2;
          const ab = (palette[p00 + 2] + palette[p10 + 2] + palette[p01 + 2] + palette[p11 + 2]) >> 2;
          let bestIdx = block[srcOfs + y0 * sw + x0];
          let bestD = 1e9;
          for (let k = 0; k < maxSearch; k++) {
            const pk = k * 3;
            const dr = ar - palette[pk];
            const dg = ag - palette[pk + 1];
            const db = ab - palette[pk + 2];
            const d = dr * dr + dg * dg + db * db;
            if (d < bestD) {
              bestD = d;
              bestIdx = k;
            }
          }
          block[dstOfs + y * dw + x] = bestIdx;
        }
      }
    };
    writeDown(ofs0, ofs1, w, h);
    writeDown(ofs1, ofs2, Math.max(1, w >> 1), Math.max(1, h >> 1));
    writeDown(ofs2, ofs3, Math.max(1, w >> 2), Math.max(1, h >> 2));

    mipBlocks.push(block);
  }

  let totalLen = headerSize;
  const offsets: number[] = [];
  for (const b of mipBlocks) {
    offsets.push(totalLen);
    totalLen += b.byteLength;
  }

  const lump = new Uint8Array(totalLen);
  const view = new DataView(lump.buffer);
  view.setUint32(0, count, true);
  for (let i = 0; i < count; i++) {
    view.setUint32(4 + i * 4, offsets[i], true);
    lump.set(mipBlocks[i], offsets[i]);
  }
  cachedMipTextureLump = lump;
  cachedMipTextureReal = isRealPack;
  return lump;
}

export function compileOsmWorldToQuakeBsp(
  world: OsmWorldData,
  customPack?: QuakeTexturePack
): CompiledQuakeBsp {
  const pack = customPack ?? getQuakeTexturePack();
  // Procedural 32x32 fullbright glowing brazier flame texture for Quake street torches & wall sconces
  const flameRgba = new Uint8Array(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const dx = (x - 15.5) / 15.5;
      const dy = (y - 17.5) / 16;
      const heat = Math.max(0, 1 - Math.hypot(dx, dy) * 0.92 + Math.sin(x * 0.7 + y * 0.5) * 0.14);
      const off = (y * 32 + x) << 2;
      flameRgba[off] = Math.min(255, Math.round(180 + heat * 75));
      flameRgba[off + 1] = Math.min(255, Math.round(80 + heat * 165));
      flameRgba[off + 2] = Math.min(255, Math.round(15 + heat * 145));
      flameRgba[off + 3] = 255;
    }
  }
  const flameTex: ProceduralTexture = { name: 'torch_flame', width: 32, height: 32, rgba: flameRgba };

  const textures: ProceduralTexture[] = [
    pack.mossyStone, // 0
    pack.stoneBrick, // 1
    pack.gothicWin,  // 2
    pack.rustWall,   // 3
    pack.ironBase,   // 4
    pack.woodEaves,  // 5
    pack.doorWood,   // 6
    pack.roofSlate,  // 7
    pack.roadCobble, // 8
    pack.groundMoss, // 9
    pack.water,      // 10 (*water)
    pack.lavaGrate,  // 11 (*lava)
    pack.sky,        // 12 (sky1)
    flameTex,        // 13 (fullbright glowing brazier/sconce flame)
  ];

  // Vertex deduplication (quantized to 0.5 Quake units)
  const vertexes: Vec3[] = [];
  const vertMap = new Map<string, number>();
  const addVertex = (x: number, y: number, z: number): number => {
    const rx = Math.round(x * 2) / 2;
    const ry = Math.round(y * 2) / 2;
    const rz = Math.round(z * 2) / 2;
    const key = `${rx},${ry},${rz}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const idx = vertexes.length;
    vertexes.push([rx, ry, rz]);
    vertMap.set(key, idx);
    return idx;
  };

  // Edge deduplication (edge 0 is dummy [0, 0] because surfedge sign encodes direction)
  const edges: [number, number][] = [[0, 0]];
  const edgeMap = new Map<string, number>();
  const addSurfEdge = (v0: number, v1: number): number => {
    const fwd = `${v0}:${v1}`;
    const existingFwd = edgeMap.get(fwd);
    if (existingFwd !== undefined) return existingFwd;
    const rev = `${v1}:${v0}`;
    const existingRev = edgeMap.get(rev);
    if (existingRev !== undefined) return -existingRev;
    const idx = edges.length;
    edges.push([v0, v1]);
    edgeMap.set(fwd, idx);
    return idx;
  };
  const surfedges: number[] = [];

  // Plane deduplication (always store canonical positive primary axis normal)
  const planes: BspPlane[] = [];
  const planeMap = new Map<string, number>();
  const addPlane = (nx: number, ny: number, nz: number, dist: number): { planeNum: number; side: number } => {
    let [ux, uy, uz] = normalize3(nx, ny, nz);
    let d = dist;
    let side = 0;

    // Canonical orientation: first significant axis positive (Quake convention)
    let type = 5;
    if (Math.abs(ux) > 0.9999) {
      type = 0;
      if (ux < 0) { ux = 1; uy = 0; uz = 0; d = -d; side = 1; }
      else { ux = 1; uy = 0; uz = 0; }
    } else if (Math.abs(uy) > 0.9999) {
      type = 1;
      if (uy < 0) { ux = 0; uy = 1; uz = 0; d = -d; side = 1; }
      else { ux = 0; uy = 1; uz = 0; }
    } else if (Math.abs(uz) > 0.9999) {
      type = 2;
      if (uz < 0) { ux = 0; uy = 0; uz = 1; d = -d; side = 1; }
      else { ux = 0; uy = 0; uz = 1; }
    } else {
      const ax = Math.abs(ux);
      const ay = Math.abs(uy);
      const az = Math.abs(uz);
      if (ax >= ay && ax >= az) {
        type = 3;
        if (ux < 0) { ux = -ux; uy = -uy; uz = -uz; d = -d; side = 1; }
      } else if (ay >= ax && ay >= az) {
        type = 4;
        if (uy < 0) { ux = -ux; uy = -uy; uz = -uz; d = -d; side = 1; }
      } else {
        type = 5;
        if (uz < 0) { ux = -ux; uy = -uy; uz = -uz; d = -d; side = 1; }
      }
    }

    const key = `${Math.round(ux * 1000)},${Math.round(uy * 1000)},${Math.round(uz * 1000)},${Math.round(d * 4)}`;
    const existing = planeMap.get(key);
    if (existing !== undefined) return { planeNum: existing, side };
    const idx = planes.length;
    planes.push({ nx: ux, ny: uy, nz: uz, dist: d, type });
    planeMap.set(key, idx);
    return { planeNum: idx, side };
  };

  // Texinfo deduplication
  const texinfos: BspTexinfo[] = [];
  const texinfoMap = new Map<string, number>();
  const addTexinfo = (
    s: [number, number, number, number],
    t: [number, number, number, number],
    texIdx: number,
    flags = 0
  ): number => {
    const key = `${texIdx}|${flags}|${s.map((v) => v.toFixed(3)).join(',')}|${t.map((v) => v.toFixed(3)).join(',')}`;
    const existing = texinfoMap.get(key);
    if (existing !== undefined) return existing;
    const idx = texinfos.length;
    texinfos.push({ s, t, texIdx, flags });
    texinfoMap.set(key, idx);
    return idx;
  };

  // Dynamic per-luxel baked Quake lightmap buffer (byte 0 reserved; every lit face gets its own real shadow + AO + torchlight luxels!)
  const lightBytes: number[] = [0];
  const sunDir = normalize3(-0.66, -0.42, 0.62);

  interface BspTorchLight {
    x: number;
    y: number;
    z: number;
    radius: number;
    intensity: number;
    kind: 'post' | 'sconce' | 'lava';
    nx?: number;
    ny?: number;
  }

  // Forward declarations populated right after terrain/buildings are laid out, before face emission
  const buildingBoxes: BuildingBox[] = [];
  const torchLights: BspTorchLight[] = [];

  // 8x8 spatial hash grid over building AABBs so AO & shadow queries skip distant blocks
  const BOX_GRID_DIM = 8;
  const BOX_CELL_SPAN = (HALF_QU * 2) / BOX_GRID_DIM;
  let boxGrid: number[][] | null = null;
  const ensureBoxGrid = (): number[][] => {
    if (boxGrid) return boxGrid;
    const g: number[][] = Array.from({ length: BOX_GRID_DIM * BOX_GRID_DIM }, () => []);
    for (let i = 0; i < buildingBoxes.length; i++) {
      const b = buildingBoxes[i];
      const gx0 = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((b.minX + HALF_QU - 48) / BOX_CELL_SPAN)));
      const gx1 = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((b.maxX + HALF_QU + 48) / BOX_CELL_SPAN)));
      const gy0 = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((b.minY + HALF_QU - 48) / BOX_CELL_SPAN)));
      const gy1 = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((b.maxY + HALF_QU + 48) / BOX_CELL_SPAN)));
      for (let gy = gy0; gy <= gy1; gy++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          g[gy * BOX_GRID_DIM + gx].push(i);
        }
      }
    }
    boxGrid = g;
    return g;
  };

  // 2D DDA ray-AABB shadow test through boxGrid (visits ~2-5 local boxes instead of scanning all 64!)
  const sunInvX = Math.abs(sunDir[0]) > 1e-5 ? 1 / sunDir[0] : 1e9;
  const sunInvY = Math.abs(sunDir[1]) > 1e-5 ? 1 / sunDir[1] : 1e9;
  const sunInvZ = Math.abs(sunDir[2]) > 1e-5 ? 1 / sunDir[2] : 1e9;
  const ddaStepX = sunDir[0] < 0 ? -1 : 1;
  const ddaStepY = sunDir[1] < 0 ? -1 : 1;
  const ddaDeltaX = Math.abs(BOX_CELL_SPAN * sunInvX);
  const ddaDeltaY = Math.abs(BOX_CELL_SPAN * sunInvY);
  const testedStamp = new Uint32Array(MAX_BUILDINGS + 4);
  let rayStamp = 1;

  const isSunBlocked = (px: number, py: number, pz: number): boolean => {
    const g = ensureBoxGrid();
    let gx = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((px + HALF_QU) / BOX_CELL_SPAN)));
    let gy = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((py + HALF_QU) / BOX_CELL_SPAN)));
    const nextEdgeX = -HALF_QU + (gx + (ddaStepX > 0 ? 1 : 0)) * BOX_CELL_SPAN;
    const nextEdgeY = -HALF_QU + (gy + (ddaStepY > 0 ? 1 : 0)) * BOX_CELL_SPAN;
    let tMaxX = (nextEdgeX - px) * sunInvX;
    let tMaxY = (nextEdgeY - py) * sunInvY;
    const stamp = ++rayStamp;

    for (let step = 0; step < BOX_GRID_DIM * 2; step++) {
      const cell = g[gy * BOX_GRID_DIM + gx];
      for (let ci = 0; ci < cell.length; ci++) {
        const bi = cell[ci];
        if (testedStamp[bi] === stamp) continue;
        testedStamp[bi] = stamp;
        const b = buildingBoxes[bi];
        if (pz >= b.topZ) continue;
        let tmin = (b.minX - px) * sunInvX;
        let tmax = (b.maxX - px) * sunInvX;
        if (tmin > tmax) { const tmp = tmin; tmin = tmax; tmax = tmp; }
        let tymin = (b.minY - py) * sunInvY;
        let tymax = (b.maxY - py) * sunInvY;
        if (tymin > tymax) { const tmp = tymin; tymin = tymax; tymax = tmp; }
        if (tmin > tymax || tymin > tmax) continue;
        if (tymin > tmin) tmin = tymin;
        if (tymax < tmax) tmax = tymax;
        let tzmin = (b.baseZ - pz) * sunInvZ;
        let tzmax = (b.topZ - pz) * sunInvZ;
        if (tzmin > tzmax) { const tmp = tzmin; tzmin = tzmax; tzmax = tmp; }
        if (tmin > tzmax || tzmin > tmax) continue;
        if (tzmin > tmin) tmin = tzmin;
        if (tzmax < tmax) tmax = tzmax;
        if (tmax > 4 && tmin < 3600) return true;
      }
      if (tMaxX < tMaxY) {
        if (tMaxX > 3600) break;
        gx += ddaStepX;
        if (gx < 0 || gx >= BOX_GRID_DIM) break;
        tMaxX += ddaDeltaX;
      } else {
        if (tMaxY > 3600) break;
        gy += ddaStepY;
        if (gy < 0 || gy >= BOX_GRID_DIM) break;
        tMaxY += ddaDeltaY;
      }
    }
    return false;
  };

  // Sample 3-channel Quake lightmap luxel:
  // [baseColdAmbient+Moon, warmFlickeringTorch(style 1), pulsingLavaGlow(style 2)]
  const sampleLuxelChannels = (
    wx: number,
    wy: number,
    wz: number,
    normal: Vec3,
    ambientBoost: number
  ): [number, number, number] => {
    const sx = wx + normal[0] * 4;
    const sy = wy + normal[1] * 4;
    const sz = wz + normal[2] * 4;

    const ndl = dot3(normal, sunDir);
    let moonVal = 0;
    if (ndl > 0.02 && !isSunBlocked(sx, sy, sz)) {
      moonVal = ndl * 34; // Moody low overcast storm light (NOT bright daytime!)
    }

    // Deep ground-contact & building-edge ambient occlusion
    let ao = 1.0;
    if (Math.abs(normal[2]) < 0.5) {
      const groundZ = world.sampleRelHeight(wx / QUAKE_UNITS_PER_METER, wy / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
      const hAboveGround = Math.max(0, wz - groundZ);
      if (hAboveGround < 72) {
        ao *= 0.54 + 0.46 * (hAboveGround / 72);
      }
    } else if (normal[2] > 0.5) {
      const g = ensureBoxGrid();
      const gx = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((wx + HALF_QU) / BOX_CELL_SPAN)));
      const gy = Math.max(0, Math.min(BOX_GRID_DIM - 1, Math.floor((wy + HALF_QU) / BOX_CELL_SPAN)));
      const cell = g[gy * BOX_GRID_DIM + gx];
      let minWallD = 52;
      for (let ci = 0; ci < cell.length; ci++) {
        const b = buildingBoxes[cell[ci]];
        if (wz > b.topZ - 8) continue;
        const dx = wx < b.minX ? b.minX - wx : wx > b.maxX ? wx - b.maxX : 0;
        const dy = wy < b.minY ? b.minY - wy : wy > b.maxY ? wy - b.maxY : 0;
        const d = Math.hypot(dx, dy);
        if (d < minWallD) minWallD = d;
      }
      if (minWallD < 48) {
        ao *= 0.48 + 0.52 * (minWallD / 48);
      }
    }

    // Separate flickering amber torches/sconces (style 1) and molten lava drains (style 2)
    let torchSum = 0;
    let lavaSum = 0;
    for (let i = 0; i < torchLights.length; i++) {
      const tl = torchLights[i];
      const lx = tl.x - sx;
      const ly = tl.y - sy;
      const lz = tl.z - sz;
      const d2 = lx * lx + ly * ly + lz * lz;
      if (d2 > tl.radius * tl.radius) continue;
      const d = Math.sqrt(d2) || 1;
      const facing = Math.max(0.14, (lx * normal[0] + ly * normal[1] + lz * normal[2]) / d);
      const atten = Math.max(0, 1 - d / tl.radius);
      const contrib = tl.intensity * atten * atten * facing;
      if (tl.kind === 'lava') lavaSum += contrib;
      else torchSum += contrib;
    }

    const baseAmbient = 20 + ambientBoost * 38;
    const baseByte = Math.max(12, Math.min(220, Math.round((baseAmbient + moonVal) * ao)));
    const torchByte = Math.max(0, Math.min(245, Math.round(torchSum)));
    const lavaByte = Math.max(0, Math.min(245, Math.round(lavaSum)));
    return [baseByte, torchByte, lavaByte];
  };

  // Bake exact multi-channel per-luxel lightmap block matching WebQuake Mod.LoadFaces + R.BuildLightMap
  const bakeFaceLightmap = (
    ordered: Vec3[],
    outwardNormal: Vec3,
    pDist: number,
    sVec: [number, number, number, number],
    tVec: [number, number, number, number],
    ambientBoost: number
  ): { ofs: number; styles: [number, number, number, number] } => {
    let minS = Infinity, maxS = -Infinity, minT = Infinity, maxT = -Infinity;
    for (const v of ordered) {
      const sv = v[0] * sVec[0] + v[1] * sVec[1] + v[2] * sVec[2] + sVec[3];
      const tv = v[0] * tVec[0] + v[1] * tVec[1] + v[2] * tVec[2] + tVec[3];
      if (sv < minS) minS = sv;
      if (sv > maxS) maxS = sv;
      if (tv < minT) minT = tv;
      if (tv > maxT) maxT = tv;
    }
    const texMinS = Math.floor(minS / 16) * 16;
    const texMinT = Math.floor(minT / 16) * 16;
    const extS = Math.ceil(maxS / 16) * 16 - texMinS;
    const extT = Math.ceil(maxT / 16) * 16 - texMinT;
    const smax = (extS >> 4) + 1;
    const tmax = (extT >> 4) + 1;
    const count = smax * tmax;

    const a00 = sVec[0], a01 = sVec[1], a02 = sVec[2];
    const a10 = tVec[0], a11 = tVec[1], a12 = tVec[2];
    const a20 = outwardNormal[0], a21 = outwardNormal[1], a22 = outwardNormal[2];
    const det =
      a00 * (a11 * a22 - a12 * a21) -
      a01 * (a10 * a22 - a12 * a20) +
      a02 * (a10 * a21 - a11 * a20);

    const ofs = lightBytes.length;
    if (Math.abs(det) < 1e-6) {
      const flat = Math.max(16, Math.min(200, Math.round(22 + Math.max(0, dot3(outwardNormal, sunDir)) * 34 + ambientBoost * 42)));
      for (let k = 0; k < count; k++) lightBytes.push(flat);
      return { ofs, styles: [0, 255, 255, 255] };
    }
    const invDet = 1 / det;
    const i00 = (a11 * a22 - a12 * a21) * invDet;
    const i01 = (a02 * a21 - a01 * a22) * invDet;
    const i02 = (a01 * a12 - a02 * a11) * invDet;
    const i10 = (a12 * a20 - a10 * a22) * invDet;
    const i11 = (a00 * a22 - a02 * a20) * invDet;
    const i12 = (a02 * a10 - a00 * a12) * invDet;
    const i20 = (a10 * a21 - a11 * a20) * invDet;
    const i21 = (a01 * a20 - a00 * a21) * invDet;
    const i22 = (a00 * a11 - a01 * a10) * invDet;

    let fMinX = Infinity, fMaxX = -Infinity, fMinY = Infinity, fMaxY = -Infinity, fMinZ = Infinity, fMaxZ = -Infinity;
    for (const v of ordered) {
      if (v[0] < fMinX) fMinX = v[0]; if (v[0] > fMaxX) fMaxX = v[0];
      if (v[1] < fMinY) fMinY = v[1]; if (v[1] > fMaxY) fMaxY = v[1];
      if (v[2] < fMinZ) fMinZ = v[2]; if (v[2] > fMaxZ) fMaxZ = v[2];
    }

    const baseArr = new Uint8Array(count);
    const torchArr = new Uint8Array(count);
    const lavaArr = new Uint8Array(count);
    let maxTorch = 0;
    let maxLava = 0;
    let k = 0;

    for (let row = 0; row < tmax; row++) {
      const tVal = texMinT + row * 16 - tVec[3];
      for (let col = 0; col < smax; col++) {
        const sVal = texMinS + col * 16 - sVec[3];
        let wx = i00 * sVal + i01 * tVal + i02 * pDist;
        let wy = i10 * sVal + i11 * tVal + i12 * pDist;
        let wz = i20 * sVal + i21 * tVal + i22 * pDist;
        wx = Math.max(fMinX, Math.min(fMaxX, wx));
        wy = Math.max(fMinY, Math.min(fMaxY, wy));
        wz = Math.max(fMinZ, Math.min(fMaxZ, wz));
        const [b0, b1, b2] = sampleLuxelChannels(wx, wy, wz, outwardNormal, ambientBoost);
        baseArr[k] = b0;
        torchArr[k] = b1;
        lavaArr[k] = b2;
        if (b1 > maxTorch) maxTorch = b1;
        if (b2 > maxLava) maxLava = b2;
        k++;
      }
    }

    // Channel 0 (R): always emitted (cold brooding stone ambient + storm moonlight)
    for (let i = 0; i < count; i++) lightBytes.push(baseArr[i]);
    const styles: [number, number, number, number] = [0, 255, 255, 255];
    let slot = 1;
    // Channel 1 (G): flickering warm amber torchlight (style 1)
    if (maxTorch > 3) {
      styles[slot++] = 1;
      for (let i = 0; i < count; i++) lightBytes.push(torchArr[i]);
    }
    // Channel 2 (B or G if no torch): molten lava grate glow (style 2)
    if (maxLava > 3 && slot < 4) {
      styles[slot++] = 2;
      for (let i = 0; i < count; i++) lightBytes.push(lavaArr[i]);
    }
    return { ofs, styles };
  };

  const faces: BspFace[] = [];

  /**
   * Emits a convex planar polygon face with guaranteed WebQuake CW front winding:
   * dot((v1 - v0) x (v2 - v0), outwardNormal) < 0.
   */
  const emitPolygon = (
    pts: Vec3[],
    outwardNormal: Vec3,
    texIdx: number,
    sVec: [number, number, number, number],
    tVec: [number, number, number, number],
    ambientBoost = 0
  ) => {
    if (pts.length < 3) return;
    // Safety guard against WebQuake Uint16 firstedge limit (65535)
    if (surfedges.length + pts.length >= 64000) return;

    const e1 = sub3(pts[1], pts[0]);
    const e2 = sub3(pts[2], pts[0]);
    const c = cross3(e1, e2);
    const ordered = dot3(c, outwardNormal) > 0 ? [...pts].reverse() : pts;

    const pDist = dot3(outwardNormal, ordered[0]);
    const { planeNum, side } = addPlane(outwardNormal[0], outwardNormal[1], outwardNormal[2], pDist);
    const isSky = texIdx === TEX_IDX.sky;
    const isTurbulent = texIdx === TEX_IDX.water || texIdx === TEX_IDX.lavaGrate;
    const isFlame = texIdx === TEX_IDX.flame;
    const ti = addTexinfo(sVec, tVec, texIdx, isSky || isTurbulent ? 1 : 0);

    const firstEdge = surfedges.length;
    const vIds = ordered.map((v) => addVertex(v[0], v[1], v[2]));
    const quantizedPts = vIds.map((id) => vertexes[id]);
    for (let i = 0; i < vIds.length; i++) {
      surfedges.push(addSurfEdge(vIds[i], vIds[(i + 1) % vIds.length]));
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let sumX = 0, sumY = 0;
    for (const v of quantizedPts) {
      if (v[0] < minX) minX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[2] < minZ) minZ = v[2];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] > maxY) maxY = v[1];
      if (v[2] > maxZ) maxZ = v[2];
      sumX += v[0];
      sumY += v[1];
    }

    const baked =
      isSky || isTurbulent
        ? { ofs: -1, styles: [255, 255, 255, 255] as [number, number, number, number] }
        : isFlame
          ? bakeFaceLightmap(quantizedPts, outwardNormal, pDist, sVec, tVec, 4.8)
          : bakeFaceLightmap(quantizedPts, outwardNormal, pDist, sVec, tVec, ambientBoost);

    faces.push({
      planeNum,
      side,
      firstEdge,
      numEdges: vIds.length,
      texinfo: ti,
      styles: baked.styles,
      lightOfs: baked.ofs,
      centerX: sumX / ordered.length,
      centerY: sumY / ordered.length,
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      isSky,
    });
  };

  // Helper to emit a subdivided axis-aligned vertical or horizontal rectangle
  // so every emitted face has UV extents <= MAX_FACE_SPAN_QU (192u <= 240u limit).
  const emitSubdividedQuad = (
    x0: number, y0: number, z0: number,
    duX: number, duY: number, duZ: number,
    dvX: number, dvY: number, dvZ: number,
    outwardNormal: Vec3,
    texIdx: number,
    sVec: [number, number, number, number],
    tVec: [number, number, number, number],
    ambientBoost = 0
  ) => {
    const lenU = Math.hypot(duX, duY, duZ);
    const lenV = Math.hypot(dvX, dvY, dvZ);
    const segU = Math.max(1, Math.ceil(lenU / MAX_FACE_SPAN_QU));
    const segV = Math.max(1, Math.ceil(lenV / MAX_FACE_SPAN_QU));

    for (let iu = 0; iu < segU; iu++) {
      const u0 = iu / segU;
      const u1 = (iu + 1) / segU;
      for (let iv = 0; iv < segV; iv++) {
        const v0 = iv / segV;
        const v1 = (iv + 1) / segV;
        const p00: Vec3 = [x0 + duX * u0 + dvX * v0, y0 + duY * u0 + dvY * v0, z0 + duZ * u0 + dvZ * v0];
        const p10: Vec3 = [x0 + duX * u1 + dvX * v0, y0 + duY * u1 + dvY * v0, z0 + duZ * u1 + dvZ * v0];
        const p11: Vec3 = [x0 + duX * u1 + dvX * v1, y0 + duY * u1 + dvY * v1, z0 + duZ * u1 + dvZ * v1];
        const p01: Vec3 = [x0 + duX * u0 + dvX * v1, y0 + duY * u0 + dvY * v1, z0 + duZ * u0 + dvZ * v1];
        emitPolygon([p00, p10, p11, p01], outwardNormal, texIdx, sVec, tVec, ambientBoost);
      }
    }
  };

  // 1. Sample 19x19 terrain corner heightfield in Quake units (smoothed slightly for crisp walkable steps)
  const cornerZ = new Float32Array((GRID_CELLS + 1) * (GRID_CELLS + 1));
  let minWorldZ = Infinity;
  let maxWorldZ = -Infinity;
  for (let gy = 0; gy <= GRID_CELLS; gy++) {
    const qy = -HALF_QU + gy * CELL_QU;
    const mY = qy / QUAKE_UNITS_PER_METER;
    for (let gx = 0; gx <= GRID_CELLS; gx++) {
      const qx = -HALF_QU + gx * CELL_QU;
      const mX = qx / QUAKE_UNITS_PER_METER;
      // Quantize to 2u steps to keep planes clean and slopes smooth
      const z = Math.round((world.sampleRelHeight(mX, mY) * QUAKE_UNITS_PER_METER) / 2) * 2;
      cornerZ[gy * (GRID_CELLS + 1) + gx] = z;
      if (z < minWorldZ) minWorldZ = z;
      if (z > maxWorldZ) maxWorldZ = z;
    }
  }

  // Clamp adjacent cell terrain jumps so Quake player STEPSIZE (18u) can always walk uphill smoothly
  for (let pass = 0; pass < 3; pass++) {
    for (let gy = 0; gy <= GRID_CELLS; gy++) {
      for (let gx = 0; gx <= GRID_CELLS; gx++) {
        const idx = gy * (GRID_CELLS + 1) + gx;
        let sum = cornerZ[idx] * 4;
        let w = 4;
        if (gx > 0) { sum += cornerZ[idx - 1]; w++; }
        if (gx < GRID_CELLS) { sum += cornerZ[idx + 1]; w++; }
        if (gy > 0) { sum += cornerZ[idx - (GRID_CELLS + 1)]; w++; }
        if (gy < GRID_CELLS) { sum += cornerZ[idx + (GRID_CELLS + 1)]; w++; }
        cornerZ[idx] = Math.round(sum / w);
      }
    }
  }

  // Recompute terrain height bounds
  minWorldZ = Infinity;
  maxWorldZ = -Infinity;
  for (let i = 0; i < cornerZ.length; i++) {
    if (cornerZ[i] < minWorldZ) minWorldZ = cornerZ[i];
    if (cornerZ[i] > maxWorldZ) maxWorldZ = cornerZ[i];
  }
  const maxTerrainZ = maxWorldZ;

  // Compute each cell's average height, walkable clip slope, and surface texture (emit faces AFTER buildings & torches!)
  const cellFloorZ = new Float32Array(GRID_CELLS * GRID_CELLS);
  const cellPlaneNormals: Vec3[] = [];
  const cellPlaneDists = new Float32Array(GRID_CELLS * GRID_CELLS);
  const cellTexIdx = new Uint8Array(GRID_CELLS * GRID_CELLS);

  const floorSVec: [number, number, number, number] = [1.0, 0, 0, 0];
  const floorTVec: [number, number, number, number] = [0, -1.0, 0, 0];

  for (let gy = 0; gy < GRID_CELLS; gy++) {
    const y0 = -HALF_QU + gy * CELL_QU;
    const y1 = y0 + CELL_QU;
    const mCy = (y0 + y1) * 0.5 / QUAKE_UNITS_PER_METER;
    for (let gx = 0; gx < GRID_CELLS; gx++) {
      const x0 = -HALF_QU + gx * CELL_QU;
      const x1 = x0 + CELL_QU;
      const mCx = (x0 + x1) * 0.5 / QUAKE_UNITS_PER_METER;

      const z00 = cornerZ[gy * (GRID_CELLS + 1) + gx];
      const z10 = cornerZ[gy * (GRID_CELLS + 1) + gx + 1];
      const z11 = cornerZ[(gy + 1) * (GRID_CELLS + 1) + gx + 1];
      const z01 = cornerZ[(gy + 1) * (GRID_CELLS + 1) + gx];

      const avgZ = (z00 + z10 + z11 + z01) * 0.25;
      cellFloorZ[gy * GRID_CELLS + gx] = avgZ;

      // Best-fit cell slope plane normal for smooth hill walking in clipnodes
      const dzdx = ((z10 - z00) + (z11 - z01)) * 0.5 / CELL_QU;
      const dzdy = ((z01 - z00) + (z11 - z10)) * 0.5 / CELL_QU;
      const slopeN = normalize3(-dzdx, -dzdy, 1);
      // Keep clip slope walkable (nz >= 0.75) so Quake walkmove never slides backwards unexpectedly
      const clipN: Vec3 = slopeN[2] < 0.75 ? [0, 0, 1] : slopeN;
      const cx = (x0 + x1) * 0.5;
      const cy = (y0 + y1) * 0.5;
      cellPlaneNormals.push(clipN);
      cellPlaneDists[gy * GRID_CELLS + gx] = clipN[0] * cx + clipN[1] * cy + clipN[2] * avgZ;

      const surf = world.sampleSurface(mCx, mCy);
      cellTexIdx[gy * GRID_CELLS + gx] =
        surf === SURFACE_WATER ? TEX_IDX.water :
        surf === SURFACE_ROAD_MINOR || surf === SURFACE_ROAD_MAJOR || surf === SURFACE_HIGHWAY ? TEX_IDX.roadCobble :
        surf === SURFACE_PARK ? TEX_IDX.groundMoss :
        TEX_IDX.roofSlate;
    }
  }

  // 2. Determine clean open player spawn point
  const spawnQuX = Math.max(-HALF_QU + 192, Math.min(HALF_QU - 192, Math.round(world.spawnX * QUAKE_UNITS_PER_METER)));
  const spawnQuY = Math.max(-HALF_QU + 192, Math.min(HALF_QU - 192, Math.round(world.spawnY * QUAKE_UNITS_PER_METER)));
  const spawnYawDeg = world.spawnQuakeYawDeg; // Aligned down open street corridor

  // 3. Populate solid Quake-textured OSM building boxes (before face emission so lightmaps bake cast shadows & AO!)
  const sortedBuildings = [...world.buildings]
    .map((b) => {
      const dist = Math.hypot(b.cx - world.spawnX, b.cy - world.spawnY);
      return { b, dist };
    })
    .sort((a, b) => a.dist - b.dist);

  const margin = 96; // Keep buildings inside perimeter walls

  for (const { b } of sortedBuildings) {
    if (buildingBoxes.length >= MAX_BUILDINGS) break;
    let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;
    for (const [rx, ry] of b.ring) {
      const qx = rx * QUAKE_UNITS_PER_METER;
      const qy = ry * QUAKE_UNITS_PER_METER;
      if (qx < bMinX) bMinX = qx;
      if (qx > bMaxX) bMaxX = qx;
      if (qy < bMinY) bMinY = qy;
      if (qy > bMaxY) bMaxY = qy;
    }

    // Clamp to inner arena bounds
    bMinX = Math.max(-HALF_QU + margin, Math.round(bMinX / 4) * 4);
    bMaxX = Math.min(HALF_QU - margin, Math.round(bMaxX / 4) * 4);
    bMinY = Math.max(-HALF_QU + margin, Math.round(bMinY / 4) * 4);
    bMaxY = Math.min(HALF_QU - margin, Math.round(bMaxY / 4) * 4);

    if (bMaxX - bMinX < 56 || bMaxY - bMinY < 56) continue;
    // Gently inset wide AABBs (handles 45°-rotated downtown blocks so streets & alleys stay navigable!)
    if (bMaxX - bMinX > 144) {
      const insetX = Math.min(48, Math.round(((bMaxX - bMinX) * 0.11) / 4) * 4);
      bMinX += insetX;
      bMaxX -= insetX;
    }
    if (bMaxY - bMinY > 144) {
      const insetY = Math.min(48, Math.round(((bMaxY - bMinY) * 0.11) / 4) * 4);
      bMinY += insetY;
      bMaxY -= insetY;
    }
    // Cap giant megablocks so they don't eat half the arena or lightmap budget
    if (bMaxX - bMinX > 576) {
      const mid = (bMinX + bMaxX) * 0.5;
      bMinX = Math.round((mid - 288) / 4) * 4;
      bMaxX = Math.round((mid + 288) / 4) * 4;
    }
    if (bMaxY - bMinY > 576) {
      const mid = (bMinY + bMaxY) * 0.5;
      bMinY = Math.round((mid - 288) / 4) * 4;
      bMaxY = Math.round((mid + 288) / 4) * 4;
    }

    // Skip any building whose expanded hull would enclose or trap player spawn
    const spawnPad = 64;
    if (
      spawnQuX >= bMinX - spawnPad &&
      spawnQuX <= bMaxX + spawnPad &&
      spawnQuY >= bMinY - spawnPad &&
      spawnQuY <= bMaxY + spawnPad
    ) {
      continue;
    }

    // Skip heavily overlapping duplicates
    let overlaps = false;
    for (const other of buildingBoxes) {
      if (
        bMinX < other.maxX - 24 &&
        bMaxX > other.minX + 24 &&
        bMinY < other.maxY - 24 &&
        bMaxY > other.minY + 24
      ) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    // Sample lowest corner terrain height so walls sit solidly without excess underground geometry
    const c0 = world.sampleRelHeight(bMinX / QUAKE_UNITS_PER_METER, bMinY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const c1 = world.sampleRelHeight(bMaxX / QUAKE_UNITS_PER_METER, bMinY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const c2 = world.sampleRelHeight(bMaxX / QUAKE_UNITS_PER_METER, bMaxY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const c3 = world.sampleRelHeight(bMinX / QUAKE_UNITS_PER_METER, bMaxY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const baseZ = Math.round((Math.min(c0, c1, c2, c3) - 12) / 4) * 4;
    const groundAvg = (c0 + c1 + c2 + c3) * 0.25;
    const hQu = Math.max(112, Math.min(576, Math.round((b.height * QUAKE_UNITS_PER_METER) / 8) * 8));
    const topZ = Math.round((groundAvg + hQu) / 4) * 4;
    if (topZ > maxWorldZ) maxWorldZ = topZ;

    buildingBoxes.push({
      minX: bMinX,
      maxX: bMaxX,
      minY: bMinY,
      maxY: bMaxY,
      baseZ,
      groundAvg,
      topZ,
      wallTexIdx: b.texIndex % 4,
    });
  }

  // 4. Populate warm flickering street torches, wall-mounted building sconces & glowing lava drains
  const isPointClearOfBuildings = (qx: number, qy: number, pad: number): boolean => {
    for (let i = 0; i < buildingBoxes.length; i++) {
      const b = buildingBoxes[i];
      if (qx >= b.minX - pad && qx <= b.maxX + pad && qy >= b.minY - pad && qy <= b.maxY + pad) {
        return false;
      }
    }
    return true;
  };

  const tryAddTorch = (qx: number, qy: number, minSpacing: number, kind: 'post' | 'lava' = 'post'): boolean => {
    const rx = Math.round(qx / 4) * 4;
    const ry = Math.round(qy / 4) * 4;
    if (Math.abs(rx) > HALF_QU - 160 || Math.abs(ry) > HALF_QU - 160) return false;
    if (Math.hypot(rx - spawnQuX, ry - spawnQuY) < 88) return false;
    if (!isPointClearOfBuildings(rx, ry, 28)) return false;
    const surf = world.sampleSurface(rx / QUAKE_UNITS_PER_METER, ry / QUAKE_UNITS_PER_METER);
    if (surf === SURFACE_WATER) return false;
    for (const existing of torchLights) {
      if (Math.hypot(rx - existing.x, ry - existing.y) < minSpacing) return false;
    }
    const gz = Math.round(world.sampleRelHeight(rx / QUAKE_UNITS_PER_METER, ry / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER);
    torchLights.push({
      x: rx,
      y: ry,
      z: kind === 'lava' ? gz + 26 : gz + 94,
      radius: kind === 'lava' ? 320 : 470,
      intensity: kind === 'lava' ? 195 : 235,
      kind,
    });
    return true;
  };

  // Mount flickering iron wall sconces directly onto street-facing building facades near corridors!
  const tryAddWallSconce = (wx: number, wy: number, wz: number, nx: number, ny: number): boolean => {
    if (torchLights.length >= 28) return false;
    const rx = Math.round((wx + nx * 16) / 4) * 4;
    const ry = Math.round((wy + ny * 16) / 4) * 4;
    if (!isPointClearOfBuildings(rx, ry, 10)) return false;
    for (const existing of torchLights) {
      if (Math.hypot(rx - existing.x, ry - existing.y) < 190) return false;
    }
    torchLights.push({
      x: rx,
      y: ry,
      z: Math.round(wz),
      radius: 410,
      intensity: 225,
      kind: 'sconce',
      nx,
      ny,
    });
    return true;
  };

  // Attach wall sconces onto buildings facing the street corridor around spawn & avenues
  for (let bi = 0; bi < Math.min(buildingBoxes.length, 22); bi++) {
    const b = buildingBoxes[bi];
    const midX = (b.minX + b.maxX) * 0.5;
    const midY = (b.minY + b.maxY) * 0.5;
    const wz = b.groundAvg + 84;
    // Choose the side facing closest toward spawn/street center
    const toSpawnX = spawnQuX - midX;
    const toSpawnY = spawnQuY - midY;
    if (Math.abs(toSpawnX) > Math.abs(toSpawnY)) {
      if (toSpawnX > 0) tryAddWallSconce(b.maxX, midY, wz, 1, 0);
      else tryAddWallSconce(b.minX, midY, wz, -1, 0);
    } else {
      if (toSpawnY > 0) tryAddWallSconce(midX, b.maxY, wz, 0, 1);
      else tryAddWallSconce(midX, b.minY, wz, 0, -1);
    }
  }

  // Place hero street torches & a glowing lava grate framing the initial corridor
  const fwdRad = (spawnYawDeg * Math.PI) / 180;
  const fwdX = Math.cos(fwdRad);
  const fwdY = Math.sin(fwdRad);
  const rightX = fwdY;
  const rightY = -fwdX;
  tryAddTorch(spawnQuX + fwdX * 190 + rightX * 56, spawnQuY + fwdY * 190 + rightY * 56, 170, 'post');
  tryAddTorch(spawnQuX + fwdX * 280 - rightX * 52, spawnQuY + fwdY * 280 - rightY * 52, 170, 'lava');
  tryAddTorch(spawnQuX + fwdX * 440 - rightX * 64, spawnQuY + fwdY * 440 - rightY * 64, 170, 'post');
  tryAddTorch(spawnQuX + fwdX * 560 + rightX * 64, spawnQuY + fwdY * 560 + rightY * 64, 170, 'post');

  for (const road of world.polylines) {
    if (torchLights.length >= 26) break;
    for (let i = 0; i < road.points.length; i++) {
      if (torchLights.length >= 26) break;
      const [rx, ry] = road.points[i];
      tryAddTorch(rx * QUAKE_UNITS_PER_METER, ry * QUAKE_UNITS_PER_METER, 310, (torchLights.length % 5 === 0) ? 'lava' : 'post');
    }
  }
  if (torchLights.length < 18) {
    for (let gy = 2; gy < GRID_CELLS - 2 && torchLights.length < 22; gy += 2) {
      for (let gx = 2; gx < GRID_CELLS - 2 && torchLights.length < 22; gx += 2) {
        const cx = -HALF_QU + (gx + 0.5) * CELL_QU;
        const cy = -HALF_QU + (gy + 0.5) * CELL_QU;
        tryAddTorch(cx, cy, 340, (torchLights.length % 4 === 0) ? 'lava' : 'post');
      }
    }
  }

  // 5. Emit terrain faces (now baking real raycast skyscraper shadows + contact AO + street torch pools!)
  for (let gy = 0; gy < GRID_CELLS; gy++) {
    const y0 = -HALF_QU + gy * CELL_QU;
    const y1 = y0 + CELL_QU;
    for (let gx = 0; gx < GRID_CELLS; gx++) {
      const x0 = -HALF_QU + gx * CELL_QU;
      const x1 = x0 + CELL_QU;
      const z00 = cornerZ[gy * (GRID_CELLS + 1) + gx];
      const z10 = cornerZ[gy * (GRID_CELLS + 1) + gx + 1];
      const z11 = cornerZ[(gy + 1) * (GRID_CELLS + 1) + gx + 1];
      const z01 = cornerZ[(gy + 1) * (GRID_CELLS + 1) + gx];
      const avgZ = cellFloorZ[gy * GRID_CELLS + gx];
      const texIdx = cellTexIdx[gy * GRID_CELLS + gx];

      const p00: Vec3 = [x0, y0, z00];
      const p10: Vec3 = [x1, y0, z10];
      const p11: Vec3 = [x1, y1, z11];
      const p01: Vec3 = [x0, y1, z01];

      const maxDiff = Math.max(z00, z10, z11, z01) - Math.min(z00, z10, z11, z01);
      if (maxDiff <= 1.5) {
        const flatZ = Math.round(avgZ);
        emitPolygon(
          [[x0, y0, flatZ], [x0, y1, flatZ], [x1, y1, flatZ], [x1, y0, flatZ]],
          [0, 0, 1],
          texIdx,
          floorSVec,
          floorTVec,
          -0.06
        );
      } else {
        const nA = normalize3(...cross3(sub3(p10, p00), sub3(p11, p00)));
        const outA: Vec3 = nA[2] < 0 ? [-nA[0], -nA[1], -nA[2]] : nA;
        emitPolygon([p00, p11, p10], outA, texIdx, floorSVec, floorTVec, -0.06);

        const nB = normalize3(...cross3(sub3(p11, p00), sub3(p01, p00)));
        const outB: Vec3 = nB[2] < 0 ? [-nB[0], -nB[1], -nB[2]] : nB;
        emitPolygon([p00, p01, p11], outB, texIdx, floorSVec, floorTVec, -0.06);
      }
    }
  }

  // 6. Emit 3-tier Quake 1 medieval architecture:
  // - Lower 15% dark riveted iron wainscoting (ironBase)
  // - Middle 70% mossy stone bricks / castle ashlar / gothic windows
  // - Upper 15% riveted metal cornices or dark wood eaves + overhanging roof ledge
  // - Corner stone buttress piers + protruding stone doorway alcoves with deep inset doors
  const wallX_S: [number, number, number, number] = [1.5, 0, 0, 0];
  const wallY_S: [number, number, number, number] = [0, 1.5, 0, 0];
  const wallZ_T: [number, number, number, number] = [0, 0, -1.5, 0];

  const emitBoxWalls = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    texIdx: number,
    ambientBoost = 0
  ) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    if (dx <= 0 || dy <= 0 || dz <= 0) return;
    emitSubdividedQuad(x0, y0, z0, dx, 0, 0, 0, 0, dz, [0, -1, 0], texIdx, wallX_S, wallZ_T, ambientBoost);
    emitSubdividedQuad(x1, y1, z0, -dx, 0, 0, 0, 0, dz, [0, 1, 0], texIdx, wallX_S, wallZ_T, ambientBoost);
    emitSubdividedQuad(x0, y1, z0, 0, -dy, 0, 0, 0, dz, [-1, 0, 0], texIdx, wallY_S, wallZ_T, ambientBoost);
    emitSubdividedQuad(x1, y0, z0, 0, dy, 0, 0, 0, dz, [1, 0, 0], texIdx, wallY_S, wallZ_T, ambientBoost);
  };

  let penthouseCount = 0;
  for (let bi = 0; bi < buildingBoxes.length; bi++) {
    const box = buildingBoxes[bi];
    const dx = box.maxX - box.minX;
    const dy = box.maxY - box.minY;
    const bH = box.topZ - box.groundAvg;
    const baseH = Math.max(36, Math.min(72, Math.round((bH * 0.16) / 4) * 4));
    const eaveH = Math.max(24, Math.min(44, Math.round((bH * 0.13) / 4) * 4));
    const wainscotZ = Math.round(Math.min(box.topZ - eaveH - 24, box.groundAvg + baseH) / 4) * 4;
    const corniceZ = Math.round(Math.max(wainscotZ + 24, box.topZ - eaveH) / 4) * 4;
    const eaveTex = bH >= 220 || (bi & 1) === 0 ? TEX_IDX.rustWall : TEX_IDX.woodEaves;

    if (wainscotZ > box.baseZ + 20 && corniceZ > wainscotZ + 20 && box.topZ > corniceZ + 12) {
      // Lower 15%: dark iron base wainscoting
      emitBoxWalls(box.minX, box.maxX, box.minY, box.maxY, box.baseZ, wainscotZ, TEX_IDX.ironBase, -0.06);
      // Middle 70%: mossy stone / dark castle brick / gothic windows
      emitBoxWalls(box.minX, box.maxX, box.minY, box.maxY, wainscotZ, corniceZ, box.wallTexIdx, 0.0);
      // Upper 15%: protruding riveted metal cornice or dark wood eaves (+6u overhanging roof ledge!)
      const ov = 6;
      emitBoxWalls(box.minX - ov, box.maxX + ov, box.minY - ov, box.maxY + ov, corniceZ, box.topZ, eaveTex, -0.02);
      // Underside soffit of overhanging roof ledge
      emitSubdividedQuad(box.minX - ov, box.minY - ov, corniceZ, dx + ov * 2, 0, 0, 0, dy + ov * 2, 0, [0, 0, -1], TEX_IDX.roofSlate, floorSVec, floorTVec, -0.18);
      // Overhanging roof cap
      emitSubdividedQuad(box.minX - ov, box.minY - ov, box.topZ, dx + ov * 2, 0, 0, 0, dy + ov * 2, 0, [0, 0, 1], TEX_IDX.roofSlate, floorSVec, floorTVec, 0.0);
    } else {
      emitBoxWalls(box.minX, box.maxX, box.minY, box.maxY, box.baseZ, box.topZ, box.wallTexIdx, 0.0);
      emitSubdividedQuad(box.minX, box.minY, box.topZ, dx, 0, 0, 0, dy, 0, [0, 0, 1], TEX_IDX.roofSlate, floorSVec, floorTVec, 0.0);
    }

    // Protruding weathered stone buttress pillars at building corners (breaks up boxy silhouette!)
    if (bi < 24 && dx >= 88 && dy >= 88 && surfedges.length < 52000) {
      const pHalf = 9;
      const pTop = corniceZ;
      const corners: Array<[number, number]> = [
        [box.minX, box.minY],
        [box.maxX, box.minY],
        [box.maxX, box.maxY],
        [box.minX, box.maxY],
      ];
      for (const [cx, cy] of corners) {
        emitBoxWalls(cx - pHalf, cx + pHalf, cy - pHalf, cy + pHalf, box.baseZ, pTop, TEX_IDX.stoneBrick, -0.03);
      }
    }

    // Recessed doorway alcove frame (stone jamb pillars + overhanging lintel + deep inset dark wood fortress door)
    if (bi < 20 && (dx >= 108 || dy >= 108) && surfedges.length < 54000) {
      const midX = Math.round(((box.minX + box.maxX) * 0.5) / 4) * 4;
      const midY = Math.round(((box.minY + box.maxY) * 0.5) / 4) * 4;
      const dz0 = box.baseZ;
      const dz1 = Math.round(box.groundAvg + 68);
      const toSX = spawnQuX - midX;
      const toSY = spawnQuY - midY;
      const depth = 12;
      const doorHalf = 22;
      const jambW = 10;
      if (Math.abs(toSX) > Math.abs(toSY) && dy >= 96) {
        const sign = toSX > 0 ? 1 : -1;
        const wx = sign > 0 ? box.maxX : box.minX;
        const xIn = sign > 0 ? wx + 2 : wx - 2;
        const xOut = sign > 0 ? wx + depth : wx - depth;
        const x0 = Math.min(xIn, xOut), x1 = Math.max(xIn, xOut);
        // Left & right stone doorway jambs + overhanging lintel creating deep recessed alcove!
        emitBoxWalls(x0, x1, midY - doorHalf - jambW, midY - doorHalf, dz0, dz1 + 10, TEX_IDX.stoneBrick, -0.04);
        emitBoxWalls(x0, x1, midY + doorHalf, midY + doorHalf + jambW, dz0, dz1 + 10, TEX_IDX.stoneBrick, -0.04);
        emitBoxWalls(x0, x1, midY - doorHalf - jambW - 4, midY + doorHalf + jambW + 4, dz1, dz1 + 14, TEX_IDX.ironBase, -0.05);
        // Recessed heavy medieval oak door set back inside the jamb cavity
        emitSubdividedQuad(xIn, sign > 0 ? midY - doorHalf : midY + doorHalf, dz0, 0, sign > 0 ? doorHalf * 2 : -doorHalf * 2, 0, 0, 0, dz1 - dz0, [sign, 0, 0], TEX_IDX.doorWood, wallY_S, wallZ_T, -0.10);
      } else if (dx >= 96) {
        const sign = toSY > 0 ? 1 : -1;
        const wy = sign > 0 ? box.maxY : box.minY;
        const yIn = sign > 0 ? wy + 2 : wy - 2;
        const yOut = sign > 0 ? wy + depth : wy - depth;
        const y0 = Math.min(yIn, yOut), y1 = Math.max(yIn, yOut);
        emitBoxWalls(midX - doorHalf - jambW, midX - doorHalf, y0, y1, dz0, dz1 + 10, TEX_IDX.stoneBrick, -0.04);
        emitBoxWalls(midX + doorHalf, midX + doorHalf + jambW, y0, y1, dz0, dz1 + 10, TEX_IDX.stoneBrick, -0.04);
        emitBoxWalls(midX - doorHalf - jambW - 4, midX + doorHalf + jambW + 4, y0, y1, dz1, dz1 + 14, TEX_IDX.ironBase, -0.05);
        emitSubdividedQuad(sign > 0 ? midX + doorHalf : midX - doorHalf, yIn, dz0, sign > 0 ? -doorHalf * 2 : doorHalf * 2, 0, 0, 0, 0, dz1 - dz0, [0, sign, 0], TEX_IDX.doorWood, wallX_S, wallZ_T, -0.10);
      }
    }

    // Rooftop gothic turret / riveted penthouse on taller towers
    if (penthouseCount < 12 && bH >= 220 && dx >= 120 && dy >= 120 && surfedges.length < 56000) {
      const insetX = Math.round((dx * 0.26) / 4) * 4;
      const insetY = Math.round((dy * 0.26) / 4) * 4;
      const pMinX = box.minX + insetX;
      const pMaxX = box.maxX - insetX;
      const pMinY = box.minY + insetY;
      const pMaxY = box.maxY - insetY;
      const pH = bH >= 360 ? 80 : 56;
      const pTopZ = box.topZ + pH;
      if (pTopZ > maxWorldZ) maxWorldZ = pTopZ;
      const pTex = penthouseCount % 2 === 0 ? TEX_IDX.rustWall : TEX_IDX.gothicWin;
      emitBoxWalls(pMinX, pMaxX, pMinY, pMaxY, box.topZ, pTopZ, pTex, 0.02);
      emitSubdividedQuad(pMinX - 4, pMinY - 4, pTopZ, pMaxX - pMinX + 8, 0, 0, 0, pMaxY - pMinY + 8, 0, [0, 0, 1], TEX_IDX.roofSlate, floorSVec, floorTVec, 0.0);
      penthouseCount++;
    }
  }

  // 7. Emit 3D forged-iron wall sconces, street braziers, and glowing recessed lava grates
  for (const tl of torchLights) {
    if (surfedges.length > 60000) break;
    if (tl.kind === 'lava') {
      const gz = tl.z - 26;
      // Dark iron curb rim around glowing molten lava drain grate
      emitBoxWalls(tl.x - 26, tl.x + 26, tl.y - 26, tl.y + 26, gz - 4, gz + 4, TEX_IDX.ironBase, 0.15);
      emitPolygon(
        [[tl.x - 22, tl.y - 22, gz + 5], [tl.x - 22, tl.y + 22, gz + 5], [tl.x + 22, tl.y + 22, gz + 5], [tl.x + 22, tl.y - 22, gz + 5]],
        [0, 0, 1], TEX_IDX.lavaGrate, floorSVec, floorTVec, 2.5
      );
      continue;
    }
    if (tl.kind === 'sconce') {
      // Wall-mounted iron sconce bracket projecting from facade + glowing torch flame!
      const nx = tl.nx ?? 0;
      const ny = tl.ny ?? 0;
      const bx0 = Math.min(tl.x, tl.x - nx * 16) - 3;
      const bx1 = Math.max(tl.x, tl.x - nx * 16) + 3;
      const by0 = Math.min(tl.y, tl.y - ny * 16) - 3;
      const by1 = Math.max(tl.y, tl.y - ny * 16) + 3;
      emitBoxWalls(bx0, bx1, by0, by1, tl.z - 18, tl.z - 12, TEX_IDX.ironBase, 0.15);
      emitBoxWalls(tl.x - 5, tl.x + 5, tl.y - 5, tl.y + 5, tl.z - 14, tl.z - 4, TEX_IDX.rustWall, 0.3);
      emitBoxWalls(tl.x - 5, tl.x + 5, tl.y - 5, tl.y + 5, tl.z - 4, tl.z + 12, TEX_IDX.flame, 4.5);
      emitPolygon(
        [[tl.x - 5, tl.y - 5, tl.z + 12], [tl.x - 5, tl.y + 5, tl.z + 12], [tl.x + 5, tl.y + 5, tl.z + 12], [tl.x + 5, tl.y - 5, tl.z + 12]],
        [0, 0, 1], TEX_IDX.flame, floorSVec, floorTVec, 4.5
      );
      continue;
    }
    const gz = tl.z - 94;
    emitBoxWalls(tl.x - 8, tl.x + 8, tl.y - 8, tl.y + 8, gz - 16, gz + 16, TEX_IDX.stoneBrick, 0.05);
    emitBoxWalls(tl.x - 4, tl.x + 4, tl.y - 4, tl.y + 4, gz + 16, gz + 80, TEX_IDX.ironBase, 0.12);
    emitBoxWalls(tl.x - 9, tl.x + 9, tl.y - 9, tl.y + 9, gz + 80, gz + 88, TEX_IDX.rustWall, 0.30);
    emitBoxWalls(tl.x - 6, tl.x + 6, tl.y - 6, tl.y + 6, gz + 88, gz + 106, TEX_IDX.flame, 4.5);
    emitPolygon(
      [[tl.x - 6, tl.y - 6, gz + 106], [tl.x - 6, tl.y + 6, gz + 106], [tl.x + 6, tl.y + 6, gz + 106], [tl.x + 6, tl.y - 6, gz + 106]],
      [0, 0, 1], TEX_IDX.flame, floorSVec, floorTVec, 4.5
    );
  }

  // 8. Dark gothic perimeter fortress walls + elevated Quake storm skybox
  // Perimeter walls rise to wallTopZ so the vertical sky faces sit cleanly above eye level (zero stretched horizon sky!)
  const wallTopZ = Math.round((maxTerrainZ + 288) / 16) * 16;
  const skyZ = Math.round((Math.max(maxWorldZ, wallTopZ) + 768) / 16) * 16;
  const floorBoundZ = Math.round((minWorldZ - 128) / 16) * 16;
  const arenaSpan = HALF_QU * 2;
  const wallH = wallTopZ - floorBoundZ;

  // Inward-facing dark perimeter stone fortress walls
  emitSubdividedQuad(-HALF_QU, HALF_QU, floorBoundZ, arenaSpan, 0, 0, 0, 0, wallH, [0, -1, 0], TEX_IDX.stoneBrick, wallX_S, wallZ_T, -0.22);
  emitSubdividedQuad(HALF_QU, -HALF_QU, floorBoundZ, -arenaSpan, 0, 0, 0, 0, wallH, [0, 1, 0], TEX_IDX.stoneBrick, wallX_S, wallZ_T, -0.22);
  emitSubdividedQuad(HALF_QU, HALF_QU, floorBoundZ, 0, -arenaSpan, 0, 0, 0, wallH, [-1, 0, 0], TEX_IDX.stoneBrick, wallY_S, wallZ_T, -0.22);
  emitSubdividedQuad(-HALF_QU, -HALF_QU, floorBoundZ, 0, arenaSpan, 0, 0, 0, wallH, [1, 0, 0], TEX_IDX.stoneBrick, wallY_S, wallZ_T, -0.22);

  const skyS: [number, number, number, number] = [0.5, 0, 0, 0];
  const skyT: [number, number, number, number] = [0, 0.5, 0, 0];
  const skyWallT: [number, number, number, number] = [0, 0, 0.5, 0];

  // Ceiling (z = skyZ, inward normal 0, 0, -1)
  emitPolygon(
    [[-HALF_QU, -HALF_QU, skyZ], [HALF_QU, -HALF_QU, skyZ], [HALF_QU, HALF_QU, skyZ], [-HALF_QU, HALF_QU, skyZ]],
    [0, 0, -1],
    TEX_IDX.sky,
    skyS,
    skyT
  );
  // Upper North sky wall (wallTopZ..skyZ, inward normal 0, -1, 0)
  emitPolygon(
    [[-HALF_QU, HALF_QU, wallTopZ], [HALF_QU, HALF_QU, wallTopZ], [HALF_QU, HALF_QU, skyZ], [-HALF_QU, HALF_QU, skyZ]],
    [0, -1, 0],
    TEX_IDX.sky,
    skyS,
    skyWallT
  );
  // Upper South sky wall (wallTopZ..skyZ, inward normal 0, +1, 0)
  emitPolygon(
    [[HALF_QU, -HALF_QU, wallTopZ], [-HALF_QU, -HALF_QU, wallTopZ], [-HALF_QU, -HALF_QU, skyZ], [HALF_QU, -HALF_QU, skyZ]],
    [0, 1, 0],
    TEX_IDX.sky,
    skyS,
    skyWallT
  );
  // Upper East sky wall (wallTopZ..skyZ, inward normal -1, 0, 0)
  emitPolygon(
    [[HALF_QU, HALF_QU, wallTopZ], [HALF_QU, -HALF_QU, wallTopZ], [HALF_QU, -HALF_QU, skyZ], [HALF_QU, HALF_QU, skyZ]],
    [-1, 0, 0],
    TEX_IDX.sky,
    [0, 0.5, 0, 0],
    skyWallT
  );
  // Upper West sky wall (wallTopZ..skyZ, inward normal +1, 0, 0)
  emitPolygon(
    [[-HALF_QU, -HALF_QU, wallTopZ], [-HALF_QU, HALF_QU, wallTopZ], [-HALF_QU, HALF_QU, skyZ], [-HALF_QU, -HALF_QU, skyZ]],
    [1, 0, 0],
    TEX_IDX.sky,
    [0, 0.5, 0, 0],
    skyWallT
  );

  // 5. Build Render BSP Leafs (leaf 0 = solid exterior; leafs 1..324 = 18x18 grid cells)
  const leafs: BspLeaf[] = [
    {
      contents: CONTENTS_SOLID,
      visOfs: -1,
      mins: [0, 0, 0],
      maxs: [0, 0, 0],
      firstMarkSurface: 0,
      numMarkSurfaces: 0,
      markSurfaces: [],
    },
  ];

  for (let gy = 0; gy < GRID_CELLS; gy++) {
    const y0 = -HALF_QU + gy * CELL_QU;
    const y1 = y0 + CELL_QU;
    for (let gx = 0; gx < GRID_CELLS; gx++) {
      const x0 = -HALF_QU + gx * CELL_QU;
      const x1 = x0 + CELL_QU;
      leafs.push({
        contents: CONTENTS_EMPTY,
        visOfs: 0,
        mins: [clampInt16(x0), clampInt16(y0), clampInt16(floorBoundZ)],
        maxs: [clampInt16(x1), clampInt16(y1), clampInt16(skyZ)],
        firstMarkSurface: 0,
        numMarkSurfaces: 0,
        markSurfaces: [],
      });
    }
  }

  // Assign each face to a single leaf (sky faces go to leaf 1 whose AABB spans the whole world)
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    if (f.isSky) {
      const skyLeaf = leafs[1];
      skyLeaf.markSurfaces.push(fi);
      skyLeaf.mins = [clampInt16(-HALF_QU), clampInt16(-HALF_QU), clampInt16(floorBoundZ)];
      skyLeaf.maxs = [clampInt16(HALF_QU), clampInt16(HALF_QU), clampInt16(skyZ)];
      continue;
    }
    const gx = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor((f.centerX + HALF_QU) / CELL_QU)));
    const gy = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor((f.centerY + HALF_QU) / CELL_QU)));
    const leaf = leafs[1 + gy * GRID_CELLS + gx];
    leaf.markSurfaces.push(fi);
    // Expand leaf AABB so R.CullBox never culls protruding building faces prematurely
    if (f.minX < leaf.mins[0]) leaf.mins[0] = clampInt16(f.minX - 4);
    if (f.minY < leaf.mins[1]) leaf.mins[1] = clampInt16(f.minY - 4);
    if (f.minZ < leaf.mins[2]) leaf.mins[2] = clampInt16(f.minZ - 4);
    if (f.maxX > leaf.maxs[0]) leaf.maxs[0] = clampInt16(f.maxX + 4);
    if (f.maxY > leaf.maxs[1]) leaf.maxs[1] = clampInt16(f.maxY + 4);
    if (f.maxZ > leaf.maxs[2]) leaf.maxs[2] = clampInt16(f.maxZ + 4);
  }

  // Flatten marksurfaces
  const marksurfaces: number[] = [];
  for (let li = 1; li < leafs.length; li++) {
    leafs[li].firstMarkSurface = marksurfaces.length;
    leafs[li].numMarkSurfaces = leafs[li].markSurfaces.length;
    for (const fi of leafs[li].markSurfaces) marksurfaces.push(fi);
  }

  // Build Render BSP Nodes (strict tree! Outer arena enclosure -> 2D KD-tree over 18x18 leaves)
  const nodes: BspNode[] = [];
  const addNode = (
    planeNum: number,
    child0: number,
    child1: number,
    mins: [number, number, number],
    maxs: [number, number, number]
  ): number => {
    const idx = nodes.length;
    nodes.push({ planeNum, child0, child1, mins, maxs, firstFace: 0, numFaces: 0 });
    return idx;
  };

  const buildRenderGridNode = (x0: number, x1: number, y0: number, y1: number): number => {
    if (x1 - x0 === 1 && y1 - y0 === 1) {
      const leafIdx = 1 + y0 * GRID_CELLS + x0;
      return -1 - leafIdx;
    }
    const worldMinX = clampInt16(-HALF_QU + x0 * CELL_QU);
    const worldMaxX = clampInt16(-HALF_QU + x1 * CELL_QU);
    const worldMinY = clampInt16(-HALF_QU + y0 * CELL_QU);
    const worldMaxY = clampInt16(-HALF_QU + y1 * CELL_QU);

    if (x1 - x0 >= y1 - y0) {
      const xm = (x0 + x1) >> 1;
      const splitX = -HALF_QU + xm * CELL_QU;
      const { planeNum } = addPlane(1, 0, 0, splitX);
      const nodeIdx = addNode(planeNum, 0, 0, [worldMinX, worldMinY, clampInt16(floorBoundZ)], [worldMaxX, worldMaxY, clampInt16(skyZ)]);
      // plane normal +X: child0 is >= splitX (right half), child1 is < splitX (left half)
      const rightChild = buildRenderGridNode(xm, x1, y0, y1);
      const leftChild = buildRenderGridNode(x0, xm, y0, y1);
      nodes[nodeIdx].child0 = rightChild;
      nodes[nodeIdx].child1 = leftChild;
      return nodeIdx;
    } else {
      const ym = (y0 + y1) >> 1;
      const splitY = -HALF_QU + ym * CELL_QU;
      const { planeNum } = addPlane(0, 1, 0, splitY);
      const nodeIdx = addNode(planeNum, 0, 0, [worldMinX, worldMinY, clampInt16(floorBoundZ)], [worldMaxX, worldMaxY, clampInt16(skyZ)]);
      // plane normal +Y: child0 is >= splitY (north half), child1 is < splitY (south half)
      const northChild = buildRenderGridNode(x0, x1, ym, y1);
      const southChild = buildRenderGridNode(x0, x1, y0, ym);
      nodes[nodeIdx].child0 = northChild;
      nodes[nodeIdx].child1 = southChild;
      return nodeIdx;
    }
  };

  // Wrap render KD-tree inside 6 outer enclosure planes so anything outside the arena hits leaf 0 (SOLID)
  const worldMins16: [number, number, number] = [clampInt16(-HALF_QU), clampInt16(-HALF_QU), clampInt16(floorBoundZ)];
  const worldMaxs16: [number, number, number] = [clampInt16(HALF_QU), clampInt16(HALF_QU), clampInt16(skyZ)];
  const pBoundMinX = addPlane(1, 0, 0, -HALF_QU).planeNum;
  const pBoundMaxX = addPlane(1, 0, 0, HALF_QU).planeNum;
  const pBoundMinY = addPlane(0, 1, 0, -HALF_QU).planeNum;
  const pBoundMaxY = addPlane(0, 1, 0, HALF_QU).planeNum;
  const pBoundMaxZ = addPlane(0, 0, 1, skyZ).planeNum;

  const n0 = addNode(pBoundMinX, 0, -1, worldMins16, worldMaxs16); // < -HALF_QU -> leaf 0 (-1)
  const n1 = addNode(pBoundMaxX, -1, 0, worldMins16, worldMaxs16); // >= +HALF_QU -> leaf 0
  const n2 = addNode(pBoundMinY, 0, -1, worldMins16, worldMaxs16); // < -HALF_QU -> leaf 0
  const n3 = addNode(pBoundMaxY, -1, 0, worldMins16, worldMaxs16); // >= +HALF_QU -> leaf 0
  const n4 = addNode(pBoundMaxZ, -1, 0, worldMins16, worldMaxs16); // >= skyZ -> leaf 0
  const gridRoot = buildRenderGridNode(0, GRID_CELLS, 0, GRID_CELLS);
  nodes[n0].child0 = n1;
  nodes[n1].child1 = n2;
  nodes[n2].child0 = n3;
  nodes[n3].child1 = n4;
  nodes[n4].child1 = gridRoot;

  // 6. Build Player Collision Clipnodes (hull 1: mins [-16,-16,-24], maxs [16,16,32])
  // Every solid is expanded by the player box: X/Y +-16u, floor +24u, ceiling -32u.
  const clipnodes: BspClipnode[] = [];
  const addClipnode = (planeNum: number, child0: number, child1: number): number => {
    const idx = clipnodes.length;
    clipnodes.push({ planeNum, child0, child1 });
    return idx;
  };

  // Pre-expand building boxes for hull 1
  const expandedBoxes = buildingBoxes.map((box) => ({
    minX: box.minX - PLAYER_RADIUS_QU,
    maxX: box.maxX + PLAYER_RADIUS_QU,
    minY: box.minY - PLAYER_RADIUS_QU,
    maxY: box.maxY + PLAYER_RADIUS_QU,
    topZ: box.topZ + PLAYER_FOOT_QU,
  }));

  const buildClipCell = (gx: number, gy: number): number => {
    const cellMinX = -HALF_QU + gx * CELL_QU;
    const cellMaxX = cellMinX + CELL_QU;
    const cellMinY = -HALF_QU + gy * CELL_QU;
    const cellMaxY = cellMinY + CELL_QU;

    // Terrain floor plane expanded by PLAYER_FOOT_QU along Z
    const cellIdx = gy * GRID_CELLS + gx;
    const cn = cellPlaneNormals[cellIdx];
    const floorDist = cellPlaneDists[cellIdx] + PLAYER_FOOT_QU * cn[2];
    const floorPlane = addPlane(cn[0], cn[1], cn[2], floorDist);
    // Empty on front side (above terrain), solid on back side (below terrain)
    let subtree = addClipnode(
      floorPlane.planeNum,
      floorPlane.side === 0 ? CONTENTS_EMPTY : CONTENTS_SOLID,
      floorPlane.side === 0 ? CONTENTS_SOLID : CONTENTS_EMPTY
    );

    // Layer any expanded building boxes that intersect this cell on top of the terrain plane
    for (const eb of expandedBoxes) {
      if (eb.maxX <= cellMinX || eb.minX >= cellMaxX || eb.maxY <= cellMinY || eb.minY >= cellMaxY) {
        continue;
      }
      // Build 5-plane (or fewer if planes lie outside cell) AABB solid test chaining to `subtree`
      const pTop = addPlane(0, 0, 1, eb.topZ).planeNum;
      let insideNode = addClipnode(pTop, subtree, CONTENTS_SOLID);

      if (eb.maxY < cellMaxY) {
        const pMaxY = addPlane(0, 1, 0, eb.maxY).planeNum;
        insideNode = addClipnode(pMaxY, subtree, insideNode);
      }
      if (eb.minY > cellMinY) {
        const pMinY = addPlane(0, 1, 0, eb.minY).planeNum;
        insideNode = addClipnode(pMinY, insideNode, subtree);
      }
      if (eb.maxX < cellMaxX) {
        const pMaxX = addPlane(1, 0, 0, eb.maxX).planeNum;
        insideNode = addClipnode(pMaxX, subtree, insideNode);
      }
      if (eb.minX > cellMinX) {
        const pMinX = addPlane(1, 0, 0, eb.minX).planeNum;
        insideNode = addClipnode(pMinX, insideNode, subtree);
      }
      subtree = insideNode;
    }

    return subtree;
  };

  const buildClipGrid = (x0: number, x1: number, y0: number, y1: number): number => {
    if (x1 - x0 === 1 && y1 - y0 === 1) {
      return buildClipCell(x0, y0);
    }
    if (x1 - x0 >= y1 - y0) {
      const xm = (x0 + x1) >> 1;
      const splitX = -HALF_QU + xm * CELL_QU;
      const { planeNum } = addPlane(1, 0, 0, splitX);
      const right = buildClipGrid(xm, x1, y0, y1);
      const left = buildClipGrid(x0, xm, y0, y1);
      return addClipnode(planeNum, right, left);
    } else {
      const ym = (y0 + y1) >> 1;
      const splitY = -HALF_QU + ym * CELL_QU;
      const { planeNum } = addPlane(0, 1, 0, splitY);
      const north = buildClipGrid(x0, x1, ym, y1);
      const south = buildClipGrid(x0, x1, y0, ym);
      return addClipnode(planeNum, north, south);
    }
  };

  // Outer expanded hull-1 arena wall + ceiling enclosure (allocated TOP-DOWN from index 0
  // so hull.firstclipnode === 0 and EVERY reachable clipnode satisfies firstclipnode <= idx <= lastclipnode)
  const cBoundMinX = addPlane(1, 0, 0, -HALF_QU + PLAYER_RADIUS_QU).planeNum;
  const cBoundMaxX = addPlane(1, 0, 0, HALF_QU - PLAYER_RADIUS_QU).planeNum;
  const cBoundMinY = addPlane(0, 1, 0, -HALF_QU + PLAYER_RADIUS_QU).planeNum;
  const cBoundMaxY = addPlane(0, 1, 0, HALF_QU - PLAYER_RADIUS_QU).planeNum;
  const cBoundMaxZ = addPlane(0, 0, 1, skyZ - PLAYER_HEAD_QU).planeNum;

  const hull1HeadNode = addClipnode(cBoundMinX, 0, CONTENTS_SOLID); // index 0
  const c1 = addClipnode(cBoundMaxX, CONTENTS_SOLID, 0);
  const c2 = addClipnode(cBoundMinY, 0, CONTENTS_SOLID);
  const c3 = addClipnode(cBoundMaxY, CONTENTS_SOLID, 0);
  const c4 = addClipnode(cBoundMaxZ, CONTENTS_SOLID, 0);
  const clipGridRoot = buildClipGrid(0, GRID_CELLS, 0, GRID_CELLS);
  clipnodes[hull1HeadNode].child0 = c1;
  clipnodes[c1].child1 = c2;
  clipnodes[c2].child0 = c3;
  clipnodes[c3].child1 = c4;
  clipnodes[c4].child1 = clipGridRoot;

  // 7. Compute exact spawn Z standing cleanly above the spawn cell's terrain
  const spawnGx = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor((spawnQuX + HALF_QU) / CELL_QU)));
  const spawnGy = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor((spawnQuY + HALF_QU) / CELL_QU)));
  const spawnGroundZ = cellFloorZ[spawnGy * GRID_CELLS + spawnGx];
  const spawnQuZ = Math.round(spawnGroundZ + PLAYER_FOOT_QU + 12);

  // 8. Entities text lump
  const rawPlace = world.labels.find((l) => l.kind === 'place')?.name || world.labels[0]?.name || 'BITMAPS CITY';
  const safePlaceName = rawPlace.replace(/["{}\r\n]/g, '');
  const entitiesStr =
    `{\n` +
    `"classname" "worldspawn"\n` +
    `"message" "${safePlaceName}"\n` +
    `"sounds" "0"\n` +
    `}\n` +
    `{\n` +
    `"classname" "info_player_start"\n` +
    `"origin" "${spawnQuX} ${spawnQuY} ${spawnQuZ}"\n` +
    `"angle" "${spawnYawDeg}"\n` +
    `}\n\0`;
  const entitiesBytes = new Uint8Array(entitiesStr.length);
  for (let i = 0; i < entitiesStr.length; i++) {
    entitiesBytes[i] = entitiesStr.charCodeAt(i) & 0x7f;
  }

  // 9. Serialize all 15 BSP v29 lumps
  // Lump order in Quake 1 BSP v29:
  // 0: entities, 1: planes, 2: textures, 3: vertexes, 4: visibility, 5: nodes,
  // 6: texinfo, 7: faces, 8: lighting, 9: clipnodes, 10: leafs, 11: marksurfaces,
  // 12: edges, 13: surfedges, 14: models
  const planesBuf = new ArrayBuffer(planes.length * 20);
  const planesView = new DataView(planesBuf);
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    const o = i * 20;
    planesView.setFloat32(o, p.nx, true);
    planesView.setFloat32(o + 4, p.ny, true);
    planesView.setFloat32(o + 8, p.nz, true);
    planesView.setFloat32(o + 12, p.dist, true);
    planesView.setUint32(o + 16, p.type, true);
  }

  const texturesLump = buildMipTextureLump(textures, pack.palette, pack.isRealPhotoPack);

  const vertsBuf = new ArrayBuffer(vertexes.length * 12);
  const vertsView = new DataView(vertsBuf);
  for (let i = 0; i < vertexes.length; i++) {
    const v = vertexes[i];
    const o = i * 12;
    vertsView.setFloat32(o, v[0], true);
    vertsView.setFloat32(o + 4, v[1], true);
    vertsView.setFloat32(o + 8, v[2], true);
  }

  // Visibility: all-visible uncompressed PVS row (every leaf has visOfs = 0)
  const visBytes = new Uint8Array(Math.max(4, Math.ceil((leafs.length + 1) / 8)));
  visBytes.fill(0xff);

  const nodesBuf = new ArrayBuffer(nodes.length * 24);
  const nodesView = new DataView(nodesBuf);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const o = i * 24;
    nodesView.setUint32(o, n.planeNum, true);
    nodesView.setInt16(o + 4, n.child0, true);
    nodesView.setInt16(o + 6, n.child1, true);
    nodesView.setInt16(o + 8, n.mins[0], true);
    nodesView.setInt16(o + 10, n.mins[1], true);
    nodesView.setInt16(o + 12, n.mins[2], true);
    nodesView.setInt16(o + 14, n.maxs[0], true);
    nodesView.setInt16(o + 16, n.maxs[1], true);
    nodesView.setInt16(o + 18, n.maxs[2], true);
    nodesView.setUint16(o + 20, n.firstFace, true);
    nodesView.setUint16(o + 22, n.numFaces, true);
  }

  const texinfoBuf = new ArrayBuffer(texinfos.length * 40);
  const texinfoView = new DataView(texinfoBuf);
  for (let i = 0; i < texinfos.length; i++) {
    const t = texinfos[i];
    const o = i * 40;
    texinfoView.setFloat32(o, t.s[0], true);
    texinfoView.setFloat32(o + 4, t.s[1], true);
    texinfoView.setFloat32(o + 8, t.s[2], true);
    texinfoView.setFloat32(o + 12, t.s[3], true);
    texinfoView.setFloat32(o + 16, t.t[0], true);
    texinfoView.setFloat32(o + 20, t.t[1], true);
    texinfoView.setFloat32(o + 24, t.t[2], true);
    texinfoView.setFloat32(o + 28, t.t[3], true);
    texinfoView.setUint32(o + 32, t.texIdx, true);
    texinfoView.setUint32(o + 36, t.flags, true);
  }

  const facesBuf = new ArrayBuffer(faces.length * 20);
  const facesView = new DataView(facesBuf);
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const o = i * 20;
    facesView.setUint16(o, f.planeNum, true);
    facesView.setUint16(o + 2, f.side, true);
    facesView.setInt32(o + 4, f.firstEdge, true);
    facesView.setUint16(o + 8, f.numEdges, true);
    facesView.setUint16(o + 10, f.texinfo, true);
    facesView.setUint8(o + 12, f.styles[0]);
    facesView.setUint8(o + 13, f.styles[1]);
    facesView.setUint8(o + 14, f.styles[2]);
    facesView.setUint8(o + 15, f.styles[3]);
    facesView.setInt32(o + 16, f.lightOfs, true);
  }

  const clipnodesBuf = new ArrayBuffer(clipnodes.length * 8);
  const clipnodesView = new DataView(clipnodesBuf);
  for (let i = 0; i < clipnodes.length; i++) {
    const c = clipnodes[i];
    const o = i * 8;
    clipnodesView.setUint32(o, c.planeNum, true);
    clipnodesView.setInt16(o + 4, c.child0, true);
    clipnodesView.setInt16(o + 6, c.child1, true);
  }

  const leafsBuf = new ArrayBuffer(leafs.length * 28);
  const leafsView = new DataView(leafsBuf);
  for (let i = 0; i < leafs.length; i++) {
    const l = leafs[i];
    const o = i * 28;
    leafsView.setInt32(o, l.contents, true);
    leafsView.setInt32(o + 4, l.visOfs, true);
    leafsView.setInt16(o + 8, l.mins[0], true);
    leafsView.setInt16(o + 10, l.mins[1], true);
    leafsView.setInt16(o + 12, l.mins[2], true);
    leafsView.setInt16(o + 14, l.maxs[0], true);
    leafsView.setInt16(o + 16, l.maxs[1], true);
    leafsView.setInt16(o + 18, l.maxs[2], true);
    leafsView.setUint16(o + 20, l.firstMarkSurface, true);
    leafsView.setUint16(o + 22, l.numMarkSurfaces, true);
    leafsView.setUint8(o + 24, 0);
    leafsView.setUint8(o + 25, 0);
    leafsView.setUint8(o + 26, 0);
    leafsView.setUint8(o + 27, 0);
  }

  const markBuf = new ArrayBuffer(marksurfaces.length * 2);
  const markView = new DataView(markBuf);
  for (let i = 0; i < marksurfaces.length; i++) {
    markView.setUint16(i * 2, marksurfaces[i], true);
  }

  const edgesBuf = new ArrayBuffer(edges.length * 4);
  const edgesView = new DataView(edgesBuf);
  for (let i = 0; i < edges.length; i++) {
    edgesView.setUint16(i * 4, edges[i][0], true);
    edgesView.setUint16(i * 4 + 2, edges[i][1], true);
  }

  const surfedgesBuf = new ArrayBuffer(surfedges.length * 4);
  const surfedgesView = new DataView(surfedgesBuf);
  for (let i = 0; i < surfedges.length; i++) {
    surfedgesView.setInt32(i * 4, surfedges[i], true);
  }

  // Models lump: 1 world model (64 bytes)
  const modelsBuf = new ArrayBuffer(64);
  const modelsView = new DataView(modelsBuf);
  modelsView.setFloat32(0, -HALF_QU, true);
  modelsView.setFloat32(4, -HALF_QU, true);
  modelsView.setFloat32(8, floorBoundZ, true);
  modelsView.setFloat32(12, HALF_QU, true);
  modelsView.setFloat32(16, HALF_QU, true);
  modelsView.setFloat32(20, skyZ, true);
  modelsView.setFloat32(24, 0, true);
  modelsView.setFloat32(28, 0, true);
  modelsView.setFloat32(32, 0, true);
  modelsView.setInt32(36, 0, true);            // headnode[0] = nodes[0]
  modelsView.setInt32(40, hull1HeadNode, true); // headnode[1] = hull1 clipnodes root
  modelsView.setInt32(44, hull1HeadNode, true); // headnode[2] = reuse hull1
  modelsView.setInt32(48, 0, true);            // headnode[3]
  modelsView.setInt32(52, leafs.length - 1, true); // visleafs
  modelsView.setInt32(56, 0, true);            // firstface
  modelsView.setInt32(60, faces.length, true); // numfaces

  const lumps: Uint8Array[] = [
    entitiesBytes,
    new Uint8Array(planesBuf),
    texturesLump,
    new Uint8Array(vertsBuf),
    visBytes,
    new Uint8Array(nodesBuf),
    new Uint8Array(texinfoBuf),
    new Uint8Array(facesBuf),
    new Uint8Array(lightBytes),
    new Uint8Array(clipnodesBuf),
    new Uint8Array(leafsBuf),
    new Uint8Array(markBuf),
    new Uint8Array(edgesBuf),
    new Uint8Array(surfedgesBuf),
    new Uint8Array(modelsBuf),
  ];

  // Assemble final BSP v29 binary (4-byte aligned lumps)
  const headerLen = 4 + 15 * 8; // 124 bytes
  let cursor = headerLen;
  const lumpOffsets: number[] = [];
  for (const l of lumps) {
    lumpOffsets.push(cursor);
    cursor += (l.byteLength + 3) & ~3;
  }

  const out = new ArrayBuffer(cursor);
  const outView = new DataView(out);
  const outU8 = new Uint8Array(out);
  outView.setUint32(0, BSP_VERSION, true);

  for (let i = 0; i < lumps.length; i++) {
    outView.setUint32(4 + i * 8, lumpOffsets[i], true);
    outView.setUint32(4 + i * 8 + 4, lumps[i].byteLength, true);
    outU8.set(lumps[i], lumpOffsets[i]);
  }

  return {
    buffer: out,
    spawnQu: [spawnQuX, spawnQuY, spawnQuZ],
    spawnYawDeg,
    buildingCount: buildingBoxes.length,
    faceCount: faces.length,
    surfedgeCount: surfedges.length,
    leafCount: leafs.length,
    clipnodeCount: clipnodes.length,
    unitsPerMeter: QUAKE_UNITS_PER_METER,
  };
}
