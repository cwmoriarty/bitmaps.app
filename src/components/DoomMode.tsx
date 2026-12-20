import { useCallback, useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { DisplayMode, ResolutionMode } from '../types/map';
import {
  ensureMapTilesReady,
  extractOsmWorld,
  SURFACE_HIGHWAY,
  SURFACE_PARK,
  SURFACE_ROAD_MAJOR,
  SURFACE_ROAD_MINOR,
  SURFACE_WATER,
  type OsmWorldData,
} from '../lib/osmWorld';
import { getDoomTexturePack } from '../lib/quakeTextures';

interface DoomModeProps {
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  initialCenter: { lng: number; lat: number };
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  onExit: () => void;
  onOpenMenu: () => void;
  onMoveCenter?: (lng: number, lat: number, bearing: number) => void;
}

interface SectorGrid {
  size: number;
  radiusM: number;
  cellM: number;
  floorH: Float32Array;
  wallTopH: Float32Array;
  wallTex: Uint8Array;
  surf: Uint8Array;
}

function buildSectorGrid(world: OsmWorldData): SectorGrid {
  const size = world.gridSize;
  const count = size * size;
  const floorH = new Float32Array(count);
  const wallTopH = new Float32Array(count);
  const wallTex = new Uint8Array(count);
  const surf = world.surfaceGrid;

  for (let i = 0; i < count; i++) {
    // Quantize Terrarium DEM height into classic 1993 Doom 0.75m sector steps
    const stepH = Math.round(world.relHeightGrid[i] / 0.75) * 0.75;
    floorH[i] = stepH;
    const bIdx = world.buildingGrid[i];
    if (bIdx > 0) {
      const b = world.buildings[bIdx - 1];
      wallTopH[i] = stepH + Math.max(4.5, Math.min(36, b ? b.height : 10));
      wallTex[i] = b ? (b.texIndex & 3) : 0;
    } else {
      wallTopH[i] = stepH;
      wallTex[i] = 255;
    }
  }

  return {
    size,
    radiusM: world.radiusM,
    cellM: world.cellM,
    floorH,
    wallTopH,
    wallTex,
    surf,
  };
}

function worldToGrid(s: SectorGrid, x: number, y: number): [number, number] {
  const gx = Math.floor(((x + s.radiusM) / (s.radiusM * 2)) * s.size);
  const gy = Math.floor(((s.radiusM - y) / (s.radiusM * 2)) * s.size);
  return [
    Math.max(0, Math.min(s.size - 1, gx)),
    Math.max(0, Math.min(s.size - 1, gy)),
  ];
}

export function DoomMode({
  mapRef,
  initialCenter,
  resolutionMode,
  onExit,
  onOpenMenu,
  onMoveCenter,
}: DoomModeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<OsmWorldData | null>(null);
  const sectorRef = useRef<SectorGrid | null>(null);
  const streamingRef = useRef(false);

  const playerRef = useRef({
    x: 0,
    y: 0,
    z: 0,
    yaw: Math.PI / 2, // +Y = North
    bobPhase: 0,
    bobAmp: 0,
    weapon: 2 as 1 | 2 | 3, // 1=Pistol, 2=Shotgun, 3=Chaingun
    ammo: 50,
    fireTimer: 0,
    lookFaceDir: 0,
    lookTimer: 1.5,
  });

  const keysRef = useRef<Record<string, boolean>>({});
  const automapRef = useRef(false);
  const [automapOn, setAutomapOn] = useState(false);
  const [status, setStatus] = useState('Building Doom 1 stepped sectors from OSM + 3DEP DEM...');
  const [hudInfo, setHudInfo] = useState({
    place: 'E1M1',
    elevM: 0,
    buildings: 0,
    weapon: 2,
    ammo: 50,
  });

  const loadChunk = useCallback(
    async (lng: number, lat: number, keepYaw = false) => {
      if (streamingRef.current) return;
      let map = mapRef.current;
      for (let i = 0; !map && i < 20; i++) {
        await new Promise((r) => setTimeout(r, 75));
        map = mapRef.current;
      }
      if (!map) return;
      streamingRef.current = true;
      try {
        await ensureMapTilesReady(map, lng, lat, 15.6);
        const world = await extractOsmWorld(map, lng, lat, {
          radiusM: 210,
          gridSize: 128,
          maxBuildings: 320,
        });
        const sectors = buildSectorGrid(world);
        worldRef.current = world;
        sectorRef.current = sectors;

        const p = playerRef.current;
        p.x = world.spawnX;
        p.y = world.spawnY;
        const [gx, gy] = worldToGrid(sectors, p.x, p.y);
        p.z = sectors.floorH[gy * sectors.size + gx];
        if (!keepYaw) p.yaw = Math.PI / 2;

        const place =
          world.labels.find((l) => l.kind === 'place')?.name ||
          world.labels.find((l) => l.kind === 'street')?.name ||
          'E1M1 BITMAPS';
        setHudInfo((prev) => ({
          ...prev,
          place: place.toUpperCase(),
          elevM: Math.round(world.baseElev + p.z),
          buildings: world.buildings.length,
        }));
        setStatus('');
      } finally {
        streamingRef.current = false;
      }
    },
    [mapRef]
  );

  // Initial load
  useEffect(() => {
    void loadChunk(initialCenter.lng, initialCenter.lat, false);
  }, [initialCenter.lat, initialCenter.lng, loadChunk]);

  // Input listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        automapRef.current = !automapRef.current;
        setAutomapOn(automapRef.current);
        return;
      }
      if (e.key === '1') {
        playerRef.current.weapon = 1;
        setHudInfo((h) => ({ ...h, weapon: 1 }));
      } else if (e.key === '2') {
        playerRef.current.weapon = 2;
        setHudInfo((h) => ({ ...h, weapon: 2 }));
      } else if (e.key === '3') {
        playerRef.current.weapon = 3;
        setHudInfo((h) => ({ ...h, weapon: 3 }));
      } else if (e.key === 'Escape') {
        if (document.pointerLockElement) {
          document.exitPointerLock();
        } else {
          onExit();
        }
        return;
      }
      keysRef.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    let dragging = false;
    let lastX = 0;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('.game-top-bar')) return;
      dragging = true;
      lastX = e.clientX;
      // Fire weapon on left click
      if (e.button === 0 && playerRef.current.fireTimer <= 0) {
        playerRef.current.fireTimer = playerRef.current.weapon === 3 ? 0.11 : playerRef.current.weapon === 2 ? 0.42 : 0.24;
        if (playerRef.current.ammo > 0) {
          playerRef.current.ammo = Math.max(0, playerRef.current.ammo - 1);
          setHudInfo((h) => ({ ...h, ammo: playerRef.current.ammo }));
        }
      }
      if (canvasRef.current && !document.pointerLockElement) {
        canvasRef.current.requestPointerLock?.();
      }
    };
    const onMouseUp = () => {
      dragging = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === canvasRef.current) {
        playerRef.current.yaw -= e.movementX * 0.0032;
      } else if (dragging) {
        playerRef.current.yaw -= (e.clientX - lastX) * 0.0055;
        lastX = e.clientX;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [onExit]);

  // Main 2.5D stepped-sector software render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const doomTex = getDoomTexturePack();
    const resW = resolutionMode === '320x200' ? 320 : resolutionMode === '640x480' ? 400 : 480;
    const resH = Math.round(resW * 0.625); // classic 16:10 Doom aspect (320x200, 400x250, 480x300)
    const sbarH = Math.round(resH * 0.16);
    const viewH = resH - sbarH;

    canvas.width = resW;
    canvas.height = resH;
    const imgData = ctx.createImageData(resW, viewH);
    const px = imgData.data;

    let rafId = 0;
    let lastTs = performance.now();
    let hudTick = 0;

    const drawWeaponAndHud = (timeSec: number) => {
      const p = playerRef.current;

      // 1. Classic Doom Weapon Sprite centered above status bar
      const bobX = Math.cos(p.bobPhase) * 9 * p.bobAmp;
      const bobY = Math.abs(Math.sin(p.bobPhase)) * 7 * p.bobAmp;
      const recoil = p.fireTimer > 0 ? Math.sin((p.fireTimer / 0.35) * Math.PI) * 14 : 0;
      const cx = resW * 0.5 + bobX;
      const baseY = viewH + bobY + recoil;
      const sc = resW / 320;

      // Muzzle flash
      if (p.fireTimer > (p.weapon === 3 ? 0.04 : 0.14)) {
        ctx.fillStyle = '#fff088';
        ctx.beginPath();
        ctx.moveTo(cx, baseY - 68 * sc);
        ctx.lineTo(cx - 14 * sc, baseY - 46 * sc);
        ctx.lineTo(cx - 6 * sc, baseY - 44 * sc);
        ctx.lineTo(cx - 18 * sc, baseY - 30 * sc);
        ctx.lineTo(cx + 18 * sc, baseY - 30 * sc);
        ctx.lineTo(cx + 6 * sc, baseY - 44 * sc);
        ctx.lineTo(cx + 14 * sc, baseY - 46 * sc);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ff8822';
        ctx.fillRect(cx - 7 * sc, baseY - 46 * sc, 14 * sc, 14 * sc);
      }

      if (p.weapon === 1) {
        // Pistol
        ctx.fillStyle = '#2d2d30';
        ctx.fillRect(cx - 7 * sc, baseY - 46 * sc, 14 * sc, 28 * sc);
        ctx.fillStyle = '#5a5a60';
        ctx.fillRect(cx - 5 * sc, baseY - 44 * sc, 6 * sc, 22 * sc);
        ctx.fillStyle = '#9c6e4c';
        ctx.fillRect(cx - 10 * sc, baseY - 22 * sc, 20 * sc, 24 * sc);
      } else if (p.weapon === 2) {
        // Pump Shotgun
        ctx.fillStyle = '#25262a';
        ctx.fillRect(cx - 6 * sc, baseY - 56 * sc, 12 * sc, 36 * sc);
        ctx.fillStyle = '#565962';
        ctx.fillRect(cx - 4 * sc, baseY - 54 * sc, 4 * sc, 32 * sc);
        ctx.fillStyle = '#6c4228';
        ctx.fillRect(cx - 9 * sc, baseY - 28 * sc, 18 * sc, 14 * sc);
        ctx.fillStyle = '#9a6845';
        ctx.fillRect(cx - 13 * sc, baseY - 16 * sc, 26 * sc, 20 * sc);
      } else {
        // Chaingun
        ctx.fillStyle = '#232428';
        ctx.fillRect(cx - 16 * sc, baseY - 48 * sc, 32 * sc, 48 * sc);
        const spin = p.fireTimer > 0 ? Math.floor(timeSec * 36) & 1 : 0;
        for (let b = -2; b <= 2; b++) {
          ctx.fillStyle = (b + spin) & 1 ? '#70747d' : '#40434a';
          ctx.fillRect(cx + (b * 5 - 2) * sc, baseY - 52 * sc, 4 * sc, 26 * sc);
        }
        ctx.fillStyle = '#b08642';
        ctx.fillRect(cx - 18 * sc, baseY - 22 * sc, 36 * sc, 10 * sc);
      }

      // 2. Classic 1993 Doom 1 Gray Stone Status Bar
      const sy = viewH;
      ctx.fillStyle = '#545458';
      ctx.fillRect(0, sy, resW, sbarH);
      ctx.fillStyle = '#78787e';
      ctx.fillRect(0, sy, resW, Math.max(1, Math.round(sc)));
      ctx.fillStyle = '#2a2a2e';
      ctx.fillRect(0, resH - Math.max(1, Math.round(sc)), resW, Math.max(1, Math.round(sc)));

      const drawBox = (bx: number, bw: number) => {
        ctx.fillStyle = '#3f3f44';
        ctx.fillRect(bx, sy + 2 * sc, bw, sbarH - 4 * sc);
        ctx.strokeStyle = '#222226';
        ctx.lineWidth = Math.max(1, sc * 0.8);
        ctx.strokeRect(bx, sy + 2 * sc, bw, sbarH - 4 * sc);
      };

      const colW = resW / 6;
      for (let i = 0; i < 6; i++) {
        drawBox(i * colW + 1, colW - 2);
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const numFont = `bold ${Math.round(13 * sc)}px monospace`;
      const lblFont = `bold ${Math.round(6.5 * sc)}px monospace`;

      // AMMO
      ctx.font = numFont;
      ctx.fillStyle = '#e02424';
      ctx.fillText(String(p.ammo).padStart(2, '0'), colW * 0.5, sy + sbarH * 0.42);
      ctx.font = lblFont;
      ctx.fillStyle = '#c8c8cc';
      ctx.fillText('AMMO', colW * 0.5, sy + sbarH * 0.82);

      // HEALTH
      ctx.font = numFont;
      ctx.fillStyle = '#e02424';
      ctx.fillText('100%', colW * 1.5, sy + sbarH * 0.42);
      ctx.font = lblFont;
      ctx.fillStyle = '#c8c8cc';
      ctx.fillText('HEALTH', colW * 1.5, sy + sbarH * 0.82);

      // ARMS
      ctx.font = `bold ${Math.round(9 * sc)}px monospace`;
      for (let w = 1; w <= 3; w++) {
        ctx.fillStyle = p.weapon === w ? '#f0d848' : '#7a7a80';
        ctx.fillText(String(w), colW * 2 + colW * (w * 0.25), sy + sbarH * 0.44);
      }
      ctx.font = lblFont;
      ctx.fillStyle = '#c8c8cc';
      ctx.fillText('ARMS', colW * 2.5, sy + sbarH * 0.82);

      // MUGSHOT (center slot 3)
      const mx = colW * 3.5;
      const my = sy + sbarH * 0.5;
      const r = sbarH * 0.36;
      ctx.fillStyle = '#252528';
      ctx.fillRect(mx - r * 1.1, sy + 3 * sc, r * 2.2, sbarH - 6 * sc);
      // Marine head
      ctx.fillStyle = '#d49a74';
      ctx.fillRect(mx - r * 0.65, my - r * 0.72, r * 1.3, r * 1.45);
      // Hair
      ctx.fillStyle = '#4a3322';
      ctx.fillRect(mx - r * 0.68, my - r * 0.85, r * 1.36, r * 0.38);
      // Eyes looking left/center/right
      const eyeShift = p.lookFaceDir * r * 0.16;
      ctx.fillStyle = '#141414';
      ctx.fillRect(mx - r * 0.38 + eyeShift, my - r * 0.2, r * 0.24, r * 0.2);
      ctx.fillRect(mx + r * 0.14 + eyeShift, my - r * 0.2, r * 0.24, r * 0.2);
      // Mouth (grins on fire!)
      ctx.fillStyle = p.fireTimer > 0 ? '#f0ede0' : '#6c382c';
      ctx.fillRect(mx - r * 0.28, my + r * 0.28, r * 0.56, p.fireTimer > 0 ? r * 0.22 : r * 0.14);

      // ARMOR
      ctx.font = numFont;
      ctx.fillStyle = '#e02424';
      ctx.fillText('100%', colW * 4.5, sy + sbarH * 0.42);
      ctx.font = lblFont;
      ctx.fillStyle = '#c8c8cc';
      ctx.fillText('ARMOR', colW * 4.5, sy + sbarH * 0.82);

      // ELEVATION
      const elev = Math.round((worldRef.current?.baseElev ?? 0) + p.z);
      ctx.font = `bold ${Math.round(11 * sc)}px monospace`;
      ctx.fillStyle = '#f0d848';
      ctx.fillText(`${elev}M`, colW * 5.5, sy + sbarH * 0.42);
      ctx.font = lblFont;
      ctx.fillStyle = '#c8c8cc';
      ctx.fillText('ELEV', colW * 5.5, sy + sbarH * 0.82);
    };

    const drawAutomap = () => {
      const world = worldRef.current;
      const p = playerRef.current;
      ctx.fillStyle = '#080808';
      ctx.fillRect(0, 0, resW, viewH);

      if (!world) return;
      const scale = Math.min(resW, viewH) / 180;
      const ox = resW * 0.5;
      const oy = viewH * 0.5;
      const toScreen = (mx: number, my: number): [number, number] => [
        ox + (mx - p.x) * scale,
        oy - (my - p.y) * scale,
      ];

      // Subtle automap grid
      ctx.strokeStyle = '#182418';
      ctx.lineWidth = 1;
      for (let g = -200; g <= 200; g += 25) {
        const [gx] = toScreen(Math.round(p.x / 25) * 25 + g, p.y);
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, viewH); ctx.stroke();
        const [, gy] = toScreen(p.x, Math.round(p.y / 25) * 25 + g);
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(resW, gy); ctx.stroke();
      }

      // Roads (classic Doom yellow/ochre floor change lines)
      ctx.strokeStyle = '#8b6e32';
      ctx.lineWidth = 1.2;
      for (const pl of world.polylines) {
        if (pl.points.length < 2) continue;
        ctx.strokeStyle = pl.kind === 'waterway' ? '#2c68b8' : pl.kind === 'highway' ? '#d4b848' : '#78622c';
        ctx.beginPath();
        for (let i = 0; i < pl.points.length; i++) {
          const [sx, sy] = toScreen(pl.points[i][0], pl.points[i][1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // 1-sided building walls (classic bright Doom red!)
      ctx.strokeStyle = '#e02828';
      ctx.lineWidth = 1.5;
      for (const b of world.buildings) {
        if (b.ring.length < 3) continue;
        ctx.beginPath();
        for (let i = 0; i < b.ring.length; i++) {
          const [sx, sy] = toScreen(b.ring[i][0], b.ring[i][1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.stroke();
      }

      // Player arrow (bright white, classic Doom automap chevron)
      const dx = Math.cos(p.yaw);
      const dy = -Math.sin(p.yaw);
      const rx = -dy;
      const ry = dx;
      ctx.strokeStyle = '#f8f8f8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox + dx * 8, oy + dy * 8);
      ctx.lineTo(ox - dx * 6 + rx * 5, oy - dy * 6 + ry * 5);
      ctx.moveTo(ox + dx * 8, oy + dy * 8);
      ctx.lineTo(ox - dx * 6 - rx * 5, oy - dy * 6 - ry * 5);
      ctx.moveTo(ox - dx * 6, oy - dy * 6);
      ctx.lineTo(ox + dx * 8, oy + dy * 8);
      ctx.stroke();

      ctx.font = 'bold 10px monospace';
      ctx.fillStyle = '#e0c048';
      ctx.textAlign = 'left';
      ctx.fillText('AUTOMAP [TAB]', 8, 14);
    };

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const timeSec = now * 0.001;

      const sectors = sectorRef.current;
      const world = worldRef.current;
      const p = playerRef.current;
      const k = keysRef.current;

      if (p.fireTimer > 0) p.fireTimer = Math.max(0, p.fireTimer - dt);
      p.lookTimer -= dt;
      if (p.lookTimer <= 0) {
        p.lookTimer = 1.2 + Math.random() * 1.8;
        p.lookFaceDir = Math.floor(Math.random() * 3) - 1;
      }

      // Controls (Doom fast stride + smooth turning)
      const turnSpeed = 2.4;
      if (k['ArrowLeft'] || k['KeyQ']) p.yaw += turnSpeed * dt;
      if (k['ArrowRight'] || k['KeyE']) p.yaw -= turnSpeed * dt;
      if ((k['Space'] || k['ControlLeft'] || k['ControlRight']) && p.fireTimer <= 0) {
        p.fireTimer = p.weapon === 3 ? 0.11 : p.weapon === 2 ? 0.42 : 0.24;
        if (p.ammo > 0) {
          p.ammo--;
          setHudInfo((h) => ({ ...h, ammo: p.ammo }));
        }
      }

      const fwd = (k['KeyW'] || k['ArrowUp'] ? 1 : 0) - (k['KeyS'] || k['ArrowDown'] ? 1 : 0);
      const strafe = (k['KeyD'] ? 1 : 0) - (k['KeyA'] ? 1 : 0);
      const speed = k['ShiftLeft'] || k['ShiftRight'] ? 21 : 12.5;

      if (sectors && (fwd !== 0 || strafe !== 0)) {
        const len = Math.hypot(fwd, strafe);
        const cf = Math.cos(p.yaw);
        const sf = Math.sin(p.yaw);
        const vx = ((cf * fwd + sf * strafe) / len) * speed * dt;
        const vy = ((sf * fwd - cf * strafe) / len) * speed * dt;

        // Sliding collision against solid building sectors
        const canEnter = (nx: number, ny: number) => {
          const [gx, gy] = worldToGrid(sectors, nx, ny);
          return sectors.wallTex[gy * sectors.size + gx] === 255;
        };
        if (canEnter(p.x + vx, p.y)) p.x += vx;
        if (canEnter(p.x, p.y + vy)) p.y += vy;

        const [cgx, cgy] = worldToGrid(sectors, p.x, p.y);
        const targetZ = sectors.floorH[cgy * sectors.size + cgx];
        p.z += (targetZ - p.z) * Math.min(1, dt * 14);
        p.bobPhase += dt * 11;
        p.bobAmp = Math.min(1, p.bobAmp + dt * 6);

        // Stream next OSM/DEM chunk if approaching edge
        if (world && !streamingRef.current && Math.hypot(p.x, p.y) > 115) {
          const [nlng, nlat] = world.localToLngLat(p.x, p.y);
          const bearing = ((90 - (p.yaw * 180) / Math.PI) % 360 + 360) % 360;
          onMoveCenter?.(nlng, nlat, bearing);
          void loadChunk(nlng, nlat, true);
        }
      } else {
        p.bobAmp = Math.max(0, p.bobAmp - dt * 6);
      }

      hudTick += dt;
      if (hudTick > 0.35 && world) {
        hudTick = 0;
        setHudInfo((h) => ({ ...h, elevM: Math.round(world.baseElev + p.z) }));
      }

      if (automapRef.current) {
        drawAutomap();
        drawWeaponAndHud(timeSec);
        return;
      }

      if (!sectors) {
        ctx.fillStyle = '#181414';
        ctx.fillRect(0, 0, resW, resH);
        drawWeaponAndHud(timeSec);
        return;
      }

      // 2.5D Stepped-Sector Column Raycaster (authentic Doom front-to-back occlusion!)
      const eyeH = p.z + 1.85 + Math.sin(p.bobPhase * 2) * 0.08 * p.bobAmp;
      const horizon = viewH * 0.52;
      const fovHalf = 0.66; // ~68 deg horizontal FOV
      const projScale = (resW * 0.5) / fovHalf;
      const dirX = Math.cos(p.yaw);
      const dirY = Math.sin(p.yaw);
      const planeX = Math.sin(p.yaw) * fovHalf;
      const planeY = -Math.cos(p.yaw) * fovHalf;

      const sSize = sectors.size;
      const cellM = sectors.cellM;
      const invCellM = 1 / cellM;
      const rad = sectors.radiusM;
      const startGx = (p.x + rad) * invCellM;
      const startGy = (rad - p.y) * invCellM;

      const wallsTex = doomTex.walls;
      const stepRgba = doomTex.stepRiser.rgba;
      const floorRoadRgba = doomTex.floorRoad.rgba;
      const floorGrassRgba = doomTex.floorGrass.rgba;
      const floorWaterRgba = doomTex.floorWater.rgba;
      const skyRgba = doomTex.sky.rgba;
      const waterAnim = Math.floor(timeSec * 14) & 63;

      for (let col = 0; col < resW; col++) {
        const camX = (2 * col) / resW - 1;
        const rayDirX = dirX + planeX * camX;
        const rayDirY = dirY + planeY * camX;
        // Grid-space ray direction (+gx = +x, +gy = -y)
        const rdx = rayDirX;
        const rdy = -rayDirY;

        let mapX = Math.floor(startGx);
        let mapY = Math.floor(startGy);
        const deltaX = rdx === 0 ? 1e10 : Math.abs(1 / rdx);
        const deltaY = rdy === 0 ? 1e10 : Math.abs(1 / rdy);

        let stepX: number;
        let sideDistX: number;
        if (rdx < 0) {
          stepX = -1;
          sideDistX = (startGx - mapX) * deltaX;
        } else {
          stepX = 1;
          sideDistX = (mapX + 1 - startGx) * deltaX;
        }

        let stepY: number;
        let sideDistY: number;
        if (rdy < 0) {
          stepY = -1;
          sideDistY = (startGy - mapY) * deltaY;
        } else {
          stepY = 1;
          sideDistY = (mapY + 1 - startGy) * deltaY;
        }

        let clipBottom = viewH - 1;
        const initIdx =
          Math.max(0, Math.min(sSize - 1, mapY)) * sSize +
          Math.max(0, Math.min(sSize - 1, mapX));
        let prevFloorH = sectors.floorH[initIdx];
        let prevSurf = sectors.surf[initIdx];
        let prevDist = 0.05;

        for (let step = 0; step < 70 && clipBottom >= 0; step++) {
          let side = 0;
          let distCells: number;
          if (sideDistX < sideDistY) {
            distCells = sideDistX;
            sideDistX += deltaX;
            mapX += stepX;
            side = 0;
          } else {
            distCells = sideDistY;
            sideDistY += deltaY;
            mapY += stepY;
            side = 1;
          }

          if (mapX < 0 || mapX >= sSize || mapY < 0 || mapY >= sSize) break;
          const distM = Math.max(0.15, distCells * cellM);
          const idx = mapY * sSize + mapX;

          // 1. Project the back edge of the PREVIOUS floor sector to draw horizontal floor span
          const yPrevFloorEnd = Math.floor(horizon - ((prevFloorH - eyeH) * projScale) / distM);
          const spanTop = Math.max(0, yPrevFloorEnd);
          const spanBot = Math.min(viewH - 1, clipBottom);
          if (spanTop <= spanBot) {
            const fRgba =
              prevSurf === SURFACE_WATER
                ? floorWaterRgba
                : prevSurf === SURFACE_ROAD_MINOR || prevSurf === SURFACE_ROAD_MAJOR || prevSurf === SURFACE_HIGHWAY
                  ? floorRoadRgba
                  : prevSurf === SURFACE_PARK
                    ? floorGrassRgba
                    : floorRoadRgba;
            const isWater = prevSurf === SURFACE_WATER;
            const hDiff = eyeH - prevFloorH;
            for (let y = spanTop; y <= spanBot; y++) {
              const rowOff = y - horizon;
              const rowDist = rowOff > 0.5 && hDiff > 0.05 ? (hDiff * projScale) / rowOff : distM;
              const wx = p.x + rayDirX * rowDist;
              const wy = p.y + rayDirY * rowDist;
              const tx = (Math.floor(wx * 16) + (isWater ? waterAnim : 0)) & 63;
              const ty = Math.floor(wy * 16) & 63;
              const shade = Math.max(0.18, Math.min(1.05, 1.12 - rowDist / 135));
              const toff = (ty * 64 + tx) << 2;
              const poff = (y * resW + col) << 2;
              px[poff] = fRgba[toff] * shade;
              px[poff + 1] = fRgba[toff + 1] * shade;
              px[poff + 2] = fRgba[toff + 2] * shade;
              px[poff + 3] = 255;
            }
            clipBottom = spanTop - 1;
          }

          if (clipBottom < 0) break;

          const curFloorH = sectors.floorH[idx];
          const wallTexIdx = sectors.wallTex[idx];

          // Hit U coordinate on cell edge (0..63)
          let wallU = side === 0 ? startGy + distCells * rdy : startGx + distCells * rdx;
          wallU = wallU - Math.floor(wallU);
          const texX = Math.floor(wallU * 64) & 63;
          // Authentic Doom fake contrast: N/S walls slightly brighter than E/W walls
          const light = Math.max(0.18, Math.min(1.08, (1.14 - distM / 145) * (side === 1 ? 1.0 : 0.8)));

          // 2. If DEM elevation stepped UP, draw textured STEP2 riser
          const yCurFloor = Math.floor(horizon - ((curFloorH - eyeH) * projScale) / distM);
          if (curFloorH > prevFloorH + 0.05 && yCurFloor <= clipBottom) {
            const riserTop = Math.max(0, yCurFloor);
            const riserBot = Math.min(viewH - 1, clipBottom);
            const vStep = (curFloorH - prevFloorH) * 16 / Math.max(1, yPrevFloorEnd - yCurFloor);
            for (let y = riserTop; y <= riserBot; y++) {
              const texY = Math.floor((y - yCurFloor) * vStep) & 63;
              const toff = (texY * 64 + texX) << 2;
              const poff = (y * resW + col) << 2;
              px[poff] = stepRgba[toff] * light;
              px[poff + 1] = stepRgba[toff + 1] * light;
              px[poff + 2] = stepRgba[toff + 2] * light;
              px[poff + 3] = 255;
            }
            clipBottom = riserTop - 1;
          }

          if (clipBottom < 0) break;

          // 3. If cell is a building, draw Doom textured building facade up to roof top
          if (wallTexIdx !== 255) {
            const topH = sectors.wallTopH[idx];
            const yTop = Math.floor(horizon - ((topH - eyeH) * projScale) / distM);
            const wTop = Math.max(0, yTop);
            const wBot = Math.min(viewH - 1, clipBottom);
            if (wTop <= wBot) {
              const wRgba = wallsTex[wallTexIdx].rgba;
              const wallPxSpan = Math.max(1, yCurFloor - yTop);
              const worldWallH = Math.max(1, topH - curFloorH);
              const vScale = (worldWallH * 14) / wallPxSpan;
              for (let y = wTop; y <= wBot; y++) {
                const texY = Math.floor((y - yTop) * vScale) & 63;
                const toff = (texY * 64 + texX) << 2;
                const poff = (y * resW + col) << 2;
                px[poff] = wRgba[toff] * light;
                px[poff + 1] = wRgba[toff + 1] * light;
                px[poff + 2] = wRgba[toff + 2] * light;
                px[poff + 3] = 255;
              }
              clipBottom = wTop - 1;
            }
          }

          prevFloorH = curFloorH;
          prevSurf = sectors.surf[idx];
          prevDist = distM;
        }

        // 4. Fill remaining sky rows 0..clipBottom with Doom SKY1 mountain panorama
        if (clipBottom >= 0) {
          const rayAngle = Math.atan2(rayDirY, rayDirX);
          const skyU = (Math.floor(((-rayAngle / (Math.PI * 2)) * 256 * 2) % 256) + 256) & 255;
          for (let y = 0; y <= clipBottom; y++) {
            const skyV = Math.min(127, Math.floor((y / Math.max(1, horizon + 12)) * 127));
            const toff = (skyV * 256 + skyU) << 2;
            const poff = (y * resW + col) << 2;
            px[poff] = skyRgba[toff];
            px[poff + 1] = skyRgba[toff + 1];
            px[poff + 2] = skyRgba[toff + 2];
            px[poff + 3] = 255;
          }
        }
        void prevDist;
      }

      ctx.putImageData(imgData, 0, 0);
      drawWeaponAndHud(timeSec);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [loadChunk, onMoveCenter, resolutionMode]);

  return (
    <div className="game-mode-root doom-mode">
      <canvas ref={canvasRef} className="game-canvas-pixelated" />

      <div className="game-top-bar">
        <button type="button" className="game-btn" onClick={onOpenMenu}>
          MENU
        </button>
        <span className="game-title">
          DOOM 1 · {hudInfo.place} · {hudInfo.buildings} SECTORS · {hudInfo.elevM}M
        </span>
        <div className="game-actions">
          <button
            type="button"
            className={`game-btn${automapOn ? ' active' : ''}`}
            onClick={() => {
              automapRef.current = !automapRef.current;
              setAutomapOn(automapRef.current);
            }}
          >
            {automapOn ? 'AUTOMAP: ON' : 'AUTOMAP [TAB]'}
          </button>
          <button type="button" className="game-btn" onClick={onExit}>
            EXIT 2D
          </button>
        </div>
      </div>

      {status && (
        <div className="game-overlay-status">
          <div>{status}</div>
          <div className="game-overlay-hint">WASD/ARROWS MOVE · MOUSE LOOK · 1-3 WEAPONS · CLICK FIRE · TAB AUTOMAP</div>
        </div>
      )}
    </div>
  );
}
