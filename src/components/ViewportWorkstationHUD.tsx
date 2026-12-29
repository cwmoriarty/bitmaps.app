import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { LngLat, MapStylePreset, Place } from '../types/map';
import type { ColorScheme } from '../lib/theme';
import { searchPlaces } from '../lib/api';

interface ViewportWorkstationHUDProps {
  preset: MapStylePreset;
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
  colorScheme: ColorScheme;
  showContours: boolean;
  showSlopeShading: boolean;
  showTrainStations: boolean;
  onToggleContours: () => void;
  onToggleSlopeShading: () => void;
  onToggleTrainStations: () => void;
  onToggleColorScheme: () => void;
  onExportPng: () => void;
  onExportPoster: () => void;
  onToggleMeasure: () => void;
  measureOpen: boolean;
  onCopyLink: () => void;
  onSelectPlace: (place: Place, query?: string) => void;
  onChangeStylePreset: (preset: MapStylePreset) => void;
  onOpenDrawer: () => void;
}

type LayerGroupId = 'roads' | 'water' | 'parks' | 'buildings' | 'rail';

const LAYER_GROUPS: ReadonlyArray<{ id: LayerGroupId; label: string; match: RegExp }> = [
  { id: 'roads', label: 'Roads', match: /(road|highway|street|motorway|trunk|path)/i },
  { id: 'water', label: 'Water', match: /(water|enc-shallows)/i },
  { id: 'parks', label: 'Landcover', match: /(park|land|green|wood)/i },
  { id: 'buildings', label: 'Buildings', match: /building/i },
  { id: 'rail', label: 'Rail & Boundary', match: /(rail|boundar|vfr-airspace)/i },
];

function computeScaleDenominator(lat: number, zoom: number): number {
  const metersPerPixel = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
  // 96 DPI => 0.000264583 m/px
  return Math.max(500, Math.round(metersPerPixel / 0.000264583));
}

function formatDms(val: number, pos: string, neg: string): string {
  const hemi = val >= 0 ? pos : neg;
  const abs = Math.abs(val);
  const deg = Math.floor(abs);
  const min = (abs - deg) * 60;
  return `${hemi} ${String(deg).padStart(pos === 'E' ? 3 : 2, '0')}°${min.toFixed(2).padStart(5, '0')}'`;
}

function formatEyeAlt(lat: number, zoom: number): string {
  const mPerPx = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
  const altM = Math.max(120, Math.round(mPerPx * 900));
  return altM >= 1000 ? `${(altM / 1000).toFixed(2)} km` : `${altM} m`;
}

function computeQuadName(lat: number, lng: number): string {
  // Approximate 7.5-minute quad grid index (0.125 deg cells)
  const latDeg = Math.floor(Math.abs(lat));
  const lngDeg = Math.floor(Math.abs(lng));
  const row = String.fromCharCode(65 + (Math.floor((Math.abs(lat) - latDeg) * 8) % 8));
  const col = (Math.floor((Math.abs(lng) - lngDeg) * 8) % 8) + 1;
  return `${lat >= 0 ? 'N' : 'S'}${latDeg} ${lng >= 0 ? 'E' : 'W'}${lngDeg} · ${row}${col} QUADRANGLE`;
}

