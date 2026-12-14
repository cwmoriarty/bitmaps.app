import { useEffect, useRef } from 'react';
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getLabelColors, getTargetPixelRatio, resolveMapStyle } from '../lib/mapStyles';
import type { ColorScheme } from '../lib/theme';
import type {
  DisplayMode,
  LngLat,
  MapStylePreset,
  Place,
  ResolutionMode,
  RouteResult,
  SavedPlace,
} from '../types/map';

interface MapViewProps {
  stylePreset: MapStylePreset;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  ansiMode: boolean;
  colorScheme: ColorScheme;
  pmtilesUrl: string;
  selectedPlace: Place | null;
  savedPlaces: SavedPlace[];
  route: RouteResult | null;
  userLocation: LngLat | null;
  userHeading: number | null;
  isNavigating: boolean;
  onMapClick: (coords: LngLat) => void;
  onMapCenterChange?: (coords: LngLat) => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  mapRefOut: React.MutableRefObject<MapLibreMap | null>;
}

const ROUTE_SOURCE_ID = 'bitmaps-route-source';
const ROUTE_CASING_LAYER_ID = 'bitmaps-route-casing';
const ROUTE_LINE_LAYER_ID = 'bitmaps-route-line';

const ANSI_CHARS = [' ', '·', '░', '▒', '▓', '█'];
const ANSI_PALETTE: Array<[number, number, number, string]> = [
  [0, 0, 0, '#000000'],
  [170, 0, 0, '#aa0000'],
  [0, 170, 0, '#00aa00'],
  [170, 85, 0, '#aa5500'],
  [0, 0, 170, '#0000aa'],
  [170, 0, 170, '#aa00aa'],
  [0, 170, 170, '#00aaaa'],
  [170, 170, 170, '#aaaaaa'],
  [85, 85, 85, '#555555'],
  [255, 85, 85, '#ff5555'],
  [85, 255, 85, '#55ff55'],
  [255, 255, 85, '#ffff55'],
  [85, 85, 255, '#5555ff'],
  [255, 85, 255, '#ff55ff'],
  [85, 255, 255, '#55ffff'],
  [255, 255, 255, '#ffffff'],
];

function nearestAnsiColor(r: number, g: number, b: number): string {
  let best = '#000000';
  let bestDist = Infinity;
  for (const [pr, pg, pb, hex] of ANSI_PALETTE) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = hex;
    }
  }
  return best;
}

