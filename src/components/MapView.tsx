import { useEffect, useRef } from 'react';
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  hexToAbgr32,
  measureBitmapTextCells,
  normalizeAsciiUpper,
  plotBitmapText,
} from '../lib/bitmapFont';
import {
  getEmulatorPalette,
  getLabelColors,
  getPixelGrid,
  getTargetPixelRatio,
  resolveMapStyle,
} from '../lib/mapStyles';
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
  showTrainStations: boolean;
  colorScheme: ColorScheme;
  pmtilesUrl: string;
  initialCenter?: LngLat;
  initialZoom?: number;
  selectedPlace: Place | null;
  savedPlaces: SavedPlace[];
  route: RouteResult | null;
  userLocation: LngLat | null;
  userHeading: number | null;
  isNavigating: boolean;
  onMapClick: (coords: LngLat) => void;
  onMapCenterChange?: (coords: LngLat) => void;
  onMapViewChange?: (view: { lng: number; lat: number; zoom: number }) => void;
  onUserInteract?: () => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  mapRefOut: React.MutableRefObject<MapLibreMap | null>;
}

const ROUTE_SOURCE_ID = 'bitmaps-route-source';
const ROUTE_CASING_LAYER_ID = 'bitmaps-route-casing';
const ROUTE_LINE_LAYER_ID = 'bitmaps-route-line';

const ANSI_CHARS = [' ', '·', '░', '▒', '▓', '█'];
// Harvard SYMAP / BASIC line-printer overstrike density symbols
const SYMAP_RAMP = [' ', '.', ':', '-', '+', '=', '*', '#', '@'];

const CGA_PALETTE_RGB: Array<[number, number, number, string]> = [
  [0, 0, 0, '#000000'],
  [85, 255, 255, '#55ffff'],
  [255, 85, 255, '#ff55ff'],
  [255, 255, 255, '#ffffff'],
];

const EGA_PALETTE_RGB: Array<[number, number, number, string]> = [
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

function buildRgb555Lut(palette: Array<[number, number, number, string]>): Uint32Array {
  const lut = new Uint32Array(32768);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let bestDist = Infinity;
        let br = 0;
        let bg = 0;
        let bb = 0;
        for (const [pr, pg, pb] of palette) {
          const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
          if (d < bestDist) {
            bestDist = d;
            br = pr;
            bg = pg;
            bb = pb;
          }
        }
        // Little-endian ABGR32 for ImageData Uint32Array view
        lut[(r5 << 10) | (g5 << 5) | b5] = (255 << 24) | (bb << 16) | (bg << 8) | br;
      }
    }
  }
  return lut;
}

const CGA_LUT = buildRgb555Lut(CGA_PALETTE_RGB);
const EGA_LUT = buildRgb555Lut(EGA_PALETTE_RGB);

function nearestAnsiColor(r: number, g: number, b: number): string {
  let best = '#000000';
  let bestDist = Infinity;
  for (const [pr, pg, pb, hex] of EGA_PALETTE_RGB) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = hex;
    }
  }
  return best;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type LabelKind = 'primary' | 'neighborhood' | 'station' | 'airport' | 'street' | 'poi';

interface ProgressiveLabelItem {
  name: string;
  kind: LabelKind;
  priority: number;
  coords: [number, number];
}

const STREET_ABBREV_PAIRS: Array<[RegExp, string]> = [
  [/\bBoulevard\b/gi, 'Blvd'],
  [/\bExpressway\b/gi, 'Expy'],
  [/\bParkway\b/gi, 'Pkwy'],
  [/\bTurnpike\b/gi, 'Tpke'],
  [/\bHighway\b/gi, 'Hwy'],
  [/\bAvenue\b/gi, 'Ave'],
  [/\bStreet\b/gi, 'St'],
  [/\bRoad\b/gi, 'Rd'],
  [/\bDrive\b/gi, 'Dr'],
  [/\bPlace\b/gi, 'Pl'],
  [/\bCourt\b/gi, 'Ct'],
  [/\bLane\b/gi, 'Ln'],
  [/\bTerrace\b/gi, 'Ter'],
  [/\bSquare\b/gi, 'Sq'],
  [/^West\s+/i, 'W '],
  [/^East\s+/i, 'E '],
  [/^North\s+/i, 'N '],
  [/^South\s+/i, 'S '],
];

function compactStreetName(raw: string): string {
  let out = raw.trim();
  if (out.length <= 16) return out;
  for (const [re, rep] of STREET_ABBREV_PAIRS) {
    out = out.replace(re, rep);
  }
  return out;
}

function clipSegmentToBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): [number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, x0 - minX],
    [dx, maxX - x0],
    [-dy, y0 - minY],
    [dy, maxY - y0],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 < t1 ? [t0, t1] : null;
}

