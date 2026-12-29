import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { getFramebufferMetrics, getVirtualScreenMetrics } from '../lib/mapStyles';
import { TouchGamePad } from './TouchGamePad';
import {
  extractOsmWorld,
  SURFACE_PARK,
  SURFACE_WATER,
  type OsmWorldData,
} from '../lib/osmWorld';
import {
  getQuakeTexturePack,
  loadQuakeRealTexturePack,
  type ProceduralTexture,
  type QuakeTexturePack,
} from '../lib/quakeTextures';
import type { DisplayMode, LngLat, ResolutionMode } from '../types/map';

interface QuakeFPSModeProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  initialCenter: LngLat;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  onSyncCenter: (coords: LngLat) => void;
  onOpenDrawer: () => void;
  onExit: () => void;
}

// 16-slot Power-Of-Two atlas (8 columns x 2 rows of 128x128 CC0 Poly Haven Quake-graded textures = 1024x256)
const ATLAS_COLS = 8;
const ATLAS_ROWS = 2;
const TILE_SIZE = 128;

const TEX_MOSSY_STONE = 0;
const TEX_CASTLE_BRICK = 1;
const TEX_GOTHIC_WIN = 2;
const TEX_RUST_IRON = 3;
const TEX_IRON_BASE = 4;
const TEX_WOOD_EAVES = 5;
const TEX_DOOR_WOOD = 6;
const TEX_ROOF_SLATE = 7;
const TEX_ROAD_COBBLE = 8;
const TEX_GROUND_MOSS = 9;
const TEX_WATER = 10;
const TEX_LAVA_GRATE = 11;

// Special negative slots for fullbright torch flames & forged iron hardware
const TEX_EMISSIVE_FLAME = -1.0;
const TEX_DARK_IRON = -2.0;

const MAX_POINT_LIGHTS = 12;

// Vertex format: [x, y, z, nx, ny, nz, u, v, texSlot, shade, relH] -> 11 floats (44 bytes)
const VERT_FLOATS = 11;

const VS_SRC = `
attribute vec3 a_pos;
attribute vec3 a_norm;
attribute vec2 a_uv;
attribute float a_tex;
attribute float a_shade;
attribute float a_relH;
uniform mat4 u_mvp;
varying vec3 v_norm;
varying vec2 v_uv;
varying float v_tex;
varying float v_shade;
varying float v_dist;
varying vec3 v_worldPos;
varying float v_relH;
void main() {
  vec4 clip = u_mvp * vec4(a_pos, 1.0);
  gl_Position = clip;
  v_norm = a_norm;
  v_uv = a_uv;
  v_tex = a_tex;
  v_shade = a_shade;
  v_dist = clip.w;
  v_worldPos = a_pos;
  v_relH = a_relH;
}
`;

const FS_SRC = `
precision mediump float;
uniform sampler2D u_atlas;
uniform sampler2D u_lightMap;
uniform float u_radiusM;
uniform float u_time;
uniform vec2 u_res;
uniform vec3 u_fogColor;
uniform float u_fogDensity;
uniform vec3 u_tint;
uniform vec3 u_pLightPos[${MAX_POINT_LIGHTS}];
uniform vec3 u_pLightCol[${MAX_POINT_LIGHTS}];
uniform float u_pLightRad[${MAX_POINT_LIGHTS}];
varying vec3 v_norm;
varying vec2 v_uv;
varying float v_tex;
varying float v_shade;
varying float v_dist;
varying vec3 v_worldPos;
varying float v_relH;

float applyFogExp2(float d, float density) {
  float f = max(0.0, d - 8.0) * density;
  return clamp(1.0 - exp(-(f * f)), 0.0, 0.96);
}

void main() {
  // Subtle warm-dark retro screen-space vignette + 4x4 Bayer grit (never blurs texels)
  vec2 screenUv = gl_FragCoord.xy / max(u_res, vec2(1.0));
  vec2 vigVec = (screenUv - 0.5) * vec2(1.15, 1.05);
  float vignette = 1.0 - dot(vigVec, vigVec) * 0.42;
  vec2 dCell = mod(floor(gl_FragCoord.xy), 4.0);
  float bayer = (mod(dCell.x * 3.0 + dCell.y * 5.0, 8.0) - 3.5) / 108.0;

  // Fullbright flickering torch & wall-sconce flames
  if (v_tex < -0.5 && v_tex > -1.5) {
    float flick = 0.84 + 0.16 * sin(u_time * 19.0 + v_worldPos.x * 2.1 + v_worldPos.y * 1.7);
    vec3 flame = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.92, 0.52), clamp(v_shade, 0.0, 1.0)) * flick;
    float fogF = applyFogExp2(v_dist, u_fogDensity * 0.72);
    gl_FragColor = vec4(clamp(mix(flame, u_fogColor, fogF) * u_tint * vignette, 0.0, 1.0), 1.0);
    return;
  }

  vec3 baseCol;
  float slot = floor(v_tex + 0.5);
  if (v_tex < -1.5) {
    // Forged dark iron hardware (sconce brackets, torch shafts)
    baseCol = vec3(0.16, 0.145, 0.13) * (0.72 + 0.42 * v_shade);
  } else {
    vec2 uv = v_uv;
    if (slot > 9.5 && slot < 10.5) {
      // Swirling murky Quake slime/water
      uv.x += sin(uv.y * 6.2831 + u_time * 2.1) * 0.065;
      uv.y += cos(uv.x * 6.2831 + u_time * 1.7) * 0.065;
    } else if (slot > 10.5 && slot < 11.5) {
      // Subtle molten shimmer under iron lava drain bars
      uv.x += sin(uv.y * 6.2831 + u_time * 1.4) * 0.015;
    }
    vec2 tiled = fract(uv);
    float colIdx = mod(slot, 8.0);
    float rowIdx = floor(slot / 8.0);
    // Clamp inside 0.5-texel inset of each 128x128 tile so NEAREST sampling never bleeds across seams
    vec2 atlasUv = vec2(
      (colIdx + 0.008 + tiled.x * 0.984) / 8.0,
      (rowIdx + 0.008 + tiled.y * 0.984) / 2.0
    );
    baseCol = texture2D(u_atlas, atlasUv).rgb;
  }

  // Sample baked 2D world shadow + distant torchlight + contact AO map
  vec2 lmUv = vec2(
    clamp((v_worldPos.x + u_radiusM) / (u_radiusM * 2.0), 0.005, 0.995),
    clamp((u_radiusM - v_worldPos.y) / (u_radiusM * 2.0), 0.005, 0.995)
  );
  vec4 lm = texture2D(u_lightMap, lmUv);

  // Height-aware cast shadows & deep alley AO
  float shadowRoofM = lm.r * 80.0;
  float inMoon = smoothstep(shadowRoofM - 3.0, shadowRoofM + 4.5, v_relH);
  float moonFactor = mix(0.22, 1.0, max(inMoon, lm.a));
  float heightAO = smoothstep(0.0, 4.2, v_relH);
  float ao = mix(lm.b * 0.82, 1.0, heightAO * 0.78);

  // Low brooding Quake 1 ambient + dim cold stormy moonlight so alleys feel dark & tense
  vec3 ambient = vec3(0.09, 0.085, 0.11);
  vec3 moonLight = vec3(0.38, 0.37, 0.46) * (v_shade * moonFactor * 0.72);

  // Real-time flickering warm amber/orange PointLights (wall sconces, street torches, molten lava drains)
  vec3 N = normalize(v_norm);
  vec3 pointAccum = vec3(0.0);
  for (int i = 0; i < ${MAX_POINT_LIGHTS}; i++) {
    float rad = u_pLightRad[i];
    if (rad > 0.5) {
      vec3 toL = u_pLightPos[i] - v_worldPos;
      float d2 = dot(toL, toL);
      float rad2 = rad * rad;
      if (d2 < rad2) {
        float d = sqrt(d2) + 0.001;
        vec3 L = toL / d;
        float ndl = max(0.12, dot(N, L) * 0.88 + 0.12);
        float att = max(0.0, 1.0 - d / rad);
        float falloff = att * att / (1.0 + d2 * 0.012);
        pointAccum += u_pLightCol[i] * (falloff * ndl);
      }
    }
  }

  // Soft distant baked torch glow beyond the nearest 12 live point lights
  float distFlick = 0.90 + 0.10 * sin(u_time * 10.5 + v_worldPos.x * 0.45 + v_worldPos.y * 0.35);
  float distHeightFalloff = 1.0 / (1.0 + v_relH * v_relH * 0.028);
  vec3 distantTorch = vec3(0.85, 0.38, 0.10) * (lm.g * 0.58 * distFlick * distHeightFalloff);

  // Preserve warm candlelit gothic windows & molten lava drains in darkness
  float isLitWin = (slot > 1.5 && slot < 2.5)
    ? smoothstep(0.32, 0.65, baseCol.r - baseCol.b * 0.9)
    : 0.0;
  float isLava = (slot > 10.5 && slot < 11.5)
    ? smoothstep(0.28, 0.58, baseCol.r - baseCol.b)
    : 0.0;

  vec3 lit = baseCol * ((ambient + moonLight) * ao + pointAccum + distantTorch);
  lit = mix(lit, baseCol * vec3(1.18, 0.88, 0.54), isLitWin * 0.82);
  float lavaPulse = 0.88 + 0.12 * sin(u_time * 4.5 + v_worldPos.x * 0.8);
  lit = mix(lit, baseCol * vec3(1.55, 0.95, 0.52) * lavaPulse, isLava * 0.94);

  // Thick dark-brown/charcoal FogExp2 distance gloom
  float fog = applyFogExp2(v_dist, u_fogDensity);
  lit = mix(lit, u_fogColor, fog) * u_tint * vignette;
  lit = clamp(lit + bayer, 0.0, 1.0);
  gl_FragColor = vec4(lit, 1.0);
}
`;

// Dedicated lit 3D Battle Axe viewmodel shader (camera space + swing/bob transform + torch bounce)
const WEAP_VS = `
attribute vec3 a_pos;
attribute vec3 a_norm;
attribute vec3 a_col;
uniform mat4 u_proj;
uniform mat4 u_model;
varying vec3 v_norm;
varying vec3 v_col;
varying vec3 v_pos;
void main() {
  vec4 wp = u_model * vec4(a_pos, 1.0);
  gl_Position = u_proj * wp;
  v_norm = (u_model * vec4(a_norm, 0.0)).xyz;
  v_col = a_col;
  v_pos = wp.xyz;
}
`;

const WEAP_FS = `
precision mediump float;
uniform vec3 u_torchBounce;
uniform vec3 u_tint;
varying vec3 v_norm;
varying vec3 v_col;
varying vec3 v_pos;
void main() {
  vec3 n = normalize(v_norm);
  // Crisp metallic studio+corridor lighting so the forged steel crescent blade & honed edge read clearly in dark alleys
  float key = max(0.0, dot(n, normalize(vec3(-0.55, 0.72, 0.58))));
  float fill = max(0.0, dot(n, normalize(vec3(0.45, 0.32, 0.82)))) * 0.42;
  float spec = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.52, 0.78)))), 10.0) * 0.45;
  float grain = fract(sin(dot(floor(vec2(v_pos.x * 110.0, v_pos.y * 110.0 + v_pos.z * 85.0)), vec2(12.9898, 78.233))) * 43758.5453) * 0.08 - 0.04;
  vec2 dCell = mod(floor(gl_FragCoord.xy), 4.0);
  float bayer = (mod(dCell.x * 3.0 + dCell.y * 5.0, 8.0) - 3.5) / 112.0;
  vec3 light = vec3(0.38 + grain, 0.35 + grain, 0.36 + grain)
    + vec3(0.88, 0.84, 0.78) * key * 0.95
    + vec3(0.45, 0.44, 0.52) * fill
    + vec3(0.85, 0.78, 0.68) * spec
    + u_torchBounce * max(0.32, 0.55 + n.z * 0.45);
  gl_FragColor = vec4(clamp(v_col * light * u_tint + bayer, 0.0, 1.0), 1.0);
}
`;

const SKY_VS = `
attribute vec2 a_ndc;
varying vec2 v_ndc;
void main() {
  v_ndc = a_ndc;
  gl_Position = vec4(a_ndc, 0.999, 1.0);
}
`;

