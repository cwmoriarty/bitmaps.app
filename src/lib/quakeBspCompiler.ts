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
} from './quakeTextures';

export const QUAKE_UNITS_PER_METER = 24;

const BSP_VERSION = 29;
const GRID_CELLS = 18; // 18x18 terrain grid
const CELL_QU = 224;   // <= 224 ensures every terrain cell fits in <= 15x15 lightmap luxels
const HALF_QU = (GRID_CELLS * CELL_QU) / 2; // 2016 Quake units (~84m radius, 168m x 168m arena)
const MAX_FACE_SPAN_QU = 192;
const MAX_BUILDINGS = 64;
const PLAYER_RADIUS_QU = 16;
const PLAYER_FOOT_QU = 24;
const PLAYER_HEAD_QU = 32;

const CONTENTS_EMPTY = -1;
const CONTENTS_SOLID = -2;

const TEX_IDX = {
  stoneBrick: 0,
  techMetal: 1,
  gothicWin: 2,
  rustWall: 3,
  roofSlate: 4,
  roadCobble: 5,
  groundMoss: 6,
  water: 7,
  sky: 8,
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

function buildMipTextureLump(textures: ProceduralTexture[], palette: Uint8Array): Uint8Array {
  const count = textures.length;
  const headerSize = 4 + count * 4;
  const mipBlocks: Uint8Array[] = [];

  for (const tex of textures) {
    const w = tex.width;
    const h = tex.height;
    const isSky = tex.name.toLowerCase().startsWith('sky');
    // Quantize clean-room procedural RGBA texture into the 256-color Quake palette
    // Allow fullbrights on gothic windows (glowing amber panes); keep sky/walls shaded
    const indexed = quantizeRgbaToPalette(tex.rgba, palette, tex.name === 'gothic_win');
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

    // Simple nearest-neighbor downsampled mips 1..3
    const writeDown = (srcOfs: number, dstOfs: number, sw: number, sh: number) => {
      const dw = Math.max(1, sw >> 1);
      const dh = Math.max(1, sh >> 1);
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          block[dstOfs + y * dw + x] = block[srcOfs + (y * 2) * sw + x * 2];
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
  return lump;
}

export function compileOsmWorldToQuakeBsp(world: OsmWorldData): CompiledQuakeBsp {
  const pack = getQuakeTexturePack();
  const textures: ProceduralTexture[] = [
    pack.stoneBrick, // 0
    pack.techMetal,  // 1
    pack.gothicWin,  // 2
    pack.rustWall,   // 3
    pack.roofSlate,  // 4
    pack.roadCobble, // 5
    pack.groundMoss, // 6
    pack.water,      // 7 (*water)
    pack.sky,        // 8 (sky1)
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

  // Pre-baked lightmap palette: 24 shade buckets of 17x17 bytes each (starting at byte 1; byte 0 is reserved)
  // Remember WebQuake fshBrush multiplies lightmap by ~2.0625 for lightstyle 'm',
  // so 124 -> 1.0x brightness, 72 -> 0.58x shadow, 168 -> 1.35x sunlit.
  const LIGHT_BUCKETS = 24;
  const LIGHT_BLOCK_SIZE = 17 * 17;
  const lightData = new Uint8Array(1 + LIGHT_BUCKETS * LIGHT_BLOCK_SIZE);
  for (let b = 0; b < LIGHT_BUCKETS; b++) {
    const val = Math.round(62 + (b / (LIGHT_BUCKETS - 1)) * 116); // 62 .. 178
    lightData.fill(val, 1 + b * LIGHT_BLOCK_SIZE, 1 + (b + 1) * LIGHT_BLOCK_SIZE);
  }
  const sunDir = normalize3(0.55, 0.35, 0.76);
  const lightOfsForNormal = (normal: Vec3, ambientBoost = 0): number => {
    const ndl = Math.max(0, dot3(normal, sunDir));
    const factor = Math.max(0, Math.min(1, 0.22 + ndl * 0.72 + ambientBoost));
    const bucket = Math.round(factor * (LIGHT_BUCKETS - 1));
    return 1 + bucket * LIGHT_BLOCK_SIZE;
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
    const isWater = texIdx === TEX_IDX.water;
    const ti = addTexinfo(sVec, tVec, texIdx, isSky || isWater ? 1 : 0);

    const firstEdge = surfedges.length;
    const vIds = ordered.map((v) => addVertex(v[0], v[1], v[2]));
    for (let i = 0; i < vIds.length; i++) {
      surfedges.push(addSurfEdge(vIds[i], vIds[(i + 1) % vIds.length]));
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let sumX = 0, sumY = 0;
    for (const v of ordered) {
      if (v[0] < minX) minX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[2] < minZ) minZ = v[2];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] > maxY) maxY = v[1];
      if (v[2] > maxZ) maxZ = v[2];
      sumX += v[0];
      sumY += v[1];
    }

    faces.push({
      planeNum,
      side,
      firstEdge,
      numEdges: vIds.length,
      texinfo: ti,
      styles: isSky || isWater ? [255, 255, 255, 255] : [0, 255, 255, 255],
      lightOfs: isSky || isWater ? -1 : lightOfsForNormal(outwardNormal, ambientBoost),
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

  // Compute each cell's average height and surface type
  const cellFloorZ = new Float32Array(GRID_CELLS * GRID_CELLS);
  const cellPlaneNormals: Vec3[] = [];
  const cellPlaneDists = new Float32Array(GRID_CELLS * GRID_CELLS);

  const floorSVec: [number, number, number, number] = [1, 0, 0, 0];
  const floorTVec: [number, number, number, number] = [0, -1, 0, 0];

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
      const texIdx =
        surf === SURFACE_WATER ? TEX_IDX.water :
        surf === SURFACE_ROAD_MINOR || surf === SURFACE_ROAD_MAJOR || surf === SURFACE_HIGHWAY ? TEX_IDX.roadCobble :
        surf === SURFACE_PARK ? TEX_IDX.groundMoss :
        TEX_IDX.roofSlate;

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
          0.08
        );
      } else {
        // Two planar triangles covering the terrain quad
        const nA = normalize3(...cross3(sub3(p10, p00), sub3(p11, p00)));
        const outA: Vec3 = nA[2] < 0 ? [-nA[0], -nA[1], -nA[2]] : nA;
        emitPolygon([p00, p11, p10], outA, texIdx, floorSVec, floorTVec, 0.08);

        const nB = normalize3(...cross3(sub3(p11, p00), sub3(p01, p00)));
        const outB: Vec3 = nB[2] < 0 ? [-nB[0], -nB[1], -nB[2]] : nB;
        emitPolygon([p00, p01, p11], outB, texIdx, floorSVec, floorTVec, 0.08);
      }
    }
  }

  // 2. Determine clean open player spawn point first
  const spawnQuX = Math.max(-HALF_QU + 192, Math.min(HALF_QU - 192, Math.round(world.spawnX * QUAKE_UNITS_PER_METER)));
  const spawnQuY = Math.max(-HALF_QU + 192, Math.min(HALF_QU - 192, Math.round(world.spawnY * QUAKE_UNITS_PER_METER)));

  // 3. Select & build solid Quake-textured OSM buildings (with guaranteed clearance around spawn)
  const sortedBuildings = [...world.buildings]
    .map((b) => {
      const dist = Math.hypot(b.cx - world.spawnX, b.cy - world.spawnY);
      return { b, dist };
    })
    .sort((a, b) => a.dist - b.dist);

  const buildingBoxes: BuildingBox[] = [];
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

    // Sample lowest corner terrain height so walls sit solidly below hills
    const c0 = world.sampleRelHeight(bMinX / QUAKE_UNITS_PER_METER, bMinY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const c1 = world.sampleRelHeight(bMaxX / QUAKE_UNITS_PER_METER, bMinY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const c2 = world.sampleRelHeight(bMaxX / QUAKE_UNITS_PER_METER, bMaxY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const c3 = world.sampleRelHeight(bMinX / QUAKE_UNITS_PER_METER, bMaxY / QUAKE_UNITS_PER_METER) * QUAKE_UNITS_PER_METER;
    const baseZ = Math.round((Math.min(c0, c1, c2, c3) - 32) / 4) * 4;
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
      topZ,
      wallTexIdx: b.texIndex % 4,
    });
  }

  // Emit subdivided walls + roof for every solid building box
  const wallX_S: [number, number, number, number] = [1, 0, 0, 0];
  const wallY_S: [number, number, number, number] = [0, 1, 0, 0];
  const wallZ_T: [number, number, number, number] = [0, 0, -1, 0];

  for (const box of buildingBoxes) {
    const dx = box.maxX - box.minX;
    const dy = box.maxY - box.minY;
    const dz = box.topZ - box.baseZ;

    // South wall (y = minY, outward normal 0, -1, 0)
    emitSubdividedQuad(box.minX, box.minY, box.baseZ, dx, 0, 0, 0, 0, dz, [0, -1, 0], box.wallTexIdx, wallX_S, wallZ_T);
    // North wall (y = maxY, outward normal 0, +1, 0)
    emitSubdividedQuad(box.maxX, box.maxY, box.baseZ, -dx, 0, 0, 0, 0, dz, [0, 1, 0], box.wallTexIdx, wallX_S, wallZ_T);
    // West wall (x = minX, outward normal -1, 0, 0)
    emitSubdividedQuad(box.minX, box.maxY, box.baseZ, 0, -dy, 0, 0, 0, dz, [-1, 0, 0], box.wallTexIdx, wallY_S, wallZ_T);
    // East wall (x = maxX, outward normal +1, 0, 0)
    emitSubdividedQuad(box.maxX, box.minY, box.baseZ, 0, dy, 0, 0, 0, dz, [1, 0, 0], box.wallTexIdx, wallY_S, wallZ_T);
    // Roof (z = topZ, outward normal 0, 0, +1)
    emitSubdividedQuad(box.minX, box.minY, box.topZ, dx, 0, 0, 0, dy, 0, [0, 0, 1], TEX_IDX.roofSlate, floorSVec, floorTVec, 0.05);
  }

  // 4. Perimeter Quake skybox (inward-facing walls + ceiling so R.DrawSkyBox paints scrolling clouds)
  const skyZ = Math.round((maxWorldZ + 768) / 16) * 16;
  const floorBoundZ = Math.round((minWorldZ - 128) / 16) * 16;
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
  // North sky wall (y = +HALF_QU, inward normal 0, -1, 0)
  emitPolygon(
    [[-HALF_QU, HALF_QU, floorBoundZ], [HALF_QU, HALF_QU, floorBoundZ], [HALF_QU, HALF_QU, skyZ], [-HALF_QU, HALF_QU, skyZ]],
    [0, -1, 0],
    TEX_IDX.sky,
    skyS,
    skyWallT
  );
  // South sky wall (y = -HALF_QU, inward normal 0, +1, 0)
  emitPolygon(
    [[HALF_QU, -HALF_QU, floorBoundZ], [-HALF_QU, -HALF_QU, floorBoundZ], [-HALF_QU, -HALF_QU, skyZ], [HALF_QU, -HALF_QU, skyZ]],
    [0, 1, 0],
    TEX_IDX.sky,
    skyS,
    skyWallT
  );
  // East sky wall (x = +HALF_QU, inward normal -1, 0, 0)
  emitPolygon(
    [[HALF_QU, HALF_QU, floorBoundZ], [HALF_QU, -HALF_QU, floorBoundZ], [HALF_QU, -HALF_QU, skyZ], [HALF_QU, HALF_QU, skyZ]],
    [-1, 0, 0],
    TEX_IDX.sky,
    [0, 0.5, 0, 0],
    skyWallT
  );
  // West sky wall (x = -HALF_QU, inward normal +1, 0, 0)
  emitPolygon(
    [[-HALF_QU, -HALF_QU, floorBoundZ], [-HALF_QU, HALF_QU, floorBoundZ], [-HALF_QU, HALF_QU, skyZ], [-HALF_QU, -HALF_QU, skyZ]],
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
  const spawnYawDeg = world.spawnQuakeYawDeg; // Aligned down open street corridor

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

  const texturesLump = buildMipTextureLump(textures, pack.palette);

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
    lightData,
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