function findVisibleStreetMidpoint(
  map: MapLibreMap,
  geom: GeoJSON.Geometry,
  viewW: number,
  viewH: number
): { coords: [number, number]; visiblePx: number } | null {
  if (geom.type === 'Point') {
    const [lng, lat] = geom.coordinates as [number, number];
    const pt = map.project([lng, lat]);
    if (pt.x < 48 || pt.x > viewW - 48 || pt.y < 54 || pt.y > viewH - 44) return null;
    return { coords: [lng, lat], visiblePx: 80 };
  }

  const lines: number[][][] =
    geom.type === 'LineString'
      ? [geom.coordinates]
      : geom.type === 'MultiLineString'
        ? geom.coordinates
        : [];
  if (lines.length === 0) return null;

  const minX = 44;
  const maxX = viewW - 44;
  const minY = 52;
  const maxY = viewH - 42;

  let bestSegs: Array<{
    c0: [number, number];
    c1: [number, number];
    len: number;
  }> | null = null;
  let bestLen = 0;

  for (const ring of lines) {
    if (ring.length < 2) continue;
    let curSegs: Array<{ c0: [number, number]; c1: [number, number]; len: number }> = [];
    let curLen = 0;

    let prevCoord = ring[0] as [number, number];
    let prevPt = map.project(prevCoord);

    for (let i = 1; i < ring.length; i++) {
      const nextCoord = ring[i] as [number, number];
      const nextPt = map.project(nextCoord);
      const clipped = clipSegmentToBox(
        prevPt.x,
        prevPt.y,
        nextPt.x,
        nextPt.y,
        minX,
        minY,
        maxX,
        maxY
      );

      if (clipped) {
        const [t0, t1] = clipped;
        const fullLen = Math.hypot(nextPt.x - prevPt.x, nextPt.y - prevPt.y);
        const segLen = (t1 - t0) * fullLen;
        if (segLen > 0.5) {
          const c0: [number, number] = [
            prevCoord[0] + (nextCoord[0] - prevCoord[0]) * t0,
            prevCoord[1] + (nextCoord[1] - prevCoord[1]) * t0,
          ];
          const c1: [number, number] = [
            prevCoord[0] + (nextCoord[0] - prevCoord[0]) * t1,
            prevCoord[1] + (nextCoord[1] - prevCoord[1]) * t1,
          ];
          curSegs.push({ c0, c1, len: segLen });
          curLen += segLen;
        }
        if (t1 < 1 && curLen > 0) {
          if (curLen > bestLen) {
            bestLen = curLen;
            bestSegs = curSegs;
          }
          curSegs = [];
          curLen = 0;
        }
      } else if (curLen > 0) {
        if (curLen > bestLen) {
          bestLen = curLen;
          bestSegs = curSegs;
        }
        curSegs = [];
        curLen = 0;
      }

      prevCoord = nextCoord;
      prevPt = nextPt;
    }

    if (curLen > bestLen) {
      bestLen = curLen;
      bestSegs = curSegs;
    }
  }

  if (!bestSegs || bestLen < 46) return null;

  const targetDist = bestLen / 2;
  let acc = 0;
  for (const seg of bestSegs) {
    if (acc + seg.len >= targetDist) {
      const t = (targetDist - acc) / seg.len;
      return {
        coords: [
          seg.c0[0] + (seg.c1[0] - seg.c0[0]) * t,
          seg.c0[1] + (seg.c1[1] - seg.c0[1]) * t,
        ],
        visiblePx: bestLen,
      };
    }
    acc += seg.len;
  }

  const last = bestSegs[bestSegs.length - 1];
  return { coords: last.c1, visiblePx: bestLen };
}

const TRANSIT_POI_CLASSES = new Set([
  'railway',
  'rail',
  'bus',
  'ferry_terminal',
  'entrance',
  'aerialway',
]);

const MAJOR_STATION_NAME_RE =
  /\b(station|terminal|central|union|penn|amtrak|junction|international|gare|hauptbahnhof|bahnhof|stazione|estaci[oó]n|centraal)\b/i;

function isMajorTrainStation(
  props: Record<string, unknown> | undefined,
  rawName: string
): boolean {
  if (!props) return false;
  const cls = String(props.class || '');
  if (cls !== 'railway' && cls !== 'rail') return false;

  const subclass = String(props.subclass || '');
  // Strictly mainline/commuter rail stations — exclude subway, tram_stop, light_rail, halt, entrance
  if (subclass && subclass !== 'station') return false;

  const rank = Number(props.rank ?? 20);
  if (rank > 14) return false;

  let langCount = 0;
  for (const key of Object.keys(props)) {
    if (key.startsWith('name:')) langCount++;
  }

  // Major rail hubs carry broad Wikidata translations (11+ languages) or explicit station/terminal naming
  if (langCount >= 11) return true;
  if (rank <= 8 && MAJOR_STATION_NAME_RE.test(rawName)) return true;
  return false;
}

