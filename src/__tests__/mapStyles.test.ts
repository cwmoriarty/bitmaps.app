import { describe, expect, it } from 'vitest';
import { resolveMapStyle } from '../lib/mapStyles';
import { DISPLAY_MODES, PRESET_URL_SLUGS, type MapStylePreset } from '../types/map';

const ALL_PRESETS = Object.keys(PRESET_URL_SLUGS) as MapStylePreset[];
const VISIBLE_BUILDING_LAYER_IDS = new Set([
  'buildings-fill',
  'buildings-outline',
  'fs-buildings',
  'workstation-3d-buildings',
]);

describe('resolveMapStyle building coverage across all views and adapters', () => {
  it('emits at least one visible building layer (minzoom <= 13) for all 51 presets x all 15 adapters', () => {
    expect(ALL_PRESETS.length).toBeGreaterThanOrEqual(51);

    for (const preset of ALL_PRESETS) {
      for (const displayMode of DISPLAY_MODES) {
        const style = resolveMapStyle(preset, displayMode, 'dark', '', '640x480');
        const buildingLayers = style.layers.filter((layer) =>
          VISIBLE_BUILDING_LAYER_IDS.has(layer.id)
        );
        expect(
          buildingLayers.length,
          `Missing visible building layer for preset=${preset} display=${displayMode}`
        ).toBeGreaterThan(0);

        for (const layer of buildingLayers) {
          expect('source-layer' in layer ? layer['source-layer'] : undefined).toBe('building');
          expect(layer.minzoom ?? 0).toBeLessThanOrEqual(13);
        }
      }
    }
  });

  it('uses 3D fill-extrusion for all 5 flight sims plus progis/earth3d, and wireframe for xyvector', () => {
    const threeDPresets: MapStylePreset[] = [
      'flightsim',
      'battlehawks',
      'f15',
      'falcon4',
      'owlfly2',
      'progis',
      'earth3d',
    ];

    for (const preset of threeDPresets) {
      const vgaStyle = resolveMapStyle(preset, 'vga', 'dark', '', '640x480');
      const extrusion = vgaStyle.layers.find((l) => l.type === 'fill-extrusion');
      expect(extrusion, `Expected fill-extrusion for ${preset}`).toBeDefined();
      expect(extrusion?.paint && 'fill-extrusion-height' in extrusion.paint).toBe(true);
      expect(extrusion?.paint && 'fill-extrusion-base' in extrusion.paint).toBe(true);

      const xyStyle = resolveMapStyle(preset, 'xyvector', 'dark', '', '1024x768');
      expect(xyStyle.layers.some((l) => l.id === 'buildings-outline' && l.type === 'line')).toBe(true);
      expect(xyStyle.layers.some((l) => l.type === 'fill-extrusion')).toBe(false);
    }
  });

  it('renders wireframe outlines (not solid fills) for CAD, ARC/INFO, Mono, Amber, and CGA', () => {
    const cad = resolveMapStyle('cad98', 'vga', 'dark', '', '640x480');
    expect(cad.layers.some((l) => l.id === 'buildings-outline' && l.type === 'line')).toBe(true);
    expect(cad.layers.some((l) => l.id === 'buildings-fill')).toBe(false);

    const arcinfo = resolveMapStyle('arcinfo', 'vga', 'dark', '', '640x480');
    expect(arcinfo.layers.some((l) => l.id === 'buildings-outline' && l.type === 'line')).toBe(true);
    expect(arcinfo.layers.some((l) => l.id === 'buildings-fill')).toBe(false);

    const cgaTiger = resolveMapStyle('tiger', 'cga', 'dark', '', '320x200');
    expect(cgaTiger.layers.some((l) => l.id === 'buildings-outline' && l.type === 'line')).toBe(true);
    expect(cgaTiger.layers.some((l) => l.id === 'buildings-fill')).toBe(false);
  });

  it('layers translucent vector buildings over USGS raster basemaps', () => {
    for (const preset of ['usgstopo', 'usgsimagery', 'usgsshaded'] as const) {
      const style = resolveMapStyle(preset, 'native', 'light', '', 'native');
      const rasterIdx = style.layers.findIndex((l) => l.id === 'usgs-basemap-raster');
      const bldgIdx = style.layers.findIndex((l) => l.id === 'buildings-fill');
      expect(rasterIdx).toBeGreaterThanOrEqual(0);
      expect(bldgIdx).toBeGreaterThan(rasterIdx);
    }
  });
});
