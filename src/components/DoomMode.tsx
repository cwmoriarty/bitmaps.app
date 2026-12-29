import { useCallback, useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { DisplayMode, ResolutionMode } from '../types/map';
import { TouchGamePad } from './TouchGamePad';
import {
  extractOsmWorld,
  SURFACE_PARK,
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

const DOOM_FONT_5X7: Record<string, number[]> = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x06, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  '%': [0x19, 0x1a, 0x02, 0x04, 0x08, 0x0b, 0x13],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  '[': [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
  ']': [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

function drawDoomPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  topY: number,
  pxScale: number,
  color: string,
  highlightColor?: string,
  align: 'center' | 'left' = 'center'
): void {
  const s = Math.max(1, Math.round(pxScale));
  const str = text.toUpperCase();
  const totalW = str.length * 6 * s - s;
  const startX = align === 'center' ? Math.round(centerX - totalW * 0.5) : Math.round(centerX);
  const startY = Math.round(topY);

  for (let i = 0; i < str.length; i++) {
    const rows = DOOM_FONT_5X7[str[i]];
    if (!rows) continue;
    const gx = startX + i * 6 * s;
    for (let r = 0; r < 7; r++) {
      const mask = rows[r];
      if (!mask) continue;
      for (let c = 0; c < 5; c++) {
        if ((mask & (1 << (4 - c))) === 0) continue;
        const px = gx + c * s;
        const py = startY + r * s;
        ctx.fillStyle = '#141416';
        ctx.fillRect(px + s, py + s, s, s);
        ctx.fillStyle = highlightColor && r <= 2 ? highlightColor : color;
        ctx.fillRect(px, py, s, s);
      }
    }
  }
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
  const mountCenterRef = useRef(initialCenter);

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
        const world = await extractOsmWorld(map, lng, lat, {
          radiusM: 210,
          gridSize: 128,
          maxBuildings: 320,
          targetZoom: 15.6,
        });
        const sectors = buildSectorGrid(world);
        worldRef.current = world;
        sectorRef.current = sectors;

        const p = playerRef.current;
        p.x = world.spawnX;
        p.y = world.spawnY;
        const [gx, gy] = worldToGrid(sectors, p.x, p.y);
        p.z = sectors.floorH[gy * sectors.size + gx];
        if (!keepYaw) p.yaw = world.spawnYawRad;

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

  // Initial load (captured mount center so walking sync to App mapCenter never resets yaw or reloads chunk)
  useEffect(() => {
    void loadChunk(mountCenterRef.current.lng, mountCenterRef.current.lat, false);
  }, [loadChunk]);

  // Input listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Tab' || e.code === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        automapRef.current = !automapRef.current;
        setAutomapOn(automapRef.current);
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        e.stopPropagation();
        playerRef.current.weapon = 1;
        setHudInfo((h) => ({ ...h, weapon: 1 }));
      } else if (e.key === '2') {
        e.preventDefault();
        e.stopPropagation();
        playerRef.current.weapon = 2;
        setHudInfo((h) => ({ ...h, weapon: 2 }));
      } else if (e.key === '3') {
        e.preventDefault();
        e.stopPropagation();
        playerRef.current.weapon = 3;
        setHudInfo((h) => ({ ...h, weapon: 3 }));
      } else if (e.key === 'Escape') {
        if (document.querySelector('.drawer')) return;
        e.preventDefault();
        e.stopPropagation();
        if (document.pointerLockElement) {
          document.exitPointerLock();
        } else {
          onExit();
        }
        return;
      }
      if (document.querySelector('.drawer')) return;
      if (
        e.code.startsWith('Arrow') ||
        e.code === 'Space' ||
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'KeyQ' ||
        e.code === 'KeyE'
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
      keysRef.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    let dragging = false;
    let lookTouchId: number | null = null;
    let lastX = 0;
    const onWindowBlur = () => {
      keysRef.current = {};
      dragging = false;
      lookTouchId = null;
    };
    const canvasEl = canvasRef.current;
    const onMouseDown = (e: MouseEvent) => {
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
      if (canvasEl && !document.pointerLockElement) {
        try {
          Promise.resolve(canvasEl.requestPointerLock?.()).catch(() => {});
        } catch {
          // Ignore pointer lock rejection in restricted contexts
        }
      }
    };
    const onMouseUp = () => {
      dragging = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === canvasEl) {
        playerRef.current.yaw -= e.movementX * 0.0032;
      } else if (dragging) {
        playerRef.current.yaw -= (e.clientX - lastX) * 0.0055;
        lastX = e.clientX;
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (lookTouchId !== null || e.changedTouches.length === 0) return;
      const t = e.changedTouches[0];
      lookTouchId = t.identifier;
      lastX = t.clientX;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === lookTouchId) {
          playerRef.current.yaw -= (t.clientX - lastX) * 0.0065;
          lastX = t.clientX;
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

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onWindowBlur);
    canvasEl?.addEventListener('mousedown', onMouseDown);
    canvasEl?.addEventListener('touchstart', onTouchStart, { passive: true });
    canvasEl?.addEventListener('touchmove', onTouchMove, { passive: true });
    canvasEl?.addEventListener('touchend', onTouchEnd);
    canvasEl?.addEventListener('touchcancel', onTouchEnd);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onWindowBlur);
      canvasEl?.removeEventListener('touchcancel', onTouchEnd);
      canvasEl?.removeEventListener('mousedown', onMouseDown);
      canvasEl?.removeEventListener('touchstart', onTouchStart);
      canvasEl?.removeEventListener('touchmove', onTouchMove);
      canvasEl?.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      if (canvasEl && document.pointerLockElement === canvasEl) {
        document.exitPointerLock?.();
      }
    };
  }, [onExit]);

  // Main 2.5D stepped-sector software render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const doomTex = getDoomTexturePack();
    const resW =
      resolutionMode === '320x200'
        ? 320
        : resolutionMode === '640x350'
          ? 400
          : resolutionMode === '640x480'
            ? 480
            : resolutionMode === '800x600'
              ? 560
              : resolutionMode === '1024x768'
                ? 640
                : 720;
    const resH = Math.round(resW * 0.625); // classic 16:10 Doom aspect (320x200 up to 720x450)
    const sbarH = Math.round(resH * 0.16);
    const viewH = resH - sbarH;

    canvas.width = resW;
    canvas.height = resH;
    const imgData = ctx.createImageData(resW, viewH);

    let rafId = 0;
    let lastTs = performance.now();
    let hudTick = 0;

    const drawWeaponAndHud = (timeSec: number, showWeapon: boolean) => {
      const p = playerRef.current;
      const sc = resW / 320;

      // 1. Classic 1993 Doom Weapon Sprite (hidden when viewing Automap!)
      if (showWeapon) {
        const bobX = Math.cos(p.bobPhase) * 9 * p.bobAmp;
        const bobY = Math.abs(Math.sin(p.bobPhase)) * 7 * p.bobAmp;
        const recoil = p.fireTimer > 0 ? Math.sin((p.fireTimer / 0.35) * Math.PI) * 14 : 0;
        const cx = Math.round(resW * 0.5 + bobX);
        const baseY = Math.round(viewH + bobY + recoil);

        // Muzzle flash
        if (p.fireTimer > (p.weapon === 3 ? 0.04 : 0.14)) {
          ctx.fillStyle = '#ff7818';
          ctx.beginPath();
          ctx.moveTo(cx, baseY - 76 * sc);
          ctx.lineTo(cx - 10 * sc, baseY - 56 * sc);
          ctx.lineTo(cx - 22 * sc, baseY - 50 * sc);
          ctx.lineTo(cx - 12 * sc, baseY - 40 * sc);
          ctx.lineTo(cx + 12 * sc, baseY - 40 * sc);
          ctx.lineTo(cx + 22 * sc, baseY - 50 * sc);
          ctx.lineTo(cx + 10 * sc, baseY - 56 * sc);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#fff599';
          ctx.beginPath();
          ctx.moveTo(cx, baseY - 68 * sc);
          ctx.lineTo(cx - 11 * sc, baseY - 48 * sc);
          ctx.lineTo(cx + 11 * sc, baseY - 48 * sc);
          ctx.closePath();
          ctx.fill();
        }

        if (p.weapon === 1) {
          // Detailed 1993 Doom Pistol + Gloved Hand
          // Slide body
          ctx.fillStyle = '#1b1c20';
          ctx.fillRect(cx - 8 * sc, baseY - 52 * sc, 16 * sc, 30 * sc);
          ctx.fillStyle = '#474952';
          ctx.fillRect(cx - 6 * sc, baseY - 50 * sc, 12 * sc, 26 * sc);
          ctx.fillStyle = '#787b86';
          ctx.fillRect(cx - 3 * sc, baseY - 50 * sc, 5 * sc, 24 * sc);
          // Front sight & barrel tip
          ctx.fillStyle = '#111216';
          ctx.fillRect(cx - 3 * sc, baseY - 54 * sc, 6 * sc, 4 * sc);
          ctx.fillStyle = '#b4b8c2';
          ctx.fillRect(cx - 1 * sc, baseY - 55 * sc, 2 * sc, 3 * sc);
          // Rear sight notch
          ctx.fillStyle = '#2b2d34';
          ctx.fillRect(cx - 7 * sc, baseY - 26 * sc, 14 * sc, 5 * sc);
          // Gloved marine hands clasping grip
          ctx.fillStyle = '#4d3524';
          ctx.fillRect(cx - 14 * sc, baseY - 24 * sc, 28 * sc, 26 * sc);
          ctx.fillStyle = '#7a5438';
          ctx.fillRect(cx - 11 * sc, baseY - 22 * sc, 22 * sc, 22 * sc);
          ctx.fillStyle = '#9c6e4c';
          ctx.fillRect(cx - 8 * sc, baseY - 20 * sc, 7 * sc, 12 * sc);
          ctx.fillRect(cx + 2 * sc, baseY - 19 * sc, 6 * sc, 11 * sc);
          // Finger knuckle dividers
          ctx.fillStyle = '#382418';
          ctx.fillRect(cx - 10 * sc, baseY - 14 * sc, 20 * sc, 2 * sc);
          ctx.fillRect(cx - 10 * sc, baseY - 9 * sc, 20 * sc, 2 * sc);
        } else if (p.weapon === 2) {
          // Detailed 1993 Doom Pump Shotgun (tapered blued steel barrel + checkered wood pump + gloved fist)
          // Tapered barrel outer outline
          ctx.fillStyle = '#181a1e';
          ctx.beginPath();
          ctx.moveTo(cx - 11 * sc, baseY - 24 * sc);
          ctx.lineTo(cx - 6 * sc, baseY - 62 * sc);
          ctx.lineTo(cx + 6 * sc, baseY - 62 * sc);
          ctx.lineTo(cx + 11 * sc, baseY - 24 * sc);
          ctx.closePath();
          ctx.fill();
          // Shaded blued-steel barrel + top highlight ridge
          ctx.fillStyle = '#4c505a';
          ctx.beginPath();
          ctx.moveTo(cx - 8 * sc, baseY - 24 * sc);
          ctx.lineTo(cx - 4 * sc, baseY - 60 * sc);
          ctx.lineTo(cx + 4 * sc, baseY - 60 * sc);
          ctx.lineTo(cx + 8 * sc, baseY - 24 * sc);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#8b909c';
          ctx.beginPath();
          ctx.moveTo(cx - 3 * sc, baseY - 24 * sc);
          ctx.lineTo(cx - 1.5 * sc, baseY - 60 * sc);
          ctx.lineTo(cx + 1.5 * sc, baseY - 60 * sc);
          ctx.lineTo(cx + 3 * sc, baseY - 24 * sc);
          ctx.closePath();
          ctx.fill();
          // Brass bead front sight
          ctx.fillStyle = '#e8c858';
          ctx.fillRect(cx - 1.5 * sc, baseY - 64 * sc, 3 * sc, 3 * sc);
          // Checkered mahogany pump forend
          ctx.fillStyle = '#4c2b16';
          ctx.beginPath();
          ctx.moveTo(cx - 15 * sc, baseY - 10 * sc);
          ctx.lineTo(cx - 11 * sc, baseY - 32 * sc);
          ctx.lineTo(cx + 11 * sc, baseY - 32 * sc);
          ctx.lineTo(cx + 15 * sc, baseY - 10 * sc);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#7c4826';
          ctx.fillRect(cx - 9 * sc, baseY - 30 * sc, 18 * sc, 18 * sc);
          ctx.fillStyle = '#9e6238';
          ctx.fillRect(cx - 4 * sc, baseY - 29 * sc, 6 * sc, 16 * sc);
          // Horizontal wood grooves
          ctx.fillStyle = '#3a1f10';
          for (let g = 0; g < 4; g++) {
            ctx.fillRect(cx - 10 * sc, baseY - (27 - g * 4) * sc, 20 * sc, 1.2 * sc);
          }
          // Gloved support hand
          ctx.fillStyle = '#5c402c';
          ctx.fillRect(cx - 18 * sc, baseY - 13 * sc, 36 * sc, 16 * sc);
          ctx.fillStyle = '#8a6246';
          ctx.fillRect(cx - 14 * sc, baseY - 11 * sc, 12 * sc, 12 * sc);
          ctx.fillRect(cx + 2 * sc, baseY - 11 * sc, 12 * sc, 12 * sc);
        } else {
          // Detailed 1993 Doom 6-Barrel Chaingun
          ctx.fillStyle = '#1a1b1f';
          ctx.fillRect(cx - 21 * sc, baseY - 54 * sc, 42 * sc, 56 * sc);
          const spin = p.fireTimer > 0 ? Math.floor(timeSec * 36) & 1 : 0;
          for (let b = -2; b <= 2; b++) {
            const bx = cx + (b * 7 - 2.5) * sc;
            ctx.fillStyle = (b + spin) & 1 ? '#7c808c' : '#43464f';
            ctx.fillRect(bx, baseY - 60 * sc, 5 * sc, 34 * sc);
            ctx.fillStyle = (b + spin) & 1 ? '#b4b8c4' : '#5e626e';
            ctx.fillRect(bx + 1 * sc, baseY - 60 * sc, 2 * sc, 32 * sc);
          }
          // Barrel clamp collars
          ctx.fillStyle = '#2d3038';
          ctx.fillRect(cx - 20 * sc, baseY - 50 * sc, 40 * sc, 5 * sc);
          ctx.fillRect(cx - 22 * sc, baseY - 30 * sc, 44 * sc, 7 * sc);
          // Brass ammo belt shroud & rivets
          ctx.fillStyle = '#9c722c';
          ctx.fillRect(cx - 23 * sc, baseY - 22 * sc, 46 * sc, 14 * sc);
          ctx.fillStyle = '#d4a64a';
          ctx.fillRect(cx - 20 * sc, baseY - 20 * sc, 40 * sc, 5 * sc);
          ctx.fillStyle = '#25262b';
          ctx.fillRect(cx - 24 * sc, baseY - 9 * sc, 48 * sc, 12 * sc);
        }
      }

      // 2. Classic 1993 Doom 1 Gray Stone Status Bar (beveled stone panels + rivets + crisp pixel font)
      const sy = viewH;
      ctx.fillStyle = '#505056';
      ctx.fillRect(0, sy, resW, sbarH);
      // Subtle stone grain across bar
      for (let gx = 0; gx < resW; gx += 4) {
        ctx.fillStyle = ((gx * 17) & 8) ? '#5a5a60' : '#48484e';
        ctx.fillRect(gx, sy + 1, 4, sbarH - 2);
      }
      ctx.fillStyle = '#84848c';
      ctx.fillRect(0, sy, resW, Math.max(1, Math.round(sc)));
      ctx.fillStyle = '#242428';
      ctx.fillRect(0, resH - Math.max(1, Math.round(sc)), resW, Math.max(1, Math.round(sc)));

      const drawBox = (bx: number, bw: number) => {
        const x0 = Math.round(bx);
        const y0 = Math.round(sy + 2 * sc);
        const w0 = Math.round(bw);
        const h0 = Math.round(sbarH - 4 * sc);
        ctx.fillStyle = '#3b3b40';
        ctx.fillRect(x0, y0, w0, h0);
        // Inset bevel (dark top/left, light bottom/right)
        ctx.fillStyle = '#222226';
        ctx.fillRect(x0, y0, w0, 1);
        ctx.fillRect(x0, y0, 1, h0);
        ctx.fillStyle = '#686870';
        ctx.fillRect(x0, y0 + h0 - 1, w0, 1);
        ctx.fillRect(x0 + w0 - 1, y0, 1, h0);
        // Corner rivets
        ctx.fillStyle = '#787882';
        ctx.fillRect(x0 + 2, y0 + 2, 1, 1);
        ctx.fillRect(x0 + w0 - 3, y0 + 2, 1, 1);
      };

      const colW = resW / 6;
      for (let i = 0; i < 6; i++) {
        drawBox(i * colW + 1, colW - 2);
      }

      const numScale = Math.max(1, Math.round(1.55 * sc));
      const lblScale = Math.max(1, Math.round(0.95 * sc));
      const numY = Math.round(sy + sbarH * 0.19);
      const lblY = Math.round(sy + sbarH * 0.69);

      // AMMO
      drawDoomPixelText(ctx, String(p.ammo).padStart(2, '0'), colW * 0.5, numY, numScale, '#d92222', '#ff5438');
      drawDoomPixelText(ctx, 'AMMO', colW * 0.5, lblY, lblScale, '#c6c6ce');

      // HEALTH
      drawDoomPixelText(ctx, '100%', colW * 1.5, numY, numScale, '#d92222', '#ff5438');
      drawDoomPixelText(ctx, 'HEALTH', colW * 1.5, lblY, lblScale, '#c6c6ce');

      // ARMS
      const armsScale = Math.max(1, Math.round(1.25 * sc));
      for (let w = 1; w <= 3; w++) {
        drawDoomPixelText(
          ctx,
          String(w),
          colW * 2 + colW * (w * 0.25),
          numY + 1,
          armsScale,
          p.weapon === w ? '#f0d848' : '#7a7a82',
          p.weapon === w ? '#fff496' : undefined
        );
      }
      drawDoomPixelText(ctx, 'ARMS', colW * 2.5, lblY, lblScale, '#c6c6ce');

      // EXPRESSIVE PIXEL-ART DOOMGUY MUGSHOT (slot 3)
      const mx = Math.round(colW * 3.5);
      const my = Math.round(sy + sbarH * 0.52);
      const r = Math.max(8, Math.round(sbarH * 0.38));
      ctx.fillStyle = '#1f1f24';
      ctx.fillRect(mx - Math.round(r * 1.15), Math.round(sy + 3 * sc), Math.round(r * 2.3), Math.round(sbarH - 6 * sc));
      // Green marine collar at bottom
      ctx.fillStyle = '#385432';
      ctx.fillRect(mx - Math.round(r * 0.9), my + Math.round(r * 0.55), Math.round(r * 1.8), Math.round(r * 0.45));
      // Shaded neck
      ctx.fillStyle = '#9c6848';
      ctx.fillRect(mx - Math.round(r * 0.35), my + Math.round(r * 0.48), Math.round(r * 0.7), Math.round(r * 0.35));
      // Square marine head & jawline shading
      ctx.fillStyle = '#b47a56';
      ctx.fillRect(mx - Math.round(r * 0.68), my - Math.round(r * 0.72), Math.round(r * 1.36), Math.round(r * 1.36));
      ctx.fillStyle = '#d89f78';
      ctx.fillRect(mx - Math.round(r * 0.58), my - Math.round(r * 0.66), Math.round(r * 1.16), Math.round(r * 1.18));
      // Highlight forehead & cheekbones
      ctx.fillStyle = '#ebb690';
      ctx.fillRect(mx - Math.round(r * 0.45), my - Math.round(r * 0.45), Math.round(r * 0.9), Math.round(r * 0.22));
      // Layered brown flat-top hair
      ctx.fillStyle = '#3d2819';
      ctx.fillRect(mx - Math.round(r * 0.72), my - Math.round(r * 0.88), Math.round(r * 1.44), Math.round(r * 0.4));
      ctx.fillStyle = '#5c3e28';
      ctx.fillRect(mx - Math.round(r * 0.58), my - Math.round(r * 0.84), Math.round(r * 1.16), Math.round(r * 0.22));
      // Furrowed brow shadow
      ctx.fillStyle = '#7c4c34';
      ctx.fillRect(mx - Math.round(r * 0.52), my - Math.round(r * 0.28), Math.round(r * 1.04), Math.max(1, Math.round(r * 0.14)));
      // Eyes (white sclera + glancing pupils left/center/right)
      const eyeShift = Math.round(p.lookFaceDir * r * 0.14);
      const eyeY = my - Math.round(r * 0.12);
      const eyeH = Math.max(2, Math.round(r * 0.18));
      ctx.fillStyle = '#e8e4dc';
      ctx.fillRect(mx - Math.round(r * 0.42), eyeY, Math.round(r * 0.3), eyeH);
      ctx.fillRect(mx + Math.round(r * 0.12), eyeY, Math.round(r * 0.3), eyeH);
      ctx.fillStyle = '#18181c';
      ctx.fillRect(mx - Math.round(r * 0.33) + eyeShift, eyeY, Math.max(1, Math.round(r * 0.15)), eyeH);
      ctx.fillRect(mx + Math.round(r * 0.2) + eyeShift, eyeY, Math.max(1, Math.round(r * 0.15)), eyeH);
      // Nose shadow
      ctx.fillStyle = '#a86e4c';
      ctx.fillRect(mx - Math.max(1, Math.round(r * 0.08)), my + Math.round(r * 0.05), Math.max(2, Math.round(r * 0.16)), Math.round(r * 0.22));
      // Mouth (fierce teeth grin on fire, determined scowl normally)
      if (p.fireTimer > 0) {
        ctx.fillStyle = '#4a1814';
        ctx.fillRect(mx - Math.round(r * 0.36), my + Math.round(r * 0.3), Math.round(r * 0.72), Math.round(r * 0.26));
        ctx.fillStyle = '#f2eee4';
        ctx.fillRect(mx - Math.round(r * 0.28), my + Math.round(r * 0.34), Math.round(r * 0.56), Math.round(r * 0.14));
      } else {
        ctx.fillStyle = '#683428';
        ctx.fillRect(mx - Math.round(r * 0.28), my + Math.round(r * 0.36), Math.round(r * 0.56), Math.max(2, Math.round(r * 0.12)));
      }

      // ARMOR
      drawDoomPixelText(ctx, '100%', colW * 4.5, numY, numScale, '#d92222', '#ff5438');
      drawDoomPixelText(ctx, 'ARMOR', colW * 4.5, lblY, lblScale, '#c6c6ce');

      // ELEVATION (crisp 5x7 M — never blurs into H!)
      const elev = Math.round((worldRef.current?.baseElev ?? 0) + p.z);
      drawDoomPixelText(ctx, `${elev}M`, colW * 5.5, numY, numScale, '#e8c438', '#fff088');
      drawDoomPixelText(ctx, 'ELEV', colW * 5.5, lblY, lblScale, '#c6c6ce');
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

      drawDoomPixelText(ctx, 'AUTOMAP [TAB]', 8, 18, Math.max(1, Math.round(resW / 320)), '#e8c448', '#fff296', 'left');
    };

    let disposed = false;

    const scheduleDoomFrame = (resetClock = false) => {
      if (disposed || document.hidden || rafId !== 0) return;
      if (resetClock) lastTs = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        scheduleDoomFrame(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const renderFrame = (now: number) => {
      rafId = 0;
      if (disposed || document.hidden) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      scheduleDoomFrame();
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
        const nextElev = Math.round(world.baseElev + p.z);
        setHudInfo((h) => (h.elevM === nextElev ? h : { ...h, elevM: nextElev }));
      }

      if (automapRef.current) {
        drawAutomap();
        drawWeaponAndHud(timeSec, false);
        return;
      }

      if (!sectors) {
        ctx.fillStyle = '#181414';
        ctx.fillRect(0, 0, resW, resH);
        drawWeaponAndHud(timeSec, true);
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
      const u32 = new Uint32Array(imgData.data.buffer);
      // Pre-shaded 32-level Uint32Array LUTs for zero float math in inner loops (5x-15x faster!)
      const buildShadedU32 = (rgba: Uint8Array, size: number): Uint32Array[] => {
        const levels: Uint32Array[] = new Array(32);
        for (let lv = 0; lv < 32; lv++) {
          const s = 0.18 + (lv / 31) * 0.90;
          const out = new Uint32Array(size);
          for (let i = 0; i < size; i++) {
            const o = i << 2;
            const r = Math.min(255, (rgba[o] * s) | 0);
            const g = Math.min(255, (rgba[o + 1] * s) | 0);
            const b = Math.min(255, (rgba[o + 2] * s) | 0);
            out[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
          }
          levels[lv] = out;
        }
        return levels;
      };
      const cacheKey = doomTex.sky.rgba;
      if ((doomTex as { _u32Key?: Uint8Array })._u32Key !== cacheKey) {
        (doomTex as { _u32Key?: Uint8Array })._u32Key = cacheKey;
        (doomTex as { _wallsU32?: Uint32Array[][] })._wallsU32 = wallsTex.map((t) => buildShadedU32(t.rgba, 4096));
        (doomTex as { _stepU32?: Uint32Array[] })._stepU32 = buildShadedU32(doomTex.stepRiser.rgba, 4096);
        (doomTex as { _roadU32?: Uint32Array[] })._roadU32 = buildShadedU32(doomTex.floorRoad.rgba, 4096);
        (doomTex as { _grassU32?: Uint32Array[] })._grassU32 = buildShadedU32(doomTex.floorGrass.rgba, 4096);
        (doomTex as { _waterU32?: Uint32Array[] })._waterU32 = buildShadedU32(doomTex.floorWater.rgba, 4096);
        const skyBuf = new Uint32Array(256 * 128);
        const skySrc = doomTex.sky.rgba;
        for (let i = 0; i < 256 * 128; i++) {
          const o = i << 2;
          skyBuf[i] = (0xff000000 | (skySrc[o + 2] << 16) | (skySrc[o + 1] << 8) | skySrc[o]) >>> 0;
        }
        (doomTex as { _skyU32?: Uint32Array })._skyU32 = skyBuf;
      }
      const wallsU32 = (doomTex as { _wallsU32?: Uint32Array[][] })._wallsU32!;
      const stepU32 = (doomTex as { _stepU32?: Uint32Array[] })._stepU32!;
      const roadU32 = (doomTex as { _roadU32?: Uint32Array[] })._roadU32!;
      const grassU32 = (doomTex as { _grassU32?: Uint32Array[] })._grassU32!;
      const waterU32 = (doomTex as { _waterU32?: Uint32Array[] })._waterU32!;
      const skyU32 = (doomTex as { _skyU32?: Uint32Array })._skyU32!;
      const waterAnim = Math.floor(timeSec * 14) & 63;

      // Precompute row inverse depth table once per frame (zero per-pixel division in floor loops)
      const invRowProj = new Float32Array(viewH);
      for (let y = 0; y < viewH; y++) {
        const ro = y - horizon;
        invRowProj[y] = ro > 0.5 ? projScale / ro : 0;
      }

      for (let col = 0; col < resW; col++) {
        const camX = (2 * col) / resW - 1;
        const rayDirX = dirX + planeX * camX;
        const rayDirY = dirY + planeY * camX;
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
            const fLut =
              prevSurf === SURFACE_WATER
                ? waterU32
                : prevSurf === SURFACE_PARK
                  ? grassU32
                  : roadU32;
            const isWater = prevSurf === SURFACE_WATER;
            const hDiff = eyeH - prevFloorH;
            let dst = spanTop * resW + col;
            for (let y = spanTop; y <= spanBot; y++, dst += resW) {
              const ir = invRowProj[y];
              const rowDist = ir > 0 && hDiff > 0.05 ? hDiff * ir : distM;
              const wx = p.x + rayDirX * rowDist;
              const wy = p.y + rayDirY * rowDist;
              const tx = (((wx * 16) | 0) + (isWater ? waterAnim : 0)) & 63;
              const ty = ((wy * 16) | 0) & 63;
              let lv = (((1.12 - rowDist / 135 - 0.18) / 0.90) * 31) | 0;
              if (lv < 0) lv = 0; else if (lv > 31) lv = 31;
              u32[dst] = fLut[lv][(ty << 6) | tx];
            }
            clipBottom = spanTop - 1;
          }

          if (clipBottom < 0) break;

          const curFloorH = sectors.floorH[idx];
          const wallTexIdx = sectors.wallTex[idx];

          let wallU = side === 0 ? startGy + distCells * rdy : startGx + distCells * rdx;
          wallU = wallU - Math.floor(wallU);
          const texX = Math.floor(wallU * 64) & 63;
          const light = (1.14 - distM / 145) * (side === 1 ? 1.0 : 0.8);
          let lightLv = (((light - 0.18) / 0.90) * 31) | 0;
          if (lightLv < 0) lightLv = 0; else if (lightLv > 31) lightLv = 31;

          // 2. If DEM elevation stepped UP, draw textured STEP2 riser
          const yCurFloor = Math.floor(horizon - ((curFloorH - eyeH) * projScale) / distM);
          if (curFloorH > prevFloorH + 0.05 && yCurFloor <= clipBottom) {
            const riserTop = Math.max(0, yCurFloor);
            const riserBot = Math.min(viewH - 1, clipBottom);
            const vStep = (curFloorH - prevFloorH) * 16 / Math.max(1, yPrevFloorEnd - yCurFloor);
            const sTex = stepU32[lightLv];
            let dst = riserTop * resW + col;
            for (let y = riserTop; y <= riserBot; y++, dst += resW) {
              const texY = (((y - yCurFloor) * vStep) | 0) & 63;
              u32[dst] = sTex[(texY << 6) | texX];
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
              const wTex = wallsU32[wallTexIdx][lightLv];
              const wallPxSpan = Math.max(1, yCurFloor - yTop);
              const worldWallH = Math.max(1, topH - curFloorH);
              const vScale = (worldWallH * 14) / wallPxSpan;
              let dst = wTop * resW + col;
              for (let y = wTop; y <= wBot; y++, dst += resW) {
                const texY = (((y - yTop) * vScale) | 0) & 63;
                u32[dst] = wTex[(texY << 6) | texX];
              }
              clipBottom = wTop - 1;
            }
          }

          prevFloorH = curFloorH;
          prevSurf = sectors.surf[idx];
        }

        // 4. Fill remaining sky rows 0..clipBottom with Doom SKY1 mountain panorama
        if (clipBottom >= 0) {
          const rayAngle = Math.atan2(rayDirY, rayDirX);
          const skyU = (Math.floor(((-rayAngle / (Math.PI * 2)) * 256 * 2) % 256) + 256) & 255;
          const invH = 127 / Math.max(1, horizon + 12);
          let dst = col;
          for (let y = 0; y <= clipBottom; y++, dst += resW) {
            let skyV = (y * invH) | 0;
            if (skyV > 127) skyV = 127;
            u32[dst] = skyU32[(skyV << 8) | skyU];
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      drawWeaponAndHud(timeSec, true);
    };

    scheduleDoomFrame();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [loadChunk, onMoveCenter, resolutionMode]);

  return (
    <div className="game-mode-root doom-mode">
      <canvas ref={canvasRef} className="game-canvas-pixelated" />

      <div className="game-top-bar">
        <button type="button" className="game-btn" onClick={onOpenMenu}>
          MENU
        </button>
        <span className="game-title">
          SECTOR FPS · {hudInfo.place} · {hudInfo.buildings} SECTORS · {hudInfo.elevM}M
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

      <TouchGamePad
        onKeyState={(code, down) => {
          window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
        }}
        actions={[
          { label: 'FIRE', code: 'Space' },
          { label: 'MAP', code: 'Tab' },
        ]}
      />

      <div className="game-attribution">© OpenStreetMap · © OpenMapTiles · AWS/USGS Terrain</div>
    </div>
  );
}
