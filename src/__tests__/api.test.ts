import { describe, expect, it } from 'vitest';
import { parseCoordinateQuery, searchPlaces } from '../lib/api';

describe('Offline direct coordinate search parser', () => {
  it('parses decimal degrees with comma, semicolon, or whitespace separators', () => {
    const a = parseCoordinateQuery('42.3601, -71.0589');
    expect(a?.coords.lat).toBeCloseTo(42.3601, 5);
    expect(a?.coords.lng).toBeCloseTo(-71.0589, 5);

    const b = parseCoordinateQuery('42.3601 -71.0589');
    expect(b?.coords.lat).toBeCloseTo(42.3601, 5);
    expect(b?.coords.lng).toBeCloseTo(-71.0589, 5);

    const c = parseCoordinateQuery('-33.8688; 151.2093');
    expect(c?.coords.lat).toBeCloseTo(-33.8688, 5);
    expect(c?.coords.lng).toBeCloseTo(151.2093, 5);
  });

  it('parses DMS, DDM, cardinal suffixes/prefixes, and geo: URIs', () => {
    const dms = parseCoordinateQuery(`42°21'36"N 71°03'32"W`);
    expect(dms?.coords.lat).toBeCloseTo(42.36, 3);
    expect(dms?.coords.lng).toBeCloseTo(-71.05889, 3);

    const ddm = parseCoordinateQuery(`42°21.6'N, 71°03.5'W`);
    expect(ddm?.coords.lat).toBeCloseTo(42.36, 3);
    expect(ddm?.coords.lng).toBeCloseTo(-71.05833, 3);

    const cardinal = parseCoordinateQuery('N42.3601 W71.0589');
    expect(cardinal?.coords.lat).toBeCloseTo(42.3601, 4);
    expect(cardinal?.coords.lng).toBeCloseTo(-71.0589, 4);

    const geo = parseCoordinateQuery('geo:44.2706,-71.3033?z=14');
    expect(geo?.coords.lat).toBeCloseTo(44.2706, 4);
    expect(geo?.coords.lng).toBeCloseTo(-71.3033, 4);
  });

  it('rejects out-of-range coordinates, conflicting hemispheres, and plain street names', () => {
    expect(parseCoordinateQuery('95.0, -71.0')).toBeNull();
    expect(parseCoordinateQuery('42.36, -190.0')).toBeNull();
    expect(parseCoordinateQuery('42.36N 71.05S')).toBeNull();
    expect(parseCoordinateQuery('123 Main St Boston')).toBeNull();
  });

  it('resolves coordinates inside searchPlaces without making network requests', async () => {
    const results = await searchPlaces(`42°21'36"N 71°03'32"W`);
    expect(results).toHaveLength(1);
    expect(results[0].coords.lat).toBeCloseTo(42.36, 3);
    expect(results[0].coords.lng).toBeCloseTo(-71.05889, 3);
  });
});
