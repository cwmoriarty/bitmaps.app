import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { MapStylePreset } from '../types/map';
import type { ColorScheme } from './theme';

export const OPENFREEMAP_STYLES = {
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  positron: 'https://tiles.openfreemap.org/styles/positron',
} as const;

let protocolRegistered = false;

export function ensurePMTilesProtocol(): void {
  if (protocolRegistered) return;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  protocolRegistered = true;
}

/**
 * Builds a minimal vector style backed by a self-hosted PMTiles archive on Cloudflare R2.
 * Uses Protomaps / OpenMapTiles-compatible layer names where available.
 */
export function buildPMTilesStyle(pmtilesUrl: string, scheme: ColorScheme): StyleSpecification {
  const isDark = scheme === 'dark';
  const normalizedUrl = pmtilesUrl.startsWith('pmtiles://')
    ? pmtilesUrl
    : `pmtiles://${pmtilesUrl}`;

  return {
    version: 8,
    name: isDark ? 'bitmaps R2 Dark' : 'bitmaps R2 Light',
    sources: {
      protomaps: {
        type: 'vector',
        url: normalizedUrl,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': isDark ? '#111614' : '#eef1ef',
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'water',
        paint: {
          'fill-color': isDark ? '#17292e' : '#b7d7e8',
        },
      },
      {
        id: 'landuse',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'landuse',
        paint: {
          'fill-color': isDark ? '#18241e' : '#d8e8dc',
        },
      },
      {
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'protomaps',
        'source-layer': 'buildings',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': isDark ? '#25312c' : '#d5dbd7',
          'fill-extrusion-height': ['coalesce', ['get', 'height'], 10],
          'fill-extrusion-opacity': 0.85,
        },
      },
      {
        id: 'roads',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        paint: {
          'line-color': isDark ? '#3a4a43' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 15, 4],
        },
      },
    ],
  };
}

export function resolveMapStyle(
  preset: MapStylePreset,
  scheme: ColorScheme,
  pmtilesUrl: string
): string | StyleSpecification {
  if (preset === 'pmtiles' && pmtilesUrl.trim()) {
    ensurePMTilesProtocol();
    return buildPMTilesStyle(pmtilesUrl.trim(), scheme);
  }
  if (preset === 'bright') return OPENFREEMAP_STYLES.bright;
  if (preset === 'positron') return OPENFREEMAP_STYLES.positron;
  // Default to Liberty for rich 3D buildings and POI detail
  return OPENFREEMAP_STYLES.liberty;
}
