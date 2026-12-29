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
import { getQuakeTexturePack, type ProceduralTexture } from '../lib/quakeTextures';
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

// Texture atlas slots (8x1 horizontal strip of 64x64 textures -> 512x64)
const TEX_STONE = 0;
const TEX_ROOF = 4;
const TEX_ROAD = 5;
const TEX_MOSS = 6;
const TEX_WATER = 7;

// Special negative tex slots for emissive / fullbright geometry (lantern flames, rockets, explosion)
const TEX_EMISSIVE_FLAME = -1.0;
const TEX_DARK_IRON = -2.0;

// Vertex format: [x, y, z, u, v, texSlot, shade, relH] -> 8 floats (32 bytes)
const VERT_FLOATS = 8;

const VS_SRC = `
attribute vec3 a_pos;
attribute vec2 a_uv;
attribute float a_tex;
attribute float a_shade;
attribute float a_relH;
uniform mat4 u_mvp;
varying vec2 v_uv;
varying float v_tex;
varying float v_shade;
varying float v_dist;
varying vec3 v_worldPos;
varying float v_relH;
void main() {
  vec4 clip = u_mvp * vec4(a_pos, 1.0);
  gl_Position = clip;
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
uniform float u_flash;
uniform vec3 u_dynLightPos;
uniform float u_dynLightIntensity;
uniform vec3 u_fogColor;
uniform vec3 u_tint;
varying vec2 v_uv;
varying float v_tex;
varying float v_shade;
varying float v_dist;
varying vec3 v_worldPos;
varying float v_relH;

void main() {
  // Fullbright glowing torch flames & rocket fireballs
  if (v_tex < -0.5 && v_tex > -1.5) {
    float flick = 0.88 + 0.12 * sin(u_time * 17.0 + v_worldPos.x * 1.7 + v_worldPos.y * 1.3);
    vec3 flame = mix(vec3(1.0, 0.48, 0.10), vec3(1.0, 0.94, 0.62), clamp(v_shade, 0.0, 1.0)) * flick;
    float fogF = clamp((v_dist - 40.0) / 190.0, 0.0, 0.85);
    gl_FragColor = vec4(mix(flame, u_fogColor, fogF * fogF) * u_tint, 1.0);
    return;
  }

  // Dark forged iron posts / weapon steel / trim
  vec3 baseCol;
  float slot = floor(v_tex + 0.5);
  if (v_tex < -1.5) {
    baseCol = vec3(0.22, 0.20, 0.18) * (0.7 + 0.55 * v_shade);
  } else {
    vec2 uv = v_uv;
    if (slot > 6.5) {
      // Swirling Quake *water
      uv.x += sin(uv.y * 6.2831 + u_time * 2.4) * 0.075;
      uv.y += cos(uv.x * 6.2831 + u_time * 1.9) * 0.075;
    }
    vec2 tiled = fract(uv);
    vec2 atlasUv = vec2((slot + 0.024 + tiled.x * 0.952) / 8.0, 0.024 + tiled.y * 0.952);
    vec3 crispTexel = texture2D(u_atlas, atlasUv).rgb;
    vec3 mipAvgCol = texture2D(u_atlas, vec2((slot + 0.5) / 8.0, 0.5)).rgb;
    baseCol = mix(crispTexel, mipAvgCol, smoothstep(75.0, 165.0, v_dist) * 0.16);
  }

  // Sample baked 2D world shadow + warm torchlight + ground AO map:
  // R = shadow top height (0..1 -> 0..80m), G = warm torch intensity, B = ground contact AO, A = sun exposure
  vec2 lmUv = vec2(
    clamp((v_worldPos.x + u_radiusM) / (u_radiusM * 2.0), 0.005, 0.995),
    clamp((u_radiusM - v_worldPos.y) / (u_radiusM * 2.0), 0.005, 0.995)
  );
  vec4 lm = texture2D(u_lightMap, lmUv);

  // Height-aware cast shadows: lower walls in shadow canyon stay dark while upper skyscrapers catch sun!
  float shadowRoofM = lm.r * 80.0;
  float inSun = smoothstep(shadowRoofM - 3.5, shadowRoofM + 4.5, v_relH);
  float sunFactor = mix(0.32, 1.18, max(inSun, lm.a));

  // Contact AO near ground/wall seams
  float heightAO = smoothstep(0.0, 3.8, v_relH);
  float ao = mix(lm.b, 1.0, heightAO * 0.82);

  // Flickering warm amber Quake torchlight pools along streets & lower facades
  float torchFlicker = 0.92 + 0.08 * sin(u_time * 11.5 + v_worldPos.x * 0.6 + v_worldPos.y * 0.5);
  float torchHeightFalloff = 1.0 / (1.0 + v_relH * v_relH * 0.018);
  float torch = lm.g * 1.45 * torchFlicker * torchHeightFalloff;

  // Real-time dynamic light from flying rockets / muzzle flash / explosions
  float dDist = length(v_worldPos - u_dynLightPos);
  float dyn = (u_dynLightIntensity * 42.0) / (12.0 + dDist * dDist);

  // Preserve warm glowing gothic windows even inside deep shadows!
  float isLitWin = (slot > 1.5 && slot < 2.5)
    ? smoothstep(0.55, 0.85, baseCol.r - baseCol.b * 0.8)
    : 0.0;

  // Quake moody lighting mix: cool-dark ambient + warm ochre sunlight + orange torchlight
  vec3 ambient = vec3(0.32, 0.29, 0.32);
  vec3 sunLight = vec3(1.02, 0.88, 0.72) * (v_shade * sunFactor);
  vec3 torchLight = vec3(1.15, 0.62, 0.22) * (torch + dyn + u_flash * 0.35);

  vec3 lit = baseCol * ((ambient + sunLight * 0.85) * ao + torchLight);
  lit = mix(lit, baseCol * vec3(1.25, 1.05, 0.78), isLitWin * 0.85);
  lit *= u_tint;

  // Ordered 4x4 Bayer dither + palette-stepped VGA software Quake luminance feel
  vec2 dCell = mod(floor(gl_FragCoord.xy), 4.0);
  float bayer = (mod(dCell.x * 3.0 + dCell.y * 5.0, 8.0) - 3.5) / 96.0;
  lit = clamp(lit + bayer, 0.0, 1.0);

  // Brooding atmospheric distance fog blending smoothly into Quake storm sky
  float fog = clamp((v_dist - 22.0) / 175.0, 0.0, 1.0);
  lit = mix(lit, u_fogColor, fog * fog * 0.92);
  gl_FragColor = vec4(lit, 1.0);
}
`;

// Dedicated lit 3D weapon viewmodel shader (renders crisp faceted 3D Quake weapons in camera space)
const WEAP_VS = `
attribute vec3 a_pos;
attribute vec3 a_norm;
attribute vec3 a_col;
uniform mat4 u_proj;
uniform vec3 u_offset;
varying vec3 v_norm;
varying vec3 v_col;
varying vec3 v_pos;
void main() {
  vec3 p = a_pos + u_offset;
  gl_Position = u_proj * vec4(p, 1.0);
  v_norm = a_norm;
  v_col = a_col;
  v_pos = p;
}
`;