const SKY_FS = `
precision mediump float;
uniform sampler2D u_sky;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_roll;
uniform float u_time;
uniform vec3 u_fogColor;
uniform vec3 u_tint;
varying vec2 v_ndc;
void main() {
  float cr = cos(u_roll), sr = sin(u_roll);
  vec2 rotNdc = vec2(v_ndc.x * cr - v_ndc.y * sr, v_ndc.x * sr + v_ndc.y * cr);
  float elev = clamp(rotNdc.y * 0.65 + u_pitch * 0.85, -0.35, 1.0);
  float u = rotNdc.x * 0.40 + u_yaw * 0.3183;
  float v = 0.5 - elev * 0.65;
  // Iconic Quake 1 dual-layer scrolling stormy purple/black parallax skybox
  vec2 uvBack = vec2(0.5 + fract(u + u_time * 0.011) * 0.5, fract(v + u_time * 0.005));
  vec2 uvFore = vec2(fract(u * 1.28 + u_time * 0.026) * 0.5, fract(v * 1.18 + u_time * 0.013));
  vec3 back = texture2D(u_sky, uvBack).rgb;
  vec3 fore = texture2D(u_sky, uvFore).rgb;
  float foreMask = step(0.025, fore.r + fore.g + fore.b);
  vec3 col = mix(back, fore * 1.12, foreMask * 0.86);
  // Seamless transition from brooding purple storm clouds into dark brown/charcoal FogExp2 horizon
  float horizonBlend = smoothstep(-0.02, 0.30, elev);
  col = mix(u_fogColor, col, horizonBlend) * u_tint;
  vec2 vigVec = v_ndc * vec2(0.55, 0.50);
  col *= (1.0 - dot(vigVec, vigVec) * 0.36);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error('[QuakeFPS shader]', gl.getShaderInfoLog(s));
  }
  return s;
}

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram()!;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.error('[QuakeFPS program]', gl.getProgramInfoLog(p));
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return p;
}

function getAtlasTextures(pack: QuakeTexturePack): ProceduralTexture[] {
  return [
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
    pack.water,      // 10
    pack.lavaGrate,  // 11
    pack.roofSlate,  // 12 (unused pad)
    pack.roofSlate,  // 13
    pack.roofSlate,  // 14
    pack.roofSlate,  // 15
  ];
}

function uploadAtlasTexture(
  gl: WebGLRenderingContext,
  textures: readonly ProceduralTexture[],
  existing?: WebGLTexture | null
): WebGLTexture {
  const w = TILE_SIZE * ATLAS_COLS; // 1024
  const h = TILE_SIZE * ATLAS_ROWS; // 256
  const pixels = new Uint8Array(w * h * 4);

  for (let i = 0; i < Math.min(textures.length, ATLAS_COLS * ATLAS_ROWS); i++) {
    const src = textures[i];
    const col = i % ATLAS_COLS;
    const row = Math.floor(i / ATLAS_COLS);
    const ox = col * TILE_SIZE;
    const oy = row * TILE_SIZE;
    for (let y = 0; y < TILE_SIZE; y++) {
      const sy = Math.min(src.height - 1, Math.floor((y * src.height) / TILE_SIZE));
      for (let x = 0; x < TILE_SIZE; x++) {
        const sx = Math.min(src.width - 1, Math.floor((x * src.width) / TILE_SIZE));
        const sOff = (sy * src.width + sx) << 2;
        const dOff = ((oy + y) * w + (ox + x)) << 2;
        pixels[dOff] = src.rgba[sOff];
        pixels[dOff + 1] = src.rgba[sOff + 1];
        pixels[dOff + 2] = src.rgba[sOff + 2];
        pixels[dOff + 3] = 255;
      }
    }
  }

  const tex = existing ?? gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);

  // Manual POT mip chain keeping each tile isolated so closeups are crisp NEAREST & far walls stay stable
  let curW = w;
  let curH = h;
  let curBuf = pixels;
  for (let level = 0; ; level++) {
    gl.texImage2D(gl.TEXTURE_2D, level, gl.RGBA, curW, curH, 0, gl.RGBA, gl.UNSIGNED_BYTE, curBuf);
    if (curW === 1 && curH === 1) break;
    const nextW = Math.max(1, curW >> 1);
    const nextH = Math.max(1, curH >> 1);
    const nextBuf = new Uint8Array(nextW * nextH * 4);
    const slotW = Math.max(1, curW / ATLAS_COLS);
    const slotH = Math.max(1, curH / ATLAS_ROWS);
    for (let y = 0; y < nextH; y++) {
      const y0 = Math.min(curH - 1, y * 2);
      const rIdx = Math.floor(y0 / slotH);
      const yMax = Math.min(curH - 1, Math.floor((rIdx + 1) * slotH) - 1);
      const y1 = Math.min(yMax, y0 + 1);
      for (let x = 0; x < nextW; x++) {
        const x0 = Math.min(curW - 1, x * 2);
        const cIdx = Math.floor(x0 / slotW);
        const xMax = Math.min(curW - 1, Math.floor((cIdx + 1) * slotW) - 1);
        const x1 = Math.min(xMax, x0 + 1);
        const i00 = (y0 * curW + x0) * 4;
        const i10 = (y0 * curW + x1) * 4;
        const i01 = (y1 * curW + x0) * 4;
        const i11 = (y1 * curW + x1) * 4;
        const o = (y * nextW + x) * 4;
        nextBuf[o] = (curBuf[i00] + curBuf[i10] + curBuf[i01] + curBuf[i11]) >> 2;
        nextBuf[o + 1] = (curBuf[i00 + 1] + curBuf[i10 + 1] + curBuf[i01 + 1] + curBuf[i11 + 1]) >> 2;
        nextBuf[o + 2] = (curBuf[i00 + 2] + curBuf[i10 + 2] + curBuf[i01 + 2] + curBuf[i11 + 2]) >> 2;
        nextBuf[o + 3] = 255;
      }
    }
    curBuf = nextBuf;
    curW = nextW;
    curH = nextH;
  }

  // Crisp pixelated Quake 1 NEAREST texel filtering
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function uploadSkyTexture(
  gl: WebGLRenderingContext,
  sky: ProceduralTexture,
  existing?: WebGLTexture | null
): WebGLTexture {
  const tex = existing ?? gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sky.width, sky.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, sky.rgba);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

interface WorldLight {
  x: number;
  y: number;
  z: number;
  kind: 'post' | 'sconce' | 'lava';
  nx?: number;
  ny?: number;
  phase: number;
}

/**
 * Places flickering wall-mounted iron sconces on street facades, iron curb braziers,
 * and glowing molten lava drains along OSM corridors, and bakes a 128x128 RGBA shadow/AO map.
 */
function buildLightMapAndLights(
  gl: WebGLRenderingContext,
  world: OsmWorldData,
  existingTex?: WebGLTexture | null
): { tex: WebGLTexture; lights: WorldLight[] } {
  const N = world.gridSize;
  const cellM = world.cellM;
  const rad = world.radiusM;

  const bHeight = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const bId = world.buildingGrid[i];
    if (bId > 0) {
      const b = world.buildings[bId - 1];
      if (b) bHeight[i] = b.height;
    }
  }

  const lights: WorldLight[] = [];
  const isFreeGround = (tx: number, ty: number) => {
    if (Math.abs(tx) > rad - 14 || Math.abs(ty) > rad - 14) return false;
    const gx = Math.floor((tx + rad) / cellM);
    const gy = Math.floor((rad - ty) / cellM);
    if (gx < 1 || gx >= N - 1 || gy < 1 || gy >= N - 1) return false;
    if (world.buildingGrid[gy * N + gx] !== 0) return false;
    if (world.surfaceGrid[gy * N + gx] === SURFACE_WATER) return false;
    return true;
  };

  const tryAddLight = (
    tx: number,
    ty: number,
    minDist: number,
    kind: 'post' | 'sconce' | 'lava',
    nx?: number,
    ny?: number,
    customZ?: number
  ) => {
    if (lights.length >= 64) return;
    if (!isFreeGround(tx, ty)) return;
    for (const l of lights) {
      if (Math.hypot(l.x - tx, l.y - ty) < minDist) return;
    }
    const gz = world.sampleRelHeight(tx, ty);
    lights.push({
      x: tx,
      y: ty,
      z: customZ ?? (kind === 'lava' ? gz + 0.55 : kind === 'sconce' ? gz + 3.1 : gz + 4.2),
      kind,
      nx,
      ny,
      phase: lights.length * 1.93 + tx * 0.13 + ty * 0.17,
    });
  };

  // Mount flickering iron wall sconces directly onto street-facing building walls!
  for (const b of world.buildings) {
    if (lights.length >= 34) break;
    const ring = b.ring;
    const n = ring.length;
    if (n < 3) continue;
    let signedArea2 = 0;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % n];
      signedArea2 += ax * by - bx * ay;
    }
    const normalSign = signedArea2 < 0 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % n];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 6.5) continue;
      const nx = ((y1 - y0) / len) * normalSign;
      const ny = (-(x1 - x0) / len) * normalSign;
      const mx = (x0 + x1) * 0.5 + nx * 0.65;
      const my = (y0 + y1) * 0.5 + ny * 0.65;
      tryAddLight(mx, my, 15.5, 'sconce', nx, ny, b.baseZ + 3.1);
    }
  }

  // Hero corridor sconces/braziers & glowing lava grate framing spawn so mood reads immediately!
  const fwdX = Math.sin(world.spawnCompassRad);
  const fwdY = Math.cos(world.spawnCompassRad);
  const rightX = Math.cos(world.spawnCompassRad);
  const rightY = -Math.sin(world.spawnCompassRad);
  tryAddLight(world.spawnX + fwdX * 11 + rightX * 3.4, world.spawnY + fwdY * 11 + rightY * 3.4, 9, 'post');
  tryAddLight(world.spawnX + fwdX * 19 - rightX * 3.2, world.spawnY + fwdY * 19 - rightY * 3.2, 9, 'lava');
  tryAddLight(world.spawnX + fwdX * 31 - rightX * 3.6, world.spawnY + fwdY * 31 - rightY * 3.6, 11, 'post');

  for (const pl of world.polylines) {
    if (pl.kind !== 'major' && pl.kind !== 'minor' && pl.kind !== 'highway') continue;
    let accum = 8;
    for (let i = 0; i < pl.points.length - 1; i++) {
      const [x0, y0] = pl.points[i];
      const [x1, y1] = pl.points[i + 1];
      const segLen = Math.hypot(x1 - x0, y1 - y0);
      if (segLen < 1) continue;
      const nx = -(y1 - y0) / segLen;
      const ny = (x1 - x0) / segLen;
      const curbOff = pl.widthM * 0.48 + 0.55;
      for (let d = accum; d < segLen; d += 26) {
        const t = d / segLen;
        const side = (lights.length & 1) === 0 ? 1 : -1;
        const kind = lights.length % 5 === 0 ? 'lava' : 'post';
        tryAddLight(x0 + (x1 - x0) * t + nx * curbOff * side, y0 + (y1 - y0) * t + ny * curbOff * side, 18, kind);
      }
      accum = (accum + segLen) % 26;
    }
  }

  // Bake 128x128 RGBA shadow + distant torch + contact AO map
  const shadowH = new Float32Array(N * N);
  const torchG = new Float32Array(N * N);
  const aoB = new Float32Array(N * N);
  const sunA = new Float32Array(N * N);
  const sunDx = -0.68;
  const sunDy = -0.44;
  const sunTanElev = 0.72;

  for (let gy = 0; gy < N; gy++) {
    const wy = rad - (gy + 0.5) * cellM;
    for (let gx = 0; gx < N; gx++) {
      const idx = gy * N + gx;
      const wx = -rad + (gx + 0.5) * cellM;

      let maxCast = 0;
      for (let s = 1; s <= 18; s++) {
        const sx = Math.round(gx + sunDx * s);
        const sy = Math.round(gy - sunDy * s);
        if (sx < 0 || sx >= N || sy < 0 || sy >= N) break;
        const h = bHeight[sy * N + sx];
        if (h > 0) {
          const castH = h - s * cellM * sunTanElev;
          if (castH > maxCast) maxCast = castH;
        }
      }
      shadowH[idx] = Math.max(0, Math.min(80, maxCast));
      sunA[idx] = maxCast > 0.5 ? 0 : 1;

      let wallNeighbors = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = gy + oy;
        if (ny < 0 || ny >= N) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = gx + ox;
          if (nx < 0 || nx >= N) continue;
          if (bHeight[ny * N + nx] > 0) wallNeighbors++;
        }
      }
      aoB[idx] = Math.max(0.32, 1.0 - wallNeighbors * 0.082);

      let tSum = 0;
      for (let ti = 0; ti < lights.length; ti++) {
        const l = lights[ti];
        const d2 = (wx - l.x) * (wx - l.x) + (wy - l.y) * (wy - l.y);
        if (d2 < 680) {
          tSum += 1.0 / (1.0 + d2 / 72.0);
        }
      }
      torchG[idx] = Math.min(1.0, tSum);
    }
  }

  const rgba = new Uint8Array(N * N * 4);
  for (let gy = 0; gy < N; gy++) {
    for (let gx = 0; gx < N; gx++) {
      let sH = 0, sT = 0, sAO = 0, sSun = 0, cnt = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = gy + oy;
        if (ny < 0 || ny >= N) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = gx + ox;
          if (nx < 0 || nx >= N) continue;
          const k = ny * N + nx;
          const w = ox === 0 && oy === 0 ? 2 : 1;
          sH += shadowH[k] * w;
          sT += torchG[k] * w;
          sAO += aoB[k] * w;
          sSun += sunA[k] * w;
          cnt += w;
        }
      }
      const off = (gy * N + gx) << 2;
      rgba[off] = Math.min(255, Math.round((sH / cnt / 80) * 255));
      rgba[off + 1] = Math.min(255, Math.round((sT / cnt) * 255));
      rgba[off + 2] = Math.min(255, Math.round((sAO / cnt) * 255));
      rgba[off + 3] = Math.min(255, Math.round((sSun / cnt) * 255));
    }
  }

  const tex = existingTex ?? gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { tex, lights };
}

const SCRATCH_PROJ = new Float32Array(16);
const SCRATCH_VIEW = new Float32Array(16);
const SCRATCH_MVP = new Float32Array(16);
const SCRATCH_MODEL = new Float32Array(16);

function writePerspective(out: Float32Array, fovY: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function writeMat4Multiply(out: Float32Array, a: Float32Array, b: Float32Array): Float32Array {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/**
 * Right-handed world view matrix with Quake 1 snappy strafe roll:
 * X = East, Y = North, Z = Up; yaw = 0 faces North (+Y).
 */
function buildCameraMatrix(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  pitch: number,
  roll: number,
  aspect: number
): Float32Array {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const fx = sy * cp;
  const fy = cy * cp;
  const fz = sp;

  const r0x = cy;
  const r0y = -sy;
  const r0z = 0;

  const u0x = r0y * fz - r0z * fy;
  const u0y = r0z * fx - r0x * fz;
  const u0z = r0x * fy - r0y * fx;

  // Apply snappy Quake 1 horizontal strafe tilt (roll around view forward axis)
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const rx = r0x * cr + u0x * sr;
  const ry = r0y * cr + u0y * sr;
  const rz = r0z * cr + u0z * sr;

  const ux = u0x * cr - r0x * sr;
  const uy = u0y * cr - r0y * sr;
  const uz = u0z * cr - r0z * sr;

  const view = SCRATCH_VIEW;
  view[0] = rx;
  view[4] = ry;
  view[8] = rz;
  view[12] = -(rx * px + ry * py + rz * pz);

  view[1] = ux;
  view[5] = uy;
  view[9] = uz;
  view[13] = -(ux * px + uy * py + uz * pz);

  view[2] = -fx;
  view[6] = -fy;
  view[10] = -fz;
  view[14] = fx * px + fy * py + fz * pz;

  view[3] = 0;
  view[7] = 0;
  view[11] = 0;
  view[15] = 1;

  writePerspective(SCRATCH_PROJ, (76 * Math.PI) / 180, aspect, 0.25, 320);
  return writeMat4Multiply(SCRATCH_MVP, SCRATCH_PROJ, view);
}

/**
 * Builds rich, broken-up 1996 Quake 1 medieval-industrial world geometry from live OSM + DEM:
 * - Lower 15% dark riveted iron wainscoting base trims
 * - Middle 70% mossy/weathered stone bricks & gothic facades with strict world-space UV tiling
 * - Upper 15% riveted metal cornices or dark wood eaves + overhanging roof ledges with dark soffits
 * - Protruding stone buttress pillars at building corners
 * - True 3D recessed doorway alcoves with stone jambs, overhanging lintels & recessed oak/iron doors
 * - Flickering wall-mounted iron sconces, curb torch braziers & glowing molten lava floor grates
 */
function buildWorldMesh(world: OsmWorldData, lights: readonly WorldLight[]): Float32Array {
  const floats: number[] = [];
  const pushVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    u: number, v: number,
    tex: number, shade: number, relH: number
  ) => {
    floats.push(x, y, z, nx, ny, nz, u, v, tex, shade, relH);
  };

  const pushQuad = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    nx: number, ny: number, nz: number,
    u0: number, v0: number, u1: number, v1: number,
    tex: number, shadeBot: number, shadeTop: number, relHBot: number, relHTop: number
  ) => {
    pushVert(x0, y0, z0, nx, ny, nz, u0, v1, tex, shadeBot, relHBot);
    pushVert(x1, y1, z1, nx, ny, nz, u1, v1, tex, shadeBot, relHBot);
    pushVert(x3, y3, z3, nx, ny, nz, u0, v0, tex, shadeTop, relHTop);
    pushVert(x1, y1, z1, nx, ny, nz, u1, v1, tex, shadeBot, relHBot);
    pushVert(x2, y2, z2, nx, ny, nz, u1, v0, tex, shadeTop, relHTop);
    pushVert(x3, y3, z3, nx, ny, nz, u0, v0, tex, shadeTop, relHTop);
  };

  const pushBox = (
    cx: number, cy: number, z0: number, z1: number,
    hx: number, hy: number, tex: number, shade: number, relHBase: number
  ) => {
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy;
    const h = z1 - z0;
    const uX = (hx * 2) / 3.0;
    const uY = (hy * 2) / 3.0;
    const vH = h / 3.0;
    pushQuad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, 0, 0, uX, vH, tex, shade * 0.82, shade * 0.96, relHBase, relHBase + h);
    pushQuad(x1, y1, z0, x0, y1, z0, x0, y1, z1, x1, y1, z1, 0, 1, 0, 0, 0, uX, vH, tex, shade * 0.62, shade * 0.74, relHBase, relHBase + h);
    pushQuad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0, 0, 0, uY, vH, tex, shade * 0.68, shade * 0.80, relHBase, relHBase + h);
    pushQuad(x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1, -1, 0, 0, 0, 0, uY, vH, tex, shade * 0.98, shade * 1.10, relHBase, relHBase + h);
    // Top cap
    pushVert(x0, y0, z1, 0, 0, 1, 0, 0, tex, shade, relHBase + h);
    pushVert(x1, y0, z1, 0, 0, 1, uX, 0, tex, shade, relHBase + h);
    pushVert(x1, y1, z1, 0, 0, 1, uX, uY, tex, shade, relHBase + h);
    pushVert(x0, y0, z1, 0, 0, 1, 0, 0, tex, shade, relHBase + h);
    pushVert(x1, y1, z1, 0, 0, 1, uX, uY, tex, shade, relHBase + h);
    pushVert(x0, y1, z1, 0, 0, 1, 0, uY, tex, shade, relHBase + h);
  };

  // 1. Continuous DEM Terrain Base (dark weathered slate sidewalks, mossy flagstones, murky Quake water)
  const meshN = 64;
  const span = world.radiusM * 2;
  const stepM = span / meshN;
  const cellScale = world.gridSize / meshN;

  for (let r = 0; r < meshN; r++) {
    const y0 = world.radiusM - r * stepM;
    const y1 = y0 - stepM;
    const gr = Math.min(world.gridSize - 1, Math.floor((r + 0.5) * cellScale));
    for (let c = 0; c < meshN; c++) {
      const x0 = -world.radiusM + c * stepM;
      const x1 = x0 + stepM;
      const gc = Math.min(world.gridSize - 1, Math.floor((c + 0.5) * cellScale));

      const surf = world.surfaceGrid[gr * world.gridSize + gc];
      const tex =
        surf === SURFACE_WATER
          ? TEX_WATER
          : surf === SURFACE_PARK
            ? TEX_GROUND_MOSS
            : TEX_ROOF_SLATE;

      const z00 = world.sampleRelHeight(x0, y0);
      const z10 = world.sampleRelHeight(x1, y0);
      const z01 = world.sampleRelHeight(x0, y1);
      const z11 = world.sampleRelHeight(x1, y1);

      const dzx = (z10 - z00) / stepM;
      const dzy = (z00 - z01) / stepM;
      const nLen = Math.hypot(dzx, dzy, 1);
      const nx = -dzx / nLen;
      const ny = -dzy / nLen;
      const nz = 1 / nLen;
      const dot = nx * -0.62 + ny * -0.4 + nz * 0.67;
      const shade = Math.max(0.42, Math.min(1.05, 0.42 + dot * 0.58));

      const u0 = x0 * 0.30;
      const u1 = x1 * 0.30;
      const v0 = y0 * 0.30;
      const v1 = y1 * 0.30;

      pushVert(x0, y0, z00, nx, ny, nz, u0, v0, tex, shade, 0.2);
      pushVert(x0, y1, z01, nx, ny, nz, u0, v1, tex, shade, 0.2);
      pushVert(x1, y0, z10, nx, ny, nz, u1, v0, tex, shade, 0.2);
      pushVert(x1, y0, z10, nx, ny, nz, u1, v0, tex, shade, 0.2);
      pushVert(x0, y1, z01, nx, ny, nz, u0, v1, tex, shade, 0.2);
      pushVert(x1, y1, z11, nx, ny, nz, u1, v1, tex, shade, 0.2);
    }
  }

  // 2. Real-Vector OSM Dark Medieval Cobblestone Streets + Heavy Stone Sidewalk Curbs
  for (const pl of world.polylines) {
    if (pl.kind !== 'highway' && pl.kind !== 'major' && pl.kind !== 'minor') continue;
    const halfW = pl.widthM * 0.48;
    const curbW = 1.15;
    let distU = 0;
    for (let i = 0; i < pl.points.length - 1; i++) {
      const [ax, ay] = pl.points[i];
      const [bx, by] = pl.points[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.8) continue;
      if (
        Math.max(ax, bx) < -world.radiusM ||
        Math.min(ax, bx) > world.radiusM ||
        Math.max(ay, by) < -world.radiusM ||
        Math.min(ay, by) > world.radiusM
      ) {
        continue;
      }
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      const u0 = distU * 0.32;
      const u1 = (distU + len) * 0.32;
      distU += len;

      const segs = Math.max(1, Math.min(8, Math.ceil(len / 14)));
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const x0 = ax + (bx - ax) * t0;
        const y0 = ay + (by - ay) * t0;
        const x1 = ax + (bx - ax) * t1;
        const y1 = ay + (by - ay) * t1;
        const su0 = u0 + (u1 - u0) * t0;
        const su1 = u0 + (u1 - u0) * t1;

        const lx0 = x0 + nx * halfW, ly0 = y0 + ny * halfW;
        const rx0 = x0 - nx * halfW, ry0 = y0 - ny * halfW;
        const lx1 = x1 + nx * halfW, ly1 = y1 + ny * halfW;
        const rx1 = x1 - nx * halfW, ry1 = y1 - ny * halfW;

        const zl0 = world.sampleRelHeight(lx0, ly0) + 0.09;
        const zr0 = world.sampleRelHeight(rx0, ry0) + 0.09;
        const zl1 = world.sampleRelHeight(lx1, ly1) + 0.09;
        const zr1 = world.sampleRelHeight(rx1, ry1) + 0.09;
        const vSpan = (halfW * 2) * 0.32;

        pushVert(lx0, ly0, zl0, 0, 0, 1, su0, 0, TEX_ROAD_COBBLE, 0.84, 0.25);
        pushVert(rx0, ry0, zr0, 0, 0, 1, su0, vSpan, TEX_ROAD_COBBLE, 0.84, 0.25);
        pushVert(lx1, ly1, zl1, 0, 0, 1, su1, 0, TEX_ROAD_COBBLE, 0.84, 0.25);
        pushVert(lx1, ly1, zl1, 0, 0, 1, su1, 0, TEX_ROAD_COBBLE, 0.84, 0.25);
        pushVert(rx0, ry0, zr0, 0, 0, 1, su0, vSpan, TEX_ROAD_COBBLE, 0.84, 0.25);
        pushVert(rx1, ry1, zr1, 0, 0, 1, su1, vSpan, TEX_ROAD_COBBLE, 0.84, 0.25);

        for (const side of [-1, 1]) {
          const cx0 = x0 + nx * halfW * side;
          const cy0 = y0 + ny * halfW * side;
          const cx1 = x1 + nx * halfW * side;
          const cy1 = y1 + ny * halfW * side;
          const ox0 = x0 + nx * (halfW + curbW) * side;
          const oy0 = y0 + ny * (halfW + curbW) * side;
          const ox1 = x1 + nx * (halfW + curbW) * side;
          const oy1 = y1 + ny * (halfW + curbW) * side;
          const zc0 = world.sampleRelHeight(cx0, cy0) + 0.22;
          const zc1 = world.sampleRelHeight(cx1, cy1) + 0.22;
          pushVert(cx0, cy0, zc0, 0, 0, 1, su0, 0, TEX_CASTLE_BRICK, 0.88, 0.35);
          pushVert(ox0, oy0, zc0, 0, 0, 1, su0, 0.35, TEX_CASTLE_BRICK, 0.84, 0.35);
          pushVert(cx1, cy1, zc1, 0, 0, 1, su1, 0, TEX_CASTLE_BRICK, 0.88, 0.35);
          pushVert(cx1, cy1, zc1, 0, 0, 1, su1, 0, TEX_CASTLE_BRICK, 0.88, 0.35);
          pushVert(ox0, oy0, zc0, 0, 0, 1, su0, 0.35, TEX_CASTLE_BRICK, 0.84, 0.35);
          pushVert(ox1, oy1, zc1, 0, 0, 1, su1, 0.35, TEX_CASTLE_BRICK, 0.84, 0.35);
        }
      }
    }
  }

  // 3. Articulated Quake 1 Medieval-Industrial Buildings
  const sunX = -0.68;
  const sunY = -0.44;
  for (let bIdx = 0; bIdx < world.buildings.length; bIdx++) {
    const b = world.buildings[bIdx];
    const ring = b.ring;
    const n = ring.length;
    if (n < 3) continue;
    const zFoundation = b.baseZ - 5;
    // Height-based 3-tier bands: lower 15% dark iron wainscoting, middle 70% stone/moss/gothic, upper 15% cornice/eaves
    const baseBandH = Math.max(1.8, Math.min(3.4, b.height * 0.16));
    const eaveBandH = Math.max(1.1, Math.min(2.2, b.height * 0.14));
    const wainscotTop = b.baseZ + Math.min(b.height * 0.32, baseBandH);
    const zTop = b.baseZ + b.height;
    const corniceBot = Math.max(wainscotTop + 0.8, zTop - eaveBandH);

    // Choose mid-wall stone/masonry & roofline cornice/eaves by height/role
    const wallTex =
      b.height >= 24
        ? (bIdx % 3 === 0 ? TEX_GOTHIC_WIN : TEX_CASTLE_BRICK)
        : b.height >= 12
          ? (bIdx % 3 === 0 ? TEX_MOSSY_STONE : bIdx % 3 === 1 ? TEX_CASTLE_BRICK : TEX_GOTHIC_WIN)
          : (bIdx % 2 === 0 ? TEX_MOSSY_STONE : TEX_CASTLE_BRICK);
    const eaveTex = b.height >= 16 || (bIdx & 1) === 0 ? TEX_RUST_IRON : TEX_WOOD_EAVES;

    let signedArea2 = 0;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % n];
      signedArea2 += ax * by - bx * ay;
    }
    const normalSign = signedArea2 < 0 ? -1 : 1;

    // Emit protruding weathered stone corner buttress pillars on building corners
    const isNearSpawn = Math.hypot(b.cx - world.spawnX, b.cy - world.spawnY) < 155;
    if (isNearSpawn && n <= 12) {
      for (let i = 0; i < n; i++) {
        const [px, py] = ring[i];
        const [prevX, prevY] = ring[(i - 1 + n) % n];
        const [nextX, nextY] = ring[(i + 1) % n];
        const l1 = Math.hypot(px - prevX, py - prevY);
        const l2 = Math.hypot(nextX - px, nextY - py);
        if (l1 < 3.0 || l2 < 3.0) continue;
        // Compute dot to ensure true architectural corner (not collinear vertex)
        const d1x = (px - prevX) / l1, d1y = (py - prevY) / l1;
        const d2x = (nextX - px) / l2, d2y = (nextY - py) / l2;
        if (d1x * d2x + d1y * d2y > 0.78) continue;
        // Stepped heavy stone buttress pier (wider iron-clad foot + main weathered stone shaft)
        pushBox(px, py, zFoundation, wainscotTop + 0.35, 0.42, 0.42, TEX_IRON_BASE, 0.85, 0.5);
        pushBox(px, py, wainscotTop + 0.35, corniceBot + 0.15, 0.32, 0.32, TEX_CASTLE_BRICK, 0.90, baseBandH + 1);
      }
    }

    let placedDoorOnBuilding = false;

    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % n];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 0.4) continue;

      const tx = dx / len;
      const ty = dy / len;
      const nx = ty * normalSign;
      const ny = -tx * normalSign;
      const ndl = nx * sunX + ny * sunY;
      const shade = 0.38 + Math.max(0, ndl) * 0.68 + Math.max(0, -ndl) * 0.12;
      const uSpan = len / 3.2;

      // Check whether to carve a true 3D recessed medieval doorway alcove on this street-facing wall
      const makeDoorAlcove = !placedDoorOnBuilding && isNearSpawn && len >= 6.4 && b.height >= 4.5;
      const doorW = 1.9;
      const doorH = Math.min(2.85, wainscotTop - b.baseZ + 0.95);
      const alcoveDepth = 0.72;

      if (makeDoorAlcove) {
        placedDoorOnBuilding = true;
        const d0 = (len - doorW) * 0.5;
        const d1 = d0 + doorW;
        const ax0 = x0 + tx * d0, ay0 = y0 + ty * d0;
        const ax1 = x0 + tx * d1, ay1 = y0 + ty * d1;
        // Inset back of alcove (moved inward along -N)
        const bx0 = ax0 - nx * alcoveDepth, by0 = ay0 - ny * alcoveDepth;
        const bx1 = ax1 - nx * alcoveDepth, by1 = ay1 - ny * alcoveDepth;
        const zDoorBot = b.baseZ - 0.5;
        const zDoorTop = b.baseZ + doorH;
        const vWain = (wainscotTop - zFoundation) / 3.0;

        // Left & right iron wainscoting segments flanking the alcove
        const wOff = 0.08; // Subtle +8cm protrusion on dark iron base wainscoting
        const lx0 = x0 + nx * wOff, ly0 = y0 + ny * wOff;
        const lax0 = ax0 + nx * wOff, lay0 = ay0 + ny * wOff;
        const lax1 = ax1 + nx * wOff, lay1 = ay1 + ny * wOff;
        const lx1 = x1 + nx * wOff, ly1 = y1 + ny * wOff;

        pushQuad(lx0, ly0, zFoundation, lax0, lay0, zFoundation, lax0, lay0, wainscotTop, lx0, ly0, wainscotTop, nx, ny, 0, 0, 0, d0 / 3.0, vWain, TEX_IRON_BASE, shade * 0.78, shade * 0.92, 0, baseBandH);
        pushQuad(lax1, lay1, zFoundation, lx1, ly1, zFoundation, lx1, ly1, wainscotTop, lax1, lay1, wainscotTop, nx, ny, 0, d1 / 3.0, 0, uSpan, vWain, TEX_IRON_BASE, shade * 0.78, shade * 0.92, 0, baseBandH);

        // Recessed left & right stone doorway jamb walls receding inward
        pushQuad(ax0, ay0, zDoorBot, bx0, by0, zDoorBot, bx0, by0, zDoorTop, ax0, ay0, zDoorTop, tx, ty, 0, 0, 0, alcoveDepth / 2.2, doorH / 2.4, TEX_CASTLE_BRICK, shade * 0.52, shade * 0.66, 0.2, doorH);
        pushQuad(bx1, by1, zDoorBot, ax1, ay1, zDoorBot, ax1, ay1, zDoorTop, bx1, by1, zDoorTop, -tx, -ty, 0, 0, 0, alcoveDepth / 2.2, doorH / 2.4, TEX_CASTLE_BRICK, shade * 0.52, shade * 0.66, 0.2, doorH);
        // Alcove ceiling soffit
        pushQuad(ax0, ay0, zDoorTop, ax1, ay1, zDoorTop, bx1, by1, zDoorTop, bx0, by0, zDoorTop, 0, 0, -1, 0, 0, 1, 0.4, TEX_ROOF_SLATE, shade * 0.35, shade * 0.35, doorH, doorH);
        // Deeply recessed iron-bound medieval oak fortress door
        pushQuad(bx0, by0, zDoorBot, bx1, by1, zDoorBot, bx1, by1, zDoorTop, bx0, by0, zDoorTop, nx, ny, 0, 0, 0, 1.0, 1.0, TEX_DOOR_WOOD, shade * 0.62, shade * 0.74, 0.2, doorH);
        // Protruding iron/stone lintel beam above doorway alcove
        const lintelTop = zDoorTop + 0.52;
        const pL = 0.26;
        pushQuad(
          ax0 - tx * 0.3 + nx * pL, ay0 - ty * 0.3 + ny * pL, zDoorTop,
          ax1 + tx * 0.3 + nx * pL, ay1 + ty * 0.3 + ny * pL, zDoorTop,
          ax1 + tx * 0.3 + nx * pL, ay1 + ty * 0.3 + ny * pL, lintelTop,
          ax0 - tx * 0.3 + nx * pL, ay0 - ty * 0.3 + ny * pL, lintelTop,
          nx, ny, 0, 0, 0, 1.0, 0.22, TEX_IRON_BASE, shade * 0.82, shade * 0.96, doorH, doorH + 0.52
        );
        // Wall fill above door if wainscotTop > zDoorTop
        if (wainscotTop > zDoorTop + 0.05) {
          pushQuad(ax0, ay0, zDoorTop, ax1, ay1, zDoorTop, ax1, ay1, wainscotTop, ax0, ay0, wainscotTop, nx, ny, 0, 0, 0, doorW / 3.0, (wainscotTop - zDoorTop) / 3.0, TEX_IRON_BASE, shade * 0.8, shade * 0.9, doorH, baseBandH);
        }
      } else {
        // Lower 15%: protruding dark riveted iron wainscoting base trim (+8cm step + dark top drip cap)
        const wOff = 0.08;
        const lx0 = x0 + nx * wOff, ly0 = y0 + ny * wOff;
        const lx1 = x1 + nx * wOff, ly1 = y1 + ny * wOff;
        const vWain = (wainscotTop - zFoundation) / 3.0;
        pushQuad(lx0, ly0, zFoundation, lx1, ly1, zFoundation, lx1, ly1, wainscotTop, lx0, ly0, wainscotTop, nx, ny, 0, 0, 0, uSpan, vWain, TEX_IRON_BASE, shade * 0.78, shade * 0.92, 0, baseBandH);
        pushQuad(x0, y0, wainscotTop, x1, y1, wainscotTop, lx1, ly1, wainscotTop, lx0, ly0, wainscotTop, 0, 0, 1, 0, 0, uSpan, 0.12, TEX_IRON_BASE, shade * 0.95, shade * 0.95, baseBandH, baseBandH);
      }

      // Middle 70%: mossy/weathered stone bricks or gothic windows (world-space UV tiled -> never stretches!)
      if (corniceBot > wainscotTop + 0.1) {
        const midH = corniceBot - wainscotTop;
        const vMid = midH / 3.2;
        pushQuad(x0, y0, wainscotTop, x1, y1, wainscotTop, x1, y1, corniceBot, x0, y0, corniceBot, nx, ny, 0, 0, 0, uSpan, vMid, wallTex, shade * 0.88, shade * 1.06, wainscotTop - b.baseZ, corniceBot - b.baseZ);
      }

      // Upper 15%: overhanging roof ledge with riveted metal cornice or dark wood eaves (+0.52m projection + soffit!)
      const ov = 0.52;
      const ex0 = x0 + nx * ov, ey0 = y0 + ny * ov;
      const ex1 = x1 + nx * ov, ey1 = y1 + ny * ov;
      const eaveH = Math.max(0.85, zTop - corniceBot);
      const vEave = eaveH / 2.2;
      pushQuad(ex0, ey0, corniceBot, ex1, ey1, corniceBot, ex1, ey1, zTop + 0.55, ex0, ey0, zTop + 0.55, nx, ny, 0, 0, 0, uSpan, vEave, eaveTex, shade * 0.72, shade * 0.94, corniceBot - b.baseZ, b.height + 0.55);
      // Dark shadowed overhang underside soffit
      pushQuad(x0, y0, corniceBot, x1, y1, corniceBot, ex1, ey1, corniceBot, ex0, ey0, corniceBot, 0, 0, -1, 0, 0, uSpan, 0.25, TEX_ROOF_SLATE, shade * 0.34, shade * 0.34, corniceBot - b.baseZ, corniceBot - b.baseZ);
    }

    // Overhanging dark slate roof cap
    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % n];
      pushVert(b.cx, b.cy, zTop + 0.55, 0, 0, 1, b.cx * 0.22, b.cy * 0.22, TEX_ROOF_SLATE, 0.84, b.height + 0.55);
      pushVert(x0, y0, zTop + 0.55, 0, 0, 1, x0 * 0.22, y0 * 0.22, TEX_ROOF_SLATE, 0.84, b.height + 0.55);
      pushVert(x1, y1, zTop + 0.55, 0, 0, 1, x1 * 0.22, y1 * 0.22, TEX_ROOF_SLATE, 0.84, b.height + 0.55);
    }

    // Rooftop Gothic mechanical turret on tall buildings
    if (b.height >= 19 && b.areaM2 >= 170) {
      const pSpan = Math.min(4.8, Math.sqrt(b.areaM2) * 0.15);
      const pHeight = Math.min(6.8, b.height * 0.14);
      pushBox(b.cx, b.cy, zTop + 0.5, zTop + 0.5 + pHeight, pSpan, pSpan, TEX_RUST_IRON, 0.86, b.height + 1);
    }
  }

  // 4. Wall-Mounted Iron Torches / Sconces, Street Braziers & Glowing Lava Drains
  for (const l of lights) {
    if (l.kind === 'lava') {
      const gz = l.z - 0.55;
      pushBox(l.x, l.y, gz - 0.15, gz + 0.14, 0.92, 0.92, TEX_IRON_BASE, 0.92, 0.2);
      pushVert(l.x - 0.78, l.y - 0.78, gz + 0.16, 0, 0, 1, 0, 0, TEX_LAVA_GRATE, 1.0, 0.25);
      pushVert(l.x + 0.78, l.y - 0.78, gz + 0.16, 0, 0, 1, 1, 0, TEX_LAVA_GRATE, 1.0, 0.25);
      pushVert(l.x + 0.78, l.y + 0.78, gz + 0.16, 0, 0, 1, 1, 1, TEX_LAVA_GRATE, 1.0, 0.25);
      pushVert(l.x - 0.78, l.y - 0.78, gz + 0.16, 0, 0, 1, 0, 0, TEX_LAVA_GRATE, 1.0, 0.25);
      pushVert(l.x + 0.78, l.y + 0.78, gz + 0.16, 0, 0, 1, 1, 1, TEX_LAVA_GRATE, 1.0, 0.25);
      pushVert(l.x - 0.78, l.y + 0.78, gz + 0.16, 0, 0, 1, 0, 1, TEX_LAVA_GRATE, 1.0, 0.25);
      continue;
    }
    if (l.kind === 'sconce') {
      const nx = l.nx ?? 0;
      const ny = l.ny ?? 0;
      // Forged iron wall mount backplate & bracket arm projecting from facade
      pushBox(l.x - nx * 0.52, l.y - ny * 0.52, l.z - 0.55, l.z + 0.15, 0.14, 0.14, TEX_DARK_IRON, 0.9, 3.0);
      pushBox(l.x - nx * 0.26, l.y - ny * 0.26, l.z - 0.42, l.z - 0.28, 0.12 + Math.abs(nx) * 0.26, 0.12 + Math.abs(ny) * 0.26, TEX_DARK_IRON, 0.9, 2.9);
      // Forged iron sconce cup & flickering amber flame core
      pushBox(l.x, l.y, l.z - 0.34, l.z - 0.08, 0.18, 0.18, TEX_DARK_IRON, 0.95, 3.0);
      pushBox(l.x, l.y, l.z - 0.08, l.z + 0.36, 0.13, 0.13, TEX_EMISSIVE_FLAME, 0.92, 3.2);
      continue;
    }
    const gz = l.z - 4.2;
    pushBox(l.x, l.y, gz - 0.4, gz + 0.65, 0.40, 0.40, TEX_CASTLE_BRICK, 0.86, 0.4);
    pushBox(l.x, l.y, gz + 0.65, gz + 3.85, 0.12, 0.12, TEX_DARK_IRON, 0.85, 2.4);
    pushBox(l.x, l.y, gz + 3.8, gz + 4.02, 0.34, 0.34, TEX_DARK_IRON, 0.9, 3.9);
    pushBox(l.x, l.y, gz + 4.02, gz + 4.62, 0.22, 0.22, TEX_EMISSIVE_FLAME, 0.92, 4.3);
  }

  return new Float32Array(floats);
}

/**
 * Builds the ONLY weapon: a multi-part 3D Quake 1 Battle Axe viewmodel.
 * Positioned closer to center-bottom in camera space (-Z forward, +X right, +Y up).
 * Vertex format: [x, y, z, nx, ny, nz, r, g, b] (9 floats per vertex).
 */
function build3dAxeMesh(): Float32Array {
  const out: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: [number, number, number]
  ) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    out.push(
      a[0], a[1], a[2], nx / l, ny / l, nz / l, col[0], col[1], col[2],
      b[0], b[1], b[2], nx / l, ny / l, nz / l, col[0], col[1], col[2],
      c[0], c[1], c[2], nx / l, ny / l, nz / l, col[0], col[1], col[2]
    );
  };

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    col: [number, number, number]
  ) => {
    pushTri(p0, p1, p2, col);
    pushTri(p0, p2, p3, col);
  };

  const pushPrism = (
    a0: [number, number, number], a1: [number, number, number],
    a2: [number, number, number], a3: [number, number, number],
    b0: [number, number, number], b1: [number, number, number],
    b2: [number, number, number], b3: [number, number, number],
    col: [number, number, number]
  ) => {
    pushQuad(a0, a1, a2, a3, col);
    pushQuad(b3, b2, b1, b0, col);
    pushQuad(a0, b0, b1, a1, col);
    pushQuad(a1, b1, b2, a2, col);
    pushQuad(a2, b2, b3, a3, col);
    pushQuad(a3, b3, b0, a0, col);
  };

  const gauntlet: [number, number, number] = [0.32, 0.30, 0.24];
  const leather: [number, number, number] = [0.28, 0.18, 0.12];
  const oakHaft: [number, number, number] = [0.46, 0.29, 0.16];
  const darkIron: [number, number, number] = [0.28, 0.27, 0.26];
  const forgedSteel: [number, number, number] = [0.58, 0.57, 0.56];
  const honedEdge: [number, number, number] = [0.88, 0.86, 0.82];
  const bronzeStud: [number, number, number] = [0.68, 0.48, 0.25];

  // Camera space: +X right, +Y up, -Z forward. Closer to center-bottom (x ~ 0.10..0.16, y ~ -0.34..+0.02)
  // 1. Armored Ranger forearm cuff & leather glove fist
  pushPrism(
    [0.24, -0.50, -0.18], [0.34, -0.50, -0.18], [0.32, -0.42, -0.22], [0.22, -0.42, -0.22],
    [0.14, -0.35, -0.34], [0.23, -0.35, -0.34], [0.21, -0.28, -0.38], [0.13, -0.28, -0.38],
    gauntlet
  );
  pushPrism(
    [0.11, -0.34, -0.35], [0.21, -0.34, -0.35], [0.20, -0.25, -0.40], [0.10, -0.25, -0.40],
    [0.10, -0.28, -0.45], [0.19, -0.28, -0.45], [0.18, -0.20, -0.48], [0.09, -0.20, -0.48],
    leather
  );

  // 2. Iron pommel cap & weathered oak wooden haft angled forward-up toward screen center
  pushPrism(
    [0.14, -0.40, -0.36], [0.19, -0.40, -0.36], [0.19, -0.36, -0.40], [0.14, -0.36, -0.40],
    [0.13, -0.34, -0.40], [0.18, -0.34, -0.40], [0.18, -0.30, -0.44], [0.13, -0.30, -0.44],
    darkIron
  );
  pushPrism(
    [0.13, -0.34, -0.40], [0.175, -0.34, -0.40], [0.175, -0.31, -0.45], [0.13, -0.31, -0.45],
    [0.055, -0.02, -0.60], [0.10, -0.02, -0.60], [0.10, 0.01, -0.65], [0.055, 0.01, -0.65],
    oakHaft
  );

  // 3. Riveted dark forged-iron socket collar & bronze bands
  pushPrism(
    [0.055, -0.14, -0.53], [0.125, -0.14, -0.53], [0.125, -0.12, -0.63], [0.055, -0.12, -0.63],
    [0.042, 0.01, -0.58], [0.112, 0.01, -0.58], [0.112, 0.03, -0.68], [0.042, 0.03, -0.68],
    darkIron
  );
  pushPrism(
    [0.058, 0.01, -0.59], [0.098, 0.01, -0.59], [0.098, 0.02, -0.66], [0.058, 0.02, -0.66],
    [0.068, 0.06, -0.61], [0.088, 0.06, -0.61], [0.088, 0.06, -0.65], [0.068, 0.06, -0.65],
    bronzeStud
  );

  // 4. Forged-steel crescent Battle Axe blade sweeping forward-left with honed cutting edge
  // Upper blade cheek -> top horn
  pushPrism(
    [0.052, -0.08, -0.61], [0.104, -0.08, -0.61], [0.092, -0.06, -0.76], [0.064, -0.06, -0.76],
    [0.048, 0.00, -0.63], [0.100, 0.00, -0.63], [0.084, 0.07, -0.84], [0.068, 0.07, -0.84],
    forgedSteel
  );
  // Lower blade cheek -> bearded downward horn
  pushPrism(
    [0.056, -0.14, -0.58], [0.106, -0.14, -0.58], [0.088, -0.22, -0.80], [0.068, -0.22, -0.80],
    [0.052, -0.08, -0.61], [0.104, -0.08, -0.61], [0.092, -0.06, -0.76], [0.064, -0.06, -0.76],
    forgedSteel
  );
  // Gleaming honed crescent cutting edge (upper & lower sharp wedges)
  pushPrism(
    [0.064, -0.06, -0.76], [0.092, -0.06, -0.76], [0.080, -0.07, -0.86], [0.074, -0.07, -0.86],
    [0.068, 0.07, -0.84], [0.084, 0.07, -0.84], [0.079, 0.09, -0.90], [0.074, 0.09, -0.90],
    honedEdge
  );
  pushPrism(
    [0.068, -0.22, -0.80], [0.088, -0.22, -0.80], [0.080, -0.24, -0.85], [0.074, -0.24, -0.85],
    [0.064, -0.06, -0.76], [0.092, -0.06, -0.76], [0.080, -0.07, -0.86], [0.074, -0.07, -0.86],
    honedEdge
  );

  // 5. Rear forged-iron armor-piercing war-spike behind socket
  pushPrism(
    [0.062, -0.10, -0.54], [0.108, -0.10, -0.54], [0.096, -0.09, -0.44], [0.074, -0.09, -0.44],
    [0.062, -0.04, -0.56], [0.108, -0.04, -0.56], [0.092, -0.06, -0.44], [0.078, -0.06, -0.44],
    darkIron
  );

  return new Float32Array(out);
}

/** Writes viewmodel rigid transform (translation + Euler pitch/yaw/roll around grip pivot). */
function writeWeaponModelMatrix(
  out: Float32Array,
  tx: number,
  ty: number,
  tz: number,
  pitch: number,
  yaw: number,
  roll: number
): Float32Array {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // R = Ry(yaw) * Rx(pitch) * Rz(roll)
  const r00 = cy * cr + sy * sp * sr;
  const r01 = -cy * sr + sy * sp * cr;
  const r02 = sy * cp;
  const r10 = cp * sr;
  const r11 = cp * cr;
  const r12 = -sp;
  const r20 = -sy * cr + cy * sp * sr;
  const r21 = sy * sr + cy * sp * cr;
  const r22 = cy * cp;
  // Pivot around grip (0.14, -0.32, -0.42)
  const px = 0.14, py = -0.32, pz = -0.42;
  out[0] = r00; out[1] = r10; out[2] = r20; out[3] = 0;
  out[4] = r01; out[5] = r11; out[6] = r21; out[7] = 0;
  out[8] = r02; out[9] = r12; out[10] = r22; out[11] = 0;
  out[12] = tx + px - (r00 * px + r01 * py + r02 * pz);
  out[13] = ty + py - (r10 * px + r11 * py + r12 * pz);
  out[14] = tz + pz - (r20 * px + r21 * py + r22 * pz);
  out[15] = 1;
  return out;
}

/** Draws crisp 24x24 pixel-art Quake 1 Ranger status face reacting to glance, strafe & swing/impact. */
function drawRangerFace(
  ctx: CanvasRenderingContext2D,
  lookDir: -1 | 0 | 1,
  grimace: boolean,
  pain: boolean
) {
  const w = 24;
  const h = 24;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const setPx = (x: number, y: number, r: number, g: number, b: number) => {
    const o = (y * w + x) << 2;
    d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x === 0 || y === 0 || x === 23 || y === 23) {
        setPx(x, y, 22, 16, 12);
        continue;
      }
      if (x === 1 || y === 1) {
        setPx(x, y, 138, 98, 56);
        continue;
      }
      const dx = x - 12;
      const dy = y - 12;
      const inHead = dx * dx * 1.15 + dy * dy <= 94;
      if (!inHead) {
        const g = ((x * 13) ^ (y * 23)) & 1 ? 30 : 24;
        setPx(x, y, g + 8, g + 2, g - 2);
        continue;
      }
      if (y <= 8) {
        if (y === 8 && Math.abs(dx) <= 7) { setPx(x, y, 186, 146, 78); continue; }
        if (Math.abs(dx) <= 1 && y >= 3) { setPx(x, y, 152, 148, 124); continue; }
        const shade = Math.max(0, 8 - Math.abs(dx));
        if (pain) setPx(x, y, 145 + shade * 6, 48, 36);
        else setPx(x, y, 74 + shade * 5, 84 + shade * 5, 52 + shade * 3);
        continue;
      }
      if (Math.abs(dx) >= 7 && y <= 17) {
        setPx(x, y, 68, 76, 48);
        continue;
      }
      if (y === 9 && Math.abs(dx) <= 6) {
        setPx(x, y, 36, 26, 20);
        continue;
      }
      if (y >= 10 && y <= 12 && Math.abs(dx) >= 2 && Math.abs(dx) <= 5) {
        const lEye = -3 + lookDir;
        const rEye = 3 + lookDir;
        if (y === 11 && (dx === lEye || dx === rEye)) {
          if (pain) setPx(x, y, 255, 110, 40);
          else if (grimace) setPx(x, y, 255, 215, 95);
          else setPx(x, y, 232, 216, 188);
        } else {
          setPx(x, y, 20, 15, 12);
        }
        continue;
      }
      if (Math.abs(dx) <= 1 && y >= 10 && y <= 15) {
        if (y === 15) setPx(x, y, 118, 86, 62);
        else setPx(x, y, 184, 142, 108);
        continue;
      }
      if (y === 17 && Math.abs(dx) <= (grimace ? 4 : 3)) {
        if (pain) setPx(x, y, 215, 58, 36);
        else if (grimace) setPx(x, y, (dx & 1) === 0 ? 228 : 42, (dx & 1) === 0 ? 206 : 30, (dx & 1) === 0 ? 156 : 22);
        else setPx(x, y, 42, 28, 22);
        continue;
      }
      if (pain) setPx(x, y, 178, 78, 56);
      else if (y >= 18) setPx(x, y, 142, 104, 78);
      else setPx(x, y, 174, 134, 102);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function getAdapterTint(displayMode: DisplayMode): [number, number, number] {
  switch (displayMode) {
    case 'mono':
      return [0.32, 1.0, 0.35];
    case 'amber':
      return [1.0, 0.68, 0.14];
    case 'plasma':
      return [1.0, 0.42, 0.16];
    case 'mac1bit':
      return [0.92, 0.92, 0.92];
    case 'stnlcd':
      return [0.76, 0.92, 0.35];
    case 'cga':
      return [0.85, 0.80, 1.0];
    case 'cgarg':
      return [0.95, 0.96, 0.62];
    case 'zxclash':
      return [1.05, 1.02, 1.06];
    case 'ega':
      return [0.96, 0.98, 1.02];
    case 'ocs12':
      return [0.94, 0.96, 1.0];
    case 'vfd':
      return [0.32, 1.0, 0.86];
    case 'xyvector':
      return [0.32, 0.98, 0.78];
    default:
      return [1.0, 1.0, 1.0];
  }
}

export function QuakeFPSMode({
  mapRef,
  initialCenter,
  displayMode,
  resolutionMode,
  onSyncCenter,
  onOpenDrawer,
  onExit,
}: QuakeFPSModeProps) {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const faceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [contextLost, setContextLost] = useState(false);
  const [flyMode, setFlyMode] = useState(false);
  const [hudStats, setHudStats] = useState({
    health: 100,
    armor: 100,
    speedUps: 0,
    elevM: 0,
    heading: 0,
    buildings: 0,
    lat: initialCenter.lat,
    lng: initialCenter.lng,
    place: '',
  });

  const flyRef = useRef(flyMode);
  flyRef.current = flyMode;

  const displayModeRef = useRef(displayMode);
  const resolutionModeRef = useRef(resolutionMode);
  displayModeRef.current = displayMode;
  resolutionModeRef.current = resolutionMode;

  const mountCenterRef = useRef(initialCenter);
  const onSyncCenterRef = useRef(onSyncCenter);
  onSyncCenterRef.current = onSyncCenter;

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const hudCanvas = hudCanvasRef.current;
    if (!glCanvas || !hudCanvas) return;

    const gl = glCanvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    const hudCtx = hudCanvas.getContext('2d');
    if (!gl || !hudCtx) return;

    const fallbackPack = getQuakeTexturePack();
    const worldProg = linkProgram(gl, VS_SRC, FS_SRC);
    const weapProg = linkProgram(gl, WEAP_VS, WEAP_FS);
    const skyProg = linkProgram(gl, SKY_VS, SKY_FS);

    const skyLoc = {
      a_ndc: gl.getAttribLocation(skyProg, 'a_ndc'),
      u_sky: gl.getUniformLocation(skyProg, 'u_sky'),
      u_yaw: gl.getUniformLocation(skyProg, 'u_yaw'),
      u_pitch: gl.getUniformLocation(skyProg, 'u_pitch'),
      u_roll: gl.getUniformLocation(skyProg, 'u_roll'),
      u_time: gl.getUniformLocation(skyProg, 'u_time'),
      u_fogColor: gl.getUniformLocation(skyProg, 'u_fogColor'),
      u_tint: gl.getUniformLocation(skyProg, 'u_tint'),
    };
    const worldLoc = {
      a_pos: gl.getAttribLocation(worldProg, 'a_pos'),
      a_norm: gl.getAttribLocation(worldProg, 'a_norm'),
      a_uv: gl.getAttribLocation(worldProg, 'a_uv'),
      a_tex: gl.getAttribLocation(worldProg, 'a_tex'),
      a_shade: gl.getAttribLocation(worldProg, 'a_shade'),
      a_relH: gl.getAttribLocation(worldProg, 'a_relH'),
      u_mvp: gl.getUniformLocation(worldProg, 'u_mvp'),
      u_atlas: gl.getUniformLocation(worldProg, 'u_atlas'),
      u_lightMap: gl.getUniformLocation(worldProg, 'u_lightMap'),
      u_radiusM: gl.getUniformLocation(worldProg, 'u_radiusM'),
      u_time: gl.getUniformLocation(worldProg, 'u_time'),
      u_res: gl.getUniformLocation(worldProg, 'u_res'),
      u_fogColor: gl.getUniformLocation(worldProg, 'u_fogColor'),
      u_fogDensity: gl.getUniformLocation(worldProg, 'u_fogDensity'),
      u_tint: gl.getUniformLocation(worldProg, 'u_tint'),
      u_pLightPos: gl.getUniformLocation(worldProg, 'u_pLightPos'),
      u_pLightCol: gl.getUniformLocation(worldProg, 'u_pLightCol'),
      u_pLightRad: gl.getUniformLocation(worldProg, 'u_pLightRad'),
    };
    const weapLoc = {
      a_pos: gl.getAttribLocation(weapProg, 'a_pos'),
      a_norm: gl.getAttribLocation(weapProg, 'a_norm'),
      a_col: gl.getAttribLocation(weapProg, 'a_col'),
      u_proj: gl.getUniformLocation(weapProg, 'u_proj'),
      u_model: gl.getUniformLocation(weapProg, 'u_model'),
      u_torchBounce: gl.getUniformLocation(weapProg, 'u_torchBounce'),
      u_tint: gl.getUniformLocation(weapProg, 'u_tint'),
    };

    const maxAttribSlot = Math.max(
      0,
      skyLoc.a_ndc,
      worldLoc.a_pos,
      worldLoc.a_norm,
      worldLoc.a_uv,
      worldLoc.a_tex,
      worldLoc.a_shade,
      worldLoc.a_relH,
      weapLoc.a_pos,
      weapLoc.a_norm,
      weapLoc.a_col
    );
    const setActiveAttribs = (active: readonly number[]) => {
      for (let slot = 0; slot <= maxAttribSlot; slot++) {
        if (active.includes(slot)) gl.enableVertexAttribArray(slot);
        else gl.disableVertexAttribArray(slot);
      }
    };
    const skyAttribs = [skyLoc.a_ndc].filter((i) => i >= 0);
    const worldAttribs = [
      worldLoc.a_pos,
      worldLoc.a_norm,
      worldLoc.a_uv,
      worldLoc.a_tex,
      worldLoc.a_shade,
      worldLoc.a_relH,
    ].filter((i) => i >= 0);
    const weapAttribs = [weapLoc.a_pos, weapLoc.a_norm, weapLoc.a_col].filter((i) => i >= 0);

    const atlasTex = uploadAtlasTexture(gl, getAtlasTextures(fallbackPack));
    const skyTex = uploadSkyTexture(gl, fallbackPack.sky);
    let lightMapTex: WebGLTexture | null = null;
    let worldLights: WorldLight[] = [];

    let disposed = false;
    void loadQuakeRealTexturePack().then((realPack) => {
      if (disposed || !realPack.isRealPhotoPack) return;
      uploadAtlasTexture(gl, getAtlasTextures(realPack), atlasTex);
      uploadSkyTexture(gl, realPack.sky, skyTex);
    });

    const skyBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]),
      gl.STATIC_DRAW
    );

    const axeVerts = build3dAxeMesh();
    const axeBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, axeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, axeVerts, gl.STATIC_DRAW);

    const worldBuf = gl.createBuffer()!;
    let worldVertCount = 0;
    let world: OsmWorldData | null = null;
    let streamingChunk = false;

    const pLightPosBuf = new Float32Array(MAX_POINT_LIGHTS * 3);
    const pLightColBuf = new Float32Array(MAX_POINT_LIGHTS * 3);
    const pLightRadBuf = new Float32Array(MAX_POINT_LIGHTS);

    const player = {
      x: 0,
      y: 0,
      z: 2,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0.06,
      roll: 0,
      onGround: true,
      bobPhase: 0,
      swingPhase: 0, // 0 = idle, 0..1 = active battle axe chop!
      painTimer: 0,
      health: 100,
    };

    const keys = new Set<string>();

    const uploadWorld = (next: OsmWorldData, preserveVelocity: boolean) => {
      if (disposed) return;
      const prevWorld = world;
      world = next;
      const lm = buildLightMapAndLights(gl, next, lightMapTex);
      lightMapTex = lm.tex;
      worldLights = lm.lights;
      const verts = buildWorldMesh(next, lm.lights);
      worldVertCount = verts.length / VERT_FLOATS;
      gl.bindBuffer(gl.ARRAY_BUFFER, worldBuf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

      if (!preserveVelocity || !prevWorld) {
        player.x = next.spawnX;
        player.y = next.spawnY;
        player.z = next.spawnZ;
        player.yaw = next.spawnCompassRad;
        player.pitch = 0.06;
        player.roll = 0;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
      } else {
        const [lng, lat] = prevWorld.localToLngLat(player.x, player.y);
        player.x = (lng - next.centerLng) * next.mPerDegLng;
        player.y = (lat - next.centerLat) * next.mPerDegLat;
        player.z = player.z + prevWorld.baseElev - next.baseElev;
      }
      setLoading(false);
    };

    const loadChunkAt = async (lng: number, lat: number, preserveVelocity: boolean) => {
      if (streamingChunk || disposed) return;
      streamingChunk = true;
      try {
        let activeMap = mapRef.current;
        for (let i = 0; !activeMap && i < 30 && !disposed; i++) {
          await new Promise((r) => setTimeout(r, 75));
          activeMap = mapRef.current;
        }
        if (!activeMap || disposed) return;
        const next = await extractOsmWorld(activeMap, lng, lat, {
          radiusM: 250,
          gridSize: 128,
          maxBuildings: 300,
          targetZoom: 15.6,
        });
        uploadWorld(next, preserveVelocity);
      } finally {
        streamingChunk = false;
      }
    };

    void loadChunkAt(mountCenterRef.current.lng, mountCenterRef.current.lat, false);

    const swingAxe = () => {
      if (player.swingPhase > 0.01 && player.swingPhase < 0.78) return;
      player.swingPhase = 0.015;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (document.querySelector('.drawer')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (document.pointerLockElement) {
          document.exitPointerLock();
        } else {
          onExit();
        }
        return;
      }
      if (e.code === 'KeyF') {
        e.preventDefault();
        e.stopPropagation();
        setFlyMode((v) => !v);
        return;
      }
      if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyE') {
        swingAxe();
      }
      if (
        e.code === 'Space' ||
        e.code.startsWith('Arrow') ||
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD'
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
      keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    const onWindowBlur = () => {
      keys.clear();
      draggingLook = false;
      lookTouchId = null;
    };

    let draggingLook = false;
    let lookTouchId: number | null = null;
    let dragLastX = 0;
    let dragLastY = 0;

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === glCanvas) {
        player.yaw = (player.yaw + e.movementX * 0.0024 + Math.PI * 2) % (Math.PI * 2);
        player.pitch = Math.max(-1.32, Math.min(1.32, player.pitch - e.movementY * 0.0022));
      } else if (draggingLook) {
        const dx = e.clientX - dragLastX;
        const dy = e.clientY - dragLastY;
        dragLastX = e.clientX;
        dragLastY = e.clientY;
        player.yaw = (player.yaw + dx * 0.0042 + Math.PI * 2) % (Math.PI * 2);
        player.pitch = Math.max(-1.32, Math.min(1.32, player.pitch - dy * 0.0032));
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (lookTouchId !== null || e.changedTouches.length === 0) return;
      const t = e.changedTouches[0];
      lookTouchId = t.identifier;
      dragLastX = t.clientX;
      dragLastY = t.clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === lookTouchId) {
          const dx = t.clientX - dragLastX;
          const dy = t.clientY - dragLastY;
          dragLastX = t.clientX;
          dragLastY = t.clientY;
          player.yaw = (player.yaw + dx * 0.0052 + Math.PI * 2) % (Math.PI * 2);
          player.pitch = Math.max(-1.32, Math.min(1.32, player.pitch - dy * 0.0042));
          break;
        }
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === lookTouchId) {
          lookTouchId = null;
          break;
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      draggingLook = true;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      if (document.pointerLockElement !== glCanvas) {
        try {
          Promise.resolve(glCanvas.requestPointerLock?.()).catch(() => {});
        } catch {
          // Ignore pointer lock rejection in restricted contexts
        }
      } else {
        swingAxe();
      }
    };

    const onMouseUp = () => {
      draggingLook = false;
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    glCanvas.addEventListener('mousedown', onMouseDown);
    glCanvas.addEventListener('touchstart', onTouchStart, { passive: true });
    glCanvas.addEventListener('touchmove', onTouchMove, { passive: true });
    glCanvas.addEventListener('touchend', onTouchEnd);
    glCanvas.addEventListener('touchcancel', onTouchEnd);

    const isSolidAt = (w: OsmWorldData, x: number, y: number, footZ: number): boolean => {
      const r = 0.7;
      for (const ox of [-r, r]) {
        for (const oy of [-r, r]) {
          const gx = Math.floor((x + ox + w.radiusM) / w.cellM);
          const gy = Math.floor((w.radiusM - (y + oy)) / w.cellM);
          if (gx < 0 || gx >= w.gridSize || gy < 0 || gy >= w.gridSize) continue;
          const bId = w.buildingGrid[gy * w.gridSize + gx];
          if (bId > 0) {
            const b = w.buildings[bId - 1];
            if (b && footZ < b.baseZ + b.height - 0.5) return true;
          }
        }
      }
      return false;
    };

    const getFloorAt = (w: OsmWorldData, x: number, y: number, currentZ: number): number => {
      let floor = w.sampleRelHeight(x, y);
      const gx = Math.floor((x + w.radiusM) / w.cellM);
      const gy = Math.floor((w.radiusM - y) / w.cellM);
      if (gx >= 0 && gx < w.gridSize && gy >= 0 && gy < w.gridSize) {
        const bId = w.buildingGrid[gy * w.gridSize + gx];
        if (bId > 0) {
          const b = w.buildings[bId - 1];
          if (b && currentZ >= b.baseZ + b.height - 1.2) {
            floor = Math.max(floor, b.baseZ + b.height);
          }
        }
      }
      return floor;
    };

    const drawCrosshair = (ctx: CanvasRenderingContext2D, cw: number, ch: number) => {
      ctx.clearRect(0, 0, cw, ch);
      const cx = Math.floor(cw / 2);
      const cy = Math.floor(ch / 2);
      ctx.fillStyle = '#120d09';
      ctx.fillRect(cx - 6, cy - 2, 4, 4);
      ctx.fillRect(cx + 2, cy - 2, 4, 4);
      ctx.fillRect(cx - 2, cy - 6, 4, 4);
      ctx.fillRect(cx - 2, cy + 2, 4, 4);
      ctx.fillStyle = '#e8be6a';
      ctx.fillRect(cx - 5, cy - 1, 3, 2);
      ctx.fillRect(cx + 2, cy - 1, 3, 2);
      ctx.fillRect(cx - 1, cy - 5, 2, 3);
      ctx.fillRect(cx - 1, cy + 2, 2, 3);
    };

    let rafId = 0;
    let lastTime = performance.now();
    let uiTick = 0;
    let syncTick = 0;
    let lastSyncedX = 0;
    let lastSyncedY = 0;
    let lastHudKey = '';
    let lastFaceKey = '';
    let cachedHostW = glCanvas.clientWidth || window.innerWidth;
    let cachedHostH = glCanvas.clientHeight || window.innerHeight;
    let lastImgRendering = '';
    let glLost = false;

    const ro = new ResizeObserver(() => {
      cachedHostW = glCanvas.clientWidth || window.innerWidth;
      cachedHostH = glCanvas.clientHeight || window.innerHeight;
    });
    ro.observe(glCanvas);

    const scheduleFrame = (resetClock = false) => {
      if (disposed || document.hidden || glLost || rafId !== 0) return;
      if (resetClock) lastTime = performance.now();
      rafId = window.requestAnimationFrame(frame);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        keys.clear();
      } else {
        scheduleFrame(true);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      glLost = true;
      setContextLost(true);
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    const onContextRestored = () => {
      glLost = false;
      setContextLost(false);
      scheduleFrame(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    glCanvas.addEventListener('webglcontextlost', onContextLost, false);
    glCanvas.addEventListener('webglcontextrestored', onContextRestored, false);

    const frame = (now: number) => {
      rafId = 0;
      if (disposed || document.hidden || glLost) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const tSec = now * 0.001;

      const hostW = cachedHostW;
      const hostH = cachedHostH;
      const activeRes = resolutionModeRef.current;
      const isNativeRes = activeRes === 'native';
      const target = isNativeRes
        ? getFramebufferMetrics('native', hostW, hostH)
        : (() => {
            const vs = getVirtualScreenMetrics(activeRes, hostW, hostH);
            return { cols: vs.width, rows: vs.height, isNative: false };
          })();
      const targetW = target.cols;
      const targetH = target.rows;
      const imgRend = target.isNative ? 'auto' : 'pixelated';
      if (imgRend !== lastImgRendering) {
        glCanvas.style.imageRendering = imgRend;
        lastImgRendering = imgRend;
      }

      if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
        glCanvas.width = targetW;
        glCanvas.height = targetH;
      }
      if (hudCanvas.width !== hostW || hudCanvas.height !== hostH) {
        hudCanvas.width = hostW;
        hudCanvas.height = hostH;
        drawCrosshair(hudCtx, hostW, hostH);
      }

      if (keys.has('ArrowLeft')) player.yaw = (player.yaw - 2.1 * dt + Math.PI * 2) % (Math.PI * 2);
      if (keys.has('ArrowRight')) player.yaw = (player.yaw + 2.1 * dt + Math.PI * 2) % (Math.PI * 2);

      const fwd =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const cy = Math.cos(player.yaw);
      const sy = Math.sin(player.yaw);
      let wishX = sy * fwd + cy * strafe;
      let wishY = cy * fwd - sy * strafe;
      const wishLen = Math.hypot(wishX, wishY);
      if (wishLen > 0.001) {
        wishX /= wishLen;
        wishY /= wishLen;
      }

      const maxSpeed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 18.5 : 11.5;

      if (world) {
        if (flyRef.current) {
          const flySpeed = maxSpeed * 2.2;
          const up = (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0);
          player.vx = wishX * flySpeed;
          player.vy = wishY * flySpeed;
          player.vz = (Math.sin(player.pitch) * fwd + up) * flySpeed;
          player.x += player.vx * dt;
          player.y += player.vy * dt;
          player.z = Math.max(world.sampleRelHeight(player.x, player.y) + 0.5, player.z + player.vz * dt);
          player.onGround = false;
        } else {
          if (player.onGround) {
            const speed = Math.hypot(player.vx, player.vy);
            if (speed > 0.05) {
              const drop = Math.max(speed, 3.2) * 5.2 * dt;
              const newSpd = Math.max(0, speed - drop) / speed;
              player.vx *= newSpd;
              player.vy *= newSpd;
            } else {
              player.vx = 0;
              player.vy = 0;
            }
            const curSpeed = player.vx * wishX + player.vy * wishY;
            const addSpeed = maxSpeed - curSpeed;
            if (addSpeed > 0 && wishLen > 0) {
              const accel = Math.min(addSpeed, 10.5 * maxSpeed * dt);
              player.vx += accel * wishX;
              player.vy += accel * wishY;
            }
            if (keys.has('Space')) {
              player.vz = 8.4;
              player.onGround = false;
            }
          } else {
            const wishAirSpd = Math.min(maxSpeed, 2.4);
            const curSpeed = player.vx * wishX + player.vy * wishY;
            const addSpeed = wishAirSpd - curSpeed;
            if (addSpeed > 0 && wishLen > 0) {
              const accel = Math.min(addSpeed, 24.0 * maxSpeed * dt);
              player.vx += accel * wishX;
              player.vy += accel * wishY;
            }
            player.vz -= 22.5 * dt;
          }

          const nx = player.x + player.vx * dt;
          if (!isSolidAt(world, nx, player.y, player.z)) player.x = nx;
          else player.vx = 0;

          const ny = player.y + player.vy * dt;
          if (!isSolidAt(world, player.x, ny, player.z)) player.y = ny;
          else player.vy = 0;

          const prevVz = player.vz;
          player.z += player.vz * dt;
          const floorZ = getFloorAt(world, player.x, player.y, player.z);
          if (player.z <= floorZ) {
            if (!player.onGround && prevVz < -11.5) {
              player.painTimer = 0.35; // Hard landing face reaction!
            }
            player.z = floorZ;
            player.vz = 0;
            player.onGround = true;
          } else if (player.onGround && player.z - floorZ < 1.2) {
            player.z = floorZ;
          } else {
            player.onGround = false;
          }
        }

        if (!streamingChunk && Math.hypot(player.x, player.y) > 145) {
          const [lng, lat] = world.localToLngLat(player.x, player.y);
          void loadChunkAt(lng, lat, true);
        }

        syncTick += dt;
        if (syncTick > 1.2 && Math.hypot(player.x - lastSyncedX, player.y - lastSyncedY) > 1.5) {
          syncTick = 0;
          lastSyncedX = player.x;
          lastSyncedY = player.y;
          const [lng, lat] = world.localToLngLat(player.x, player.y);
          onSyncCenterRef.current({ lng, lat });
        }
      }

      // Snappy Quake 1 horizontal strafe camera roll (cl_rollangle ~2.5 deg)
      const lateralVel = player.vx * cy - player.vy * sy;
      const targetRoll = Math.max(-1, Math.min(1, lateralVel / 10.5)) * ((2.6 * Math.PI) / 180);
      player.roll += (targetRoll - player.roll) * Math.min(1, dt * 14.0);

      // Quake 1 crisp figure-8 walking bob phase & battle-axe chop progression
      const horizSpeed = Math.hypot(player.vx, player.vy);
      if (player.onGround && horizSpeed > 0.6) {
        player.bobPhase += dt * (6.2 + horizSpeed * 0.32);
      }
      if (player.swingPhase > 0) {
        player.swingPhase += dt * 2.95;
        if (player.swingPhase >= 1) player.swingPhase = 0;
      }
      player.painTimer = Math.max(0, player.painTimer - dt);

      // Select nearest 12 active flickering torch/sconce/lava PointLights around player
      pLightRadBuf.fill(0);
      let axeTorchR = 0, axeTorchG = 0, axeTorchB = 0;
      if (worldLights.length > 0) {
        const ranked = worldLights
          .map((l) => ({ l, d2: (l.x - player.x) ** 2 + (l.y - player.y) ** 2 }))
          .sort((a, b) => a.d2 - b.d2);
        const count = Math.min(MAX_POINT_LIGHTS, ranked.length);
        for (let i = 0; i < count; i++) {
          const { l, d2 } = ranked[i];
          const flick =
            l.kind === 'lava'
              ? 0.86 + 0.14 * Math.sin(tSec * 4.2 + l.phase)
              : 0.82 +
                0.11 * Math.sin(tSec * 13.7 + l.phase) +
                0.05 * Math.sin(tSec * 29.3 + l.phase * 1.7) +
                0.03 * Math.cos(tSec * 7.1 + l.phase);
          pLightPosBuf[i * 3] = l.x;
          pLightPosBuf[i * 3 + 1] = l.y;
          pLightPosBuf[i * 3 + 2] = l.z;
          if (l.kind === 'lava') {
            pLightColBuf[i * 3] = 2.15 * flick;
            pLightColBuf[i * 3 + 1] = 0.56 * flick;
            pLightColBuf[i * 3 + 2] = 0.10 * flick;
            pLightRadBuf[i] = 15.5;
          } else {
            pLightColBuf[i * 3] = 2.25 * flick;
            pLightColBuf[i * 3 + 1] = 1.02 * flick;
            pLightColBuf[i * 3 + 2] = 0.26 * flick;
            pLightRadBuf[i] = l.kind === 'sconce' ? 18.5 : 22.0;
          }
          // Warm torch bounce onto Ranger's steel battle axe when standing near a fire!
          if (d2 < 320) {
            const w = 1 / (1 + d2 * 0.045);
            axeTorchR += pLightColBuf[i * 3] * w * 0.32;
            axeTorchG += pLightColBuf[i * 3 + 1] * w * 0.32;
            axeTorchB += pLightColBuf[i * 3 + 2] * w * 0.32;
          }
        }
      }

      // Render WebGL Scene
      gl.viewport(0, 0, targetW, targetH);
      const tint = getAdapterTint(displayModeRef.current);
      const fogR = 0.058 * tint[0];
      const fogG = 0.045 * tint[1];
      const fogB = 0.042 * tint[2];
      gl.clearColor(fogR, fogG, fogB, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = targetW / Math.max(1, targetH);

      // Pass 1: Dual-Layer Stormy Purple/Black Parallax Quake 1 Skybox
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(skyProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
      setActiveAttribs(skyAttribs);
      if (skyLoc.a_ndc >= 0) {
        gl.vertexAttribPointer(skyLoc.a_ndc, 2, gl.FLOAT, false, 0, 0);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, skyTex);
      gl.uniform1i(skyLoc.u_sky, 0);
      gl.uniform1f(skyLoc.u_yaw, player.yaw);
      gl.uniform1f(skyLoc.u_pitch, player.pitch);
      gl.uniform1f(skyLoc.u_roll, player.roll);
      gl.uniform1f(skyLoc.u_time, tSec);
      gl.uniform3f(skyLoc.u_fogColor, fogR, fogG, fogB);
      gl.uniform3fv(skyLoc.u_tint, tint);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 2: Moody Dark Quake World + Flickering Torch PointLights + Thick FogExp2
      if (world && worldVertCount > 0 && lightMapTex) {
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(worldProg);
        const bobAmp = player.onGround ? Math.min(1, horizSpeed / 9) : 0;
        const eyeBob = Math.sin(player.bobPhase * 2.0) * 0.095 * bobAmp;
        const mvp = buildCameraMatrix(
          player.x,
          player.y,
          player.z + 1.75 + eyeBob,
          player.yaw,
          player.pitch,
          player.roll,
          aspect
        );
        gl.uniformMatrix4fv(worldLoc.u_mvp, false, mvp);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.uniform1i(worldLoc.u_atlas, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, lightMapTex);
        gl.uniform1i(worldLoc.u_lightMap, 1);

        gl.uniform1f(worldLoc.u_radiusM, world.radiusM);
        gl.uniform1f(worldLoc.u_time, tSec);
        gl.uniform2f(worldLoc.u_res, targetW, targetH);
        gl.uniform3f(worldLoc.u_fogColor, fogR, fogG, fogB);
        gl.uniform1f(worldLoc.u_fogDensity, 0.0155);
        gl.uniform3fv(worldLoc.u_tint, tint);
        gl.uniform3fv(worldLoc.u_pLightPos, pLightPosBuf);
        gl.uniform3fv(worldLoc.u_pLightCol, pLightColBuf);
        gl.uniform1fv(worldLoc.u_pLightRad, pLightRadBuf);

        const stride = VERT_FLOATS * 4;
        gl.bindBuffer(gl.ARRAY_BUFFER, worldBuf);
        setActiveAttribs(worldAttribs);
        if (worldLoc.a_pos >= 0) gl.vertexAttribPointer(worldLoc.a_pos, 3, gl.FLOAT, false, stride, 0);
        if (worldLoc.a_norm >= 0) gl.vertexAttribPointer(worldLoc.a_norm, 3, gl.FLOAT, false, stride, 12);
        if (worldLoc.a_uv >= 0) gl.vertexAttribPointer(worldLoc.a_uv, 2, gl.FLOAT, false, stride, 24);
        if (worldLoc.a_tex >= 0) gl.vertexAttribPointer(worldLoc.a_tex, 1, gl.FLOAT, false, stride, 32);
        if (worldLoc.a_shade >= 0) gl.vertexAttribPointer(worldLoc.a_shade, 1, gl.FLOAT, false, stride, 36);
        if (worldLoc.a_relH >= 0) gl.vertexAttribPointer(worldLoc.a_relH, 1, gl.FLOAT, false, stride, 40);
        gl.drawArrays(gl.TRIANGLES, 0, worldVertCount);
      }

      // Pass 3: AXE-ONLY 3D Viewmodel with Quake 1 Figure-8 Bob, Strafe Tilt & Diagonal Chop Swing
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(weapProg);
      const weapProj = writePerspective(SCRATCH_PROJ, (62 * Math.PI) / 180, aspect, 0.04, 10);
      const bobScale = player.onGround ? Math.min(1, horizSpeed / 8.5) : 0.15;
      // Classic Quake 1 figure-8 walk bob: horizontal sin(t), vertical -abs(cos(t))
      let wx = Math.sin(player.bobPhase) * 0.026 * bobScale;
      let wy = -Math.abs(Math.cos(player.bobPhase)) * 0.022 * bobScale;
      let wz = Math.sin(player.bobPhase * 2.0) * 0.012 * bobScale;
  // Default idle stance: rotate axe ~34 deg inward so the broad crescent steel blade & gleaming edge face the viewer unmistakably!
  const idleYaw = 0.60;
  const idleRoll = 0.24;
  const idlePitch = -0.10;
  let wPitch = idlePitch;
  let wYaw = idleYaw;
  let wRoll = idleRoll - player.roll * 1.4;

  if (player.swingPhase > 0) {
    const s = player.swingPhase;
    if (s < 0.25) {
      // Crisp wind-up back & high
      const k = s / 0.25;
      wx += 0.06 * k;
      wy += 0.09 * k;
      wz += 0.06 * k;
      wPitch += 0.42 * k;
      wRoll -= 0.28 * k;
    } else if (s < 0.62) {
      // Fast diagonal downward slash across center-bottom
      const k = (s - 0.25) / 0.37;
      const ease = 1 - (1 - k) * (1 - k);
      wx += 0.06 - 0.34 * ease;
      wy += 0.09 - 0.22 * ease;
      wz += 0.06 - 0.16 * ease;
      wPitch += 0.42 - 1.38 * ease;
      wYaw += 0.55 * ease;
      wRoll += -0.28 + 0.96 * ease;
    } else {
      // Snappy recovery to ready stance
      const k = 1 - (s - 0.62) / 0.38;
      wx += -0.28 * k;
      wy += -0.13 * k;
      wz += -0.10 * k;
      wPitch += -0.96 * k;
      wYaw += 0.55 * k;
      wRoll += 0.68 * k;
    }
  }

      const weapModel = writeWeaponModelMatrix(SCRATCH_MODEL, wx, wy, wz, wPitch, wYaw, wRoll);
      gl.uniformMatrix4fv(weapLoc.u_proj, false, weapProj);
      gl.uniformMatrix4fv(weapLoc.u_model, false, weapModel);
      gl.uniform3f(weapLoc.u_torchBounce, Math.min(1.4, axeTorchR), Math.min(0.85, axeTorchG), Math.min(0.35, axeTorchB));
      gl.uniform3fv(weapLoc.u_tint, tint);

      gl.bindBuffer(gl.ARRAY_BUFFER, axeBuf);
      setActiveAttribs(weapAttribs);
      if (weapLoc.a_pos >= 0) gl.vertexAttribPointer(weapLoc.a_pos, 3, gl.FLOAT, false, 36, 0);
      if (weapLoc.a_norm >= 0) gl.vertexAttribPointer(weapLoc.a_norm, 3, gl.FLOAT, false, 36, 12);
      if (weapLoc.a_col >= 0) gl.vertexAttribPointer(weapLoc.a_col, 3, gl.FLOAT, false, 36, 24);
      gl.drawArrays(gl.TRIANGLES, 0, axeVerts.length / 9);

      // Update animated Ranger status face (subtle left/right glance, strafe lean, swing/impact reaction)
      const faceCanvas = faceCanvasRef.current;
      if (faceCanvas) {
        const pain = player.painTimer > 0;
        const grimace = player.swingPhase > 0.18 && player.swingPhase < 0.72;
        let lookDir: -1 | 0 | 1 = 0;
        if (lateralVel < -2.2) lookDir = -1;
        else if (lateralVel > 2.2) lookDir = 1;
        else {
          const gp = Math.floor(tSec * 0.65) % 8;
          if (gp === 2) lookDir = -1;
          else if (gp === 6) lookDir = 1;
        }
        const fKey = `${lookDir}|${grimace ? 1 : 0}|${pain ? 1 : 0}`;
        if (fKey !== lastFaceKey) {
          lastFaceKey = fKey;
          const fCtx = faceCanvas.getContext('2d');
          if (fCtx) drawRangerFace(fCtx, lookDir, grimace, pain);
        }
      }

      uiTick += dt;
      if (uiTick > 0.14 && world) {
        uiTick = 0;
        const [lng, lat] = world.localToLngLat(player.x, player.y);
        let nearestLabel = '';
        let bestD = 180;
        for (const lbl of world.labels) {
          const d = Math.hypot(lbl.x - player.x, lbl.y - player.y);
          if (d < bestD) {
            bestD = d;
            nearestLabel = lbl.name;
          }
        }
        const nextSpeed = Math.round(horizSpeed * 28);
        const nextElev = Math.round(world.baseElev + player.z);
        const nextHdg = Math.round(((player.yaw * 180) / Math.PI + 360) % 360);
        const nextKey = `${nextSpeed}|${nextElev}|${nextHdg}|${world.buildings.length}|${lat.toFixed(4)}|${lng.toFixed(4)}|${nearestLabel}`;
        if (nextKey !== lastHudKey) {
          lastHudKey = nextKey;
          setHudStats({
            health: player.health,
            armor: 100,
            speedUps: nextSpeed,
            elevM: nextElev,
            heading: nextHdg,
            buildings: world.buildings.length,
            lat,
            lng,
            place: nearestLabel,
          });
        }
      }

      scheduleFrame();
    };

    scheduleFrame();

    return () => {
      disposed = true;
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      glCanvas.removeEventListener('webglcontextlost', onContextLost);
      glCanvas.removeEventListener('webglcontextrestored', onContextRestored);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      glCanvas.removeEventListener('mousedown', onMouseDown);
      glCanvas.removeEventListener('touchstart', onTouchStart);
      glCanvas.removeEventListener('touchmove', onTouchMove);
      glCanvas.removeEventListener('touchend', onTouchEnd);
      glCanvas.removeEventListener('touchcancel', onTouchEnd);
      if (document.pointerLockElement === glCanvas) {
        document.exitPointerLock?.();
      }
      gl.deleteTexture(atlasTex);
      gl.deleteTexture(skyTex);
      if (lightMapTex) gl.deleteTexture(lightMapTex);
      gl.deleteBuffer(worldBuf);
      gl.deleteBuffer(skyBuf);
      gl.deleteBuffer(axeBuf);
      gl.deleteProgram(worldProg);
      gl.deleteProgram(weapProg);
      gl.deleteProgram(skyProg);
    };
  }, [mapRef]);

  return (
    <div className="game-mode-root quake-fps-root">
      <canvas ref={glCanvasRef} className="game-mode-canvas" />
      <canvas ref={hudCanvasRef} className="game-mode-overlay" />

      <div className="game-top-bar">
        <div className="game-top-title">
          90S 3D FPS // OSM+DEM
          {hudStats.place ? ` · ${hudStats.place.toUpperCase()}` : ''}
        </div>
        <div className="game-top-actions">
          <button
            type="button"
            className={`game-btn${flyMode ? ' active' : ''}`}
            onClick={() => setFlyMode((v) => !v)}
          >
            {flyMode ? 'FLY: ON' : 'FLY: OFF'}
          </button>
          <button type="button" className="game-btn" onClick={onOpenDrawer}>
            MENU
          </button>
          <button type="button" className="game-btn" onClick={onExit}>
            EXIT 2D
          </button>
        </div>
      </div>

      {loading && <div className="game-center-banner">BUILDING OSM + DEM TERRAIN...</div>}
      {contextLost && (
        <div className="game-center-banner" role="alert">
          WEBGL CONTEXT LOST — RESTORING...
        </div>
      )}

      <TouchGamePad
        onKeyState={(code, down) => {
          window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
        }}
        actions={[
          { label: 'CHOP', code: 'KeyE' },
          { label: 'JUMP', code: 'Space' },
          { label: 'FLY', code: 'KeyF' },
        ]}
      />

      <div className="quake-sbar" aria-label="3D FPS status bar">
        <div className="quake-sbar-bay">
          <div className="quake-sbar-well">
            <span className="quake-sbar-num">{hudStats.armor}</span>
          </div>
          <span className="quake-sbar-lbl">ARMOR</span>
        </div>

        <div className="quake-sbar-rivet" aria-hidden="true" />

        <div className="quake-sbar-face-wrap">
          <canvas
            ref={faceCanvasRef}
            width={24}
            height={24}
            className="quake-sbar-face"
            aria-label="Ranger status face"
          />
        </div>

        <div className="quake-sbar-bay">
          <div className="quake-sbar-well">
            <span className="quake-sbar-num">{hudStats.health}</span>
          </div>
          <span className="quake-sbar-lbl">HEALTH</span>
        </div>

        <div className="quake-sbar-rivet" aria-hidden="true" />

        <div className="quake-sbar-bay">
          <div className="quake-sbar-well">
            <span className="quake-sbar-num">{hudStats.speedUps}</span>
          </div>
          <span className="quake-sbar-lbl">UPS</span>
        </div>

        <div className="quake-sbar-bay">
          <div className="quake-sbar-well">
            <span className="quake-sbar-num">{hudStats.elevM}m</span>
          </div>
          <span className="quake-sbar-lbl">ELEV</span>
        </div>

        <div className="quake-sbar-bay">
          <div className="quake-sbar-well">
            <span className="quake-sbar-num">{String(hudStats.heading).padStart(3, '0')}°</span>
          </div>
          <span className="quake-sbar-lbl">HDG</span>
        </div>

        <div className="quake-sbar-coords">
          AXE · {hudStats.lat.toFixed(4)}, {hudStats.lng.toFixed(4)} · {hudStats.buildings} BLDG
        </div>
      </div>
    </div>
  );
}
