import maplibregl, { type LayerSpecification, type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { DisplayMode, MapStylePreset, ResolutionMode } from '../types/map';
import type { ColorScheme } from './theme';

const OPENFREEMAP_VECTOR_URL = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

let protocolRegistered = false;

export function ensurePMTilesProtocol(): void {
  if (protocolRegistered) return;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  protocolRegistered = true;
}

export interface Palette {
  bg: string;
  water: string;
  waterLine: string;
  park: string;
  boundary: string;
  rail: string;
  transit: string;
  roadMinor: string;
  roadMinorCasing?: string;
  roadMajor: string;
  roadMajorCasing?: string;
  highway: string;
  highwayCasing?: string;
  label: string;
  subLabel: string;
  labelHalo: string;
  routeLine: string;
  routeCasing: string;
}

export function getEmulatorPalette(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme
): Palette {
  // Hercules HGC / IBM 5151 P39 Green Phosphor Monochrome CRT
  if (displayMode === 'mono') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#36d436',
      park: '#187818',
      boundary: '#7dff7d',
      rail: '#36d436',
      transit: '#7dff7d',
      roadMinor: '#187818',
      roadMajor: '#36d436',
      highway: '#7dff7d',
      label: '#7dff7d',
      subLabel: '#36d436',
      labelHalo: '#000000',
      routeLine: '#7dff7d',
      routeCasing: '#187818',
    };
  }

  // Strict 4-color IBM CGA Mode 4 Palette 1 High-Intensity (black, cyan, magenta, white)
  if (displayMode === 'cga') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#55ffff',
      park: '#000000',
      boundary: '#ff55ff',
      rail: '#ffffff',
      transit: '#55ffff',
      roadMinor: '#55ffff',
      roadMajor: '#ff55ff',
      highway: '#ffffff',
      label: '#ffffff',
      subLabel: '#55ffff',
      labelHalo: '#000000',
      routeLine: '#ffffff',
      routeCasing: '#ff55ff',
    };
  }

  // Strict 16-color IBM EGA TTL palette
  if (displayMode === 'ega') {
    if (preset === 'encarta98' || preset === 'gmaps2005') {
      return {
        bg: '#aaaaaa',
        water: '#0000aa',
        waterLine: '#55ffff',
        park: '#00aa00',
        boundary: '#aa0000',
        rail: '#555555',
        transit: '#0000aa',
        roadMinor: '#ffffff',
        roadMajor: '#aa5500',
        highway: '#ffff55',
        label: '#000000',
        subLabel: '#0000aa',
        labelHalo: '#ffffff',
        routeLine: '#ff55ff',
        routeCasing: '#000000',
      };
    }
    return {
      bg: '#000000',
      water: '#0000aa',
      waterLine: '#55ffff',
      park: '#00aa00',
      boundary: '#ff55ff',
      rail: '#aaaaaa',
      transit: '#55ffff',
      roadMinor: '#00aaaa',
      roadMajor: '#55ff55',
      highway: '#ffff55',
      label: '#ffffff',
      subLabel: '#55ff55',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#aa0000',
    };
  }

  // VGA / SVGA era-specific palettes
  const isDark = scheme === 'dark';

  // Microsoft Encarta 98 Virtual Globe (1997)
  if (preset === 'encarta98') {
    return isDark
      ? {
          bg: '#16261f',
          water: '#0b2c3d',
          waterLine: '#4da6b8',
          park: '#1e4030',
          boundary: '#d4b46a',
          rail: '#8f9e95',
          transit: '#e0b458',
          roadMinor: '#3c5e52',
          roadMajor: '#74c69d',
          highway: '#e07a3c',
          highwayCasing: '#5c280c',
          label: '#f2f0e4',
          subLabel: '#c9d9ce',
          labelHalo: '#0b1713',
          routeLine: '#74c69d',
          routeCasing: '#0b1713',
        }
      : {
          bg: '#ebe3c8',
          water: '#7ab3cc',
          waterLine: '#387591',
          park: '#bdd6b3',
          boundary: '#9e543b',
          rail: '#665c4e',
          transit: '#1f5c7a',
          roadMinor: '#c2b69d',
          roadMajor: '#d17b3b',
          highway: '#c93b2b',
          highwayCasing: '#ffffff',
          label: '#1c1813',
          subLabel: '#4a3d2e',
          labelHalo: '#f7f3e6',
          routeLine: '#2d6a4f',
          routeCasing: '#ffffff',
        };
  }

  // ESRI ARC/INFO Workstation ARCPLOT (8-pen hardware plotter on pure black X11/DOS canvas)
  if (preset === 'arcinfo') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#00ffff', // Pen 5: Cyan hydrography arcs
      park: '#00ff00', // Pen 3: Green landuse arcs
      boundary: '#ff00ff', // Pen 6: Magenta admin arcs
      rail: '#ffffff', // Pen 1: White rail arcs
      transit: '#00ffff',
      roadMinor: '#00aa00',
      roadMajor: '#ff0000', // Pen 2: Red primary arcs
      highway: '#ffff00', // Pen 7: Yellow highway arcs
      label: '#ffffff',
      subLabel: '#00ff00',
      labelHalo: '#000000',
      routeLine: '#00ffff',
      routeCasing: '#0000ff',
    };
  }

  // Google Maps Launch Beta (Feb 2005) — cased roads on warm off-white land
  if (preset === 'gmaps2005') {
    return {
      bg: '#f2efe9',
      water: '#99b3cc',
      waterLine: '#7a9ab8',
      park: '#b6d99f',
      boundary: '#9c9c9c',
      rail: '#8f8f8f',
      transit: '#1f5bbf',
      roadMinor: '#ffffff',
      roadMinorCasing: '#b0aba0',
      roadMajor: '#f8d568',
      roadMajorCasing: '#bfa040',
      highway: '#f59f3d',
      highwayCasing: '#b36214',
      label: '#222222',
      subLabel: '#555555',
      labelHalo: '#ffffff',
      routeLine: '#3366cc',
      routeCasing: '#1a3d80',
    };
  }

  // Harvard SYMAP / BASIC Dot-Matrix Line Printer source luminance bands
  if (preset === 'basic') {
    return {
      bg: '#d6d6d6',
      water: '#404040',
      waterLine: '#141414',
      park: '#8c8c8c',
      boundary: '#1c1c1c',
      rail: '#2b2b2b',
      transit: '#000000',
      roadMinor: '#ffffff',
      roadMajor: '#101010',
      highway: '#000000',
      label: '#000000',
      subLabel: '#222222',
      labelHalo: '#ffffff',
      routeLine: '#000000',
      routeCasing: '#ffffff',
    };
  }

  if (preset === 'flightsim') {
    return {
      bg: '#1c6b31',
      water: '#0048aa',
      waterLine: '#55ffff',
      park: '#288540',
      boundary: '#ffff55',
      rail: '#444444',
      transit: '#ffff55',
      roadMinor: '#555555',
      roadMajor: '#888888',
      highway: '#d8d8d8',
      label: '#ffffff',
      subLabel: '#d8d8d8',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#000000',
    };
  }

  if (preset === 'battlehawks') {
    return {
      bg: '#2d6e3a',
      water: '#002b6b',
      waterLine: '#d4b46a',
      park: '#1f5229',
      boundary: '#aa0000',
      rail: '#4a4331',
      transit: '#e0c068',
      roadMinor: '#5a523c',
      roadMajor: '#8f8465',
      highway: '#e0c068',
      label: '#ffffaa',
      subLabel: '#d4c48a',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#000000',
    };
  }

  if (preset === 'f15') {
    return {
      bg: '#b5945b',
      water: '#0c3b5e',
      waterLine: '#55ffff',
      park: '#7d8a4b',
      boundary: '#ff5555',
      rail: '#524328',
      transit: '#55ff55',
      roadMinor: '#7a633c',
      roadMajor: '#4a3d28',
      highway: '#e6d29e',
      label: '#55ff55',
      subLabel: '#aaffaa',
      labelHalo: '#000000',
      routeLine: '#55ff55',
      routeCasing: '#000000',
    };
  }

  if (preset === 'falcon4') {
    return {
      bg: '#4e5d42',
      water: '#103554',
      waterLine: '#6ea8c9',
      park: '#364a2e',
      boundary: '#ff4444',
      rail: '#2e332a',
      transit: '#ffaa00',
      roadMinor: '#3c4237',
      roadMajor: '#696e5f',
      highway: '#c9c29b',
      label: '#66ff66',
      subLabel: '#a8e6a8',
      labelHalo: '#000000',
      routeLine: '#66ff66',
      routeCasing: '#000000',
    };
  }

  if (preset === 'owlfly2') {
    return {
      bg: '#2c6e3b',
      water: '#0c3070',
      waterLine: '#55ffff',
      park: '#1e522b',
      boundary: '#ff3333',
      rail: '#333333',
      transit: '#55ffff',
      roadMinor: '#444444',
      roadMajor: '#777777',
      highway: '#ffff55',
      label: '#55ff55',
      subLabel: '#aaffaa',
      labelHalo: '#000000',
      routeLine: '#55ff55',
      routeCasing: '#000000',
    };
  }

  // 1990 US Census TIGER/Line (LandView CFCC pen convention)
  return isDark
    ? {
        bg: '#060a08',
        water: '#091e2e',
        waterLine: '#3da5d9',
        park: '#0c1c14',
        boundary: '#e09f3e',
        rail: '#9fb0a7',
        transit: '#55ffff',
        roadMinor: '#3b6e57',
        roadMajor: '#74c69d',
        highway: '#ff5555',
        label: '#e6f5ec',
        subLabel: '#95d5b2',
        labelHalo: '#060a08',
        routeLine: '#74c69d',
        routeCasing: '#060a08',
      }
    : {
        bg: '#f5f3eb',
        water: '#c8e0f0',
        waterLine: '#1d65a6',
        park: '#e2ece4',
        boundary: '#7f5539',
        rail: '#333333',
        transit: '#1d65a6',
        roadMinor: '#8c9690',
        roadMajor: '#222a25',
        highway: '#c92a2a',
        label: '#111613',
        subLabel: '#2d5a42',
        labelHalo: '#f5f3eb',
        routeLine: '#2d6a4f',
        routeCasing: '#ffffff',
      };
}