const WEAP_FS = `
precision mediump float;
uniform float u_flash;
uniform float u_ambient;
uniform vec3 u_tint;
varying vec3 v_norm;
varying vec3 v_col;
varying vec3 v_pos;
void main() {
  vec3 n = normalize(v_norm);
  // Crisp top-left key light + warm rim + fiery muzzle flash bounce + brushed steel grain
  float key = max(0.0, dot(n, normalize(vec3(-0.45, 0.78, 0.42))));
  float fill = max(0.0, dot(n, normalize(vec3(0.6, 0.2, 0.75)))) * 0.35;
  float grain = fract(sin(dot(floor(vec2(v_pos.x * 92.0, v_pos.z * 78.0)), vec2(12.9898, 78.233))) * 43758.5453) * 0.10 - 0.05;
  vec2 dCell = mod(floor(gl_FragCoord.xy), 4.0);
  float bayer = (mod(dCell.x * 3.0 + dCell.y * 5.0, 8.0) - 3.5) / 112.0;
  vec3 light = vec3(0.32 + u_ambient * 0.28 + grain)
    + vec3(0.95, 0.86, 0.72) * key * 0.95
    + vec3(0.55, 0.58, 0.68) * fill
    + vec3(1.25, 0.65, 0.18) * (u_flash * max(0.2, -n.z + 0.5));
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
uniform float u_time;
uniform vec3 u_tint;
varying vec2 v_ndc;
void main() {
  float elev = clamp(v_ndc.y * 0.65 + u_pitch * 0.85, -0.35, 1.0);
  float u = v_ndc.x * 0.38 + u_yaw * 0.3183;
  float v = 0.5 - elev * 0.65;
  // Dual-layer brooding Quake 1 scrolling storm clouds
  vec2 uvBack = vec2(0.5 + fract(u + u_time * 0.009) * 0.5, fract(v + u_time * 0.005));
  vec2 uvFore = vec2(fract(u * 1.3 + u_time * 0.022) * 0.5, fract(v * 1.15 + u_time * 0.011));
  vec3 back = texture2D(u_sky, uvBack).rgb;
  vec3 fore = texture2D(u_sky, uvFore).rgb;
  float foreMask = step(0.03, fore.r + fore.g + fore.b);
  vec3 col = mix(back, fore * 1.1, foreMask * 0.82);
  // Smoldering twilight horizon band blending smoothly into world fog
  float horizon = exp(-abs(elev) * 4.8);
  vec3 hazeCol = vec3(0.11, 0.08, 0.11);
  vec3 glowCol = vec3(0.24, 0.13, 0.14);
  col = mix(col, mix(hazeCol, glowCol, 0.45), horizon * 0.85) * u_tint;
  gl_FragColor = vec4(col, 1.0);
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

function buildAtlasTexture(gl: WebGLRenderingContext, textures: readonly ProceduralTexture[]): WebGLTexture {
  const w = 64 * textures.length; // 512
  const h = 64;
  const pixels = new Uint8Array(w * h * 4);
  for (let i = 0; i < textures.length; i++) {
    const src = textures[i].rgba;
    for (let y = 0; y < 64; y++) {
      const dstOff = (y * w + i * 64) * 4;
      const srcOff = y * 64 * 4;
      pixels.set(src.subarray(srcOff, srcOff + 64 * 4), dstOff);
    }
  }
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  // Upload full manual POT mip chain so closeups stay NEAREST-sharp and distant walls never sparkle!
  let curW = w;
  let curH = h;
  let curBuf = pixels;
  for (let level = 0; ; level++) {
    gl.texImage2D(gl.TEXTURE_2D, level, gl.RGBA, curW, curH, 0, gl.RGBA, gl.UNSIGNED_BYTE, curBuf);
    if (curW === 1 && curH === 1) break;
    const nextW = Math.max(1, curW >> 1);
    const nextH = Math.max(1, curH >> 1);
    const nextBuf = new Uint8Array(nextW * nextH * 4);
    for (let y = 0; y < nextH; y++) {
      const y0 = Math.min(curH - 1, y * 2);
      const y1 = Math.min(curH - 1, y * 2 + 1);
      for (let x = 0; x < nextW; x++) {
        // Clamp x1 within the same tile slot while tiles >= 2px wide to prevent cross-slot bleed
        const slotWidth = Math.max(1, curW >> 3);
        const slotIdx = Math.floor((x * 2) / slotWidth);
        const slotMaxX = Math.min(curW - 1, (slotIdx + 1) * slotWidth - 1);
        const x0 = Math.min(curW - 1, x * 2);
        const x1 = Math.min(slotMaxX, x0 + 1);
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
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function buildSkyTexture(gl: WebGLRenderingContext, sky: ProceduralTexture): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sky.width, sky.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, sky.rgba);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

interface StreetTorch {
  x: number;
  y: number;
  z: number;
}

/**
 * Places warm Quake street torches / iron lanterns along real OSM street corridors
 * and bakes a 128x128 RGBA shadow + torchlight + ground-AO map across the world chunk.
 */
function buildLightMapAndTorches(
  gl: WebGLRenderingContext,
  world: OsmWorldData,
  existingTex?: WebGLTexture | null
): { tex: WebGLTexture; torches: StreetTorch[] } {
  const N = world.gridSize; // 128
  const cellM = world.cellM;
  const rad = world.radiusM;

  // 1. Building height field per grid cell (relative meters above ground)
  const bHeight = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const bId = world.buildingGrid[i];
    if (bId > 0) {
      const b = world.buildings[bId - 1];
      if (b) bHeight[i] = b.height;
    }
  }

  // 2. Place warm Quake iron torches along OSM street polylines (spaced >= 28m apart, never inside buildings)
  const torches: StreetTorch[] = [];
  const tryAddTorch = (tx: number, ty: number) => {
    if (torches.length >= 44) return;
    if (Math.abs(tx) > rad - 16 || Math.abs(ty) > rad - 16) return;
    const gx = Math.floor((tx + rad) / cellM);
    const gy = Math.floor((rad - ty) / cellM);
    if (gx < 1 || gx >= N - 1 || gy < 1 || gy >= N - 1) return;
    if (world.buildingGrid[gy * N + gx] !== 0) return;
    if (world.surfaceGrid[gy * N + gx] === SURFACE_WATER) return;
    for (const t of torches) {
      if (Math.hypot(t.x - tx, t.y - ty) < 26) return;
    }
    torches.push({ x: tx, y: ty, z: world.sampleRelHeight(tx, ty) });
  };

  // Place one welcoming brazier just down the initial street corridor so spawn always has warm light!
  const fwdX = Math.sin(world.spawnCompassRad);
  const fwdY = Math.cos(world.spawnCompassRad);
  const rightX = Math.cos(world.spawnCompassRad);
  const rightY = -Math.sin(world.spawnCompassRad);
  tryAddTorch(world.spawnX + fwdX * 14 + rightX * 3.8, world.spawnY + fwdY * 14 + rightY * 3.8);
  tryAddTorch(world.spawnX + fwdX * 34 - rightX * 3.8, world.spawnY + fwdY * 34 - rightY * 3.8);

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
      const curbOff = pl.widthM * 0.48 + 0.6;
      for (let d = accum; d < segLen; d += 30) {
        const t = d / segLen;
        const side = (torches.length & 1) === 0 ? 1 : -1;
        tryAddTorch(x0 + (x1 - x0) * t + nx * curbOff * side, y0 + (y1 - y0) * t + ny * curbOff * side);
      }
      accum = (accum + segLen) % 30;
    }
  }

  // 3. Bake 128x128 RGBA LightMap:
  // R = max cast shadow roof height (0..80m), G = warm torchlight, B = building-edge contact AO, A = direct sun visibility
  const shadowH = new Float32Array(N * N);
  const torchG = new Float32Array(N * N);
  const aoB = new Float32Array(N * N);
  const sunA = new Float32Array(N * N);

  // Sun coming from SW-W at ~36° altitude so long dramatic Quake shadows slash across streets
  const sunDx = -0.68;
  const sunDy = -0.44;
  const sunTanElev = 0.72;

  for (let gy = 0; gy < N; gy++) {
    const wy = rad - (gy + 0.5) * cellM;
    for (let gx = 0; gx < N; gx++) {
      const idx = gy * N + gx;
      const wx = -rad + (gx + 0.5) * cellM;

      // Cast ray toward sun to compute maximum height of any building shadow falling on this point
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

      // Ground contact AO near building walls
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
      aoB[idx] = Math.max(0.42, 1.0 - wallNeighbors * 0.068);

      // Sum warm torchlight from nearby streetlamps
      let tSum = 0;
      for (let ti = 0; ti < torches.length; ti++) {
        const t = torches[ti];
        const d2 = (wx - t.x) * (wx - t.x) + (wy - t.y) * (wy - t.y);
        if (d2 < 780) {
          tSum += 1.0 / (1.0 + d2 / 86.0);
        }
      }
      torchG[idx] = Math.min(1.0, tSum);
    }
  }

  // Soft 3x3 penumbra blur for authentic baked Quake lightmap look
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
  return { tex, torches };
}

const SCRATCH_PROJ = new Float32Array(16);
const SCRATCH_VIEW = new Float32Array(16);
const SCRATCH_MVP = new Float32Array(16);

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
 * Right-handed world view matrix: X = East, Y = North, Z = Up.
 * yaw = 0 faces North (+Y); positive yaw turns clockwise (East = +PI/2).
 */
function buildCameraMatrix(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  pitch: number,
  aspect: number
): Float32Array {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const fx = sy * cp;
  const fy = cy * cp;
  const fz = sp;

  const rx = cy;
  const ry = -sy;
  const rz = 0;

  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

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

  writePerspective(SCRATCH_PROJ, (74 * Math.PI) / 180, aspect, 0.3, 340);
  return writeMat4Multiply(SCRATCH_MVP, SCRATCH_PROJ, view);
}

/**
 * Builds rich 3D WebGL geometry for:
 * - Continuous DEM terrain (basalt flagstones, earthy moss parks, swirling *water)
 * - Smooth real-vector OSM road ribbons + raised stone curbs (zero jagged grid sawtooth!)
 * - Multi-part Quake buildings (dressed-stone ground plinth, main masonry/tech/gothic facade,
 *   protruding roof cornice & parapet rim, rooftop gothic penthouses)
 * - 3D forged-iron streetlamp / torch posts with glowing amber brazier flames
 */
function buildWorldMesh(world: OsmWorldData, torches: readonly StreetTorch[]): Float32Array {
  const floats: number[] = [];
  const pushVert = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    tex: number,
    shade: number,
    relH: number
  ) => {
    floats.push(x, y, z, u, v, tex, shade, relH);
  };

  const pushBox = (
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    hx: number,
    hy: number,
    tex: number,
    shade: number,
    relHBase: number
  ) => {
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy;
    const h = z1 - z0;
    const uX = (hx * 2) / 3.2;
    const uY = (hy * 2) / 3.2;
    const vH = h / 3.2;
    // South (-Y)
    pushVert(x0, y0, z0, 0, vH, tex, shade * 0.85, relHBase);
    pushVert(x1, y0, z0, uX, vH, tex, shade * 0.85, relHBase);
    pushVert(x0, y0, z1, 0, 0, tex, shade * 0.95, relHBase + h);
    pushVert(x1, y0, z0, uX, vH, tex, shade * 0.85, relHBase);
    pushVert(x1, y0, z1, uX, 0, tex, shade * 0.95, relHBase + h);
    pushVert(x0, y0, z1, 0, 0, tex, shade * 0.95, relHBase + h);
    // North (+Y)
    pushVert(x1, y1, z0, 0, vH, tex, shade * 0.62, relHBase);
    pushVert(x0, y1, z0, uX, vH, tex, shade * 0.62, relHBase);
    pushVert(x1, y1, z1, 0, 0, tex, shade * 0.72, relHBase + h);
    pushVert(x0, y1, z0, uX, vH, tex, shade * 0.62, relHBase);
    pushVert(x0, y1, z1, uX, 0, tex, shade * 0.72, relHBase + h);
    pushVert(x1, y1, z1, 0, 0, tex, shade * 0.72, relHBase + h);
    // East (+X)
    pushVert(x1, y0, z0, 0, vH, tex, shade * 0.68, relHBase);
    pushVert(x1, y1, z0, uY, vH, tex, shade * 0.68, relHBase);
    pushVert(x1, y0, z1, 0, 0, tex, shade * 0.78, relHBase + h);
    pushVert(x1, y1, z0, uY, vH, tex, shade * 0.68, relHBase);
    pushVert(x1, y1, z1, uY, 0, tex, shade * 0.78, relHBase + h);
    pushVert(x1, y0, z1, 0, 0, tex, shade * 0.78, relHBase + h);
    // West (-X)
    pushVert(x0, y1, z0, 0, vH, tex, shade * 1.05, relHBase);
    pushVert(x0, y0, z0, uY, vH, tex, shade * 1.05, relHBase);
    pushVert(x0, y1, z1, 0, 0, tex, shade * 1.15, relHBase + h);
    pushVert(x0, y0, z0, uY, vH, tex, shade * 1.05, relHBase);
    pushVert(x0, y0, z1, uY, 0, tex, shade * 1.15, relHBase + h);
    pushVert(x0, y1, z1, 0, 0, tex, shade * 1.15, relHBase + h);
    // Top (+Z)
    pushVert(x0, y0, z1, 0, 0, tex, shade * 1.0, relHBase + h);
    pushVert(x1, y0, z1, uX, 0, tex, shade * 1.0, relHBase + h);
    pushVert(x1, y1, z1, uX, uY, tex, shade * 1.0, relHBase + h);
    pushVert(x0, y0, z1, 0, 0, tex, shade * 1.0, relHBase + h);
    pushVert(x1, y1, z1, uX, uY, tex, shade * 1.0, relHBase + h);
    pushVert(x0, y1, z1, 0, uY, tex, shade * 1.0, relHBase + h);
  };

  // 1. Continuous DEM Terrain Base (urban basalt flagstone sidewalks, earthy parks, swirling *water)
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
        surf === SURFACE_WATER ? TEX_WATER : surf === SURFACE_PARK ? TEX_MOSS : TEX_ROOF;

      const z00 = world.sampleRelHeight(x0, y0);
      const z10 = world.sampleRelHeight(x1, y0);
      const z01 = world.sampleRelHeight(x0, y1);
      const z11 = world.sampleRelHeight(x1, y1);

      const dzx = (z10 - z00) / stepM;
      const dzy = (z00 - z01) / stepM;
      const nLen = Math.hypot(dzx, dzy, 1);
      const dot = (-dzx * -0.62 - dzy * -0.4 + 0.67) / nLen;
      const shade = Math.max(0.48, Math.min(1.15, 0.45 + dot * 0.65));

      const u0 = x0 * 0.28;
      const u1 = x1 * 0.28;
      const v0 = y0 * 0.28;
      const v1 = y1 * 0.28;

      pushVert(x0, y0, z00, u0, v0, tex, shade, 0.2);
      pushVert(x0, y1, z01, u0, v1, tex, shade, 0.2);
      pushVert(x1, y0, z10, u1, v0, tex, shade, 0.2);

      pushVert(x1, y0, z10, u1, v0, tex, shade, 0.2);
      pushVert(x0, y1, z01, u0, v1, tex, shade, 0.2);
      pushVert(x1, y1, z11, u1, v1, tex, shade, 0.2);
    }
  }

  // 2. Crisp Real-Vector OSM Road Ribbons + Raised Stone Sidewalk Curbs (zero sawtooth grid roads!)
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
      const u0 = distU * 0.25;
      const u1 = (distU + len) * 0.25;
      distU += len;

      // Subdivide long road segments so ribbons hug hilly terrain cleanly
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
        const vSpan = (halfW * 2) * 0.26;

        // Dark worn street cobble ribbon
        pushVert(lx0, ly0, zl0, su0, 0, TEX_ROAD, 0.88, 0.25);
        pushVert(rx0, ry0, zr0, su0, vSpan, TEX_ROAD, 0.88, 0.25);
        pushVert(lx1, ly1, zl1, su1, 0, TEX_ROAD, 0.88, 0.25);
        pushVert(lx1, ly1, zl1, su1, 0, TEX_ROAD, 0.88, 0.25);
        pushVert(rx0, ry0, zr0, su0, vSpan, TEX_ROAD, 0.88, 0.25);
        pushVert(rx1, ry1, zr1, su1, vSpan, TEX_ROAD, 0.88, 0.25);

        // Raised granite curb ledges flanking both sides of the street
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
          pushVert(cx0, cy0, zc0, su0, 0, TEX_STONE, 0.96, 0.4);
          pushVert(ox0, oy0, zc0, su0, 0.35, TEX_STONE, 0.92, 0.4);
          pushVert(cx1, cy1, zc1, su1, 0, TEX_STONE, 0.96, 0.4);
          pushVert(cx1, cy1, zc1, su1, 0, TEX_STONE, 0.96, 0.4);
          pushVert(ox0, oy0, zc0, su0, 0.35, TEX_STONE, 0.92, 0.4);
          pushVert(ox1, oy1, zc1, su1, 0.35, TEX_STONE, 0.92, 0.4);
        }
      }
    }
  }

  // 3. Multi-Part Architectural OSM Buildings (ground stone plinth + main facade + roof parapet + penthouse)
  const sunX = -0.68;
  const sunY = -0.44;
  for (const b of world.buildings) {
    const ring = b.ring;
    const n = ring.length;
    if (n < 3) continue;
    const zFoundation = b.baseZ - 5;
    const plinthTop = b.baseZ + Math.min(3.6, b.height * 0.35);
    const zTop = b.baseZ + b.height;
    const wallTex = b.texIndex & 3;
    const plinthTex = wallTex === TEX_STONE ? TEX_ROOF : TEX_STONE;

    // Ensure outward wall normals regardless of CW/CCW OSM ring winding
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
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 0.4) continue;

      // Outward wall normal & directional sunlight contrast (bright sunlit face vs moody shadow face)
      const nx = (dy / len) * normalSign;
      const ny = (-dx / len) * normalSign;
      const ndl = nx * sunX + ny * sunY;
      const shade = 0.42 + Math.max(0, ndl) * 0.78 + Math.max(0, -ndl) * 0.14;
      const uSpan = len / 3.6;

      // Ground-floor heavy dressed-stone plinth
      const vPlinth = (plinthTop - zFoundation) / 3.4;
      pushVert(x0, y0, zFoundation, 0, vPlinth, plinthTex, shade * 0.8, 0.0);
      pushVert(x1, y1, zFoundation, uSpan, vPlinth, plinthTex, shade * 0.8, 0.0);
      pushVert(x0, y0, plinthTop, 0, 0, plinthTex, shade * 0.96, plinthTop - b.baseZ);

      pushVert(x1, y1, zFoundation, uSpan, vPlinth, plinthTex, shade * 0.8, 0.0);
      pushVert(x1, y1, plinthTop, uSpan, 0, plinthTex, shade * 0.96, plinthTop - b.baseZ);
      pushVert(x0, y0, plinthTop, 0, 0, plinthTex, shade * 0.96, plinthTop - b.baseZ);

      // Upper main textured Quake facade
      if (zTop > plinthTop + 0.5) {
        const upperH = zTop - plinthTop;
        const vSpan = upperH / 3.8;
        pushVert(x0, y0, plinthTop, 0, vSpan, wallTex, shade * 0.92, plinthTop - b.baseZ);
        pushVert(x1, y1, plinthTop, uSpan, vSpan, wallTex, shade * 0.92, plinthTop - b.baseZ);
        pushVert(x0, y0, zTop, 0, 0, wallTex, shade * 1.12, b.height);

        pushVert(x1, y1, plinthTop, uSpan, vSpan, wallTex, shade * 0.92, plinthTop - b.baseZ);
        pushVert(x1, y1, zTop, uSpan, 0, wallTex, shade * 1.12, b.height);
        pushVert(x0, y0, zTop, 0, 0, wallTex, shade * 1.12, b.height);

        // Dark overhanging roof cornice / parapet band (0.85m tall)
        const cTop = zTop + 0.85;
        pushVert(x0, y0, zTop, 0, 0.35, TEX_ROOF, shade * 0.72, b.height);
        pushVert(x1, y1, zTop, uSpan, 0.35, TEX_ROOF, shade * 0.72, b.height);
        pushVert(x0, y0, cTop, 0, 0, TEX_ROOF, shade * 0.88, b.height + 0.85);
        pushVert(x1, y1, zTop, uSpan, 0.35, TEX_ROOF, shade * 0.72, b.height);
        pushVert(x1, y1, cTop, uSpan, 0, TEX_ROOF, shade * 0.88, b.height + 0.85);
        pushVert(x0, y0, cTop, 0, 0, TEX_ROOF, shade * 0.88, b.height + 0.85);
      }
    }

    // Roof cap
    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % n];
      pushVert(b.cx, b.cy, zTop + 0.65, b.cx * 0.2, b.cy * 0.2, TEX_ROOF, 0.92, b.height + 0.65);
      pushVert(x0, y0, zTop + 0.65, x0 * 0.2, y0 * 0.2, TEX_ROOF, 0.92, b.height + 0.65);
      pushVert(x1, y1, zTop + 0.65, x1 * 0.2, y1 * 0.2, TEX_ROOF, 0.92, b.height + 0.65);
    }

    // Rooftop mechanical tower / gothic turret on tall buildings for richer skyline silhouettes
    if (b.height >= 20 && b.areaM2 >= 180) {
      const pSpan = Math.min(5.2, Math.sqrt(b.areaM2) * 0.16);
      const pHeight = Math.min(7.5, b.height * 0.14);
      pushBox(b.cx, b.cy, zTop + 0.6, zTop + 0.6 + pHeight, pSpan, pSpan, TEX_STONE, 0.92, b.height + 1);
    }
  }

  // 4. Forged-Iron Quake Street Torch / Lantern Posts with Glowing Amber Flames
  for (const t of torches) {
    // Stone base pedestal
    pushBox(t.x, t.y, t.z - 0.5, t.z + 0.65, 0.42, 0.42, TEX_STONE, 0.9, 0.4);
    // Tall forged iron lamp post
    pushBox(t.x, t.y, t.z + 0.65, t.z + 4.3, 0.12, 0.12, TEX_DARK_IRON, 0.85, 2.5);
    // Lantern iron cap & base bracket
    pushBox(t.x, t.y, t.z + 4.2, t.z + 4.38, 0.34, 0.34, TEX_DARK_IRON, 0.9, 4.3);
    pushBox(t.x, t.y, t.z + 5.0, t.z + 5.18, 0.36, 0.36, TEX_DARK_IRON, 0.9, 5.1);
    // Glowing fullbright amber brazier flame core
    pushBox(t.x, t.y, t.z + 4.38, t.z + 5.0, 0.23, 0.23, TEX_EMISSIVE_FLAME, 0.85, 4.7);
  }

  return new Float32Array(floats);
}

/**
 * Builds crisp lit 3D WebGL geometry for camera-space Quake weapons:
 * Vertex format: [x, y, z, nx, ny, nz, r, g, b] (9 floats per vertex).
 * Camera looks along -Z; +X is right; +Y is up.
 */
function build3dWeaponMesh(kind: 'rocket' | 'shotgun'): Float32Array {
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

  const pushBox = (
    cx: number, cy: number, cz: number,
    hx: number, hy: number, hz: number,
    col: [number, number, number]
  ) => {
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col); // Top (+Y)
    pushQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col); // Bottom (-Y)
    pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col); // Left (-X)
    pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col); // Right (+X)
    pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col); // Front (-Z)
    pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col); // Back (+Z)
  };

  const pushTube = (
    cx: number, cy: number, zNear: number, zFar: number,
    rNear: number, rFar: number, sides: number,
    col: [number, number, number]
  ) => {
    for (let s = 0; s < sides; s++) {
      const a0 = ((s + 0.5) / sides) * Math.PI * 2;
      const a1 = ((s + 1.5) / sides) * Math.PI * 2;
      const p00: [number, number, number] = [cx + Math.cos(a0) * rNear, cy + Math.sin(a0) * rNear, zNear];
      const p01: [number, number, number] = [cx + Math.cos(a1) * rNear, cy + Math.sin(a1) * rNear, zNear];
      const p11: [number, number, number] = [cx + Math.cos(a1) * rFar, cy + Math.sin(a1) * rFar, zFar];
      const p10: [number, number, number] = [cx + Math.cos(a0) * rFar, cy + Math.sin(a0) * rFar, zFar];
      // Outward radial normal for zNear > zFar cylinder
      pushQuad(p00, p10, p11, p01, col);
    }
  };

  if (kind === 'rocket') {
    const gunmetal: [number, number, number] = [0.36, 0.34, 0.31];
    const darkSteel: [number, number, number] = [0.22, 0.21, 0.19];
    const bronze: [number, number, number] = [0.56, 0.36, 0.19];
    const brass: [number, number, number] = [0.76, 0.58, 0.28];
    const bore: [number, number, number] = [0.06, 0.05, 0.05];

    // Held slightly right-of-center & low like Quake 1 / GLQuake viewmodel
    const x = 0.22;
    const y = -0.25;
    // Main heavy octagonal launcher tube extending forward into -Z
    pushTube(x, y, -0.22, -0.98, 0.088, 0.072, 8, gunmetal);
    // Heavy rear breech housing
    pushTube(x, y, -0.10, -0.36, 0.105, 0.095, 8, darkSteel);
    // Raised hammered bronze clamp rings
    pushTube(x, y, -0.36, -0.44, 0.102, 0.102, 8, bronze);
    pushTube(x, y, -0.66, -0.73, 0.092, 0.092, 8, bronze);
    pushTube(x, y, -0.92, -1.00, 0.086, 0.082, 8, darkSteel);
    // Dark recessed muzzle bore
    pushTube(x, y, -0.99, -1.01, 0.056, 0.01, 8, bore);
    // Top sight rail & brass front iron sight fin
    pushBox(x, y + 0.092, -0.58, 0.018, 0.014, 0.24, darkSteel);
    pushBox(x, y + 0.112, -0.94, 0.008, 0.028, 0.032, brass);
    // Side exhaust vents & side ammo drum lug
    pushBox(x - 0.088, y - 0.01, -0.50, 0.024, 0.042, 0.14, bronze);
    pushBox(x + 0.082, y - 0.03, -0.46, 0.02, 0.03, 0.12, darkSteel);
  } else {
    const steel: [number, number, number] = [0.38, 0.39, 0.41];
    const darkSteel: [number, number, number] = [0.22, 0.23, 0.25];
    const walnut: [number, number, number] = [0.46, 0.27, 0.14];
    const brass: [number, number, number] = [0.78, 0.62, 0.28];

    const x = 0.18;
    const y = -0.24;
    // Twin side-by-side shotgun barrels
    pushTube(x - 0.036, y + 0.02, -0.28, -1.02, 0.034, 0.028, 8, steel);
    pushTube(x + 0.036, y + 0.02, -0.28, -1.02, 0.034, 0.028, 8, steel);
    // Center sight rib & brass bead
    pushBox(x, y + 0.052, -0.65, 0.012, 0.008, 0.34, darkSteel);
    pushBox(x, y + 0.068, -0.99, 0.006, 0.012, 0.012, brass);
    // Walnut forend & receiver breech
    pushBox(x, y - 0.025, -0.46, 0.072, 0.038, 0.18, walnut);
    pushBox(x, y - 0.01, -0.24, 0.076, 0.048, 0.12, darkSteel);
    pushBox(x, y - 0.05, -0.14, 0.066, 0.055, 0.12, walnut);
  }

  return new Float32Array(out);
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

interface Rocket {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttl: number;
}

interface ExplosionFlash {
  x: number;
  y: number;
  z: number;
  life: number; // 1 -> 0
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
  const [loading, setLoading] = useState(true);
  const [flyMode, setFlyMode] = useState(false);
  const [weapon, setWeapon] = useState<'rocket' | 'shotgun'>('rocket');
  const [hudStats, setHudStats] = useState({
    speedUps: 0,
    elevM: 0,
    heading: 0,
    ammo: 25,
    buildings: 0,
    lat: initialCenter.lat,
    lng: initialCenter.lng,
    place: '',
  });

  const flyRef = useRef(flyMode);
  const weaponRef = useRef(weapon);
  flyRef.current = flyMode;
  weaponRef.current = weapon;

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

    const pack = getQuakeTexturePack();
    const worldProg = linkProgram(gl, VS_SRC, FS_SRC);
    const weapProg = linkProgram(gl, WEAP_VS, WEAP_FS);
    const skyProg = linkProgram(gl, SKY_VS, SKY_FS);

    // Cache all attribute & uniform locations once (zero per-frame string lookups)
    const skyLoc = {
      a_ndc: gl.getAttribLocation(skyProg, 'a_ndc'),
      u_sky: gl.getUniformLocation(skyProg, 'u_sky'),
      u_yaw: gl.getUniformLocation(skyProg, 'u_yaw'),
      u_pitch: gl.getUniformLocation(skyProg, 'u_pitch'),
      u_time: gl.getUniformLocation(skyProg, 'u_time'),
      u_tint: gl.getUniformLocation(skyProg, 'u_tint'),
    };
    const worldLoc = {
      a_pos: gl.getAttribLocation(worldProg, 'a_pos'),
      a_uv: gl.getAttribLocation(worldProg, 'a_uv'),
      a_tex: gl.getAttribLocation(worldProg, 'a_tex'),
      a_shade: gl.getAttribLocation(worldProg, 'a_shade'),
      a_relH: gl.getAttribLocation(worldProg, 'a_relH'),
      u_mvp: gl.getUniformLocation(worldProg, 'u_mvp'),
      u_atlas: gl.getUniformLocation(worldProg, 'u_atlas'),
      u_lightMap: gl.getUniformLocation(worldProg, 'u_lightMap'),
      u_radiusM: gl.getUniformLocation(worldProg, 'u_radiusM'),
      u_time: gl.getUniformLocation(worldProg, 'u_time'),
      u_flash: gl.getUniformLocation(worldProg, 'u_flash'),
      u_dynLightPos: gl.getUniformLocation(worldProg, 'u_dynLightPos'),
      u_dynLightIntensity: gl.getUniformLocation(worldProg, 'u_dynLightIntensity'),
      u_fogColor: gl.getUniformLocation(worldProg, 'u_fogColor'),
      u_tint: gl.getUniformLocation(worldProg, 'u_tint'),
    };
    const weapLoc = {
      a_pos: gl.getAttribLocation(weapProg, 'a_pos'),
      a_norm: gl.getAttribLocation(weapProg, 'a_norm'),
      a_col: gl.getAttribLocation(weapProg, 'a_col'),
      u_proj: gl.getUniformLocation(weapProg, 'u_proj'),
      u_offset: gl.getUniformLocation(weapProg, 'u_offset'),
      u_flash: gl.getUniformLocation(weapProg, 'u_flash'),
      u_ambient: gl.getUniformLocation(weapProg, 'u_ambient'),
      u_tint: gl.getUniformLocation(weapProg, 'u_tint'),
    };

    const maxAttribSlot = Math.max(
      0,
      skyLoc.a_ndc,
      worldLoc.a_pos,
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
    const worldAttribs = [worldLoc.a_pos, worldLoc.a_uv, worldLoc.a_tex, worldLoc.a_shade, worldLoc.a_relH].filter(
      (i) => i >= 0
    );
    const weapAttribs = [weapLoc.a_pos, weapLoc.a_norm, weapLoc.a_col].filter((i) => i >= 0);

    const atlasTex = buildAtlasTexture(gl, [
      pack.stoneBrick,
      pack.techMetal,
      pack.gothicWin,
      pack.rustWall,
      pack.roofSlate,
      pack.roadCobble,
      pack.groundMoss,
      pack.water,
    ]);
    const skyTex = buildSkyTexture(gl, pack.sky);
    let lightMapTex: WebGLTexture | null = null;

    const skyBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]),
      gl.STATIC_DRAW
    );

    const rocketWeapVerts = build3dWeaponMesh('rocket');
    const rocketWeapBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, rocketWeapBuf);
    gl.bufferData(gl.ARRAY_BUFFER, rocketWeapVerts, gl.STATIC_DRAW);

    const shotgunWeapVerts = build3dWeaponMesh('shotgun');
    const shotgunWeapBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, shotgunWeapBuf);
    gl.bufferData(gl.ARRAY_BUFFER, shotgunWeapVerts, gl.STATIC_DRAW);

    const worldBuf = gl.createBuffer()!;
    const fxBuf = gl.createBuffer()!;
    let worldVertCount = 0;

    let world: OsmWorldData | null = null;
    let streamingChunk = false;
    let disposed = false;

    const player = {
      x: 0,
      y: 0,
      z: 2,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0.08,
      onGround: true,
      bobPhase: 0,
      recoil: 0,
      flash: 0,
      ammo: 25,
    };

    const rockets: Rocket[] = [];
    const explosions: ExplosionFlash[] = [];
    const keys = new Set<string>();

    const uploadWorld = (next: OsmWorldData, preserveVelocity: boolean) => {
      if (disposed) return;
      const prevWorld = world;
      world = next;
      const lm = buildLightMapAndTorches(gl, next, lightMapTex);
      lightMapTex = lm.tex;
      const verts = buildWorldMesh(next, lm.torches);
      worldVertCount = verts.length / VERT_FLOATS;
      gl.bindBuffer(gl.ARRAY_BUFFER, worldBuf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

      if (!preserveVelocity || !prevWorld) {
        player.x = next.spawnX;
        player.y = next.spawnY;
        player.z = next.spawnZ;
        player.yaw = next.spawnCompassRad;
        player.pitch = 0.08;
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
        // Wait briefly on cold deep-link boot until MapLibre mounts
        let activeMap = mapRef.current;
        for (let i = 0; !activeMap && i < 30 && !disposed; i++) {
          await new Promise((r) => setTimeout(r, 75));
          activeMap = mapRef.current;
        }
        if (!activeMap || disposed) return;
        const next = await extractOsmWorld(activeMap, lng, lat, {
          radiusM: 250,
          gridSize: 128,
          maxBuildings: 320,
          targetZoom: 15.6,
        });
        uploadWorld(next, preserveVelocity);
      } finally {
        streamingChunk = false;
      }
    };

    void loadChunkAt(mountCenterRef.current.lng, mountCenterRef.current.lat, false);

    const fireWeapon = () => {
      if (!world || player.recoil > 0.15) return;
      player.recoil = 1;
      player.flash = 1;
      const cy = Math.cos(player.yaw);
      const sy = Math.sin(player.yaw);
      const cp = Math.cos(player.pitch);
      const sp = Math.sin(player.pitch);
      const fx = sy * cp;
      const fy = cy * cp;
      const fz = sp;

      if (weaponRef.current === 'rocket') {
        player.ammo = player.ammo > 1 ? player.ammo - 1 : 25;
        rockets.push({
          x: player.x + fx * 1.2 + cy * 0.25,
          y: player.y + fy * 1.2 - sy * 0.25,
          z: player.z + 1.45 + fz * 1.2,
          vx: fx * 40,
          vy: fy * 40,
          vz: fz * 40,
          ttl: 4.5,
        });
      } else {
        player.ammo = player.ammo > 1 ? player.ammo - 1 : 25;
      }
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
      if (e.code === 'Digit1') {
        e.preventDefault();
        e.stopPropagation();
        setWeapon('rocket');
        return;
      }
      if (e.code === 'Digit2') {
        e.preventDefault();
        e.stopPropagation();
        setWeapon('shotgun');
        return;
      }
      if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyE') {
        fireWeapon();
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
        fireWeapon();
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
            if (b && footZ < b.baseZ + b.height - 0.5) {
              return true;
            }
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
      ctx.fillRect(cx - 7, cy - 2, 5, 4);
      ctx.fillRect(cx + 2, cy - 2, 5, 4);
      ctx.fillRect(cx - 2, cy - 7, 4, 5);
      ctx.fillRect(cx - 2, cy + 2, 4, 5);
      ctx.fillStyle = '#f0ca78';
      ctx.fillRect(cx - 6, cy - 1, 4, 2);
      ctx.fillRect(cx + 2, cy - 1, 4, 2);
      ctx.fillRect(cx - 1, cy - 6, 2, 4);
      ctx.fillRect(cx - 1, cy + 2, 2, 4);
    };

    const appendGlowingCube = (arr: number[], x: number, y: number, z: number, r: number, shade: number) => {
      const x0 = x - r, x1 = x + r, y0 = y - r, y1 = y + r, z0 = z - r, z1 = z + r;
      const pv = (px: number, py: number, pz: number, sh: number) =>
        arr.push(px, py, pz, 0, 0, TEX_EMISSIVE_FLAME, sh, 4);
      // 6 faces
      pv(x0, y0, z0, shade); pv(x1, y0, z0, shade); pv(x1, y0, z1, shade);
      pv(x0, y0, z0, shade); pv(x1, y0, z1, shade); pv(x0, y0, z1, shade);
      pv(x1, y1, z0, shade); pv(x0, y1, z0, shade); pv(x0, y1, z1, shade);
      pv(x1, y1, z0, shade); pv(x0, y1, z1, shade); pv(x1, y1, z1, shade);
      pv(x1, y0, z0, shade); pv(x1, y1, z0, shade); pv(x1, y1, z1, shade);
      pv(x1, y0, z0, shade); pv(x1, y1, z1, shade); pv(x1, y0, z1, shade);
      pv(x0, y1, z0, shade); pv(x0, y0, z0, shade); pv(x0, y0, z1, shade);
      pv(x0, y1, z0, shade); pv(x0, y0, z1, shade); pv(x0, y1, z1, shade);
      pv(x0, y0, z1, shade); pv(x1, y0, z1, shade); pv(x1, y1, z1, shade);
      pv(x0, y0, z1, shade); pv(x1, y1, z1, shade); pv(x0, y1, z1, shade);
    };

    let rafId = 0;
    let lastTime = performance.now();
    let uiTick = 0;
    let syncTick = 0;
    let lastSyncedX = 0;
    let lastSyncedY = 0;
    let lastHudKey = '';
    let cachedHostW = glCanvas.clientWidth || window.innerWidth;
    let cachedHostH = glCanvas.clientHeight || window.innerHeight;
    let lastImgRendering = '';

    const ro = new ResizeObserver(() => {
      cachedHostW = glCanvas.clientWidth || window.innerWidth;
      cachedHostH = glCanvas.clientHeight || window.innerHeight;
    });
    ro.observe(glCanvas);

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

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

          player.z += player.vz * dt;
          const floorZ = getFloorAt(world, player.x, player.y, player.z);
          if (player.z <= floorZ) {
            player.z = floorZ;
            player.vz = 0;
            player.onGround = true;
          } else if (player.onGround && player.z - floorZ < 1.2) {
            player.z = floorZ;
          } else {
            player.onGround = false;
          }
        }

        // Update rockets & rocket-jump splash + fireballs
        for (let i = rockets.length - 1; i >= 0; i--) {
          const r = rockets[i];
          r.x += r.vx * dt;
          r.y += r.vy * dt;
          r.z += r.vz * dt;
          r.ttl -= dt;
          const groundZ = world.sampleRelHeight(r.x, r.y);
          const hit = r.z <= groundZ || isSolidAt(world, r.x, r.y, r.z) || r.ttl <= 0;
          if (hit) {
            const dx = player.x - r.x;
            const dy = player.y - r.y;
            const dz = player.z + 1.0 - r.z;
            const dist = Math.hypot(dx, dy, dz);
            if (dist < 8.5 && !flyRef.current) {
              const force = (1 - dist / 8.5) * 14.5;
              const inv = 1 / Math.max(0.5, dist);
              player.vx += dx * inv * force;
              player.vy += dy * inv * force;
              player.vz += Math.max(4.5, (dz * inv + 0.65) * force);
              player.onGround = false;
            }
            player.flash = Math.max(player.flash, 0.9);
            explosions.push({ x: r.x, y: r.y, z: r.z, life: 1.0 });
            rockets.splice(i, 1);
          }
        }
        for (let i = explosions.length - 1; i >= 0; i--) {
          explosions[i].life -= dt * 2.8;
          if (explosions[i].life <= 0) explosions.splice(i, 1);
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

      const horizSpeed = Math.hypot(player.vx, player.vy);
      if (player.onGround && horizSpeed > 0.6) {
        player.bobPhase += dt * (7.5 + horizSpeed * 0.35);
      }
      player.recoil = Math.max(0, player.recoil - dt * 3.8);
      player.flash = Math.max(0, player.flash - dt * 5.0);

      // Render WebGL Scene
      gl.viewport(0, 0, targetW, targetH);
      gl.clearColor(0.08, 0.06, 0.08, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const tint = getAdapterTint(displayModeRef.current);
      const aspect = targetW / Math.max(1, targetH);

      // Pass 1: Brooding Scrolling Quake 1 Storm Sky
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
      gl.uniform1f(skyLoc.u_time, now * 0.001);
      gl.uniform3fv(skyLoc.u_tint, tint);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 2: 3D Shadow-Mapped & Torch-Lit Quake World + Flying Rockets / Explosions
      if (world && worldVertCount > 0 && lightMapTex) {
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(worldProg);
        const eyeBob = player.onGround ? Math.sin(player.bobPhase) * 0.11 * Math.min(1, horizSpeed / 8) : 0;
        const mvp = buildCameraMatrix(
          player.x,
          player.y,
          player.z + 1.75 + eyeBob,
          player.yaw,
          player.pitch,
          aspect
        );
        gl.uniformMatrix4fv(worldLoc.u_mvp, false, mvp);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.uniform1i(worldLoc.u_atlas, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, lightMapTex);
        gl.uniform1i(worldLoc.u_lightMap, 1);

        // Dynamic light position (active explosion > flying rocket > player muzzle flash)
        let dlx = player.x, dly = player.y, dlz = player.z + 1.6, dli = player.flash * 1.4;
        if (explosions.length > 0) {
          const ex = explosions[explosions.length - 1];
          dlx = ex.x; dly = ex.y; dlz = ex.z; dli = ex.life * 2.8;
        } else if (rockets.length > 0) {
          const rk = rockets[rockets.length - 1];
          dlx = rk.x; dly = rk.y; dlz = rk.z; dli = 1.6;
        }

        gl.uniform1f(worldLoc.u_radiusM, world.radiusM);
        gl.uniform1f(worldLoc.u_time, now * 0.001);
        gl.uniform1f(worldLoc.u_flash, player.flash);
        gl.uniform3f(worldLoc.u_dynLightPos, dlx, dly, dlz);
        gl.uniform1f(worldLoc.u_dynLightIntensity, dli);
        gl.uniform3f(
          worldLoc.u_fogColor,
          0.11 * tint[0],
          0.08 * tint[1],
          0.11 * tint[2]
        );
        gl.uniform3fv(worldLoc.u_tint, tint);

        const stride = VERT_FLOATS * 4;
        const bindWorldAttrs = (buf: WebGLBuffer) => {
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          setActiveAttribs(worldAttribs);
          if (worldLoc.a_pos >= 0) gl.vertexAttribPointer(worldLoc.a_pos, 3, gl.FLOAT, false, stride, 0);
          if (worldLoc.a_uv >= 0) gl.vertexAttribPointer(worldLoc.a_uv, 2, gl.FLOAT, false, stride, 12);
          if (worldLoc.a_tex >= 0) gl.vertexAttribPointer(worldLoc.a_tex, 1, gl.FLOAT, false, stride, 20);
          if (worldLoc.a_shade >= 0) gl.vertexAttribPointer(worldLoc.a_shade, 1, gl.FLOAT, false, stride, 24);
          if (worldLoc.a_relH >= 0) gl.vertexAttribPointer(worldLoc.a_relH, 1, gl.FLOAT, false, stride, 28);
        };

        bindWorldAttrs(worldBuf);
        gl.drawArrays(gl.TRIANGLES, 0, worldVertCount);

        // Flying glowing rockets + fireball explosions
        if (rockets.length > 0 || explosions.length > 0) {
          const fxVerts: number[] = [];
          for (const rk of rockets) {
            appendGlowingCube(fxVerts, rk.x, rk.y, rk.z, 0.32, 0.95);
          }
          for (const ex of explosions) {
            appendGlowingCube(fxVerts, ex.x, ex.y, ex.z, 0.8 + (1 - ex.life) * 2.8, ex.life);
          }
          if (fxVerts.length > 0) {
            gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(fxVerts), gl.DYNAMIC_DRAW);
            bindWorldAttrs(fxBuf);
            gl.drawArrays(gl.TRIANGLES, 0, fxVerts.length / VERT_FLOATS);
          }
        }
      }

      // Pass 3: Real Lit 3D WebGL Weapon Viewmodel
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(weapProg);
      const weapProj = writePerspective(SCRATCH_PROJ, (62 * Math.PI) / 180, aspect, 0.05, 10);
      const bobScale = Math.min(1, horizSpeed / 8);
      const wx = Math.cos(player.bobPhase * 0.5) * 0.018 * bobScale;
      const wy = -Math.abs(Math.sin(player.bobPhase * 0.5)) * 0.014 * bobScale - player.recoil * 0.035;
      const wz = player.recoil * 0.14;
      gl.uniformMatrix4fv(weapLoc.u_proj, false, weapProj);
      gl.uniform3f(weapLoc.u_offset, wx, wy, wz);
      gl.uniform1f(weapLoc.u_flash, player.flash);
      gl.uniform1f(weapLoc.u_ambient, 0.45);
      gl.uniform3fv(weapLoc.u_tint, tint);

      const isRocket = weaponRef.current === 'rocket';
      const wBuf = isRocket ? rocketWeapBuf : shotgunWeapBuf;
      const wCount = (isRocket ? rocketWeapVerts.length : shotgunWeapVerts.length) / 9;
      gl.bindBuffer(gl.ARRAY_BUFFER, wBuf);
      setActiveAttribs(weapAttribs);
      if (weapLoc.a_pos >= 0) gl.vertexAttribPointer(weapLoc.a_pos, 3, gl.FLOAT, false, 36, 0);
      if (weapLoc.a_norm >= 0) gl.vertexAttribPointer(weapLoc.a_norm, 3, gl.FLOAT, false, 36, 12);
      if (weapLoc.a_col >= 0) gl.vertexAttribPointer(weapLoc.a_col, 3, gl.FLOAT, false, 36, 24);
      gl.drawArrays(gl.TRIANGLES, 0, wCount);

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
        const nextKey = `${nextSpeed}|${nextElev}|${nextHdg}|${player.ammo}|${world.buildings.length}|${lat.toFixed(4)}|${lng.toFixed(4)}|${nearestLabel}`;
        if (nextKey !== lastHudKey) {
          lastHudKey = nextKey;
          setHudStats({
            speedUps: nextSpeed,
            elevM: nextElev,
            heading: nextHdg,
            ammo: player.ammo,
            buildings: world.buildings.length,
            lat,
            lng,
            place: nearestLabel,
          });
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      disposed = true;
      ro.disconnect();
      window.cancelAnimationFrame(rafId);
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
      gl.deleteBuffer(fxBuf);
      gl.deleteBuffer(skyBuf);
      gl.deleteBuffer(rocketWeapBuf);
      gl.deleteBuffer(shotgunWeapBuf);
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
          <button
            type="button"
            className="game-btn"
            onClick={() => setWeapon((w) => (w === 'rocket' ? 'shotgun' : 'rocket'))}
          >
            {weapon === 'rocket' ? '1:ROCKET' : '2:SHOTGUN'}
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

      <TouchGamePad
        onKeyState={(code, down) => {
          window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
        }}
        actions={[
          { label: 'FIRE', code: 'KeyE' },
          { label: 'JUMP', code: 'Space' },
          { label: 'FLY', code: 'KeyF' },
        ]}
      />

      <div className="quake-sbar" aria-label="3D FPS status bar">
        <div className="quake-sbar-cell">
          <span className="quake-sbar-num">100</span>
          <span className="quake-sbar-lbl">HEALTH</span>
        </div>
        <div className="quake-sbar-cell">
          <span className="quake-sbar-num">{hudStats.ammo}</span>
          <span className="quake-sbar-lbl">{weapon === 'rocket' ? 'ROCKETS' : 'SHELLS'}</span>
        </div>
        <div className="quake-sbar-cell">
          <span className="quake-sbar-num">{hudStats.speedUps}</span>
          <span className="quake-sbar-lbl">UPS</span>
        </div>
        <div className="quake-sbar-cell">
          <span className="quake-sbar-num">{hudStats.elevM}m</span>
          <span className="quake-sbar-lbl">ELEV</span>
        </div>
        <div className="quake-sbar-cell">
          <span className="quake-sbar-num">{String(hudStats.heading).padStart(3, '0')}°</span>
          <span className="quake-sbar-lbl">HDG</span>
        </div>
        <div className="quake-sbar-coords">
          {hudStats.lat.toFixed(4)}, {hudStats.lng.toFixed(4)} · {hudStats.buildings} BLDG
        </div>
      </div>
    </div>
  );
}
