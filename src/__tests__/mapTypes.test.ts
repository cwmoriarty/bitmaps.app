import { describe, expect, it } from 'vitest';
import { getFramebufferMetrics, getVirtualScreenMetrics } from '../lib/mapStyles';
import {
  CLASSIC_GAME_PRESETS,
  CRT_RESOLUTIONS,
  DISPLAY_MODES,
  DRAFTING_PRESETS,
  MAX_RESOLUTION_FOR_DISPLAY,
  PRESET_SHORT_LABELS,
  PRESET_URL_SLUGS,
  isClassicGamePreset,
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
    expect(parsePresetFromSlug('lotr')).toBe('realmatlas');
    expect(parsePresetFromSlug('fantasy')).toBe('realmatlas');
    expect(parsePresetFromSlug('edo')).toBe('ukiyoe');
    expect(parsePresetFromSlug('graphite')).toBe('charcoal');
    expect(parsePresetFromSlug('riso')).toBe('risograph');
    expect(parsePresetFromSlug('smw')).toBe('marioworld');
    expect(parsePresetFromSlug('supermarioworld')).toBe('marioworld');
    expect(parsePresetFromSlug('mario')).toBe('marioworld');
    expect(parsePresetFromSlug('sonic3d')).toBe('sonic3d');
    expect(parsePresetFromSlug('diablo')).toBe('diablo');
    expect(parsePresetFromSlug('zelda')).toBe('zelda');
    expect(parsePresetFromSlug('pokemon')).toBe('pokemongba');
    expect(parsePresetFromSlug('pokemongba')).toBe('pokemongba');
    expect(parsePresetFromSlug('starcraft')).toBe('starcraft');
    expect(parsePresetFromSlug('aoe2')).toBe('aoe2');
    expect(parsePresetFromSlug('civ2')).toBe('civ2');
    expect(parsePresetFromSlug('fallout')).toBe('fallout');
    expect(parsePresetFromSlug('gta2')).toBe('gta2');
    expect(parsePresetFromSlug('cnc')).toBe('cnc');
    expect(parsePresetFromSlug('rct')).toBe('rct');
    expect(parsePresetFromSlug('mgs')).toBe('mgs');
    expect(parsePresetFromSlug('gmaps2005')).toBe('webmaps2005');
    expect(parsePresetFromSlug('caltopo')).toBe('usgstopo');
    expect(parsePresetFromSlug('ustopo')).toBe('usgstopo');
    expect(parsePresetFromSlug('quake')).toBe('quakefps');
    expect(parsePresetFromSlug('webquake')).toBe('quake1');
    expect(parsePresetFromSlug('quake1')).toBe('quake1');
    expect(parsePresetFromSlug('bsp3d')).toBe('quake1');
    expect(parsePresetFromSlug('doom')).toBe('doom1');
    expect(parsePresetFromSlug('simcity')).toBe('simcity2000');
    expect(parsePresetFromSlug('sc2k')).toBe('simcity2000');
    expect(parsePresetFromSlug('arcgis')).toBe('progis');
    expect(parsePresetFromSlug('qgis')).toBe('opengis');
    expect(parsePresetFromSlug('autocad')).toBe('cad98');
    expect(parsePresetFromSlug('encarta')).toBe('encarta98');
    expect(parsePresetFromSlug('garmin')).toBe('handheldgps');
    expect(parsePresetFromSlug('googleearth')).toBe('earth3d');
    expect(parsePresetFromSlug('unknown-mode')).toBeNull();
    expect(parsePresetFromSlug(null)).toBeNull();
  });

  it('keeps trademarked third-party names out of visible labels and canonical URL slugs', () => {
    const forbidden =
      /\b(google|encarta|arcgis|autocad|caltopo|middle-?earth|tolkien|lotr|quake|doom|simcity|mario|nintendo|yoshi|sonic|diablo|zelda|hyrule|pokemon|starcraft|age of empires|civilization|fallout|pip-?boy|grand theft auto|gta|command & conquer|tiberium|rollercoaster tycoon|metal gear|soliton)\b/i;
    for (const preset of ALL_PRESETS) {
      expect(PRESET_SHORT_LABELS[preset]).not.toMatch(forbidden);
      expect(PRESET_URL_SLUGS[preset]).not.toMatch(forbidden);
    }
  });

  it('classifies drafting, classic game, workstation, flight sim, and interactive world presets cleanly', () => {
    expect(DRAFTING_PRESETS.length).toBe(8);
    for (const p of DRAFTING_PRESETS) {
      expect(isDraftingPreset(p)).toBe(true);
      expect(isClassicGamePreset(p)).toBe(false);
      expect(isWorkstationHudPreset(p)).toBe(false);
    }
    expect(CLASSIC_GAME_PRESETS.length).toBe(13);
    for (const p of CLASSIC_GAME_PRESETS) {
      expect(isClassicGamePreset(p)).toBe(true);
      expect(isDraftingPreset(p)).toBe(false);
      expect(isWorkstationHudPreset(p)).toBe(false);
    }
    expect(isDraftingPreset('realmatlas')).toBe(true);
    expect(isDraftingPreset('ukiyoe')).toBe(true);
    expect(isDraftingPreset('charcoal')).toBe(true);
    expect(isDraftingPreset('risograph')).toBe(true);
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

  it('computes unified virtual screen and framebuffer metrics for every resolution', () => {
    const native = getVirtualScreenMetrics('native', 1440, 900);
    expect(native).toEqual({ width: 1440, height: 900, scaleX: 1, scaleY: 1, isVirtual: false });

    const cga = getVirtualScreenMetrics('320x200', 1440, 900);
    expect(cga.isVirtual).toBe(true);
    expect(cga.width).toBe(320);
    expect(cga.height).toBe(200);
    expect(cga.scaleX).toBeCloseTo(4.5, 4);
    expect(cga.scaleY).toBeCloseTo(4.5, 4);

    const ega = getVirtualScreenMetrics('640x350', 1440, 900);
    expect(ega.isVirtual).toBe(true);
    expect(ega.width).toBeGreaterThanOrEqual(580);
    expect(ega.width).toBeLessThanOrEqual(620);
    expect(ega.width * ega.scaleX).toBeCloseTo(1440, 3);
    expect(ega.height * ega.scaleY).toBeCloseTo(900, 3);

    const phone = getVirtualScreenMetrics('640x350', 390, 844);
    expect(phone.isVirtual).toBe(true);
    expect(phone.width).toBeGreaterThanOrEqual(320);
    expect(phone.scaleX).toBeGreaterThanOrEqual(1);

    const fbVirtual = getFramebufferMetrics('640x350', ega.width, ega.height);
    expect(fbVirtual.isNative).toBe(false);
    expect(fbVirtual.pixelRatio).toBe(1);
    expect(fbVirtual.cellPx).toBe(1);
    expect(fbVirtual.cols).toBe(ega.width);
    expect(fbVirtual.rows).toBe(ega.height);

    const fbNative = getFramebufferMetrics('native', 1440, 900);
    expect(fbNative.isNative).toBe(true);
    expect(fbNative.pixelRatio).toBeGreaterThanOrEqual(1);
  });
});