export function getLabelColors(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme
): { label: string; subLabel: string; transit: string; halo: string } {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  return { label: p.label, subLabel: p.subLabel, transit: p.transit, halo: p.labelHalo };
}

// Historical Meigs Field (KCGX, demolished 2003) Runway 36/18 GeoJSON for MSFS 4.0 mode
const MEIGS_FIELD_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { kind: 'apron' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-87.6094, 41.8555],
            [-87.6068, 41.8555],
            [-87.6068, 41.8632],
            [-87.6094, 41.8632],
            [-87.6094, 41.8555],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { kind: 'runway' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-87.6079, 41.854],
          [-87.6079, 41.8642],
        ],
      },
    },
  ],
};

export function resolveMapStyle(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme,
  pmtilesUrl: string,
  resolutionMode: ResolutionMode = '640x480'
): StyleSpecification {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  const targetRatio = getTargetPixelRatio(displayMode, resolutionMode, preset);
  const lodBias = getResolutionLodBias(resolutionMode);
  // MapLibre multiplies CSS line-width by pixelRatio, so scaling by (1 / targetRatio)
  // ensures 1-unit lines always render at >= 1.08 full framebuffer pixels (zero subpixel fade).
  const px = 1 / targetRatio;
  const pxW = (blocks: number) => Number((blocks * px).toFixed(2));
  const sharpLineLayout = { 'line-cap': 'square', 'line-join': 'miter' } as const;
  const usePMTiles = preset === 'pmtiles' && pmtilesUrl.trim().length > 0;

  if (usePMTiles) {
    ensurePMTilesProtocol();
  }

  const sourceUrl = usePMTiles
    ? pmtilesUrl.trim().startsWith('pmtiles://')
      ? pmtilesUrl.trim()
      : `pmtiles://${pmtilesUrl.trim()}`
    : OPENFREEMAP_VECTOR_URL;

  const isHardwareIndexed =
    displayMode === 'mono' || displayMode === 'cga' || displayMode === 'ega';
  const isWireframePlot =
    preset === 'arcinfo' || displayMode === 'mono' || displayMode === 'cga';
  const isTiger = preset === 'tiger';
  // Encarta 98 was literally "Encarta 98 Virtual Globe"; all other modes lock flat Mercator
  const projectionType =
    preset === 'encarta98' && (displayMode === 'vga' || displayMode === 'svga')
      ? 'globe'
      : 'mercator';

  const layers: LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': p.bg },
    },
  ];

  // Water: hollow wireframe polygon arcs in ARC/INFO & CGA; hard-edged solid fill (zero AA!) elsewhere
  if (isWireframePlot) {
    layers.push({
      id: 'water-wireframe',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'water',
      layout: sharpLineLayout,
      paint: {
        'line-color': p.waterLine,
        'line-width': pxW(1.08),
      },
    });
  } else {
    layers.push(
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': p.water, 'fill-antialias': false },
      },
      {
        id: 'water-outline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        layout: sharpLineLayout,
        paint: { 'line-color': p.waterLine, 'line-width': pxW(1.08) },
      }
    );
  }

  layers.push({
    id: 'waterway-lines',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'waterway',
    minzoom: 9,
    layout: sharpLineLayout,
    paint: {
      'line-color': p.waterLine,
      'line-width': pxW(1.08),
    },
  });

  // Parks: wireframe arcs in ARC/INFO, omitted in CGA/TIGER, hard-edged solid fill in EGA/VGA
  if (preset === 'arcinfo') {
    layers.push({
      id: 'parks-wireframe',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'park',
      minzoom: 10,
      layout: sharpLineLayout,
      paint: {
        'line-color': p.park,
        'line-width': pxW(1.08),
        'line-dasharray': [2, 2],
      },
    });
  } else if (!isTiger && displayMode !== 'cga' && displayMode !== 'mono') {
    layers.push({
      id: 'parks-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      minzoom: 9,
      paint: {
        'fill-color': p.park,
        'fill-opacity': 1,
        'fill-antialias': false,
      },
    });
  }

  // Political & Census boundaries
  layers.push({
    id: 'boundaries',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'boundary',
    filter: ['<=', ['get', 'admin_level'], isTiger ? 8 : 6],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.boundary,
      'line-width': pxW(1.08),
      'line-dasharray': [4, 2],
    },
  });

  // Rail & Subway/Light-Rail lines across cartography modes as you zoom in
  layers.push({
    id: 'railroads',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 10,
    filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.rail,
      'line-width': pxW(1.08),
      'line-dasharray': [3, 2],
    },
  });

  // Optional 2005 Google Maps / Encarta 98 road casings (exact 1-block border on each side)
  if (p.roadMinorCasing && !isHardwareIndexed) {
    layers.push({
      id: 'roads-minor-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary']]],
      layout: sharpLineLayout,
      paint: {
        'line-color': p.roadMinorCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, pxW(3.05), 16, pxW(4.1)],
      },
    });
  }

  // Local streets: scale minzoom with CRT resolution lodBias so 320x200 stays sparse and 1024x768 resolves fine detail
  const baseMinorMinzoom = isTiger ? 11 : preset === 'gmaps2005' ? 12 : 13;
  layers.push({
    id: 'roads-minor',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: Math.max(10, Number((baseMinorMinzoom - lodBias).toFixed(2))),
    filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.roadMinor,
      'line-width': isHardwareIndexed
        ? pxW(1.08)
        : ['interpolate', ['linear'], ['zoom'], 11, pxW(1.08), 16, pxW(preset === 'gmaps2005' ? 2.1 : 1.18)],
    },
  });

  if (p.roadMajorCasing && !isHardwareIndexed) {
    layers.push({
      id: 'roads-major-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: ['in', ['get', 'class'], ['literal', ['secondary', 'primary']]],
      layout: sharpLineLayout,
      paint: {
        'line-color': p.roadMajorCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, pxW(3.08), 15, pxW(4.2)],
      },
    });
  }

  layers.push({
    id: 'roads-major',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 9,
    filter: ['in', ['get', 'class'], ['literal', ['secondary', 'primary']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.roadMajor,
      'line-width': isHardwareIndexed
        ? pxW(1.08)
        : ['interpolate', ['linear'], ['zoom'], 9, pxW(1.08), 15, pxW(preset === 'gmaps2005' ? 2.2 : 1.65)],
    },
  });

  if (p.highwayCasing && !isHardwareIndexed) {
    layers.push({
      id: 'roads-highway-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 5,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
      layout: sharpLineLayout,
      paint: {
        'line-color': p.highwayCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, pxW(3.15), 14, pxW(5.1)],
      },
    });
  }

  layers.push({
    id: 'roads-highway',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 5,
    filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.highway,
      'line-width': isHardwareIndexed
        ? pxW(2.05)
        : ['interpolate', ['linear'], ['zoom'], 5, pxW(1.15), 12, pxW(2.05), 15, pxW(preset === 'gmaps2005' ? 3.1 : 2.15)],
    },
  });

  // Historical Meigs Field Runway 36/18 in MSFS 4.0 mode
  if (preset === 'flightsim') {
    layers.push(
      {
        id: 'meigs-apron',
        type: 'fill',
        source: 'meigs-field',
        filter: ['==', ['get', 'kind'], 'apron'],
        paint: { 'fill-color': '#256e36', 'fill-antialias': false },
      },
      {
        id: 'meigs-runway',
        type: 'line',
        source: 'meigs-field',
        filter: ['==', ['get', 'kind'], 'runway'],
        layout: sharpLineLayout,
        paint: {
          'line-color': '#cccccc',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, pxW(2.5), 15, pxW(10)],
        },
      },
      {
        id: 'meigs-centerline',
        type: 'line',
        source: 'meigs-field',
        filter: ['==', ['get', 'kind'], 'runway'],
        layout: sharpLineLayout,
        paint: {
          'line-color': '#ffffff',
          'line-width': pxW(1.08),
          'line-dasharray': [3, 3],
        },
      }
    );
  }

  // Flat-shaded 3D polygon buildings ONLY in polygon flight sims (omitted in sprite-based 1988 Battlehawks 1942!)
  if (
    preset === 'flightsim' ||
    preset === 'f15' ||
    preset === 'falcon4' ||
    preset === 'owlfly2'
  ) {
    layers.push({
      id: 'fs-buildings',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 12,
      paint: {
        'fill-extrusion-color':
          displayMode === 'mono'
            ? '#36d436'
            : displayMode === 'cga'
              ? '#ff55ff'
              : displayMode === 'ega'
                ? '#aaaaaa'
                : preset === 'owlfly2'
                  ? '#8b99a8'
                  : preset === 'falcon4'
                    ? '#6d7564'
                    : preset === 'f15'
                      ? '#8f7d5e'
                      : '#aaaaaa',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 22],
        'fill-extrusion-opacity': 1,
      },
    });
  }

  // Anchor layers so MapLibre decodes place/poi/aerodrome_label for 1-bit post-scale labels & major stations
  layers.push(
    {
      id: 'decode-places-anchor',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'place',
      paint: { 'circle-radius': 0, 'circle-opacity': 0 },
    },
    {
      id: 'decode-pois-anchor',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'poi',
      minzoom: 11,
      paint: { 'circle-radius': 0, 'circle-opacity': 0 },
    },
    {
      id: 'decode-airports-anchor',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'aerodrome_label',
      minzoom: 10,
      paint: { 'circle-radius': 0, 'circle-opacity': 0 },
    },
    {
      id: 'decode-streets-anchor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 12.5,
      paint: { 'line-width': 0, 'line-opacity': 0 },
    }
  );

  return {
    version: 8,
    name: `bitmaps-${preset}-${displayMode}`,
    projection: { type: projectionType },
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: sourceUrl,
        attribution: '© OpenStreetMap contributors',
      },
      ...(preset === 'flightsim'
        ? {
            'meigs-field': {
              type: 'geojson',
              data: MEIGS_FIELD_GEOJSON,
            },
          }
        : {}),
    },
    layers,
  };
}

