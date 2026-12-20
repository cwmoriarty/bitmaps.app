import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { getNativePixelRatio, getPixelGrid } from '../lib/mapStyles';
import {
  extractOsmWorld,
  SURFACE_HIGHWAY,
  SURFACE_PARK,
  SURFACE_ROAD_MAJOR,
  SURFACE_ROAD_MINOR,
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
const TEX_ROOF = 4;
const TEX_ROAD = 5;
const TEX_MOSS = 6;
const TEX_WATER = 7;

const VS_SRC = `
attribute vec3 a_pos;
attribute vec2 a_uv;
attribute float a_tex;
attribute float a_shade;
uniform mat4 u_mvp;
varying vec2 v_uv;
varying float v_tex;
varying float v_shade;
varying float v_dist;
void main() {
  vec4 clip = u_mvp * vec4(a_pos, 1.0);
  gl_Position = clip;
  v_uv = a_uv;
  v_tex = a_tex;
  v_shade = a_shade;
  v_dist = clip.w;
}
`;

const FS_SRC = `
precision mediump float;
uniform sampler2D u_atlas;
uniform float u_time;
uniform float u_flash;
uniform vec3 u_fogColor;
uniform vec3 u_tint;
varying vec2 v_uv;
varying float v_tex;
varying float v_shade;
varying float v_dist;
void main() {
  float slot = floor(v_tex + 0.5);
  vec2 uv = v_uv;
  if (slot > 6.5) {
    // Quake *water warp ripple
    uv.x += sin(uv.y * 6.2831 + u_time * 2.6) * 0.08;
    uv.y += cos(uv.x * 6.2831 + u_time * 2.1) * 0.08;
  }
  vec2 tiled = fract(uv);
  // Inset slightly inside each 64x64 atlas tile to avoid bleed across slots
  vec2 atlasUv = vec2((slot + 0.015 + tiled.x * 0.97) / 8.0, 0.015 + tiled.y * 0.97);
  vec3 col = texture2D(u_atlas, atlasUv).rgb;
  // Quake warm-ochre vertex shading + muzzle/explosion flash
  float light = clamp(v_shade + u_flash * 0.45, 0.16, 1.45);
  col *= light;
  col *= u_tint;
  // Quake earthy distance fog
  float fog = clamp((v_dist - 45.0) / 215.0, 0.0, 1.0);
  col = mix(col, u_fogColor, fog * fog);
  gl_FragColor = vec4(col, 1.0);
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
  float u = v_ndc.x * 0.35 + u_yaw * 0.3183;
  float v = 0.5 - (v_ndc.y * 0.45 + u_pitch * 0.55);
  // Dual-layer scrolling Quake clouds
  vec2 uvBack = vec2(0.5 + fract(u + u_time * 0.012) * 0.5, fract(v + u_time * 0.006));
  vec2 uvFore = vec2(fract(u * 1.35 + u_time * 0.028) * 0.5, fract(v * 1.2 + u_time * 0.014));
  vec3 back = texture2D(u_sky, uvBack).rgb;
  vec3 fore = texture2D(u_sky, uvFore).rgb;
  float foreMask = step(0.03, fore.r + fore.g + fore.b);
  vec3 col = mix(back, fore * 1.15, foreMask * 0.85) * u_tint;
  // Horizon haze blend
  float horizon = clamp(1.0 - abs(v_ndc.y + u_pitch * 1.15) * 1.6, 0.0, 1.0);
  col = mix(col, vec3(0.24, 0.19, 0.17) * u_tint, horizon * 0.55);
  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  return p;
}

function buildAtlasTexture(gl: WebGLRenderingContext, textures: readonly ProceduralTexture[]): WebGLTexture {
  const w = 64 * textures.length;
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
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function buildSkyTexture(gl: WebGLRenderingContext, sky: ProceduralTexture): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sky.width, sky.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, sky.rgba);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

function mat4Perspective(fovY: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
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

  // Forward vector in (East, North, Up)
  const fx = sy * cp;
  const fy = cy * cp;
  const fz = sp;

  // Right = normalize(Forward x WorldUp(0,0,1)) = (cy, -sy, 0)
  const rx = cy;
  const ry = -sy;
  const rz = 0;

  // Camera Up = Right x Forward
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  const view = new Float32Array(16);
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

  const proj = mat4Perspective((72 * Math.PI) / 180, aspect, 0.35, 340);
  return mat4Multiply(proj, view);
}

/**
 * Packs OsmWorldData (terrain mesh + extruded OSM buildings) into an interleaved WebGL vertex buffer:
 * [x, y, z, u, v, texSlot, shade] (7 floats per vertex).
 */
function buildWorldMesh(world: OsmWorldData): Float32Array {
  const floats: number[] = [];
  const pushVert = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    tex: number,
    shade: number
  ) => {
    floats.push(x, y, z, u, v, tex, shade);
  };

  // 1. Continuous DEM Terrain Mesh (stepped 2x2 from 128x128 grid -> 64x64 quads = 8,192 tris)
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
          : surf === SURFACE_ROAD_MINOR || surf === SURFACE_ROAD_MAJOR || surf === SURFACE_HIGHWAY
            ? TEX_ROAD
            : surf === SURFACE_PARK
              ? TEX_MOSS
              : TEX_MOSS;

      const z00 = world.sampleRelHeight(x0, y0);
      const z10 = world.sampleRelHeight(x1, y0);
      const z01 = world.sampleRelHeight(x0, y1);
      const z11 = world.sampleRelHeight(x1, y1);

      // Sunlit NW terrain normal lighting
      const dzx = (z10 - z00) / stepM;
      const dzy = (z00 - z01) / stepM;
      const nLen = Math.hypot(dzx, dzy, 1);
      const dot = (-dzx * -0.55 - dzy * 0.45 + 0.7) / nLen;
      const roadBoost = surf === SURFACE_HIGHWAY ? 1.08 : surf === SURFACE_ROAD_MAJOR ? 1.0 : 0.88;
      const shade = Math.max(0.45, Math.min(1.2, (0.55 + dot * 0.55) * roadBoost));

      const u0 = x0 * 0.22;
      const u1 = x1 * 0.22;
      const v0 = y0 * 0.22;
      const v1 = y1 * 0.22;

      pushVert(x0, y0, z00, u0, v0, tex, shade);
      pushVert(x0, y1, z01, u0, v1, tex, shade);
      pushVert(x1, y0, z10, u1, v0, tex, shade);

      pushVert(x1, y0, z10, u1, v0, tex, shade);
      pushVert(x0, y1, z01, u0, v1, tex, shade);
      pushVert(x1, y1, z11, u1, v1, tex, shade);
    }
  }

  // 2. Extruded OSM Buildings with Quake 1 wall masonry / Slipgate metal / gothic windows + roofs
  const sunX = 0.58;
  const sunY = 0.48;
  for (const b of world.buildings) {
    const ring = b.ring;
    const n = ring.length;
    if (n < 3) continue;
    const zBot = b.baseZ - 6; // Bury foundation into hills
    const zTop = b.baseZ + b.height;
    const wallTex = b.texIndex & 3; // TEX_STONE..TEX_RUST

    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % n];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 0.4) continue;

      // Wall outward directional Quake lighting
      const nx = dy / len;
      const ny = -dx / len;
      const ndot = Math.abs(nx * sunX + ny * sunY);
      const shade = 0.52 + ndot * 0.58;

      const uSpan = len / 4.2;
      const vSpan = (zTop - zBot) / 4.2;

      pushVert(x0, y0, zBot, 0, vSpan, wallTex, shade * 0.72);
      pushVert(x1, y1, zBot, uSpan, vSpan, wallTex, shade * 0.72);
      pushVert(x0, y0, zTop, 0, 0, wallTex, shade * 1.1);

      pushVert(x1, y1, zBot, uSpan, vSpan, wallTex, shade * 0.72);
      pushVert(x1, y1, zTop, uSpan, 0, wallTex, shade * 1.1);
      pushVert(x0, y0, zTop, 0, 0, wallTex, shade * 1.1);
    }

    // Roof cap (centroid fan — fast & solid for convex/near-convex urban footprints)
    const roofShade = 0.96;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % n];
      pushVert(b.cx, b.cy, zTop, b.cx * 0.2, b.cy * 0.2, TEX_ROOF, roofShade);
      pushVert(x0, y0, zTop, x0 * 0.2, y0 * 0.2, TEX_ROOF, roofShade);
      pushVert(x1, y1, zTop, x1 * 0.2, y1 * 0.2, TEX_ROOF, roofShade);
    }
  }

  return new Float32Array(floats);
}

function getAdapterTint(displayMode: DisplayMode): [number, number, number] {
  switch (displayMode) {
    case 'mono':
      return [0.32, 1.0, 0.35];
    case 'amber':
      return [1.0, 0.68, 0.14];
    case 'plasma':
      return [1.0, 0.42, 0.16];
    case 'stnlcd':
      return [0.76, 0.92, 0.35];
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
  const [pointerLocked, setPointerLocked] = useState(false);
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

  // Capture mount center & sync callback in refs so walking updates to App mapCenter never tear down WebGL
  const mountCenterRef = useRef(initialCenter);
  const onSyncCenterRef = useRef(onSyncCenter);
  onSyncCenterRef.current = onSyncCenter;

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const hudCanvas = hudCanvasRef.current;
    const map = mapRef.current;
    if (!glCanvas || !hudCanvas || !map) return;

    const gl = glCanvas.getContext('webgl', { antialias: false, alpha: false });
    const hudCtx = hudCanvas.getContext('2d');
    if (!gl || !hudCtx) return;

    const pack = getQuakeTexturePack();
    const worldProg = linkProgram(gl, VS_SRC, FS_SRC);
    const skyProg = linkProgram(gl, SKY_VS, SKY_FS);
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

    const skyBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]),
      gl.STATIC_DRAW
    );

    const worldBuf = gl.createBuffer()!;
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
      pitch: 0,
      onGround: true,
      bobPhase: 0,
      recoil: 0,
      flash: 0,
      ammo: 25,
    };

    const rockets: Rocket[] = [];
    const keys = new Set<string>();

    const uploadWorld = (next: OsmWorldData, preserveVelocity: boolean) => {
      if (disposed) return;
      const prevWorld = world;
      world = next;
      const verts = buildWorldMesh(next);
      worldVertCount = verts.length / 7;
      gl.bindBuffer(gl.ARRAY_BUFFER, worldBuf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

      if (!preserveVelocity || !prevWorld) {
        player.x = next.spawnX;
        player.y = next.spawnY;
        player.z = next.spawnZ;
        player.yaw = next.spawnCompassRad;
        player.pitch = 0.05;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
      } else {
        // Seamlessly rebase player position into the newly streamed chunk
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
        const next = await extractOsmWorld(map, lng, lat, {
          radiusM: 250,
          gridSize: 128,
          maxBuildings: 320,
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
          x: player.x + fx * 1.1,
          y: player.y + fy * 1.1,
          z: player.z + 1.45 + fz * 1.1,
          vx: fx * 42,
          vy: fy * 42,
          vz: fz * 42,
          ttl: 4.5,
        });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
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

    let draggingLook = false;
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

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      draggingLook = true;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      if (document.pointerLockElement !== glCanvas) {
        glCanvas.requestPointerLock?.();
      } else {
        fireWeapon();
      }
    };

    const onMouseUp = () => {
      draggingLook = false;
    };

    const onPointerLockChange = () => {
      setPointerLocked(document.pointerLockElement === glCanvas);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    glCanvas.addEventListener('mousedown', onMouseDown);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    // Building AABB + grid solid check (allows climbing roofs if player z >= roof)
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

    let rafId = 0;
    let lastTime = performance.now();
    let uiTick = 0;
    let syncTick = 0;

    const drawWeaponOverlay = (
      ctx: CanvasRenderingContext2D,
      cw: number,
      ch: number,
      bobX: number,
      bobY: number,
      recoil: number,
      flash: number,
      activeWeapon: 'rocket' | 'shotgun'
    ) => {
      ctx.clearRect(0, 0, cw, ch);
      // Center Quake crosshair
      const cx = Math.floor(cw / 2);
      const cy = Math.floor(ch / 2);
      ctx.fillStyle = '#18120c';
      ctx.fillRect(cx - 7, cy - 2, 5, 4);
      ctx.fillRect(cx + 2, cy - 2, 5, 4);
      ctx.fillRect(cx - 2, cy - 7, 4, 5);
      ctx.fillRect(cx - 2, cy + 2, 4, 5);
      ctx.fillStyle = '#f2cc78';
      ctx.fillRect(cx - 6, cy - 1, 4, 2);
      ctx.fillRect(cx + 2, cy - 1, 4, 2);
      ctx.fillRect(cx - 1, cy - 6, 2, 4);
      ctx.fillRect(cx - 1, cy + 2, 2, 4);

      const s = Math.max(0.85, Math.min(1.65, ch / 620));
      const bx = cx + Math.round(bobX * s);
      const by = ch - 44 + Math.round((bobY + recoil * 28) * s);

      // Explosive starburst muzzle flash
      if (flash > 0.25) {
        const f = Math.min(1, (flash - 0.25) * 1.4);
        ctx.save();
        ctx.translate(bx, by - 148 * s);
        ctx.fillStyle = `rgba(255, 138, 36, ${f * 0.85})`;
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          const r = (i % 2 === 0 ? 52 : 22) * f * s;
          if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
          else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = `rgba(255, 244, 170, ${f})`;
        ctx.beginPath();
        ctx.arc(0, 0, 20 * f * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Centered chunky low-poly 1996 Quake weapon viewmodel
      ctx.save();
      if (activeWeapon === 'rocket') {
        // Perspective-foreshortened Quake Rocket Launcher
        // Outer dark cast-iron silhouette
        ctx.fillStyle = '#1e1a16';
        ctx.beginPath();
        ctx.moveTo(bx - 52 * s, by + 6 * s);
        ctx.lineTo(bx - 26 * s, by - 142 * s);
        ctx.lineTo(bx + 26 * s, by - 142 * s);
        ctx.lineTo(bx + 52 * s, by + 6 * s);
        ctx.closePath();
        ctx.fill();

        // Main gunmetal barrel faces (left dark, center-left lit ridge, right shaded)
        ctx.fillStyle = '#3f3830';
        ctx.beginPath();
        ctx.moveTo(bx - 46 * s, by + 4 * s);
        ctx.lineTo(bx - 22 * s, by - 138 * s);
        ctx.lineTo(bx - 7 * s, by - 138 * s);
        ctx.lineTo(bx - 16 * s, by + 4 * s);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#6c6052';
        ctx.beginPath();
        ctx.moveTo(bx - 16 * s, by + 4 * s);
        ctx.lineTo(bx - 7 * s, by - 138 * s);
        ctx.lineTo(bx + 9 * s, by - 138 * s);
        ctx.lineTo(bx + 18 * s, by + 4 * s);
        ctx.closePath();
        ctx.fill();

        // Crisp specular top highlight strip
        ctx.fillStyle = '#928371';
        ctx.beginPath();
        ctx.moveTo(bx - 9 * s, by + 4 * s);
        ctx.lineTo(bx - 3 * s, by - 136 * s);
        ctx.lineTo(bx + 3 * s, by - 136 * s);
        ctx.lineTo(bx + 5 * s, by + 4 * s);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#302a24';
        ctx.beginPath();
        ctx.moveTo(bx + 18 * s, by + 4 * s);
        ctx.lineTo(bx + 9 * s, by - 138 * s);
        ctx.lineTo(bx + 22 * s, by - 138 * s);
        ctx.lineTo(bx + 46 * s, by + 4 * s);
        ctx.closePath();
        ctx.fill();

        // Flared muzzle collar + recessed dark bore
        ctx.fillStyle = '#4e4438';
        ctx.fillRect(bx - 27 * s, by - 146 * s, 54 * s, 14 * s);
        ctx.fillStyle = '#120f0c';
        ctx.fillRect(bx - 15 * s, by - 144 * s, 30 * s, 10 * s);
        // Front iron sight fin
        ctx.fillStyle = '#c88c42';
        ctx.fillRect(bx - 3 * s, by - 160 * s, 6 * s, 16 * s);
        ctx.fillStyle = '#f2c874';
        ctx.fillRect(bx - 1 * s, by - 158 * s, 2 * s, 12 * s);

        // Hammered bronze clamp bands + rivets
        const drawBand = (yOff: number, halfW: number, h: number) => {
          ctx.fillStyle = '#73441e';
          ctx.fillRect(bx - halfW * s, by - yOff * s, halfW * 2 * s, h * s);
          ctx.fillStyle = '#b47232';
          ctx.fillRect(bx - (halfW - 4) * s, by - yOff * s, (halfW * 2 - 8) * s, (h * 0.45) * s);
          ctx.fillStyle = '#e0aa58';
          ctx.fillRect(bx - (halfW - 8) * s, by - (yOff - 2) * s, 4 * s, 4 * s);
          ctx.fillRect(bx + (halfW - 12) * s, by - (yOff - 2) * s, 4 * s, 4 * s);
        };
        drawBand(104, 34, 12);
        drawBand(60, 42, 14);
        drawBand(22, 48, 12);
      } else {
        // Quake Double-Barrel Shotgun (perspective tapered twin steel barrels + mahogany stock)
        const drawBarrel = (xOffTop: number, xOffBot: number) => {
          ctx.fillStyle = '#1d1c1b';
          ctx.beginPath();
          ctx.moveTo(bx + (xOffBot - 18) * s, by - 28 * s);
          ctx.lineTo(bx + (xOffTop - 11) * s, by - 154 * s);
          ctx.lineTo(bx + (xOffTop + 11) * s, by - 154 * s);
          ctx.lineTo(bx + (xOffBot + 18) * s, by - 28 * s);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#5c5854';
          ctx.beginPath();
          ctx.moveTo(bx + (xOffBot - 11) * s, by - 28 * s);
          ctx.lineTo(bx + (xOffTop - 6) * s, by - 152 * s);
          ctx.lineTo(bx + (xOffTop + 5) * s, by - 152 * s);
          ctx.lineTo(bx + (xOffBot + 8) * s, by - 28 * s);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#8e8880';
          ctx.beginPath();
          ctx.moveTo(bx + (xOffBot - 4) * s, by - 28 * s);
          ctx.lineTo(bx + (xOffTop - 2) * s, by - 152 * s);
          ctx.lineTo(bx + (xOffTop + 2) * s, by - 152 * s);
          ctx.lineTo(bx + (xOffBot + 1) * s, by - 28 * s);
          ctx.closePath();
          ctx.fill();
        };
        drawBarrel(-12, -19);
        drawBarrel(12, 19);

        // Brass sight bead between twin barrels
        ctx.fillStyle = '#e8c468';
        ctx.fillRect(bx - 2 * s, by - 159 * s, 4 * s, 6 * s);

        // Checkered walnut forend & stock
        ctx.fillStyle = '#4a2b14';
        ctx.beginPath();
        ctx.moveTo(bx - 48 * s, by + 6 * s);
        ctx.lineTo(bx - 36 * s, by - 46 * s);
        ctx.lineTo(bx + 36 * s, by - 46 * s);
        ctx.lineTo(bx + 48 * s, by + 6 * s);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#7d4b24';
        ctx.beginPath();
        ctx.moveTo(bx - 24 * s, by + 4 * s);
        ctx.lineTo(bx - 16 * s, by - 44 * s);
        ctx.lineTo(bx + 14 * s, by - 44 * s);
        ctx.lineTo(bx + 20 * s, by + 4 * s);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const hostW = glCanvas.clientWidth || window.innerWidth;
      const hostH = glCanvas.clientHeight || window.innerHeight;
      const isNative = resolutionModeRef.current === 'native';
      const grid = getPixelGrid(displayModeRef.current, resolutionModeRef.current, 'quakefps');
      const dpr = isNative ? getNativePixelRatio() : 1 / grid.x;
      const targetW = Math.max(160, Math.round(hostW * dpr));
      const targetH = Math.max(100, Math.round(hostH * dpr));

      if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
        glCanvas.width = targetW;
        glCanvas.height = targetH;
      }
      if (hudCanvas.width !== hostW || hudCanvas.height !== hostH) {
        hudCanvas.width = hostW;
        hudCanvas.height = hostH;
      }

      // Keyboard turn fallback
      if (keys.has('ArrowLeft')) player.yaw = (player.yaw - 2.1 * dt + Math.PI * 2) % (Math.PI * 2);
      if (keys.has('ArrowRight')) player.yaw = (player.yaw + 2.1 * dt + Math.PI * 2) % (Math.PI * 2);

      // Quake 1 movement vectors (X = East, Y = North)
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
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

      const maxSpeed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 18.5 : 11.5; // ~320 Quake ups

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
          // Ground friction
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
            // PM_Accelerate
            const curSpeed = player.vx * wishX + player.vy * wishY;
            const addSpeed = maxSpeed - curSpeed;
            if (addSpeed > 0 && wishLen > 0) {
              const accel = Math.min(addSpeed, 10.5 * maxSpeed * dt);
              player.vx += accel * wishX;
              player.vy += accel * wishY;
            }
            if (keys.has('Space')) {
              player.vz = 8.4; // Classic Quake 270 ups jump
              player.onGround = false;
            }
          } else {
            // Authentic Quake PM_AirAccelerate (enables bunnyhopping & air-strafing!)
            const wishAirSpd = Math.min(maxSpeed, 2.4);
            const curSpeed = player.vx * wishX + player.vy * wishY;
            const addSpeed = wishAirSpd - curSpeed;
            if (addSpeed > 0 && wishLen > 0) {
              const accel = Math.min(addSpeed, 24.0 * maxSpeed * dt);
              player.vx += accel * wishX;
              player.vy += accel * wishY;
            }
            player.vz -= 22.5 * dt; // sv_gravity 800
          }

          // Slide collision against buildings along X and Y independently
          const nx = player.x + player.vx * dt;
          if (!isSolidAt(world, nx, player.y, player.z)) {
            player.x = nx;
          } else {
            player.vx = 0;
          }
          const ny = player.y + player.vy * dt;
          if (!isSolidAt(world, player.x, ny, player.z)) {
            player.y = ny;
          } else {
            player.vy = 0;
          }

          player.z += player.vz * dt;
          const floorZ = getFloorAt(world, player.x, player.y, player.z);
          if (player.z <= floorZ) {
            player.z = floorZ;
            player.vz = 0;
            player.onGround = true;
          } else if (player.onGround && player.z - floorZ < 1.2) {
            // Smooth stair / slope downhill hug
            player.z = floorZ;
          } else {
            player.onGround = false;
          }
        }

        // Update rockets & rocket-jump splash impulse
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
            rockets.splice(i, 1);
          }
        }

        // Continuously stream new OSM + DEM chunk when approaching chunk edge (>145m from origin)
        if (!streamingChunk && Math.hypot(player.x, player.y) > 145) {
          const [lng, lat] = world.localToLngLat(player.x, player.y);
          void loadChunkAt(lng, lat, true);
        }

        syncTick += dt;
        if (syncTick > 1.0) {
          syncTick = 0;
          const [lng, lat] = world.localToLngLat(player.x, player.y);
          onSyncCenterRef.current({ lng, lat });
        }
      }

      const horizSpeed = Math.hypot(player.vx, player.vy);
      if (player.onGround && horizSpeed > 0.6) {
        player.bobPhase += dt * (7.5 + horizSpeed * 0.35);
      }
      player.recoil = Math.max(0, player.recoil - dt * 3.8);
      player.flash = Math.max(0, player.flash - dt * 5.2);

      // Render WebGL Scene
      gl.viewport(0, 0, targetW, targetH);
      gl.clearColor(0.18, 0.14, 0.13, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const tint = getAdapterTint(displayModeRef.current);

      // Pass 1: Scrolling Quake Sky
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(skyProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
      const skyPosLoc = gl.getAttribLocation(skyProg, 'a_ndc');
      gl.enableVertexAttribArray(skyPosLoc);
      gl.vertexAttribPointer(skyPosLoc, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, skyTex);
      gl.uniform1i(gl.getUniformLocation(skyProg, 'u_sky'), 0);
      gl.uniform1f(gl.getUniformLocation(skyProg, 'u_yaw'), player.yaw);
      gl.uniform1f(gl.getUniformLocation(skyProg, 'u_pitch'), player.pitch);
      gl.uniform1f(gl.getUniformLocation(skyProg, 'u_time'), now * 0.001);
      gl.uniform3fv(gl.getUniformLocation(skyProg, 'u_tint'), tint);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 2: 3D DEM Terrain + Quake-Textured OSM Buildings
      if (worldVertCount > 0) {
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(worldProg);
        const eyeBob = player.onGround ? Math.sin(player.bobPhase) * 0.11 * Math.min(1, horizSpeed / 8) : 0;
        const mvp = buildCameraMatrix(
          player.x,
          player.y,
          player.z + 1.75 + eyeBob,
          player.yaw,
          player.pitch,
          targetW / Math.max(1, targetH)
        );
        gl.uniformMatrix4fv(gl.getUniformLocation(worldProg, 'u_mvp'), false, mvp);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.uniform1i(gl.getUniformLocation(worldProg, 'u_atlas'), 0);
        gl.uniform1f(gl.getUniformLocation(worldProg, 'u_time'), now * 0.001);
        gl.uniform1f(gl.getUniformLocation(worldProg, 'u_flash'), player.flash);
        gl.uniform3f(
          gl.getUniformLocation(worldProg, 'u_fogColor'),
          0.22 * tint[0],
          0.17 * tint[1],
          0.15 * tint[2]
        );
        gl.uniform3fv(gl.getUniformLocation(worldProg, 'u_tint'), tint);

        gl.bindBuffer(gl.ARRAY_BUFFER, worldBuf);
        const stride = 7 * 4;
        const aPos = gl.getAttribLocation(worldProg, 'a_pos');
        const aUv = gl.getAttribLocation(worldProg, 'a_uv');
        const aTex = gl.getAttribLocation(worldProg, 'a_tex');
        const aShade = gl.getAttribLocation(worldProg, 'a_shade');
        gl.enableVertexAttribArray(aPos);
        gl.enableVertexAttribArray(aUv);
        gl.enableVertexAttribArray(aTex);
        gl.enableVertexAttribArray(aShade);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
        gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 12);
        gl.vertexAttribPointer(aTex, 1, gl.FLOAT, false, stride, 20);
        gl.vertexAttribPointer(aShade, 1, gl.FLOAT, false, stride, 24);
        gl.drawArrays(gl.TRIANGLES, 0, worldVertCount);
      }

      // Pass 3: Crosshair & Quake Weapon Viewmodel
      drawWeaponOverlay(
        hudCtx,
        hostW,
        hostH,
        Math.cos(player.bobPhase * 0.5) * 9 * Math.min(1, horizSpeed / 8),
        Math.abs(Math.sin(player.bobPhase * 0.5)) * 7 * Math.min(1, horizSpeed / 8),
        player.recoil,
        player.flash,
        weaponRef.current
      );

      uiTick += dt;
      if (uiTick > 0.1 && world) {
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
        setHudStats({
          speedUps: Math.round(horizSpeed * 28),
          elevM: Math.round(world.baseElev + player.z),
          heading: Math.round(((player.yaw * 180) / Math.PI + 360) % 360),
          ammo: player.ammo,
          buildings: world.buildings.length,
          lat,
          lng,
          place: nearestLabel,
        });
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      glCanvas.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      if (document.pointerLockElement === glCanvas) {
        document.exitPointerLock?.();
      }
      gl.deleteTexture(atlasTex);
      gl.deleteTexture(skyTex);
      gl.deleteBuffer(worldBuf);
      gl.deleteBuffer(skyBuf);
      gl.deleteProgram(worldProg);
      gl.deleteProgram(skyProg);
    };
  }, [mapRef]);

  return (
    <div className="game-mode-root quake-fps-root">
      <canvas ref={glCanvasRef} className="game-mode-canvas" />
      <canvas ref={hudCanvasRef} className="game-mode-overlay" />

      <div className="game-top-bar">
        <div className="game-top-title">
          QUAKE FPS // LIVE OSM+3DEP
          {hudStats.place ? ` · ${hudStats.place.toUpperCase()}` : ''}
        </div>
        <div className="game-top-actions">
          <button
            type="button"
            className={`btn btn-sm ${flyMode ? 'btn-primary' : ''}`}
            onClick={() => setFlyMode((v) => !v)}
          >
            {flyMode ? 'FLY: ON' : 'FLY: OFF'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setWeapon((w) => (w === 'rocket' ? 'shotgun' : 'rocket'))}
          >
            {weapon === 'rocket' ? '1:ROCKET' : '2:SHOTGUN'}
          </button>
          <button type="button" className="btn btn-sm" onClick={onOpenDrawer}>
            MENU
          </button>
          <button type="button" className="btn btn-sm" onClick={onExit}>
            EXIT
          </button>
        </div>
      </div>

      {loading && <div className="game-center-banner">BUILDING OSM + DEM TERRAIN...</div>}
      {!loading && !pointerLocked && (
        <div className="game-hint-banner">
          CLICK VIEW FOR MOUSELOOK · WASD MOVE · SPACE JUMP · CLICK FIRE · F FLY
        </div>
      )}

      <div className="quake-sbar" aria-label="Quake status bar">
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
