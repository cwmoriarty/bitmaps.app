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

interface Palette {
  bg: string;
  water: string;
  waterLine: string;
  park: string;
  boundary: string;
  roadMinor: string;
  roadMajor: string;
  highway: string;
  label: string;
  labelHalo: string;
}

function getEmulatorPalette(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme
): Palette {
  // Strict 4-color IBM CGA Palette 1 (black, cyan, magenta, white)
  if (displayMode === 'cga') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#55ffff',
      park: '#000000',
      boundary: '#ff55ff',
      roadMinor: '#55ffff',
      roadMajor: '#ff55ff',
      highway: '#ffffff',
      label: '#ffffff',
      labelHalo: '#000000',
    };
  }

  // Classic 16-color IBM EGA palette
  if (displayMode === 'ega') {
    if (preset === 'encarta98') {
      return {
        bg: '#aaaaaa',
        water: '#0000aa',
        waterLine: '#55ffff',
        park: '#00aa00',
        boundary: '#aa0000',
        roadMinor: '#555555',
        roadMajor: '#aa5500',
        highway: '#ffff55',
        label: '#000000',
        labelHalo: '#ffffff',
      };
    }
    return {
      bg: '#000000',
      water: '#0000aa',
      waterLine: '#55ffff',
      park: '#00aa00',
      boundary: '#ff55ff',
      roadMinor: '#00aaaa',
      roadMajor: '#55ff55',
      highway: '#ffff55',
      label: '#ffffff',
      labelHalo: '#000000',
    };
  }

  // VGA 256-color workstation palettes per emulator mode
  const isDark = scheme === 'dark';

  if (preset === 'encarta98') {
    return isDark
      ? {
          bg: '#10221c',
          water: '#0b2c3b',
          waterLine: '#4da6b8',
          park: '#17382b',
          boundary: '#d4b46a',
          roadMinor: '#3c5e52',
          roadMajor: '#74c69d',
          highway: '#e9c46a',
          label: '#eef5ec',
          labelHalo: '#0b1713',
        }
      : {
          bg: '#e9e4cf',
          water: '#7fb5c9',
          waterLine: '#3d7c94',
          park: '#b8d4b2',
          boundary: '#8c5a3c',
          roadMinor: '#b5aa92',
          roadMajor: '#2d6a4f',
          highway: '#b85028',
          label: '#1c241f',
          labelHalo: '#f5f2e6',
        };
  }

  if (preset === 'arcinfo') {
    return {
      bg: '#05080b',
      water: '#091d36',
      waterLine: '#33d6ff',
      park: '#0b291c',
      boundary: '#ff4d94',
      roadMinor: '#265c4b',
      roadMajor: '#74c69d',
      highway: '#ffd166',
      label: '#e6fff2',
      labelHalo: '#05080b',
    };
  }

  if (preset === 'flightsim') {
    return {
      bg: '#1c5c2e',
      water: '#0048aa',
      waterLine: '#55ffff',
      park: '#267a3e',
      boundary: '#ffff55',
      roadMinor: '#383838',
      roadMajor: '#888888',
      highway: '#ffff55',
      label: '#ffffff',
      labelHalo: '#000000',
    };
  }

  if (preset === 'battlehawks') {
    return {
      bg: '#2d6e3a',
      water: '#002b6b',
      waterLine: '#d4b46a',
      park: '#1f5229',
      boundary: '#aa0000',
      roadMinor: '#5a523c',
      roadMajor: '#8f8465',
      highway: '#e0c068',
      label: '#ffffaa',
      labelHalo: '#000000',
    };
  }

  if (preset === 'f15') {
    return {
      bg: '#b5945b',
      water: '#0c3b5e',
      waterLine: '#55ffff',
      park: '#7d8a4b',
      boundary: '#ff5555',
      roadMinor: '#7a633c',
      roadMajor: '#4a3d28',
      highway: '#e6d29e',
      label: '#55ff55',
      labelHalo: '#000000',
    };
  }

  if (preset === 'gmaps2005') {
    return {
      bg: '#f2efe9',
      water: '#99b3cc',
      waterLine: '#7a9ab8',
      park: '#c7dfb1',
      boundary: '#a3a3a3',
      roadMinor: '#ffffff',
      roadMajor: '#f8d568',
      highway: '#f59f3d',
      label: '#222222',
      labelHalo: '#ffffff',
    };
  }

  if (preset === 'falcon4') {
    return {
      bg: '#4e5d42',
      water: '#103554',
      waterLine: '#6ea8c9',
      park: '#364a2e',
      boundary: '#ff4444',
      roadMinor: '#3c4237',
      roadMajor: '#696e5f',
      highway: '#c9c29b',
      label: '#66ff66',
      labelHalo: '#000000',
    };
  }

  if (preset === 'owlfly2') {
    return {
      bg: '#2c6e3b',
      water: '#0c3070',
      waterLine: '#55ffff',
      park: '#1e522b',
      boundary: '#ff3333',
      roadMinor: '#444444',
      roadMajor: '#777777',
      highway: '#ffff55',
      label: '#55ff55',
      labelHalo: '#000000',
    };
  }

  if (preset === 'basic') {
    return {
      bg: '#ffffff',
      water: '#444444',
      waterLine: '#111111',
      park: '#bbbbbb',
      boundary: '#222222',
      roadMinor: '#888888',
      roadMajor: '#333333',
      highway: '#000000',
      label: '#000000',
      labelHalo: '#ffffff',
    };
  }

  // TIGER/Line 1990s US Census vector plot (default)
  return isDark
    ? {
        bg: '#080e0b',
        water: '#0d2129',
        waterLine: '#4ea8b8',
        park: '#0f2018',
        boundary: '#d4a373',
        roadMinor: '#2b4a3c',
        roadMajor: '#74c69d',
        highway: '#e8f5e9',
        label: '#d8f3dc',
        labelHalo: '#080e0b',
      }
    : {
        bg: '#f4f2ea',
        water: '#cfe3ea',
        waterLine: '#3a7ca5',
        park: '#dce8df',
        boundary: '#9c4221',
        roadMinor: '#9aa8a0',
        roadMajor: '#2d6a4f',
        highway: '#14281d',
        label: '#121a15',
        labelHalo: '#f4f2ea',
      };
}