/**
 * Unified interface-wide integer CRT pixel grid (CSS pixels per virtual CRT pixel):
 * - 320x200: 4x4 CSS pixels (CGA Mode 4 low-res)
 * - 640x350: 3x3 CSS pixels (EGA Mode 10h)
 * - 720x348: 2x3 CSS pixels (Hercules HGC rectangular monochrome CRT)
 * - 640x480: 2x2 CSS pixels (VGA Mode 12h)
 * - 800x600: 1x1 CSS pixels (SVGA)
 * - 1024x768: 1x1 CSS pixels (or 1:1 physical Retina device pixels on HiDPI screens)
 */
export function getPixelGrid(
  _displayMode: DisplayMode,
  resolutionMode: ResolutionMode,
  _preset?: MapStylePreset
): { x: number; y: number } {
  switch (resolutionMode) {
    case '320x200':
      return { x: 4, y: 4 };
    case '640x350':
      return { x: 3, y: 3 };
    case '720x348':
      return { x: 2, y: 3 };
    case '640x480':
      return { x: 2, y: 2 };
    case '800x600':
    case '1024x768':
      return { x: 1, y: 1 };
  }
}

export function getResolutionLodBias(resolutionMode: ResolutionMode): number {
  switch (resolutionMode) {
    case '320x200':
      return -1.1;
    case '640x350':
      return -0.5;
    case '720x348':
      return -0.4;
    case '640x480':
      return 0;
    case '800x600':
      return 0.3;
    case '1024x768':
      return 0.7;
  }
}

export function getTargetPixelRatio(
  displayMode: DisplayMode,
  resolutionMode: ResolutionMode,
  preset?: MapStylePreset
): number {
  if (resolutionMode === '1024x768') {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return dpr >= 2 ? 2 : 1;
  }
  const grid = getPixelGrid(displayMode, resolutionMode, preset);
  return 1 / grid.x;
}
