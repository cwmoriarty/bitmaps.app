import { describe, expect, it } from 'vitest';
import {
  CRT_RESOLUTIONS,
  DISPLAY_MODES,
  DRAFTING_PRESETS,
  MAX_RESOLUTION_FOR_DISPLAY,
  PRESET_SHORT_LABELS,
  PRESET_URL_SLUGS,
  isDraftingPreset,
  isFlightSimPreset,
  isInteractiveWorldPreset,
  isWorkstationHudPreset,
  parsePresetFromSlug,
  type MapStylePreset,
} from '../types/map';

const ALL_PRESETS = Object.keys(PRESET_URL_SLUGS) as MapStylePreset[];

describe('Map presets, slugs, and trademark hygiene', () => {
  it('round-trips every preset through its canonical URL slug', () => {
    const seenSlugs = new Set<string>();
    for (const preset of ALL_PRESETS) {
      const slug = PRESET_URL_SLUGS[preset];
      expect(slug).toBeTruthy();
      expect(seenSlugs.has(slug)).toBe(false);
      seenSlugs.add(slug);
      expect(parsePresetFromSlug(slug)).toBe(preset);
      expect(parsePresetFromSlug(slug.toUpperCase())).toBe(preset);
      expect(PRESET_SHORT_LABELS[preset]).toBeTruthy();
    }
  });

  it('accepts legacy and thematic silent aliases', () => {
    expect(parsePresetFromSlug('middleearth')).toBe('realmatlas');
    expect(parsePresetFromSlug('middle-earth')).toBe('realmatlas');
    expect(parsePresetFromSlug('tolkien')).toBe('realmatlas');
    expect(parsePresetFromSlug('fantasy')).toBe('realmatlas');
    expect(parsePresetFromSlug('gmaps2005')).toBe('webmaps2005');
    expect(parsePresetFromSlug('caltopo')).toBe('usgstopo');
    expect(parsePresetFromSlug('ustopo')).toBe('usgstopo');
    expect(parsePresetFromSlug('quake1')).toBe('quake1');
    expect(parsePresetFromSlug('bsp3d')).toBe('quake1');
    expect(parsePresetFromSlug('unknown-mode')).toBeNull();
    expect(parsePresetFromSlug(null)).toBeNull();
  });

  it('keeps trademarked third-party names out of visible labels and canonical URL slugs', () => {
    const forbidden = /\b(google|encarta|arcgis|autocad|caltopo|middle-?earth|tolkien|quake|doom|simcity)\b/i;
    for (const preset of ALL_PRESETS) {
      expect(PRESET_SHORT_LABELS[preset]).not.toMatch(forbidden);
      expect(PRESET_URL_SLUGS[preset]).not.toMatch(forbidden);
    }
  });

  it('classifies drafting, workstation, flight sim, and interactive world presets cleanly', () => {
    for (const p of DRAFTING_PRESETS) {
      expect(isDraftingPreset(p)).toBe(true);
      expect(isWorkstationHudPreset(p)).toBe(false);
    }
    expect(isDraftingPreset('realmatlas')).toBe(true);
    expect(isWorkstationHudPreset('usgstopo')).toBe(true);
    expect(isWorkstationHudPreset('desktopgis')).toBe(true);
    expect(isFlightSimPreset('flightsim')).toBe(true);
    expect(isInteractiveWorldPreset('quake1')).toBe(true);
    expect(isInteractiveWorldPreset('simcity2000')).toBe(true);
  });

  it('maps every display adapter to a valid CRT resolution default', () => {
    const validRes = new Set(CRT_RESOLUTIONS.map((r) => r.id));
    for (const mode of DISPLAY_MODES) {
      expect(validRes.has(MAX_RESOLUTION_FOR_DISPLAY[mode])).toBe(true);
    }
  });
});