function collectProgressiveMapLabels(
  map: MapLibreMap,
  isMixedCase: boolean,
  showTrainStations: boolean
): ProgressiveLabelItem[] {
  if (!map.isStyleLoaded() || !map.getSource('openmaptiles')) return [];

  const zoom = map.getZoom();
  const items: ProgressiveLabelItem[] = [];
  const format = (raw: string) => (isMixedCase ? raw.trim() : normalizeAsciiUpper(raw.trim()));

  // 1. Places: cities/towns -> villages/suburbs -> neighborhoods/quarters as zoom increases
  const placeFeatures = map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' });
  for (const f of placeFeatures) {
    if (f.geometry.type !== 'Point') continue;
    const rawName = String(f.properties?.name_en || f.properties?.name || '');
    if (!rawName) continue;
    const cls = String(f.properties?.class || '');
    const rank = Number(f.properties?.rank ?? 10);

    if ((cls === 'country' || cls === 'state') && zoom < 7.5) {
      items.push({
        name: format(rawName),
        kind: 'primary',
        priority: rank,
        coords: f.geometry.coordinates as [number, number],
      });
    } else if (cls === 'city' || cls === 'town') {
      items.push({
        name: format(rawName),
        kind: 'primary',
        priority: 10 + rank,
        coords: f.geometry.coordinates as [number, number],
      });
    } else if ((cls === 'village' || cls === 'borough') && zoom >= 10) {
      items.push({
        name: format(rawName),
        kind: 'primary',
        priority: 30 + rank,
        coords: f.geometry.coordinates as [number, number],
      });
    } else if ((cls === 'suburb' || cls === 'island') && zoom >= 11.2) {
      items.push({
        name: format(rawName),
        kind: 'neighborhood',
        priority: 45 + rank,
        coords: f.geometry.coordinates as [number, number],
      });
    } else if (
      (cls === 'neighbourhood' ||
        cls === 'quarter' ||
        cls === 'hamlet' ||
        cls === 'isolated_dwelling') &&
      zoom >= 12.2
    ) {
      items.push({
        name: format(rawName),
        kind: 'neighborhood',
        priority: 60 + rank,
        coords: f.geometry.coordinates as [number, number],
      });
    }
  }

  // 2. Airports at z >= 10.5
  if (zoom >= 10.5) {
    const airports = map.querySourceFeatures('openmaptiles', { sourceLayer: 'aerodrome_label' });
    for (const f of airports) {
      if (f.geometry.type !== 'Point') continue;
      const iata = String(f.properties?.iata || '').trim();
      const rawName = String(f.properties?.name_en || f.properties?.name || '').trim();
      if (!iata && !rawName) continue;
      const label = iata ? `[A] ${format(rawName || iata)}` : `[A] ${format(rawName)}`;
      items.push({
        name: label,
        kind: 'airport',
        priority: 38,
        coords: f.geometry.coordinates as [number, number],
      });
    }
  }

  // 3. Major Train Stations (z >= 11.3, when enabled) and progressive non-transit Locations/POIs (z >= 13+)
  if (zoom >= 11.3) {
    const pois = map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' });
    const maxPoiRank = zoom >= 15.3 ? 28 : zoom >= 14.2 ? 15 : zoom >= 13.0 ? 7 : 0;

    for (const f of pois) {
      if (f.geometry.type !== 'Point') continue;
      const rawName = String(f.properties?.name_en || f.properties?.name || '').trim();
      if (!rawName) continue;
      const cls = String(f.properties?.class || '');
      const rank = Number(f.properties?.rank ?? 20);

      if (TRANSIT_POI_CLASSES.has(cls)) {
        // Never allow minor subway/bus/light-rail stops to leak into general POIs
        if (showTrainStations && isMajorTrainStation(f.properties as Record<string, unknown>, rawName)) {
          let langCount = 0;
          for (const key of Object.keys(f.properties ?? {})) {
            if (key.startsWith('name:')) langCount++;
          }
          items.push({
            name: `[T] ${format(rawName)}`,
            kind: 'station',
            priority: 46 + Math.max(0, 12 - Math.min(12, Math.floor(langCount / 3))) + Math.min(rank, 10),
            coords: f.geometry.coordinates as [number, number],
          });
        }
      } else if (maxPoiRank > 0 && rank <= maxPoiRank) {
        items.push({
          name: format(rawName),
          kind: 'poi',
          priority: 80 + rank,
          coords: f.geometry.coordinates as [number, number],
        });
      }
    }
  }

  // 4. Progressive Street & Highway Names as user zooms in (z >= 13.0)
  if (zoom >= 13.0) {
    const canvasEl = map.getCanvas();
    const viewW = canvasEl.clientWidth || 1024;
    const viewH = canvasEl.clientHeight || 768;
    const streets = map.querySourceFeatures('openmaptiles', {
      sourceLayer: 'transportation_name',
    });

    const bestStreets = new Map<
      string,
      { name: string; priority: number; coords: [number, number]; visiblePx: number }
    >();

    for (const f of streets) {
      const cls = String(f.properties?.class || '');
      let classPriority = 0;
      if (cls === 'motorway' || cls === 'trunk') {
        classPriority = 71;
      } else if ((cls === 'primary' || cls === 'secondary') && zoom >= 13.5) {
        classPriority = cls === 'primary' ? 74 : 76;
      } else if (cls === 'tertiary' && zoom >= 14.2) {
        classPriority = 80;
      } else if (cls === 'minor' && zoom >= 14.8) {
        classPriority = 84;
      } else if (cls === 'service' && zoom >= 16.4) {
        classPriority = 92;
      } else {
        continue;
      }

      const rawName = String(
        f.properties?.name_en || f.properties?.name || f.properties?.ref || ''
      ).trim();
      if (!rawName) continue;

      const mid = findVisibleStreetMidpoint(map, f.geometry, viewW, viewH);
      if (!mid) continue;

      const labelText = format(compactStreetName(rawName));
      const prev = bestStreets.get(labelText);
      if (!prev || mid.visiblePx > prev.visiblePx) {
        bestStreets.set(labelText, {
          name: labelText,
          priority: classPriority,
          coords: mid.coords,
          visiblePx: mid.visiblePx,
        });
      }
    }

    for (const st of bestStreets.values()) {
      items.push({
        name: st.name,
        kind: 'street',
        priority: st.priority,
        coords: st.coords,
      });
    }
  }

  items.sort((a, b) => a.priority - b.priority);
  return items;
}