export function MapView({
  stylePreset,
  displayMode,
  resolutionMode,
  ansiMode,
  colorScheme,
  pmtilesUrl,
  selectedPlace,
  savedPlaces,
  route,
  userLocation,
  userHeading,
  isNavigating,
  onMapClick,
  onMapCenterChange,
  onSelectSavedPlace,
  mapRefOut,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ansiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const userMarkerRef = useRef<Marker | null>(null);
  const savedMarkersRef = useRef<Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  const onMapCenterChangeRef = useRef(onMapCenterChange);

  onMapClickRef.current = onMapClick;
  onMapCenterChangeRef.current = onMapCenterChange;

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, false),
      center: [-74.006, 40.7128],
      zoom: 12,
      pitch: 0,
      pixelRatio: getTargetPixelRatio(displayMode, resolutionMode),
      canvasContextAttributes: { preserveDrawingBuffer: true },
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
      }),
      'bottom-right'
    );

    map.on('style.load', () => {
      map.setProjection({ type: 'mercator' });
    });

    map.on('click', (e) => {
      onMapClickRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      onMapCenterChangeRef.current?.({ lng: c.lng, lat: c.lat });
    });

    mapRef.current = map;
    mapRefOut.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      mapRefOut.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update map style when preset, displayMode, scheme, or PMTiles URL changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, false));
  }, [stylePreset, displayMode, colorScheme, pmtilesUrl]);

  // Crisp full-DPI vintage font labels drawn AFTER vector scaling so text never turns muddy
  useEffect(() => {
    const map = mapRef.current;
    const canvas = labelsCanvasRef.current;
    if (!map || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { label: labelColor, halo: haloColor } = getLabelColors(
      stylePreset,
      displayMode,
      colorScheme
    );

    const fontSpec =
      displayMode === 'cga'
        ? '10px "Press Start 2P", monospace'
        : displayMode === 'ega'
          ? '18px "VT323", monospace'
          : '700 12px "IBM Plex Mono", monospace';

    let rafPending = false;

    const drawLabels = () => {
      rafPending = false;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;

      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (ansiMode || !map.isStyleLoaded() || !map.getSource('openmaptiles')) return;

      const features = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'place',
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
      });

      const seen = new Set<string>();
      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      ctx.font = fontSpec;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'miter';

      const sorted = features
        .map((f) => ({
          name: String(f.properties?.name || '').toUpperCase(),
          rank: Number(f.properties?.rank ?? 10),
          coords:
            f.geometry.type === 'Point' ? (f.geometry.coordinates as [number, number]) : null,
        }))
        .filter((item) => item.name && item.coords)
        .sort((a, b) => a.rank - b.rank);

      for (const item of sorted) {
        if (seen.has(item.name) || !item.coords) continue;
        seen.add(item.name);

        const pt = map.project(item.coords);
        if (pt.x < 40 || pt.x > w - 40 || pt.y < 50 || pt.y > h - 40) continue;

        const metrics = ctx.measureText(item.name);
        const padX = 12;
        const box = {
          x1: pt.x - metrics.width / 2 - padX,
          y1: pt.y - 12,
          x2: pt.x + metrics.width / 2 + padX,
          y2: pt.y + 12,
        };

        const overlaps = placed.some(
          (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
        );
        if (overlaps) continue;
        placed.push(box);

        ctx.lineWidth = 4;
        ctx.strokeStyle = haloColor;
        ctx.strokeText(item.name, Math.round(pt.x), Math.round(pt.y));
        ctx.fillStyle = labelColor;
        ctx.fillText(item.name, Math.round(pt.x), Math.round(pt.y));
      }
    };

    const schedule = () => {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(drawLabels);
      }
    };

    schedule();
    map.on('render', schedule);
    map.on('idle', schedule);
    window.addEventListener('resize', schedule);

    return () => {
      map.off('render', schedule);
      map.off('idle', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [stylePreset, displayMode, colorScheme, ansiMode]);

  // Update pixel ratio when displayMode or resolutionMode changes (Scaled vs HD Scaled)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setPixelRatio(getTargetPixelRatio(displayMode, resolutionMode));
  }, [displayMode, resolutionMode]);

  // Live CP437 ANSI ART renderer over the MapLibre WebGL canvas
  useEffect(() => {
    const map = mapRef.current;
    const outCanvas = ansiCanvasRef.current;
    if (!map || !outCanvas || !ansiMode) return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const outCtx = outCanvas.getContext('2d');
    if (!sampleCtx || !outCtx) return;

    let rafPending = false;

    const renderAnsi = () => {
      rafPending = false;
      const src = map.getCanvas();
      const w = outCanvas.clientWidth;
      const h = outCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return;

      if (outCanvas.width !== w || outCanvas.height !== h) {
        outCanvas.width = w;
        outCanvas.height = h;
      }

      const cellW = 10;
      const cellH = 16;
      const cols = Math.max(20, Math.floor(w / cellW));
      const rows = Math.max(12, Math.floor(h / cellH));

      if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
        sampleCanvas.width = cols;
        sampleCanvas.height = rows;
      }

      sampleCtx.drawImage(src, 0, 0, cols, rows);
      const { data } = sampleCtx.getImageData(0, 0, cols, rows);

      outCtx.fillStyle = '#000000';
      outCtx.fillRect(0, 0, w, h);
      outCtx.font = `${cellH}px "VT323", "Courier New", monospace`;
      outCtx.textBaseline = 'top';

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = (y * cols + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const charIdx = Math.min(ANSI_CHARS.length - 1, Math.floor(luma * ANSI_CHARS.length));
          const ch = ANSI_CHARS[charIdx];
          if (ch === ' ') continue;
          outCtx.fillStyle = nearestAnsiColor(r, g, b);
          outCtx.fillText(ch, x * cellW, y * cellH);
        }
      }
    };

    const schedule = () => {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(renderAnsi);
      }
    };

    schedule();
    map.on('render', schedule);
    window.addEventListener('resize', schedule);

    return () => {
      map.off('render', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [ansiMode, stylePreset, displayMode]);

  // Render route polyline (and re-apply after style reloads)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncRoute = () => {
      if (!map.isStyleLoaded()) return;

      const geojson: GeoJSON.FeatureCollection = route
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: route.geometry,
              },
            ],
          }
        : { type: 'FeatureCollection', features: [] };

      const existing = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
      } else if (route) {
        map.addSource(ROUTE_SOURCE_ID, { type: 'geojson', data: geojson });
        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-width': 9,
            'line-opacity': 0.85,
          },
        });
        map.addLayer({
          id: ROUTE_LINE_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': colorScheme === 'dark' ? '#74c69d' : '#2d6a4f',
            'line-width': 5.5,
          },
        });
      }
    };

    syncRoute();
    map.on('style.load', syncRoute);

    if (route && !isNavigating) {
      const bounds = new maplibregl.LngLatBounds();
      for (const [lng, lat] of route.geometry.coordinates) {
        bounds.extend([lng, lat]);
      }
      map.fitBounds(bounds, { padding: { top: 90, bottom: 260, left: 60, right: 60 }, maxZoom: 16 });
    }

    return () => {
      map.off('style.load', syncRoute);
    };
  }, [route, colorScheme, isNavigating]);

  // Selected place marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    selectedMarkerRef.current?.remove();
    selectedMarkerRef.current = null;

    if (selectedPlace) {
      const marker = new maplibregl.Marker({
        color: colorScheme === 'dark' ? '#74c69d' : '#2d6a4f',
      })
        .setLngLat([selectedPlace.coords.lng, selectedPlace.coords.lat])
        .addTo(map);
      selectedMarkerRef.current = marker;

      if (!route) {
        map.flyTo({
          center: [selectedPlace.coords.lng, selectedPlace.coords.lat],
          zoom: Math.max(map.getZoom(), 14),
          essential: true,
        });
      }
    }
  }, [selectedPlace, colorScheme, route]);

  // Saved place markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of savedMarkersRef.current) m.remove();
    savedMarkersRef.current = [];

    for (const place of savedPlaces) {
      const el = document.createElement('button');
      el.type = 'button';
      el.title = place.name;
      el.style.width = '14px';
      el.style.height = '14px';
      el.style.borderRadius = '50%';
      el.style.border = '2px solid #ffffff';
      el.style.background = '#2d6a4f';
      el.style.cursor = 'pointer';
      el.style.boxShadow = '0 2px 6px rgba(0,0,0,0.35)';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectSavedPlace(place);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([place.coords.lng, place.coords.lat])
        .addTo(map);
      savedMarkersRef.current.push(marker);
    }
  }, [savedPlaces, onSelectSavedPlace]);

  // Live user location marker & active navigation camera follow
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;

    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.style.width = '18px';
      el.style.height = '18px';
      el.style.borderRadius = '50%';
      el.style.background = '#2d6a4f';
      el.style.border = '3px solid #ffffff';
      el.style.boxShadow = '0 0 0 6px rgba(45, 106, 79, 0.25)';
      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([userLocation.lng, userLocation.lat])
        .addTo(map);
    } else {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
    }

    if (isNavigating) {
      map.easeTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: 17,
        pitch: 55,
        bearing: userHeading ?? map.getBearing(),
        duration: 600,
      });
    }
  }, [userLocation, userHeading, isNavigating]);

  const presetLabel =
    stylePreset === 'encarta98'
      ? 'ENCARTA 98'
      : stylePreset === 'arcinfo'
        ? 'ARC/INFO'
        : stylePreset === 'gmaps2005'
          ? 'GMAPS 05'
          : stylePreset === 'flightsim'
          ? 'MS FLIGHT SIM'
          : stylePreset === 'battlehawks'
            ? 'BATTLEHAWKS 42'
            : stylePreset === 'f15'
              ? 'F-15 SE III'
              : stylePreset === 'falcon4'
                ? 'FALCON 4.0'
                : stylePreset === 'owlfly2'
                  ? 'OWL FLY II'
                  : stylePreset === 'pmtiles'
            ? 'R2 PMTILES'
            : 'TIGER';

  return (
    <div className="map-container">
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <canvas ref={labelsCanvasRef} className="crisp-labels-overlay" aria-hidden="true" />
      {ansiMode && <canvas ref={ansiCanvasRef} className="ansi-overlay" aria-hidden="true" />}
      <div className="vga-grid-overlay" aria-hidden="true" />
      <footer className="vga-statusbar">
        <div className="vga-status-group">
          <span className="vga-status-cell">BITMAPS.APP // {presetLabel}</span>
          <span className="vga-status-cell vga-status-hide-sm">
            {ansiMode ? 'ANSI CP437' : displayMode.toUpperCase()} ·{' '}
            {resolutionMode === 'hd' ? 'HD SCALED' : 'SCALED'}
          </span>
        </div>
        <div className="vga-status-group">
          <span className="vga-status-cell">
            © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
