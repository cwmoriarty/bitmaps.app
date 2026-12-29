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
  onInteract?: () => void;
}

export function WebQuakeMode({
  mapRef,
  initialCenter,
  resolutionMode,
  onExit,
  onOpenMenu,
  onMoveCenter,
  onInteract,
}: WebQuakeModeProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const portRef = useRef<MessagePort | null>(null);
  const iframeReadyRef = useRef(false);
  const bootedRef = useRef(false);
  const bootTimerRef = useRef<number | null>(null);
  const worldRef = useRef<OsmWorldData | null>(null);
  const mountCenterRef = useRef(initialCenter);
  const resolutionModeRef = useRef(resolutionMode);
  resolutionModeRef.current = resolutionMode;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onInteractRef = useRef(onInteract);
  onInteractRef.current = onInteract;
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

  const clearBootTimer = useCallback(() => {
    if (bootTimerRef.current !== null) {
      window.clearTimeout(bootTimerRef.current);
      bootTimerRef.current = null;
    }
  }, []);

  const compileAndSend = useCallback(
    async (isReload: boolean, targetCenter?: [number, number]) => {
      // Wait briefly if cold-booting directly from a deep link before MapView finishes mounting
      let map = mapRef.current;
      for (let i = 0; !map && i < 20; i++) {
        await new Promise((r) => setTimeout(r, 75));
        map = mapRef.current;
      }
      if (!map) {
        setErrorMsg('Map data unavailable — check your connection and retry.');
        setStatus('');
        return;
      }
      setErrorMsg(null);
      setStatus(
        isReload
          ? 'Rebuilding BSP v29 around current position...'
          : 'Compiling OSM + 3DEP DEM into BSP v29...'
      );
      try {
        const c = targetCenter ?? [mountCenterRef.current.lng, mountCenterRef.current.lat];
        const [world, texPack] = await Promise.all([
          extractOsmWorld(map, c[0], c[1], {
            radiusM: 120,
            gridSize: 64,
            maxBuildings: 96,
            targetZoom: 16.0,
          }),
          loadQuakeRealTexturePack(),
        ]);
        const compiled = compileOsmWorldToQuakeBsp(world, texPack);
        worldRef.current = world;
        const placeName =
          world.labels.find((l) => l.kind === 'place')?.name || world.labels[0]?.name || 'BITMAPS';
        setHudStats({
          place: placeName,
          buildings: compiled.buildingCount,
          faces: compiled.faceCount,
          elevM: Math.round(world.baseElev),
          distFromCenterM: 0,
        });

        const port = portRef.current;
        if (!port) return;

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
          port.postMessage(
            {
              type: 'webquake:boot',
              vfs: vfsPayload,
              resolution: {
                width: spec?.width ?? 640,
                height: spec?.height ?? 480,
                isNative: resolutionModeRef.current === 'native',
              },
            },
            transfer
          );
        } else {
          const bspCopy = compiled.buffer.slice(0);
          port.postMessage({ type: 'webquake:reloadBsp', bsp: bspCopy }, [bspCopy]);
        }
      } catch (err) {
        clearBootTimer();
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatus('');
      }
    },
    [clearBootTimer, mapRef]
  );

  const attachSandboxChannel = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    if (portRef.current) {
      try {
        portRef.current.close();
      } catch {
        // ignore close errors
      }
      portRef.current = null;
    }
    const channel = new MessageChannel();
    portRef.current = channel.port1;
    channel.port1.onmessage = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'webquake:ready') {
        iframeReadyRef.current = true;
        void compileAndSend(false);
      } else if (d.type === 'webquake:booted') {
        bootedRef.current = true;
        clearBootTimer();
        setStatus('');
      } else if (d.type === 'webquake:reloaded') {
        setStatus('');
      } else if (d.type === 'webquake:interacted') {
        onInteractRef.current?.();
      } else if (d.type === 'webquake:error') {
        clearBootTimer();
        setErrorMsg(String(d.message || 'BSP 3D engine error'));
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
    channel.port1.start();
    // Transfer dedicated MessageChannel port into our opaque-origin sandboxed iframe
    win.postMessage({ type: 'webquake:initPort' }, '*', [channel.port2]);
  }, [clearBootTimer, compileAndSend]);

  // Guard against offline/failed iframe engine load so users never hit an infinite spinner
  useEffect(() => {
    bootTimerRef.current = window.setTimeout(() => {
      if (!bootedRef.current) {
        setErrorMsg('BSP 3D engine timed out loading (offline or WebGL unavailable).');
        setStatus('');
      }
    }, 15000);

    return () => {
      clearBootTimer();
      const port = portRef.current;
      if (port) {
        try {
          port.postMessage({ type: 'webquake:shutdown' });
          port.close();
        } catch {
          // ignore teardown errors
        }
        portRef.current = null;
      }
    };
  }, [clearBootTimer]);

  // Live-sync resolution mode changes into running BSP 3D framebuffer
  useEffect(() => {
    const port = portRef.current;
    if (!port || !iframeReadyRef.current) return;
    const spec = CRT_RESOLUTIONS.find((r) => r.id === resolutionMode);
    port.postMessage({
      type: 'webquake:resolution',
      resolution: {
        width: spec?.width ?? 640,
        height: spec?.height ?? 480,
        isNative: resolutionMode === 'native',
      },
    });
  }, [resolutionMode]);

  const sendCmd = useCallback((cmd: string) => {
    const port = portRef.current;
    if (!port) return;
    port.postMessage({ type: 'webquake:cmd', cmd });
    // Return keyboard focus to iframe immediately so WASD works without an extra click
    (document.activeElement as HTMLElement | null)?.blur?.();
    iframeRef.current?.contentWindow?.focus();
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
        sandbox="allow-scripts allow-pointer-lock"
        title="BSP 3D Engine (WebQuake GPLv2)"
        className="webquake-iframe"
        onLoad={attachSandboxChannel}
        onError={() => {
          clearBootTimer();
          setErrorMsg('Failed to load BSP 3D engine frame.');
          setStatus('');
        }}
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
            aria-pressed={noclipOn}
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
        <div className="game-overlay-status" role="status">
          <div>{status}</div>
          <div className="game-overlay-hint">CLICK VIEWPORT FOR MOUSELOOK · WASD MOVE · SPACE JUMP · ` CONSOLE</div>
        </div>
      )}

      {errorMsg && (
        <div className="game-overlay-status game-overlay-error" role="alert">
          <div>BSP 3D ERROR: {errorMsg}</div>
          <div className="action-row">
            <button type="button" className="game-btn" onClick={() => void compileAndSend(false)}>
              RETRY BSP
            </button>
            <button type="button" className="game-btn" onClick={onExit}>
              EXIT 2D
            </button>
          </div>
        </div>
      )}

      <TouchGamePad
        onKeyState={(code, down) => {
          portRef.current?.postMessage({ type: 'webquake:key', code, down });
        }}
        actions={[
          { label: 'JUMP', code: 'Space' },
          { label: 'FLY', code: 'KeyN' },
        ]}
      />

      <div className="game-attribution">
        © OpenStreetMap · © OpenMapTiles · OpenFreeMap · AWS/USGS Terrain ·{' '}
        <a href="/webquake/GNU.md" target="_blank" rel="noopener noreferrer">
          WebQuake GPLv2
        </a>
      </div>
    </div>
  );
}