function createCrosshairElement(fg: string, bg: string, size = 16, interactive = false): HTMLElement {
  const el = document.createElement(interactive ? 'button' : 'div');
  if (interactive) (el as HTMLButtonElement).type = 'button';
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.padding = '0';
  el.style.border = 'none';
  el.style.background = 'transparent';
  el.style.cursor = interactive ? 'pointer' : 'default';
  // Strictly 2x2 even-coordinate pixel blocks inside 16x16 viewBox (1:1 at 16px, 2:1 at 32px)
  el.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges">
    <path d="M6 0h4v4h2v2h4v4h-4v2h-2v4H6v-4H4v-2H0V6h4V4h2z" fill="${bg}"/>
    <path d="M6 2h4v4h4v4h-4v4H6v-4H2V6h4z" fill="${fg}"/>
    <rect x="6" y="6" width="4" height="4" fill="${bg}"/>
    <rect x="6" y="6" width="2" height="2" fill="${fg}"/>
  </svg>`;
  return el;
}

function installPixelVectorShaders(map: MapLibreMap): void {
  const gl = (map.getCanvas().getContext('webgl2') ||
    map.getCanvas().getContext('webgl')) as
    | ((WebGLRenderingContext | WebGL2RenderingContext) & { __pixelVectorPatched?: boolean })
    | null;
  if (!gl || gl.__pixelVectorPatched) return;
  gl.__pixelVectorPatched = true;

  const origShaderSource = gl.shaderSource.bind(gl);
  gl.shaderSource = (shader: WebGLShader, source: string) => {
    let patched = source;
    if (patched.includes('blur2=')) {
      // Eliminate MapLibre SDF line edge & dash feathering for hard 1-bit pixel vectors
      if (patched.includes('dash_alpha*opacity')) {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*\(alpha\*dash_alpha\*opacity\);/,
          'alpha*=dash_alpha;if(alpha<0.46){discard;}alpha=1.0;$1=color*(alpha*opacity);'
        );
      } else if (patched.includes('(alpha*opacity)')) {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*\(alpha\*opacity\);/,
          'if(alpha<0.46){discard;}alpha=1.0;$1=color*(alpha*opacity);'
        );
      } else {
        patched = patched.replace(
          /(gl_FragColor|fragColor)=color\*alpha\*opacity;/,
          'if(alpha<0.46){discard;}alpha=1.0;$1=color*alpha*opacity;'
        );
      }
    } else if (patched.includes('extrude_length') && patched.includes('antialiased_blur')) {
      // Eliminate circle marker outer smoothstep feathering
      patched = patched.replace(
        /(gl_FragColor|fragColor)=v_visibility\*opacity_t\*mix\(color\*opacity,stroke_color\*stroke_opacity,color_t\);/,
        'if(extrude_length>1.0){discard;}opacity_t=1.0;color_t=step(0.5,color_t);$1=v_visibility*opacity_t*mix(color*opacity,stroke_color*stroke_opacity,color_t);'
      );
    }
    origShaderSource(shader, patched);
  };
}

export function MapView({
  stylePreset,
  displayMode,
  resolutionMode,
  ansiMode,
  showTrainStations,
  colorScheme,
  pmtilesUrl,
  initialCenter = { lng: -74.006, lat: 40.7128 },
  initialZoom = 12,
  selectedPlace,
  savedPlaces,
  route,
  userLocation,
  userHeading,
  isNavigating,
  onMapClick,
  onMapCenterChange,
  onMapViewChange,
  onUserInteract,
  onSelectSavedPlace,
  mapRefOut,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hwCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ansiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const basicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const userMarkerRef = useRef<Marker | null>(null);
  const savedMarkersRef = useRef<Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  const onMapCenterChangeRef = useRef(onMapCenterChange);
  const onMapViewChangeRef = useRef(onMapViewChange);
  const onUserInteractRef = useRef(onUserInteract);

  onMapClickRef.current = onMapClick;
  onMapCenterChangeRef.current = onMapCenterChange;
  onMapViewChangeRef.current = onMapViewChange;
  onUserInteractRef.current = onUserInteract;

  // Initialize MapLibre once with WebGL MSAA & fragment-shader SDF antialiasing disabled
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, resolutionMode),
      center: [initialCenter.lng, initialCenter.lat],
      zoom: initialZoom,
      pitch: 0,
      pixelRatio: getTargetPixelRatio(displayMode, resolutionMode, stylePreset),
      canvasContextAttributes: { antialias: false, preserveDrawingBuffer: true },
      attributionControl: false,
    });

    installPixelVectorShaders(map);

    // Custom PixelZoomControls + CompassRose replace MapLibre's default smooth-SVG NavigationControl

    map.on('movestart', (e) => {
      if (e.originalEvent) onUserInteractRef.current?.();
    });

    map.on('zoomstart', (e) => {
      if (e.originalEvent) onUserInteractRef.current?.();
    });

    map.on('click', (e) => {
      onUserInteractRef.current?.();
      onMapClickRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      onMapCenterChangeRef.current?.({ lng: c.lng, lat: c.lat });
      onMapViewChangeRef.current?.({ lng: c.lng, lat: c.lat, zoom: map.getZoom() });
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

  // Update map style & projection when preset, displayMode, resolutionMode, scheme, or PMTiles URL changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextProjection = stylePreset === 'encarta98' && displayMode === 'vga' ? 'globe' : 'mercator';
    const applyProj = () => {
      if (map.isStyleLoaded()) {
        map.setProjection({ type: nextProjection });
      }
    };
    map.setStyle(resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl, resolutionMode));
    map.once('style.load', applyProj);
    return () => {
      map.off('style.load', applyProj);
    };
  }, [stylePreset, displayMode, resolutionMode, colorScheme, pmtilesUrl]);

  // Update pixel ratio when displayMode, resolutionMode, or stylePreset changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setPixelRatio(getTargetPixelRatio(displayMode, resolutionMode, stylePreset));
  }, [displayMode, resolutionMode, stylePreset]);

  // Unified SCALED Pixel Framebuffer:
  // When grid > 1x1 (CGA 3x4, EGA 2x3, VGA 2x2), vectors, coordinate grid ticks, and post-scale 1-bit 5x7
  // bitmap labels are all plotted into ONE shared Uint32Array(cols * rows) buffer so every pixel aligns 100%.
  const grid = getPixelGrid(displayMode, resolutionMode, stylePreset);
  const isScaledGrid = grid.x > 1 || grid.y > 1;
  const useUnifiedFramebuffer =
    !ansiMode && stylePreset !== 'basic' && (isScaledGrid || displayMode === 'cga' || displayMode === 'ega');

  useEffect(() => {
    const map = mapRef.current;
    const hwCanvas = hwCanvasRef.current;
    if (!map || !hwCanvas || !useUnifiedFramebuffer) return;

    const ctx = hwCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const lut = displayMode === 'cga' ? CGA_LUT : displayMode === 'ega' ? EGA_LUT : null;
    const gridTickAbgr =
      displayMode === 'cga'
        ? hexToAbgr32('#55ffff')
        : displayMode === 'ega'
          ? hexToAbgr32('#00aaaa')
          : hexToAbgr32(colorScheme === 'dark' ? '#1e382b' : '#c9d4ce');

    let rafPending = false;

    const renderUnifiedFrame = () => {
      rafPending = false;
      const src = map.getCanvas();
      const host = containerRef.current;
      const w = host?.clientWidth ?? hwCanvas.clientWidth;
      const h = host?.clientHeight ?? hwCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return;

      const curGrid = getPixelGrid(displayMode, resolutionMode, stylePreset);
      // Respect active pixel grid step (1px in HD SCALED, 2px in SCALED) so map vectors match UI & labels 1:1
      const baseStep = curGrid.x;
      const cols = Math.max(32, Math.floor(w / baseStep));
      const rows = Math.max(24, Math.floor(h / baseStep));

      const exactW = cols * baseStep;
      const exactH = rows * baseStep;
      hwCanvas.style.width = `${exactW}px`;
      hwCanvas.style.height = `${exactH}px`;

      if (hwCanvas.width !== cols || hwCanvas.height !== rows) {
        hwCanvas.width = cols;
        hwCanvas.height = rows;
      }

      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cols, rows);
      const copyW = Math.min(cols, src.width);
      const copyH = Math.min(rows, src.height);
      ctx.drawImage(src, 0, 0, copyW, copyH, 0, 0, copyW, copyH);
      const img = ctx.getImageData(0, 0, cols, rows);
      const data = img.data;
      const u32 = new Uint32Array(data.buffer);

      // Step 1: Hardware palette quantization (CGA 4-color / EGA 16-color)
      if (lut) {
        for (let i = 0, len = u32.length; i < len; i++) {
          const off = i << 2;
          const idx = ((data[off] >> 3) << 10) | ((data[off + 1] >> 3) << 5) | (data[off + 2] >> 3);
          u32[i] = lut[idx];
        }
      }

      // Step 2: Plot subtle 64px coordinate grid intersection ticks on the exact active pixel lattice
      if (stylePreset !== 'gmaps2005') {
        const tickInterval = Math.round(64 / baseStep);
        for (let gy = tickInterval; gy < rows; gy += tickInterval) {
          const rowOff = gy * cols;
          for (let gx = tickInterval; gx < cols; gx += tickInterval) {
            u32[rowOff + gx] = gridTickAbgr;
          }
        }
      }

      ctx.putImageData(img, 0, 0);
    };

    const schedule = () => {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(renderUnifiedFrame);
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
  }, [useUnifiedFramebuffer, displayMode, resolutionMode, stylePreset, colorScheme]);

  // HD-only labels: full-DPI 1-bit IBM PC BIOS bitmap glyphs (or mixed-case Arial/Georgia for 2005 GMaps / Encarta 98)
  useEffect(() => {
    const map = mapRef.current;
    const canvas = labelsCanvasRef.current;
    if (!map || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const {
      label: labelColor,
      subLabel: subLabelColor,
      transit: transitColor,
      halo: haloColor,
    } = getLabelColors(stylePreset, displayMode, colorScheme);
    const [hr, hg, hb] = parseHexRgb(haloColor);

    const isModernMixedCase =
      displayMode === 'vga' && (stylePreset === 'gmaps2005' || stylePreset === 'encarta98');

    // Exact 1:1 native ROM bitmap sizes (16px for 8x16/9x16 fonts, 14px for EGA 8x14) — zero fractional scaling
    const fontSpec =
      displayMode === 'cga'
        ? '16px "IBM QBasic 9x16", monospace'
        : displayMode === 'ega'
          ? '14px "IBM EGA 8x14", monospace'
          : stylePreset === 'gmaps2005'
            ? '700 16px Arial, Helvetica, sans-serif'
            : stylePreset === 'encarta98'
              ? '700 16px Georgia, "Times New Roman", serif'
              : '16px "IBM VGA 8x16", monospace';

    // Offscreen 1-bit glyph stamp cache so BIOS bitmap labels have ZERO grayscale anti-aliasing
    const stampCache = new Map<string, HTMLCanvasElement>();
    const scratch = document.createElement('canvas');
    const scratchCtx = scratch.getContext('2d', { willReadFrequently: true });

    const get1BitStamp = (text: string, fgHex: string): HTMLCanvasElement | null => {
      const cacheKey = `${fgHex}:${text}`;
      const cached = stampCache.get(cacheKey);
      if (cached) return cached;
      if (!scratchCtx) return null;
      const [lr, lg, lb] = parseHexRgb(fgHex);

      scratchCtx.font = fontSpec;
      const m = scratchCtx.measureText(text);
      const sw = Math.max(8, Math.ceil(m.width) + 6);
      const sh = 24;
      scratch.width = sw;
      scratch.height = sh;

      scratchCtx.clearRect(0, 0, sw, sh);
      scratchCtx.font = fontSpec;
      scratchCtx.textAlign = 'center';
      scratchCtx.textBaseline = 'middle';
      scratchCtx.fillStyle = '#ffffff';
      scratchCtx.fillText(text, Math.floor(sw / 2), Math.floor(sh / 2));

      const mask = scratchCtx.getImageData(0, 0, sw, sh);
      const md = mask.data;

      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const octx = out.getContext('2d');
      if (!octx) return null;
      const outImg = octx.createImageData(sw, sh);
      const od = outImg.data;

      // Pass 1: 1px 8-neighbor hard 1-bit halo
      for (let y = 1; y < sh - 1; y++) {
        for (let x = 1; x < sw - 1; x++) {
          const i = (y * sw + x) * 4;
          if (md[i + 3] >= 112) continue;
          if (
            md[i - 4 + 3] >= 112 ||
            md[i + 4 + 3] >= 112 ||
            md[i - sw * 4 + 3] >= 112 ||
            md[i + sw * 4 + 3] >= 112
          ) {
            od[i] = hr;
            od[i + 1] = hg;
            od[i + 2] = hb;
            od[i + 3] = 255;
          }
        }
      }

      // Pass 2: 1-bit foreground glyph pixels
      for (let i = 0; i < md.length; i += 4) {
        if (md[i + 3] >= 112) {
          od[i] = lr;
          od[i + 1] = lg;
          od[i + 2] = lb;
          od[i + 3] = 255;
        }
      }

      octx.putImageData(outImg, 0, 0);
      stampCache.set(cacheKey, out);
      return out;
    };

    let rafPending = false;

    const drawLabels = () => {
      rafPending = false;
      const host = containerRef.current;
      const w = host?.clientWidth ?? canvas.clientWidth;
      const h = host?.clientHeight ?? canvas.clientHeight;
      if (!w || !h) return;

      const curGrid = getPixelGrid(displayMode, resolutionMode, stylePreset);
      const step = curGrid.x;
      const cols = Math.max(32, Math.floor(w / step));
      const rows = Math.max(24, Math.floor(h / step));

      canvas.style.width = `${cols * step}px`;
      canvas.style.height = `${rows * step}px`;
      if (canvas.width !== cols || canvas.height !== rows) {
        canvas.width = cols;
        canvas.height = rows;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cols, rows);

      if (
        ansiMode ||
        stylePreset === 'basic' ||
        !map.isStyleLoaded() ||
        !map.getSource('openmaptiles')
      ) {
        return;
      }

      const sorted = collectProgressiveMapLabels(map, isModernMixedCase, showTrainStations);
      const seen = new Set<string>();
      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const placedStations: Array<{ x: number; y: number }> = [];

      // When step > 1 (SCALED 2x2 grid), plot directly into a cols x rows Uint32Array buffer
      // so every glyph dot, halo dot, and station square is an exact 2x2 CSS pixel block on the map lattice!
      if (step > 1) {
        const img = ctx.createImageData(cols, rows);
        const u32 = new Uint32Array(img.data.buffer);
        const haloAbgr = hexToAbgr32(haloColor);

        for (const item of sorted) {
          const upper = normalizeAsciiUpper(item.name);
          if (seen.has(upper)) continue;

          const pt = map.project(item.coords);
          if (pt.x < 40 || pt.x > w - 40 || pt.y < 50 || pt.y > h - 40) continue;

          if (item.kind === 'station') {
            const nearSameHub = placedStations.some(
              (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
            );
            if (nearSameHub) continue;
          }

          const cellX = Math.round(pt.x / step);
          const cellY = Math.round(pt.y / step);
          const labelCellY = item.kind === 'station' ? cellY - 7 : cellY;

          const dims = measureBitmapTextCells(upper);
          if (dims.w === 0) continue;
          const padCellsX = item.kind === 'street' ? 3 : 5;
          const halfCellsH = item.kind === 'street' ? 5 : 6;
          const box = {
            x1: cellX - dims.w / 2 - padCellsX,
            y1: labelCellY - halfCellsH,
            x2: cellX + dims.w / 2 + padCellsX,
            y2: labelCellY + halfCellsH,
          };

          const overlaps = placed.some(
            (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
          );
          if (overlaps) continue;

          seen.add(upper);
          placed.push(box);

          if (item.kind === 'station') {
            placedStations.push({ x: pt.x, y: pt.y });
            const trAbgr = hexToAbgr32(transitColor);
            for (let dy = -2; dy <= 2; dy++) {
              const ny = cellY + dy;
              if (ny < 0 || ny >= rows) continue;
              for (let dx = -2; dx <= 2; dx++) {
                const nx = cellX + dx;
                if (nx < 0 || nx >= cols) continue;
                const isBorder = Math.abs(dx) === 2 || Math.abs(dy) === 2;
                u32[ny * cols + nx] = isBorder ? haloAbgr : trAbgr;
              }
            }
          }

          const fgHex =
            item.kind === 'station' || item.kind === 'airport'
              ? transitColor
              : item.kind === 'neighborhood' || item.kind === 'street' || item.kind === 'poi'
                ? subLabelColor
                : labelColor;

          plotBitmapText(u32, cols, rows, upper, cellX, labelCellY, hexToAbgr32(fgHex), haloAbgr);
        }

        ctx.putImageData(img, 0, 0);
        return;
      }

      // HD SCALED (1x1 CSS pixel grid): stamp exact 1:1 native ROM 1-bit bitmap glyphs
      ctx.font = fontSpec;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const item of sorted) {
        if (seen.has(item.name)) continue;

        const pt = map.project(item.coords);
        if (pt.x < 40 || pt.x > w - 40 || pt.y < 50 || pt.y > h - 40) continue;

        if (item.kind === 'station') {
          const nearSameHub = placedStations.some(
            (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2 < 72 * 72
          );
          if (nearSameHub) continue;
        }

        const snapX = Math.round(pt.x);
        const snapY = Math.round(pt.y);
        const labelY = item.kind === 'station' ? snapY - 12 : snapY;

        const metrics = ctx.measureText(item.name);
        const padX = item.kind === 'street' ? 6 : 10;
        const halfH = item.kind === 'street' ? 8 : 11;
        const box = {
          x1: snapX - metrics.width / 2 - padX,
          y1: labelY - halfH,
          x2: snapX + metrics.width / 2 + padX,
          y2: labelY + halfH,
        };

        const overlaps = placed.some(
          (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
        );
        if (overlaps) continue;

        seen.add(item.name);
        placed.push(box);
        if (item.kind === 'station') {
          placedStations.push({ x: pt.x, y: pt.y });
          ctx.fillStyle = haloColor;
          ctx.fillRect(snapX - 3, snapY - 3, 6, 6);
          ctx.fillStyle = transitColor;
          ctx.fillRect(snapX - 2, snapY - 2, 4, 4);
        }

        const fgHex =
          item.kind === 'station' || item.kind === 'airport'
            ? transitColor
            : item.kind === 'neighborhood' || item.kind === 'street' || item.kind === 'poi'
              ? subLabelColor
              : labelColor;

        const stamp = get1BitStamp(item.name, fgHex);
        if (stamp) {
          ctx.drawImage(
            stamp,
            Math.round(snapX - stamp.width / 2),
            Math.round(labelY - stamp.height / 2)
          );
        }
      }
    };

    const schedule = () => {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(drawLabels);
      }
    };

    if (document.fonts?.ready) {
      document.fonts.ready.then(schedule).catch(() => {});
    }
    schedule();
    map.on('render', schedule);
    map.on('idle', schedule);
    window.addEventListener('resize', schedule);

    return () => {
      map.off('render', schedule);
      map.off('idle', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [
    useUnifiedFramebuffer,
    stylePreset,
    displayMode,
    resolutionMode,
    colorScheme,
    ansiMode,
    showTrainStations,
  ]);

  // Live CP437 ANSI ART renderer using authentic IBM VGA 8x16 glyphs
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

      const grid = getPixelGrid(displayMode, resolutionMode, stylePreset);
      const cellW = Math.max(8, grid.x * 4);
      const cellH = Math.max(16, grid.y * 6);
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
      outCtx.font = `${cellH}px "IBM VGA 8x16", monospace`;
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
  }, [ansiMode, stylePreset, displayMode, resolutionMode]);

  // Harvard SYMAP / BASIC 132-column tractor-feed line printer mode (no double-overdraw, cleared label margins, sprocket holes)
  useEffect(() => {
    const map = mapRef.current;
    const outCanvas = basicCanvasRef.current;
    if (!map || !outCanvas || stylePreset !== 'basic') return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const outCtx = outCanvas.getContext('2d');
    if (!sampleCtx || !outCtx) return;

    let timerId = 0;
    let lines: string[] = [];
    let currentRow = 0;

    const startPrintJob = () => {
      window.clearInterval(timerId);
      const src = map.getCanvas();
      const w = outCanvas.clientWidth;
      const h = outCanvas.clientHeight;
      if (!w || !h || !src.width || !src.height) return;

      const dpr = window.devicePixelRatio || 1;
      outCanvas.width = Math.round(w * dpr);
      outCanvas.height = Math.round(h * dpr);
      outCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cellW = 8;
      const cellH = 14;
      const marginSprocket = 22;
      // Authentic 132-column mainframe/wide-carriage fanfold (or 80-col on narrow viewports)
      const maxCols = w >= 1120 ? 132 : w >= 700 ? 80 : Math.max(32, Math.floor((w - 44) / cellW));
      const cols = Math.min(maxCols, Math.max(32, Math.floor((w - marginSprocket * 2) / cellW)));
      const rows = Math.max(16, Math.floor(h / cellH));
      const sheetW = cols * cellW + marginSprocket * 2;
      const sheetX = Math.max(0, Math.floor((w - sheetW) / 2));

      // Dark platen backdrop outside the fanfold paper
      outCtx.fillStyle = '#1b1f1d';
      outCtx.fillRect(0, 0, w, h);

      const drawRowPaper = (rowIdx: number) => {
        const y = rowIdx * cellH;
        const isGreenBar = Math.floor(rowIdx / 3) % 2 === 1;
        outCtx.fillStyle = isGreenBar ? '#e4eedf' : '#f4f2e8';
        outCtx.fillRect(sheetX, y, sheetW, cellH);

        if (rowIdx % 3 === 0) {
          outCtx.fillStyle = 'rgba(45, 106, 79, 0.22)';
          outCtx.fillRect(sheetX, y, sheetW, 1);
        }

        // Left & right tractor-feed perforation borders & sprocket holes
        outCtx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        outCtx.fillRect(sheetX + marginSprocket - 3, y, 1, cellH);
        outCtx.fillRect(sheetX + sheetW - marginSprocket + 2, y, 1, cellH);

        if (rowIdx % 2 === 0) {
          outCtx.fillStyle = '#1b1f1d';
          outCtx.beginPath();
          outCtx.arc(sheetX + 10, y + cellH / 2, 3.2, 0, Math.PI * 2);
          outCtx.arc(sheetX + sheetW - 10, y + cellH / 2, 3.2, 0, Math.PI * 2);
          outCtx.fill();
        }
      };

      for (let r = 0; r < rows + 1; r++) {
        drawRowPaper(r);
      }

      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
      sampleCtx.drawImage(src, 0, 0, cols, rows);
      const { data } = sampleCtx.getImageData(0, 0, cols, rows);

      const grid: string[][] = [];
      for (let y = 0; y < rows; y++) {
        const rowChars: string[] = [];
        for (let x = 0; x < cols; x++) {
          const i = (y * cols + x) * 4;
          const luma = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
          const ink = 1 - luma;
          const idx = Math.min(SYMAP_RAMP.length - 1, Math.floor(ink * SYMAP_RAMP.length));
          rowChars.push(SYMAP_RAMP[idx]);
        }
        grid.push(rowChars);
      }

      // Stamp progressive uppercase labels (cities, neighborhoods, major train stations, POIs) with a 1-char blank margin
      const basicItems = collectProgressiveMapLabels(map, false, showTrainStations);
      const seen = new Set<string>();
      const occupiedRows = new Map<number, Array<[number, number]>>();

      for (const item of basicItems) {
        if (seen.has(item.name)) continue;
        seen.add(item.name);
        const pt = map.project(item.coords);
        const r = Math.floor(pt.y / cellH);
        const relX = Math.round(((pt.x - sheetX - marginSprocket) / (cols * cellW)) * cols);
        const padded = ` ${item.name} `;
        const cStart = Math.floor(relX - padded.length / 2);
        const cEnd = cStart + padded.length;
        if (r >= 1 && r < rows - 1 && cStart >= 0 && cEnd < cols) {
          const rowSpans = occupiedRows.get(r) ?? [];
          if (rowSpans.some(([s, e]) => !(cEnd < s || cStart > e))) continue;
          rowSpans.push([cStart, cEnd]);
          occupiedRows.set(r, rowSpans);
          for (let k = 0; k < padded.length; k++) {
            grid[r][cStart + k] = padded[k];
          }
        }
      }

      lines = grid.map((r) => r.join(''));
      currentRow = 0;

      outCtx.font = `14px "Courier New", Courier, monospace`;
      outCtx.textBaseline = 'top';

      timerId = window.setInterval(() => {
        if (currentRow >= lines.length) {
          window.clearInterval(timerId);
          return;
        }
        // Redraw clean paper strip on current row (prevents double-overdraw & clears previous printhead bar)
        drawRowPaper(currentRow);
        outCtx.font = `14px "Courier New", Courier, monospace`;
        outCtx.fillStyle = '#1f2421';
        outCtx.fillText(lines[currentRow], sheetX + marginSprocket, currentRow * cellH + 1);

        // Draw active printhead guide bar on next row
        if (currentRow + 1 < lines.length) {
          drawRowPaper(currentRow + 1);
          outCtx.fillStyle = 'rgba(170, 0, 0, 0.25)';
          outCtx.fillRect(
            sheetX + marginSprocket,
            (currentRow + 1) * cellH + cellH - 2,
            cols * cellW,
            2
          );
        }

        currentRow += 1;
      }, 65);
    };

    const onIdle = () => startPrintJob();
    map.on('idle', onIdle);
    window.addEventListener('resize', onIdle);
    if (map.loaded()) {
      startPrintJob();
    }

    return () => {
      window.clearInterval(timerId);
      map.off('idle', onIdle);
      window.removeEventListener('resize', onIdle);
    };
  }, [stylePreset, showTrainStations]);

  // Render route polyline using palette-accurate colors & square/miter vector joins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const palette = getEmulatorPalette(stylePreset, displayMode, colorScheme);
    const px = getPixelGrid(displayMode, resolutionMode, stylePreset).x;
    const casingWidth = Number(
      ((displayMode === 'cga' || displayMode === 'ega' ? 3.1 : 5.1) * px).toFixed(2)
    );
    const lineWidth = Number(
      ((displayMode === 'cga' || displayMode === 'ega' ? 1.15 : 3.05) * px).toFixed(2)
    );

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
        if (map.getLayer(ROUTE_CASING_LAYER_ID)) {
          map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-color', palette.routeCasing);
          map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-width', casingWidth);
        }
        if (map.getLayer(ROUTE_LINE_LAYER_ID)) {
          map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-color', palette.routeLine);
          map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-width', lineWidth);
        }
      } else if (route) {
        map.addSource(ROUTE_SOURCE_ID, { type: 'geojson', data: geojson });
        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'miter', 'line-cap': 'square' },
          paint: {
            'line-color': palette.routeCasing,
            'line-width': casingWidth,
            'line-opacity': 1,
          },
        });
        map.addLayer({
          id: ROUTE_LINE_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'miter', 'line-cap': 'square' },
          paint: {
            'line-color': palette.routeLine,
            'line-width': lineWidth,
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
  }, [route, stylePreset, displayMode, resolutionMode, colorScheme, isNavigating]);

  // Selected place marker: 1-bit GIS target crosshair
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    selectedMarkerRef.current?.remove();
    selectedMarkerRef.current = null;

    if (selectedPlace && stylePreset !== 'basic') {
      const palette = getEmulatorPalette(stylePreset, displayMode, colorScheme);
      const markerSize = resolutionMode === 'scaled' ? 32 : 16;
      const el = createCrosshairElement(palette.routeLine, palette.labelHalo, markerSize, false);
      const marker = new maplibregl.Marker({ element: el })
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
  }, [selectedPlace, stylePreset, displayMode, resolutionMode, colorScheme, route]);

  // Saved place markers: 1-bit GIS crosshairs
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of savedMarkersRef.current) m.remove();
    savedMarkersRef.current = [];

    if (stylePreset === 'basic') return;
    const palette = getEmulatorPalette(stylePreset, displayMode, colorScheme);

    for (const place of savedPlaces) {
      const el = createCrosshairElement(palette.highway, palette.labelHalo, 16, true);
      el.title = place.name;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectSavedPlace(place);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([place.coords.lng, place.coords.lat])
        .addTo(map);
      savedMarkersRef.current.push(marker);
    }
  }, [savedPlaces, stylePreset, displayMode, colorScheme, onSelectSavedPlace]);

  // Live user location marker & active navigation camera follow
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;

    if (!userMarkerRef.current) {
      const palette = getEmulatorPalette(stylePreset, displayMode, colorScheme);
      const el = createCrosshairElement(palette.routeLine, palette.labelHalo, 16, false);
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
  }, [userLocation, userHeading, isNavigating, stylePreset, displayMode, colorScheme]);

  const gridCellW = grid.x * 16;
  const gridCellH = grid.y * 16;

  return (
    <div className="map-container">
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {useUnifiedFramebuffer && (
        <canvas ref={hwCanvasRef} className="hw-quantizer-overlay" aria-hidden="true" />
      )}
      <canvas ref={labelsCanvasRef} className="crisp-labels-overlay" aria-hidden="true" />
      {stylePreset === 'basic' && (
        <canvas ref={basicCanvasRef} className="basic-printer-overlay" aria-hidden="true" />
      )}
      {ansiMode && <canvas ref={ansiCanvasRef} className="ansi-overlay" aria-hidden="true" />}
      {!useUnifiedFramebuffer && stylePreset !== 'gmaps2005' && stylePreset !== 'basic' && (
        <div
          className="vga-grid-overlay"
          style={{ backgroundSize: `${gridCellW}px ${gridCellH}px` }}
          aria-hidden="true"
        />
      )}
      {stylePreset === 'arcinfo' && !ansiMode && (
        <div className="arcinfo-chrome" aria-hidden="true">
          <span className="arc-tic tl">⊞</span>
          <span className="arc-tic tr">⊞</span>
          <span className="arc-tic bl">⊞</span>
          <span className="arc-tic br">⊞</span>
          <div className="arc-prompt">Arcplot: ARCS HYDRO ROADS BNDY_</div>
        </div>
      )}
      <div className="osm-attribution">
        © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
      </div>
    </div>
  );
}
