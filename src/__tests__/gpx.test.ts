import { describe, expect, it } from 'vitest';
import { haversineMeters } from '../lib/api';
import { buildGpxXml, computePolygonAreaSqM, parseGpxXml } from '../lib/gpx';

describe('GPX parser, serializer, and geodesic measurements', () => {
  it('round-trips a multi-point GPX track with XML-escaped title and elevations', () => {
    const xml = buildGpxXml('Mt. Washington & Gulf', [
      { lat: 44.2706, lng: -71.3033, elevM: 1916.6 },
      { lat: 44.2752, lng: -71.2981, elevM: 1750.2 },
    ]);
    const parsed = parseGpxXml(xml);
    expect(parsed.name).toBe('Mt. Washington & Gulf');
    expect(parsed.points).toHaveLength(2);
    expect(parsed.points[0].lat).toBeCloseTo(44.2706, 5);
    expect(parsed.points[0].elevM).toBeCloseTo(1916.6, 1);
  });

  it('preserves single-point GPX tracks and waypoints', () => {
    const singleTrack = `<?xml version="1.0"?><gpx version="1.1"><trk><name>Summit</name><trkseg><trkpt lat="44.2706" lon="-71.3033"><ele>1917</ele></trkpt></trkseg></trk></gpx>`;
    const parsed = parseGpxXml(singleTrack);
    expect(parsed.points).toHaveLength(1);
    expect(parsed.points[0].elevM).toBe(1917);

    const wpt = `<?xml version="1.0"?><gpx version="1.1"><wpt lat="42.3601" lon="-71.0589"/></gpx>`;
    expect(parseGpxXml(wpt).points).toHaveLength(1);
  });

  it('rejects empty or invalid GPX documents', () => {
    expect(() => parseGpxXml('<gpx></gpx>')).toThrow();
    expect(() => parseGpxXml('<gpx><trkpt lat="999" lon="0"/></gpx>')).toThrow();
  });

  it('computes accurate Haversine distances and tangent-plane polygon area', () => {
    // 1 degree of latitude is ~111.195 km
    const d = haversineMeters({ lat: 42.0, lng: -71.0 }, { lat: 43.0, lng: -71.0 });
    expect(d).toBeGreaterThan(111000);
    expect(d).toBeLessThan(111400);

    // ~1km x 1km square near Boston
    const dLat = 1000 / 110540;
    const dLng = 1000 / (111320 * Math.cos((42.36 * Math.PI) / 180));
    const area = computePolygonAreaSqM([
      { lat: 42.36, lng: -71.06 },
      { lat: 42.36, lng: -71.06 + dLng },
      { lat: 42.36 + dLat, lng: -71.06 + dLng },
      { lat: 42.36 + dLat, lng: -71.06 },
    ]);
    expect(area).toBeGreaterThan(990000);
    expect(area).toBeLessThan(1010000);
  });
});
