import { useCallback, useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { CRT_RESOLUTIONS, type DisplayMode, type ResolutionMode } from '../types/map';
import { TouchGamePad } from './TouchGamePad';
import { extractOsmWorld, type OsmWorldData } from '../lib/osmWorld';
import { compileOsmWorldToQuakeBsp, QUAKE_UNITS_PER_METER } from '../lib/quakeBspCompiler';
import { buildQuakeBaseVfs } from '../lib/quakeAssetsBuilder';
import { loadQuakeRealTexturePack } from '../lib/quakeTextures';

interface WebQuakeModeProps {
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  initialCenter: { lng: number; lat: number };
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  onExit: () => void;
  onOpenMenu: () => void;
  onMoveCenter?: (lon: number, lat: number, bearing: number) => void;
}

export function WebQuakeMode({
  mapRef,
  initialCenter,
  resolutionMode,
  onExit,
  onOpenMenu,
  onMoveCenter,
}: WebQuakeModeProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeReadyRef = useRef(false);
  const bootedRef = useRef(false);
  const worldRef = useRef<OsmWorldData | null>(null);
  const mountCenterRef = useRef(initialCenter);
  const resolutionModeRef = useRef(resolutionMode);
  resolutionModeRef.current = resolutionMode;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const playerQuRef = useRef<{ x: number; y: number; z: number; yaw: number }>({
    x: 0,
    y: 0,
    z: 36,
    yaw: 90,
  });

  const [status, setStatus] = useState('Extracting OSM + 3DEP DEM & compiling BSP v29...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noclipOn, setNoclipOn] = useState(false);
  const [hudStats, setHudStats] = useState({
    place: 'BITMAPS',
    buildings: 0,
    faces: 0,
    elevM: 0,
    distFromCenterM: 0,
  });

  const compileAndSend = useCallback(
    async (isReload: boolean, targetCenter?: [number, number]) => {
      // Wait briefly if cold-booting directly from a deep link before MapView finishes mounting
      let map = mapRef.current;
      for (let i = 0; !map && i < 20; i++) {
        await new Promise((r) => setTimeout(r, 75));
        map = mapRef.current;
      }
      if (!map) return;
      setErrorMsg(null);
      setStatus(isReload ? 'Rebuilding Quake 1 BSP around current position...' : 'Compiling OSM + 3DEP DEM into Quake 1 BSP v29...');
      try {
        const c = targetCenter ?? [mountCenterRef.current.lng, mountCenterRef.current.lat];
        const [world, texPack] = await Promise.all([
          extractOsmWorld(map, c[0], c[1], { radiusM: 120, gridSize: 64, maxBuildings: 96, targetZoom: 16.0 }),
          loadQuakeRealTexturePack(),
        ]);
        const compiled = compileOsmWorldToQuakeBsp(world, texPack);
        worldRef.current = world;
        const placeName = world.labels.find((l) => l.kind === 'place')?.name || world.labels[0]?.name || 'BITMAPS';
        setHudStats({
          place: placeName,
          buildings: compiled.buildingCount,
          faces: compiled.faceCount,
          elevM: Math.round(world.baseElev),
          distFromCenterM: 0,
        });

        const win = iframeRef.current?.contentWindow;
        if (!win) return;

        if (!isReload || !bootedRef.current) {
          const baseVfs = buildQuakeBaseVfs(texPack);
          const vfsPayload: Record<string, ArrayBuffer> = {};
          const transfer: ArrayBuffer[] = [];
          for (const [k, buf] of Object.entries(baseVfs)) {
            const copy = buf.slice(0);
            vfsPayload[k] = copy;
            transfer.push(copy);
          }
          const bspCopy = compiled.buffer.slice(0);
          vfsPayload['maps/bitmaps.bsp'] = bspCopy;
          transfer.push(bspCopy);
          const spec = CRT_RESOLUTIONS.find((r) => r.id === resolutionModeRef.current);
          win.postMessage(
            {
              type: 'webquake:boot',
              vfs: vfsPayload,
              resolution: {
                width: spec?.width ?? 640,
                height: spec?.height ?? 480,
                isNative: resolutionModeRef.current === 'native',
              },
            },
            window.location.origin,
            transfer
          );
        } else {
          const bspCopy = compiled.buffer.slice(0);
          win.postMessage(
            { type: 'webquake:reloadBsp', bsp: bspCopy },
            window.location.origin,
            [bspCopy]
          );
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    },
    [mapRef]
  );

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'webquake:ready') {
        iframeReadyRef.current = true;
        void compileAndSend(false);
      } else if (d.type === 'webquake:booted') {
        bootedRef.current = true;
        setStatus('');
      } else if (d.type === 'webquake:reloaded') {
        setStatus('');
      } else if (d.type === 'webquake:error') {
        setErrorMsg(String(d.message || 'WebQuake engine error'));
        setStatus('');
      } else if (d.type === 'webquake:quit') {
        onExitRef.current();
      } else if (d.type === 'webquake:telemetry') {
        const qx = Number(d.x) || 0;
        const qy = Number(d.y) || 0;
        const qz = Number(d.z) || 0;
        const yaw = Number(d.yaw) || 90;
        playerQuRef.current = { x: qx, y: qy, z: qz, yaw };
        setNoclipOn(Boolean(d.noclip));
        const xM = qx / QUAKE_UNITS_PER_METER;
        const yM = qy / QUAKE_UNITS_PER_METER;
        const baseElev = worldRef.current?.baseElev ?? 0;
        const elevM = Math.round(baseElev + (qz - 24) / QUAKE_UNITS_PER_METER);
        setHudStats((prev) => ({
          ...prev,
          elevM,
          distFromCenterM: Math.round(Math.hypot(xM, yM)),
        }));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [compileAndSend]);

  // Live-sync resolution mode changes into running WebQuake framebuffer
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !iframeReadyRef.current) return;
    const spec = CRT_RESOLUTIONS.find((r) => r.id === resolutionMode);
    win.postMessage(
      {
        type: 'webquake:resolution',
        resolution: {
          width: spec?.width ?? 640,
          height: spec?.height ?? 480,
          isNative: resolutionMode === 'native',
        },
      },
      window.location.origin
    );
  }, [resolutionMode]);

  const sendCmd = useCallback((cmd: string) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ type: 'webquake:cmd', cmd }, window.location.origin);
    // Return keyboard focus to WebQuake iframe immediately so WASD works without an extra click
    (document.activeElement as HTMLElement | null)?.blur?.();
    win.focus();
  }, []);

  const handleRebuildHere = useCallback(() => {
    if (!mapRef.current || !worldRef.current) return;
    const xM = playerQuRef.current.x / QUAKE_UNITS_PER_METER;
    const yM = playerQuRef.current.y / QUAKE_UNITS_PER_METER;
    const [lon, lat] = worldRef.current.localToLngLat(xM, yM);
    const bearing = ((90 - playerQuRef.current.yaw) % 360 + 360) % 360;
    onMoveCenter?.(lon, lat, bearing);
    (document.activeElement as HTMLElement | null)?.blur?.();
    iframeRef.current?.contentWindow?.focus();
    void compileAndSend(true, [lon, lat]);
  }, [compileAndSend, mapRef, onMoveCenter]);

  return (
    <div className="game-mode-root webquake-mode">
      <iframe
        ref={iframeRef}
        src="/webquake/host.html"
        title="BSP 3D Engine (WebQuake GPLv2)"
        className="webquake-iframe"
      />
      <div className="quake-crt-vignette" aria-hidden="true" />

      <div className="game-top-bar">
        <button type="button" className="game-btn" onClick={onOpenMenu}>
          MENU
        </button>
        <span className="game-title">
          BSP 3D · {hudStats.place} · {hudStats.buildings} BLDG · {hudStats.faces} FACES · {hudStats.elevM}M
        </span>
        <div className="game-actions">
          <button
            type="button"
            className="game-btn"
            onClick={handleRebuildHere}
            title="Compile a fresh BSP centered on your current position"
          >
            REBUILD HERE{hudStats.distFromCenterM > 55 ? ' *' : ''}
          </button>
          <button
            type="button"
            className={`game-btn${noclipOn ? ' active' : ''}`}
            onClick={() => sendCmd('noclip')}
          >
            {noclipOn ? 'NOCLIP: ON' : 'NOCLIP'}
          </button>
          <button type="button" className="game-btn" onClick={() => sendCmd('toggleconsole')}>
            CONSOLE
          </button>
          <button type="button" className="game-btn" onClick={onExit}>
            EXIT 2D
          </button>
        </div>
      </div>

      {status && (
        <div className="game-overlay-status">
          <div>{status}</div>
          <div className="game-overlay-hint">CLICK VIEWPORT FOR MOUSELOOK · WASD MOVE · SPACE JUMP · ` CONSOLE</div>
        </div>
      )}

      {errorMsg && (
        <div className="game-overlay-status game-overlay-error">
          <div>BSP 3D ERROR: {errorMsg}</div>
          <button type="button" className="game-btn" onClick={() => void compileAndSend(false)}>
            RETRY BSP
          </button>
        </div>
      )}

      <TouchGamePad
        onKeyState={(code, down) => {
          iframeRef.current?.contentWindow?.postMessage(
            { type: 'webquake:key', code, down },
            window.location.origin
          );
        }}
        actions={[
          { label: 'JUMP', code: 'Space' },
          { label: 'FIRE', code: 'ControlLeft' },
        ]}
      />

      <div className="game-attribution">
        © OpenStreetMap · © OpenMapTiles · AWS/USGS Terrain ·{' '}
        <a href="/webquake/GNU.md" target="_blank" rel="noopener noreferrer">
          WebQuake GPLv2
        </a>
      </div>
    </div>
  );
}