export function ViewportWorkstationHUD({
  preset,
  mapRef,
  center,
  zoom,
  bearing,
  pitch,
  colorScheme,
  showContours,
  showSlopeShading,
  showTrainStations,
  onToggleContours,
  onToggleSlopeShading,
  onToggleTrainStations,
  onToggleColorScheme,
  onExportPng,
  onExportPoster,
  onToggleMeasure,
  measureOpen,
  onCopyLink,
  onSelectPlace,
  onChangeStylePreset,
  onOpenDrawer,
}: ViewportWorkstationHUDProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [layoutView, setLayoutView] = useState(false);
  const [cadGrid, setCadGrid] = useState(true);
  const [cadCmd, setCadCmd] = useState('');
  const [cadLog, setCadLog] = useState<string>('Command: ZOOM [n], PAN N/S/E/W, NORTH, GRID, PLOT, or <place>');
  const [pointerCoords, setPointerCoords] = useState<LngLat | null>(null);
  const pointerThrottleRef = useRef<number>(0);
  const pendingCoordsRef = useRef<LngLat | null>(null);
  const [cadHasPointer, setCadHasPointer] = useState(false);
  const [layerVis, setLayerVis] = useState<Record<LayerGroupId, boolean>>({
    roads: true,
    water: true,
    parks: true,
    buildings: true,
    rail: true,
  });

  const crossHRef = useRef<HTMLDivElement | null>(null);
  const crossVRef = useRef<HTMLDivElement | null>(null);

  const scaleDenom = useMemo(() => computeScaleDenominator(center.lat, zoom), [center.lat, zoom]);

  // Reset per-viewport transient flags on preset or theme switch
  useEffect(() => {
    setLayoutView(false);
    setLayerVis({ roads: true, water: true, parks: true, buildings: true, rail: true });
  }, [preset, colorScheme]);

  const motionDur = useCallback((ms: number) => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return 0;
    }
    return ms;
  }, []);

  // Globe 3D 04 automatically tilts into 50° perspective and resets cleanly to 0° birds-eye on exit
  useEffect(() => {
    if (preset !== 'earth3d') return;
    const m = mapRef.current;
    if (m && m.getPitch() < 30) {
      m.easeTo({ pitch: 50, duration: motionDur(350) });
    }
    return () => {
      const map = mapRef.current;
      if (map && map.getPitch() > 0) {
        map.easeTo({ pitch: 0, duration: motionDur(250) });
      }
    };
  }, [preset, mapRef, motionDur]);

  // Track pointer coordinates (throttled ~80ms to avoid 60fps React re-renders) & CAD full-viewport hairline crosshairs
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onMove = (e: { lngLat: LngLat; point: { x: number; y: number } }) => {
      pendingCoordsRef.current = { lat: e.lngLat.lat, lng: e.lngLat.lng };
      if (!pointerThrottleRef.current) {
        pointerThrottleRef.current = window.setTimeout(() => {
          pointerThrottleRef.current = 0;
          if (pendingCoordsRef.current) {
            setPointerCoords(pendingCoordsRef.current);
          }
        }, 80);
      }
      if (preset === 'cad98') {
        setCadHasPointer(true);
        if (crossHRef.current) {
          crossHRef.current.style.transform = `translate3d(0, ${Math.round(e.point.y)}px, 0)`;
        }
        if (crossVRef.current) {
          crossVRef.current.style.transform = `translate3d(${Math.round(e.point.x)}px, 0, 0)`;
        }
      }
    };
    map.on('mousemove', onMove);
    return () => {
      map.off('mousemove', onMove);
      if (pointerThrottleRef.current) {
        window.clearTimeout(pointerThrottleRef.current);
        pointerThrottleRef.current = 0;
      }
    };
  }, [mapRef, preset]);

  // Apply GIS layer visibility cleanly outside state updaters and re-sync on style.load
  useEffect(() => {
    if (preset !== 'progis' && preset !== 'desktopgis' && preset !== 'opengis') return;
    const map = mapRef.current;
    if (!map) return;

    const applyVis = () => {
      const styleLayers = map.getStyle()?.layers ?? [];
      if (styleLayers.length === 0) return;
      for (const group of LAYER_GROUPS) {
        const visible = layerVis[group.id];
        for (const layer of styleLayers) {
          if (layer.id.startsWith('decode-') || layer.id === 'background') continue;
          if (group.match.test(layer.id)) {
            try {
              map.setLayoutProperty(layer.id, 'visibility', visible ? 'visible' : 'none');
            } catch {
              // Ignore non-toggleable layers
            }
          }
        }
      }
    };

    applyVis();
    map.on('style.load', applyVis);
    return () => {
      map.off('style.load', applyVis);
    };
  }, [layerVis, preset, colorScheme, mapRef]);

  const toggleLayerGroup = useCallback((groupId: LayerGroupId) => {
    setLayerVis((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  }, []);

  const panBy = useCallback(
    (dx: number, dy: number) => {
      const m = mapRef.current;
      if (!m) return;
      m.panBy([dx, dy], { duration: motionDur(180) });
    },
    [mapRef, motionDur]
  );

  const zoomTo = useCallback(
    (z: number) => {
      const m = mapRef.current;
      if (!m) return;
      m.easeTo({ zoom: Math.max(2, Math.min(19, z)), duration: motionDur(180) });
    },
    [mapRef, motionDur]
  );

  const handleCadCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cadCmd.trim();
    if (!raw) return;
    setCadCmd('');
    const cmd = raw.toUpperCase();
    const m = mapRef.current;
    if (cmd === 'ZOOM IN' || cmd === 'ZOOM' || cmd === 'Z+' || cmd === '+') {
      m?.zoomIn({ duration: motionDur(150) });
      setCadLog('ZOOM: +1 level');
      return;
    }
    if (cmd === 'ZOOM OUT' || cmd === 'Z-' || cmd === '-') {
      m?.zoomOut({ duration: motionDur(150) });
      setCadLog('ZOOM: -1 level');
      return;
    }
    const zoomNumMatch = /^ZOOM\s+(\d+(?:\.\d+)?)$/.exec(cmd);
    if (zoomNumMatch) {
      const targetZ = Math.max(2, Math.min(19, Number.parseFloat(zoomNumMatch[1])));
      m?.easeTo({ zoom: targetZ, duration: motionDur(180) });
      setCadLog(`ZOOM: level ${targetZ}`);
      return;
    }
    if (cmd === 'PAN' || cmd.startsWith('PAN ')) {
      const dir = cmd.slice(3).trim();
      if (dir === 'N' || dir === 'NORTH' || dir === 'UP') {
        panBy(0, -180);
        setCadLog('PAN: North');
        return;
      }
      if (dir === 'S' || dir === 'SOUTH' || dir === 'DOWN') {
        panBy(0, 180);
        setCadLog('PAN: South');
        return;
      }
      if (dir === 'W' || dir === 'WEST' || dir === 'LEFT') {
        panBy(-180, 0);
        setCadLog('PAN: West');
        return;
      }
      if (dir === 'E' || dir === 'EAST' || dir === 'RIGHT') {
        panBy(180, 0);
        setCadLog('PAN: East');
        return;
      }
      setCadLog('PAN usage: PAN N | PAN S | PAN E | PAN W');
      return;
    }
    if (cmd === 'NORTH' || cmd === 'PLAN') {
      m?.easeTo({ bearing: 0, pitch: 0, duration: 200 });
      setCadLog('PLAN: Bearing 0°, Pitch 0°');
      return;
    }
    if (cmd === 'GRID') {
      setCadGrid((g) => {
        const next = !g;
        setCadLog(`GRID: ${next ? 'ON' : 'OFF'}`);
        return next;
      });
      return;
    }
    if (cmd === 'EXPORT' || cmd === 'PLOT') {
      onExportPng();
      setCadLog('PLOT: Exported PNG');
      return;
    }
    if (cmd === 'HELP') {
      setCadLog('Commands: ZOOM [n], PAN N/S/E/W, NORTH, GRID, PLOT, or <place>');
      return;
    }
    setCadLog(`LOCATE "${raw}"...`);
    try {
      const items = await searchPlaces(raw, center);
      if (items[0]) {
        onSelectPlace(items[0], raw);
        setCadLog(`LOCATE: ${items[0].name}`);
      } else {
        setCadLog(`Unknown command or place: "${raw}"`);
      }
    } catch {
      setCadLog('Search unavailable.');
    }
  };

  const displayCoords = pointerCoords ?? center;
  const normBearing = ((Math.round(bearing) % 360) + 360) % 360;
  void onOpenDrawer;

  // 1. Pro GIS / Desktop GIS 9 / Open GIS 3 Workstation Chrome
  if (preset === 'progis' || preset === 'desktopgis' || preset === 'opengis') {
    const isDesktop = preset === 'desktopgis';
    const isOpen = preset === 'opengis';
    const title = isDesktop ? 'Table of Contents' : isOpen ? 'Layers' : 'Contents';
    return (
      <div className={`ws-hud ws-${preset}`} data-theme={colorScheme}>
        {/* Top-right compact workstation ribbon */}
        <div className="ws-ribbon" role="toolbar" aria-label="GIS tools">
          <button
            type="button"
            className={`ws-btn ${sidebarOpen ? 'active' : ''}`}
            onClick={() => setSidebarOpen((v) => !v)}
          >
            {title}
          </button>
          {isDesktop && (
            <button
              type="button"
              className={`ws-btn ${layoutView ? 'active' : ''}`}
              onClick={() => setLayoutView((v) => !v)}
            >
              {layoutView ? 'Data View' : 'Layout View'}
            </button>
          )}
          <button
            type="button"
            className={`ws-btn ${measureOpen ? 'active' : ''}`}
            onClick={onToggleMeasure}
          >
            Measure
          </button>
          <button type="button" className="ws-btn" onClick={onExportPng}>
            PNG
          </button>
          <button type="button" className="ws-btn" onClick={onExportPoster}>
            Poster
          </button>
          <button type="button" className="ws-btn" onClick={onCopyLink}>
            Share
          </button>
          {!isDesktop && (
            <button type="button" className="ws-btn" onClick={onToggleColorScheme}>
              {colorScheme === 'dark' ? 'Light' : 'Dark'}
            </button>
          )}
        </div>

        {/* Collapsible Contents / Layers tree */}
        {sidebarOpen && (
          <aside className="ws-sidebar" aria-label={title}>
            <div className="ws-sidebar-head">
              <span>{title}</span>
              <button
                type="button"
                className="ws-mini-close"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close layers"
              >
                ×
              </button>
            </div>
            <div className="ws-layer-tree">
              <div className="ws-tree-root">▼ Map Frame (EPSG:3857)</div>
              {LAYER_GROUPS.map((g) => (
                <label key={g.id} className="ws-layer-row">
                  <input
                    type="checkbox"
                    checked={layerVis[g.id]}
                    onChange={() => toggleLayerGroup(g.id)}
                  />
                  <span>{g.label}</span>
                </label>
              ))}
              <label className="ws-layer-row">
                <input type="checkbox" checked={showTrainStations} onChange={onToggleTrainStations} />
                <span>Major stations</span>
              </label>
              <label className="ws-layer-row">
                <input type="checkbox" checked={showContours} onChange={onToggleContours} />
                <span>Elevation contours</span>
              </label>
              <label className="ws-layer-row">
                <input type="checkbox" checked={showSlopeShading} onChange={onToggleSlopeShading} />
                <span>Slope shading</span>
              </label>
            </div>
          </aside>
        )}

        {/* Desktop GIS 9 Printable Layout View Sheet Overlay */}
        {isDesktop && layoutView && (
          <div className="ws-layout-frame" aria-hidden="true">
            <div className="ws-layout-title-box">
              <strong>MAP LAYOUT · 1:{scaleDenom.toLocaleString()}</strong>
              <span>
                {center.lat.toFixed(4)}°, {center.lng.toFixed(4)}° · WGS 84 / Web Mercator
              </span>
            </div>
            <div className="ws-layout-north">▲ N</div>
          </div>
        )}

        {/* Bottom GIS Coordinate + Scale + CRS Status Bar */}
        <div className="ws-statusbar">
          <span>
            {displayCoords.lat.toFixed(5)}°, {displayCoords.lng.toFixed(5)}°
          </span>
          <span>1:{scaleDenom.toLocaleString()}</span>
          {isOpen && <span>Rotation {normBearing}°</span>}
          <span className="vga-status-hide-sm">EPSG:3857</span>
        </div>
      </div>
    );
  }

  // 2. CAD R14 Model Space (Full-screen Crosshairs + Interactive Command Line)
  if (preset === 'cad98') {
    return (
      <div className={`ws-hud ws-cad98${cadGrid ? ' cad-grid-on' : ''}`}>
        <div ref={crossHRef} className="cad-cross-h" style={{ opacity: cadHasPointer ? 1 : 0 }} aria-hidden="true" />
        <div ref={crossVRef} className="cad-cross-v" style={{ opacity: cadHasPointer ? 1 : 0 }} aria-hidden="true" />

        <div className="cad-cmd-dock">
          <div className="cad-cmd-log">{cadLog}</div>
          <form className="cad-cmd-form" onSubmit={handleCadCommand}>
            <label htmlFor="cad-cmd-input" className="cad-cmd-prompt">
              Command:
            </label>
            <input
              id="cad-cmd-input"
              className="cad-cmd-input"
              type="text"
              value={cadCmd}
              onChange={(e) => setCadCmd(e.target.value)}
              placeholder="ZOOM IN | NORTH | GRID | PLOT | <city>"
              autoComplete="off"
              spellCheck={false}
            />
          </form>
          <div className="cad-status-row">
            <span>
              {displayCoords.lng.toFixed(5)}, {displayCoords.lat.toFixed(5)}, 0.000
            </span>
            <button
              type="button"
              className={`cad-toggle${cadGrid ? ' active' : ''}`}
              onClick={() => setCadGrid((g) => !g)}
            >
              GRID
            </button>
            <span className="cad-toggle active">MODEL</span>
            <span className="vga-status-hide-sm">1:{scaleDenom.toLocaleString()}</span>
          </div>
        </div>
      </div>
    );
  }

  // 3. Web Atlas 98 (N/S/E/W Edge Pan Arrows + Numbered 1-10 Step Zoom Bar)
  if (preset === 'webatlas98') {
    const activeStep = Math.max(1, Math.min(10, Math.round(((zoom - 3) / 14) * 9) + 1));
    return (
      <div className="ws-hud ws-webatlas98">
        <button type="button" className="wa98-edge wa98-n" onClick={() => panBy(0, -180)} aria-label="Pan north">
          ▲ N
        </button>
        <button type="button" className="wa98-edge wa98-s" onClick={() => panBy(0, 180)} aria-label="Pan south">
          ▼ S
        </button>
        <button type="button" className="wa98-edge wa98-w" onClick={() => panBy(-180, 0)} aria-label="Pan west">
          ◄ W
        </button>
        <button type="button" className="wa98-edge wa98-e" onClick={() => panBy(180, 0)} aria-label="Pan east">
          E ►
        </button>

        <div className="wa98-zoom-bar" aria-label="Zoom level">
          <span className="wa98-zoom-cap">Zoom</span>
          {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((step) => (
            <button
              key={step}
              type="button"
              className={`wa98-zoom-num${activeStep === step ? ' active' : ''}`}
              onClick={() => zoomTo(3 + ((step - 1) / 9) * 14)}
            >
              {step}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 4. Globe 3D 04 (Circular Pan/Tilt/Rotate Ring + Eye Alt Bar)
  if (preset === 'earth3d') {
    return (
      <div className="ws-hud ws-earth3d">
        <div className="e3d-nav-ring" aria-label="3D navigation controls">
          <div className="e3d-ring-circle">
            <button
              type="button"
              className="e3d-ring-n"
              onClick={() => mapRef.current?.easeTo({ bearing: 0, duration: 220 })}
              title="Reset North"
            >
              N
            </button>
            <button
              type="button"
              className="e3d-ring-btn e3d-up"
              onClick={() => {
                const m = mapRef.current;
                if (m) m.easeTo({ pitch: Math.min(72, m.getPitch() + 12), duration: motionDur(180) });
              }}
              aria-label="Tilt up"
              title="Tilt up"
            >
              ▲
            </button>
            <button
              type="button"
              className="e3d-ring-btn e3d-down"
              onClick={() => {
                const m = mapRef.current;
                if (m) m.easeTo({ pitch: Math.max(0, m.getPitch() - 12), duration: motionDur(180) });
              }}
              aria-label="Tilt down"
              title="Tilt down"
            >
              ▼
            </button>
            <button
              type="button"
              className="e3d-ring-btn e3d-left"
              onClick={() => {
                const m = mapRef.current;
                if (m) m.easeTo({ bearing: m.getBearing() - 22, duration: motionDur(180) });
              }}
              aria-label="Rotate left"
              title="Rotate left"
            >
              ◄
            </button>
            <button
              type="button"
              className="e3d-ring-btn e3d-right"
              onClick={() => {
                const m = mapRef.current;
                if (m) m.easeTo({ bearing: m.getBearing() + 22, duration: motionDur(180) });
              }}
              aria-label="Rotate right"
              title="Rotate right"
            >
              ►
            </button>
          </div>
          <div className="e3d-zoom-col">
            <button
              type="button"
              className="e3d-zbtn"
              onClick={() => {
                const m = mapRef.current;
                if (m) zoomTo(m.getZoom() + 1);
              }}
              aria-label="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              className="e3d-zbtn"
              onClick={() => {
                const m = mapRef.current;
                if (m) zoomTo(m.getZoom() - 1);
              }}
              aria-label="Zoom out"
            >
              −
            </button>
          </div>
        </div>

        <div className="ws-statusbar ws-statusbar-dark">
          <span>{formatDms(displayCoords.lat, 'N', 'S')}</span>
          <span>{formatDms(displayCoords.lng, 'E', 'W')}</span>
          <span>Eye alt {formatEyeAlt(center.lat, zoom)}</span>
          <span className="vga-status-hide-sm">Tilt {Math.round(pitch)}°</span>
        </div>
      </div>
    );
  }

  // 5. Handheld GPS / VFR Sectional / Marine ENC / Topo Quad 7.5'
  if (preset === 'handheldgps') {
    // 250px viewport span in km = metersPerPixel * 250 / 1000
    const spanKm = ((156543 * Math.cos((center.lat * Math.PI) / 180)) / Math.pow(2, zoom)) * 0.25;
    return (
      <div className="ws-hud ws-handheldgps">
        <div className="gps-lcd-bar">
          <span>TRK {String(normBearing).padStart(3, '0')}°</span>
          <span>
            {formatDms(center.lat, 'N', 'S')} {formatDms(center.lng, 'E', 'W')}
          </span>
          <span className="vga-status-hide-sm">
            RNG {spanKm >= 1 ? `${spanKm.toFixed(1)}km` : `${Math.round(spanKm * 1000)}m`}
          </span>
        </div>
      </div>
    );
  }

  if (preset === 'vfrchart' || preset === 'marineenc') {
    const isMarine = preset === 'marineenc';
    const mPerPx = (156543 * Math.cos((center.lat * Math.PI) / 180)) / Math.pow(2, zoom);
    const nm = (mPerPx * 100) / 1852;
    return (
      <div className={`ws-hud ws-${preset}`} data-theme={isMarine ? colorScheme : 'light'}>
        <div className="chart-bar">
          <strong>{isMarine ? 'MARINE ENC · S-52' : 'VFR SECTIONAL'}</strong>
          <span>
            {formatDms(displayCoords.lat, 'N', 'S')} · {formatDms(displayCoords.lng, 'E', 'W')}
          </span>
          <span className="vga-status-hide-sm">1:{scaleDenom.toLocaleString()}</span>
          <span className="vga-status-hide-sm">
            {isMarine ? `${nm.toFixed(nm < 1 ? 2 : 1)} NM / 100px` : `HDG ${String(normBearing).padStart(3, '0')}° MAG`}
          </span>
        </div>
      </div>
    );
  }

  // 5b. Official Public-Domain USGS National Map Backcountry Stack (US Topo / Imagery Hybrid / 3DEP Relief)
  if (preset === 'usgstopo' || preset === 'usgsimagery' || preset === 'usgsshaded') {
    return (
      <div className={`ws-hud ws-usgs ws-${preset}`}>
        <div className="ws-ribbon" role="toolbar" aria-label="USGS Topo layers">
          <button
            type="button"
            className={`ws-btn ${preset === 'usgstopo' ? 'active' : ''}`}
            onClick={() => onChangeStylePreset('usgstopo')}
          >
            US Topo
          </button>
          <button
            type="button"
            className={`ws-btn ${preset === 'usgsimagery' ? 'active' : ''}`}
            onClick={() => onChangeStylePreset('usgsimagery')}
          >
            Hybrid
          </button>
          <button
            type="button"
            className={`ws-btn ${preset === 'usgsshaded' ? 'active' : ''}`}
            onClick={() => onChangeStylePreset('usgsshaded')}
          >
            Relief
          </button>
          <button
            type="button"
            className={`ws-btn ${showSlopeShading ? 'active' : ''}`}
            onClick={onToggleSlopeShading}
          >
            Slope
          </button>
          <button
            type="button"
            className={`ws-btn ${showContours ? 'active' : ''}`}
            onClick={onToggleContours}
          >
            Contours
          </button>
          <button
            type="button"
            className={`ws-btn ${measureOpen ? 'active' : ''}`}
            onClick={onToggleMeasure}
          >
            Measure
          </button>
          <button type="button" className="ws-btn" onClick={onExportPng}>
            PNG
          </button>
          <button type="button" className="ws-btn" onClick={onExportPoster}>
            Poster
          </button>
          <button type="button" className="ws-btn" onClick={onCopyLink}>
            Share
          </button>
        </div>

        <div className="ws-statusbar">
          <strong>USGS 3DEP</strong>
          <span>
            {formatDms(displayCoords.lat, 'N', 'S')} · {formatDms(displayCoords.lng, 'E', 'W')}
          </span>
          <span className="vga-status-hide-sm">1:{scaleDenom.toLocaleString()}</span>
        </div>
      </div>
    );
  }

  // 6. Topo Quad 7.5' Paper Collar
  return (
    <div className="ws-hud ws-topoquad" aria-hidden="true">
      <div className="quad-collar-top">
        <span>7.5-MINUTE SERIES (TOPOGRAPHIC)</span>
        <strong>{computeQuadName(center.lat, center.lng)}</strong>
        <span>SCALE 1:{scaleDenom.toLocaleString()}</span>
      </div>
      <div className="quad-collar-bottom">
        <span>CONTOUR INTERVAL AUTO · DATUM WGS84</span>
        <span className="quad-declination">MN ╲│ GN (TRUE NORTH)</span>
        <span>
          {formatDms(center.lat, 'N', 'S')} {formatDms(center.lng, 'E', 'W')}
        </span>
      </div>
    </div>
  );
}
