import type { LngLat } from '../types/map';
import { haversineMeters } from './api';
import { fetchTerrariumTile, lngLatToTileFrac, sampleCachedElevationMeters } from './elevation';

export interface ProfileSample {
  distM: number;
  elevM: number;
  gradePct: number;
  lng: number;
  lat: number;
}

export interface ElevationProfileResult {
  samples: ProfileSample[];
  totalDistM: number;
  gainM: number;
  lossM: number;
  minElevM: number;
  maxElevM: number;
  maxSlopeDeg: number;
  areaSqM: number;
}

export interface ParsedGpx {
  name: string;
  points: Array<LngLat & { elevM?: number }>;
}

/** Parse GPX 1.0/1.1 tracks (<trkpt>), routes (<rtept>), or waypoints (<wpt>). */
export function parseGpxXml(xmlText: string): ParsedGpx {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error('Invalid GPX XML file.');
  }

  const nameNode =
    doc.querySelector('trk > name') ||
    doc.querySelector('rte > name') ||
    doc.querySelector('metadata > name');
  const name = (nameNode?.textContent || 'Imported Track').trim();

  let nodes = Array.from(doc.querySelectorAll('trkpt'));
  if (nodes.length === 0) nodes = Array.from(doc.querySelectorAll('rtept'));
  if (nodes.length === 0) nodes = Array.from(doc.querySelectorAll('wpt'));

  const points: Array<LngLat & { elevM?: number }> = [];
  for (const el of nodes) {
    const lat = Number.parseFloat(el.getAttribute('lat') || '');
    const lng = Number.parseFloat(el.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      continue;
    }
    const eleText = el.querySelector('ele')?.textContent;
    const ele = eleText ? Number.parseFloat(eleText) : Number.NaN;
    points.push(Number.isFinite(ele) ? { lat, lng, elevM: ele } : { lat, lng });
  }

  if (points.length === 0) {
    throw new Error('No track or route points found in GPX file.');
  }

  return { name, points };
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildGpxXml(
  name: string,
  points: ReadonlyArray<LngLat & { elevM?: number }>
): string {
  const iso = new Date().toISOString();
  const trkpts = points
    .map((p) => {
      const eleTag =
        typeof p.elevM === 'number' && Number.isFinite(p.elevM)
          ? `<ele>${p.elevM.toFixed(1)}</ele>`
          : '';
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${eleTag}</trkpt>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="bitmaps.app" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(name)}</name>
    <time>${iso}</time>
  </metadata>
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

export function downloadGpxFile(
  name: string,
  points: ReadonlyArray<LngLat & { elevM?: number }>
): void {
  const xml = buildGpxXml(name, points);
  const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'track';
  const a = document.createElement('a');
  a.href = url;
  a.download = `bitmaps-${slug}.gpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Geodesic polygon area (m²) using local tangent-plane Shoelace projection. */
export function computePolygonAreaSqM(pts: ReadonlyArray<LngLat>): number {
  if (pts.length < 3) return 0;
  let avgLat = 0;
  let avgLng = 0;
  for (const p of pts) {
    avgLat += p.lat;
    avgLng += p.lng;
  }
  avgLat /= pts.length;
  avgLng /= pts.length;
  const mPerDegLat = 110540;
  const mPerDegLng = 111320 * Math.max(0.05, Math.cos((avgLat * Math.PI) / 180));

  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ax = (a.lng - avgLng) * mPerDegLng;
    const ay = (a.lat - avgLat) * mPerDegLat;
    const bx = (b.lng - avgLng) * mPerDegLng;
    const by = (b.lat - avgLat) * mPerDegLat;
    area2 += ax * by - bx * ay;
  }
  return Math.abs(area2) * 0.5;
}

/**
 * Samples real AWS/USGS Terrarium DEM elevations along a path and returns
 * distance, elevation gain/loss, max slope angle, and enclosed polygon area.
 */
export async function samplePathElevationProfile(
  vertices: ReadonlyArray<LngLat & { elevM?: number }>,
  sampleCount = 96
): Promise<ElevationProfileResult> {
  if (vertices.length === 0) {
    return {
      samples: [],
      totalDistM: 0,
      gainM: 0,
      lossM: 0,
      minElevM: 0,
      maxElevM: 0,
      maxSlopeDeg: 0,
      areaSqM: 0,
    };
  }

  // Build cumulative distances along input vertices
  const cumDist: number[] = [0];
  for (let i = 1; i < vertices.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineMeters(vertices[i - 1], vertices[i]));
  }
  const totalDistM = cumDist[cumDist.length - 1];
  const areaSqM = computePolygonAreaSqM(vertices);

  // Choose DEM zoom based on path span (keeps tile fetches fast: <= 16 tiles)
  const demZ = totalDistM < 4000 ? 13 : totalDistM < 20000 ? 12 : totalDistM < 80000 ? 11 : 10;

  // Interpolate evenly spaced sample points along the polyline
  const count = vertices.length === 1 ? 1 : Math.max(2, Math.min(140, sampleCount));
  const rawPts: Array<{ distM: number; lng: number; lat: number; fallbackEle?: number }> = [];
  if (count === 1 || totalDistM < 0.5) {
    rawPts.push({
      distM: 0,
      lng: vertices[0].lng,
      lat: vertices[0].lat,
      fallbackEle: vertices[0].elevM,
    });
  } else {
    let segIdx = 0;
    for (let i = 0; i < count; i++) {
      const targetD = (totalDistM * i) / (count - 1);
      while (segIdx < cumDist.length - 2 && cumDist[segIdx + 1] < targetD) {
        segIdx++;
      }
      const d0 = cumDist[segIdx];
      const d1 = cumDist[segIdx + 1];
      const t = d1 > d0 ? (targetD - d0) / (d1 - d0) : 0;
      const a = vertices[segIdx];
      const b = vertices[segIdx + 1];
      const fallbackEle =
        typeof a.elevM === 'number' && typeof b.elevM === 'number'
          ? a.elevM + (b.elevM - a.elevM) * t
          : undefined;
      rawPts.push({
        distM: targetD,
        lng: a.lng + (b.lng - a.lng) * t,
        lat: a.lat + (b.lat - a.lat) * t,
        fallbackEle,
      });
    }
  }

  // Prefetch distinct Terrarium DEM tiles along the path (capped at 16 tiles)
  const tileKeys = new Set<string>();
  const fetches: Array<Promise<Float32Array | null>> = [];
  for (const pt of rawPts) {
    const { tx, ty } = lngLatToTileFrac(pt.lng, pt.lat, demZ);
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const k = `${demZ}/${ix}/${iy}`;
    if (!tileKeys.has(k) && tileKeys.size < 16) {
      tileKeys.add(k);
      fetches.push(fetchTerrariumTile(demZ, ix, iy));
    }
  }
  await Promise.all(fetches);

  // Sample heights + compute gain/loss/slope (carry forward last known elevation if a distant tile missed cache)
  const samples: ProfileSample[] = [];
  let minElevM = Infinity;
  let maxElevM = -Infinity;
  let gainM = 0;
  let lossM = 0;
  let maxSlopeDeg = 0;
  let lastValidElev: number | null = null;

  for (let i = 0; i < rawPts.length; i++) {
    const pt = rawPts[i];
    const demElev = sampleCachedElevationMeters(pt.lng, pt.lat, demZ);
    const resolved: number | null = demElev ?? pt.fallbackEle ?? lastValidElev;
    const elevM = resolved ?? 0;
    if (resolved !== null) lastValidElev = resolved;
    if (elevM < minElevM) minElevM = elevM;
    if (elevM > maxElevM) maxElevM = elevM;

    let gradePct = 0;
    if (i > 0) {
      const prev = samples[i - 1];
      const dz = elevM - prev.elevM;
      const dd = Math.max(1, pt.distM - prev.distM);
      gradePct = (dz / dd) * 100;
      const slopeDeg = (Math.atan(Math.abs(dz) / dd) * 180) / Math.PI;
      if (slopeDeg > maxSlopeDeg) maxSlopeDeg = slopeDeg;
      if (dz > 0) gainM += dz;
      else lossM += -dz;
    }

    samples.push({ distM: pt.distM, elevM, gradePct, lng: pt.lng, lat: pt.lat });
  }

  if (!Number.isFinite(minElevM)) minElevM = 0;
  if (!Number.isFinite(maxElevM)) maxElevM = 0;

  return {
    samples,
    totalDistM,
    gainM,
    lossM,
    minElevM,
    maxElevM,
    maxSlopeDeg,
    areaSqM,
  };
}

export function formatArea(sqM: number): string {
  if (sqM <= 0) return '';
  if (sqM >= 1_000_000) return `${(sqM / 1_000_000).toFixed(2)} km²`;
  const acres = sqM / 4046.8564;
  return acres >= 1 ? `${acres.toFixed(1)} ac` : `${Math.round(sqM)} m²`;
}
