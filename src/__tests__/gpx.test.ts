import { describe, expect, it } from 'vitest';
import { haversineMeters } from '../lib/api';
import {
  buildGpxXml,
  computeHysteresisElevationGainLoss,
  computePolygonAreaSqM,
  parseGpxXml,
} from '../lib/gpx';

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

  it('filters 1-2m DEM jitter via hysteresis deadband while preserving true climbs', () => {
    // Oscillating +/-1.5m noise on flat ground must report 0 gain/loss
    const noisyFlat = [100, 101.4, 99.8, 101.5, 99.5, 101.2, 100.1];
    const flatRes = computeHysteresisElevationGainLoss(noisyFlat, 3.0);
    expect(flatRes.gainM).toBe(0);
    expect(flatRes.lossM).toBe(0);

    // Real 50m climb followed by 20m descent with small noise ripples
    const climb = [100, 101, 110, 109, 125, 124, 150, 149, 140, 130];
    const climbRes = computeHysteresisElevationGainLoss(climb, 3.0);
    expect(climbRes.gainM).toBeCloseTo(50, 1);
    expect(climbRes.lossM).toBeCloseTo(20, 1);
  });

  it('handles UTF-8 BOM, namespace-prefixed GPX elements, and large-track decimation', () => {
    const bomNs =
      '\uFEFF<?xml version="1.0"?><gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1"><gpx:trk><gpx:name>Ridge</gpx:name><gpx:trkseg><gpx:trkpt lat="44.1" lon="-71.2"><gpx:ele>900</gpx:ele></gpx:trkpt><gpx:trkpt lat="44.2" lon="-71.3"><gpx:ele>1100</gpx:ele></gpx:trkpt></gpx:trkseg></gpx:trk></gpx:gpx>';
    const parsed = parseGpxXml(bomNs);
    expect(parsed.name).toBe('Ridge');
    expect(parsed.points).toHaveLength(2);
    expect(parsed.points[1].elevM).toBe(1100);

    // 4,000-point track decimates cleanly to <= 2,500 while preserving exact start and end
    const pts = Array.from({ length: 4000 }, (_, i) => ({
      lat: 42.0 + i * 0.0001,
      lng: -71.0 - i * 0.0001,
    }));
    const big = parseGpxXml(buildGpxXml('Ultra', pts));
    expect(big.points.length).toBeLessThanOrEqual(2500);
    expect(big.points[0].lat).toBeCloseTo(42.0, 5);
    expect(big.points[big.points.length - 1].lat).toBeCloseTo(42.3999, 5);
  });
});