export function getLabelColors(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme
): { label: string; halo: string } {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  return { label: p.label, halo: p.labelHalo };
}

/**
 * Builds a clean, low-density 90s GIS vector style with fewer vectors per screen
 * (no dense POI/building/alley clutter) for TIGER, Encarta 98, ARC/INFO, or R2 PMTiles.
 */
export function resolveMapStyle(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme,
  pmtilesUrl: string,
  includeWebGLLabels = true
): StyleSpecification {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  const usePMTiles = preset === 'pmtiles' && pmtilesUrl.trim().length > 0;

  if (usePMTiles) {
    ensurePMTilesProtocol();
  }

  const sourceUrl = usePMTiles
    ? pmtilesUrl.trim().startsWith('pmtiles://')
      ? pmtilesUrl.trim()
      : `pmtiles://${pmtilesUrl.trim()}`
    : OPENFREEMAP_VECTOR_URL;

  const isTigerWireframe = preset === 'tiger' || displayMode === 'cga';

  return {
    version: 8,
    name: `bitmaps-${preset}-${displayMode}`,
    projection: { type: 'mercator' },
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: sourceUrl,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': p.bg },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': p.water,
          'fill-outline-color': p.waterLine,
        },
      },
      {
        id: 'waterway-lines',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        minzoom: 9,
        paint: {
          'line-color': p.waterLine,
          'line-width': 1,
        },
      },
      {
        id: 'parks-sparse',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        minzoom: 9,
        paint: {
          'fill-color': p.park,
          'fill-opacity': isTigerWireframe ? 0.35 : 0.85,
        },
      },
      {
        id: 'boundaries',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['<=', ['get', 'admin_level'], 6],
        paint: {
          'line-color': p.boundary,
          'line-width': 1.25,
          'line-dasharray': [4, 3],
        },
      },
      // Fewer vectors per screen: minor streets only appear at z13+
      {
        id: 'roads-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 13,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary']]],
        paint: {
          'line-color': p.roadMinor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.75, 16, 2],
        },
      },
      {
        id: 'roads-major',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 9,
        filter: ['in', ['get', 'class'], ['literal', ['secondary', 'primary']]],
        paint: {
          'line-color': p.roadMajor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 15, 3],
        },
      },
      {
        id: 'roads-highway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 5,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
        paint: {
          'line-color': p.highway,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 14, 3.5],
        },
      },
      // Flat-shaded DOS vector buildings in Flight Simulator / Battlehawks / F-15 / Falcon 4.0 / OWL FLY II modes
      ...(preset === 'flightsim' ||
      preset === 'battlehawks' ||
      preset === 'f15' ||
      preset === 'falcon4' ||
      preset === 'owlfly2'
        ? ([
            {
              id: 'fs-buildings',
              type: 'fill-extrusion',
              source: 'openmaptiles',
              'source-layer': 'building',
              minzoom: 12,
              paint: {
                'fill-extrusion-color':
                  displayMode === 'cga'
                    ? '#ff55ff'
                    : preset === 'owlfly2'
                      ? '#8b99a8'
                      : preset === 'falcon4'
                        ? '#6d7564'
                        : preset === 'f15'
                          ? '#8f7d5e'
                          : preset === 'battlehawks'
                            ? '#7a725c'
                            : '#aaaaaa',
                'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 22],
                'fill-extrusion-opacity': 0.96,
              },
            },
          ] as LayerSpecification[])
        : []),
      // Sparse place labels in WebGL only when not using the post-scale crisp label overlay
      ...(includeWebGLLabels
        ? ([
            {
              id: 'place-labels',
              type: 'symbol',
              source: 'openmaptiles',
              'source-layer': 'place',
              filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
              layout: {
                'text-field': ['upcase', ['get', 'name']],
                'text-font': ['Noto Sans Regular'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 12, 13],
                'text-padding': 18,
                'symbol-sort-key': ['coalesce', ['get', 'rank'], 10],
              },
              paint: {
                'text-color': p.label,
                'text-halo-color': p.labelHalo,
                'text-halo-width': 1.5,
              },
            },
          ] as LayerSpecification[])
        : []),
    ],
  };
}

/**
 * Integer CSS pixel step so pixelated vector map, grid, ANSI cells, and snapped labels
 * all align to the exact same hardware pixel grid.
 */
export function getPixelGridStep(displayMode: DisplayMode, resolutionMode: ResolutionMode): number {
  if (resolutionMode === 'hd') return 1;
  if (displayMode === 'cga') return 4;
  return 2; // EGA & VGA
}

export function getTargetPixelRatio(displayMode: DisplayMode, resolutionMode: ResolutionMode): number {
  if (resolutionMode === 'hd') {
    return typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2;
  }
  return 1 / getPixelGridStep(displayMode, resolutionMode);
}
