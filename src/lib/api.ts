import type { LngLat, Place, RouteManeuver, RouteResult, TravelMode } from '../types/map';

const DEFAULT_WORKER_PROXY = 'https://api.bitmaps.app';
const PROXY_BASE =
  (import.meta.env.VITE_API_PROXY_URL as string | undefined)?.replace(/\/+$/, '') ||
  DEFAULT_WORKER_PROXY;

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    state?: string;
    country?: string;
    osm_value?: string;
  };
}

interface PhotonResponse {
  features: PhotonFeature[];
}

function photonToPlace(feature: PhotonFeature, index: number): Place {
  const [lng, lat] = feature.geometry.coordinates;
  const p = feature.properties;
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
  const name = p.name || streetLine || p.city || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  const subtitleParts = [
    p.name && streetLine ? streetLine : undefined,
    p.city,
    p.state,
    p.country,
  ].filter(Boolean);

  return {
    id: p.osm_id ? `osm-${p.osm_id}` : `place-${lat.toFixed(5)}-${lng.toFixed(5)}-${index}`,
    name,
    subtitle: subtitleParts.join(', ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    coords: { lng, lat },
    category: p.osm_value,
  };
}

export async function fetchIpGeolocation(signal?: AbortSignal): Promise<LngLat | null> {
  const base = PROXY_BASE || DEFAULT_WORKER_PROXY;
  try {
    const res = await fetch(`${base}/api/ip-geo`, {
      signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { lat?: unknown; lng?: unknown };
    const lat = typeof data.lat === 'number' ? data.lat : Number.parseFloat(String(data.lat ?? ''));
    const lng = typeof data.lng === 'number' ? data.lng : Number.parseFloat(String(data.lng ?? ''));
    if (Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180) {
      return { lat, lng };
    }
  } catch {
    // Ignore network or abort failures; fall back to default starting coordinates.
  }
  return null;
}

function parseDmsPart(raw: string): { value: number; hemi: 'N' | 'S' | 'E' | 'W' | null } | null {
  const s = raw.trim();
  if (!s) return null;
  let hemi: 'N' | 'S' | 'E' | 'W' | null = null;
  let core = s;

  const lead = /^([NSEWnsew])\s+(.+)$/.exec(core) || /^([NSEWnsew])(\d.*)$/.exec(core);
  if (lead) {
    hemi = lead[1].toUpperCase() as 'N' | 'S' | 'E' | 'W';
    core = lead[2].trim();
  } else {
    const trail = /^(.+?)\s*([NSEWnsew])$/.exec(core);
    if (trail) {
      core = trail[1].trim();
      hemi = trail[2].toUpperCase() as 'N' | 'S' | 'E' | 'W';
    }
  }

  // Decimal degrees (optional ° symbol): e.g. -71.0589 or 42.3601°
  const decMatch = /^([+-]?\d+(?:\.\d+)?)\s*°?$/.exec(core);
  if (decMatch) {
    let val = Number.parseFloat(decMatch[1]);
    if (!Number.isFinite(val)) return null;
    if (hemi === 'S' || hemi === 'W') val = -Math.abs(val);
    else if (hemi === 'N' || hemi === 'E') val = Math.abs(val);
    return { value: val, hemi };
  }

  // DMS or DDM: 42°21'36.2", 42° 21.6', 42d 21m 36s
  const dmsMatch =
    /^([+-]?\d+(?:\.\d+)?)\s*(?:°|d|\s)\s*(\d+(?:\.\d+)?)\s*(?:'|′|m)?(?:\s*(\d+(?:\.\d+)?)\s*(?:"|″|''|s)?)?$/i.exec(
      core
    );
  if (!dmsMatch) return null;

  const degRaw = Number.parseFloat(dmsMatch[1]);
  const min = Number.parseFloat(dmsMatch[2]);
  const sec = dmsMatch[3] ? Number.parseFloat(dmsMatch[3]) : 0;
  if (!Number.isFinite(degRaw) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;

  const sign = hemi === 'S' || hemi === 'W' ? -1 : hemi === 'N' || hemi === 'E' ? 1 : degRaw < 0 ? -1 : 1;
  const val = sign * (Math.abs(degRaw) + min / 60 + sec / 3600);
  return { value: val, hemi };
}

/**
 * Parses direct geographic coordinates locally (zero network required, works offline):
 * - Decimal degrees: `42.3601, -71.0589`, `42.3601 -71.0589`, `42.3601; -71.0589`
 * - Cardinal letters: `42.3601°N 71.0589°W`, `N42.3601 W71.0589`
 * - DDM / DMS: `42°21.6'N 71°03.5'W`, `42°21'36"N 71°03'32"W`
 * - geo: URI: `geo:42.3601,-71.0589?z=14`
 */
export function parseCoordinateQuery(raw: string): Place | null {
  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Handle geo:lat,lon[,alt][;params][?query]
  if (/^geo:/i.test(cleaned)) {
    cleaned = cleaned.replace(/^geo:/i, '').split(/[;?]/)[0].trim();
  }

  let partA = '';
  let partB = '';

  const sepMatch = /^(.+?)\s*[,;/]\s*(.+)$/.exec(cleaned);
  if (sepMatch) {
    partA = sepMatch[1].trim();
    partB = sepMatch[2].trim();
  } else {
    // Split after hemisphere letter (e.g. "42°21'36\"N 71°03'32\"W") or between two whitespace-separated numbers
    const hemiSplit = /^(.+?[NSEWnsew])\s+(.+)$/.exec(cleaned);
    if (hemiSplit) {
      partA = hemiSplit[1].trim();
      partB = hemiSplit[2].trim();
    } else {
      const wsDec = /^([+-]?\d+(?:\.\d+)?°?)\s+([+-]?\d+(?:\.\d+)?°?)$/.exec(cleaned);
      if (wsDec) {
        partA = wsDec[1];
        partB = wsDec[2];
      } else {
        const prefixSplit = /^([NSEWnsew]\s*\d[^\s]*)\s+([NSEWnsew]\s*\d[^\s]*)$/.exec(cleaned);
        if (prefixSplit) {
          partA = prefixSplit[1];
          partB = prefixSplit[2];
        } else {
          return null;
        }
      }
    }
  }

  const a = parseDmsPart(partA);
  const b = parseDmsPart(partB);
  if (!a || !b) return null;

  let lat = a.value;
  let lng = b.value;

  // Reject contradictory hemispheres (e.g. both N/S or both E/W)
  const aIsLat = a.hemi === 'N' || a.hemi === 'S';
  const aIsLng = a.hemi === 'E' || a.hemi === 'W';
  const bIsLat = b.hemi === 'N' || b.hemi === 'S';
  const bIsLng = b.hemi === 'E' || b.hemi === 'W';
  if ((aIsLat && bIsLat) || (aIsLng && bIsLng)) return null;
  if (aIsLng && bIsLat) {
    lat = b.value;
    lng = a.value;
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }

  const label = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  return {
    id: `coords-${lat.toFixed(5)}-${lng.toFixed(5)}`,
    name: label,
    subtitle: 'LAT / LON Coordinates',
    coords: { lat, lng },
  };
}

export async function searchPlaces(
  query: string,
  bias?: LngLat,
  signal?: AbortSignal
): Promise<Place[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const coordPlace = parseCoordinateQuery(trimmed);
  if (coordPlace) {
    return [coordPlace];
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Offline — enter lat, lon coordinates to jump directly.');
  }

  const params = new URLSearchParams({ q: trimmed, limit: '6' });
  if (bias) {
    params.set('lat', bias.lat.toFixed(5));
    params.set('lon', bias.lng.toFixed(5));
  }

  const url = `${PROXY_BASE}/api/geocode?${params.toString()}`;

  const res = await fetch(url, { signal });
  if (res.status === 429) {
    throw new Error('Search rate-limited — try again shortly.');
  }
  if (!res.ok) {
    throw new Error(`Search failed (${res.status})`);
  }
  const data = (await res.json()) as PhotonResponse;
  return (data.features ?? []).map(photonToPlace);
}

export async function reverseGeocode(coords: LngLat, signal?: AbortSignal): Promise<Place> {
  const params = new URLSearchParams({
    lat: coords.lat.toFixed(6),
    lon: coords.lng.toFixed(6),
  });

  const url = `${PROXY_BASE}/api/reverse?${params.toString()}`;

  try {
    const res = await fetch(url, { signal });
    if (res.ok) {
      const data = (await res.json()) as PhotonResponse;
      if (data.features?.length) {
        return photonToPlace(data.features[0], 0);
      }
    }
  } catch {
    // Fall back to coordinate label if reverse geocoding fails.
  }

  return {
    id: `pin-${coords.lat.toFixed(5)}-${coords.lng.toFixed(5)}`,
    name: 'Dropped Pin',
    subtitle: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
    coords,
  };
}

interface OsrmStep {
  distance: number;
  duration: number;
  name: string;
  maneuver: {
    type: string;
    modifier?: string;
    location: [number, number];
  };
}

interface OsrmResponse {
  code: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: GeoJSON.LineString;
    legs: Array<{ steps: OsrmStep[] }>;
  }>;
}

function formatManeuverInstruction(step: OsrmStep): string {
  const { type, modifier } = step.maneuver;
  const street = step.name ? ` onto ${step.name}` : '';

  if (type === 'depart') {
    return step.name ? `Head on ${step.name}` : 'Start route';
  }
  if (type === 'arrive') {
    return 'Arrive at destination';
  }
  if (type === 'roundabout' || type === 'rotary') {
    return `Enter roundabout${street}`;
  }
  if (type === 'merge') {
    return `Merge${modifier ? ` ${modifier}` : ''}${street}`;
  }
  if (type === 'fork') {
    return `Keep ${modifier ?? 'straight'}${street}`;
  }
  if (modifier === 'straight') {
    return `Continue straight${street}`;
  }
  if (modifier) {
    const dir = modifier.replace('-', ' ');
    return `Turn ${dir}${street}`;
  }
  return step.name ? `Continue on ${step.name}` : 'Continue';
}

const OSRM_PROFILE: Record<TravelMode, string> = {
  driving: 'driving',
  cycling: 'cycling',
  walking: 'foot',
};

export async function fetchRoute(
  origin: Place,
  destination: Place,
  mode: TravelMode,
  signal?: AbortSignal
): Promise<RouteResult> {
  const profile = OSRM_PROFILE[mode];
  const coordsParam = `${origin.coords.lng},${origin.coords.lat};${destination.coords.lng},${destination.coords.lat}`;

  const url = `${PROXY_BASE}/api/route?profile=${encodeURIComponent(profile)}&coords=${encodeURIComponent(coordsParam)}`;

  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Routing failed (${res.status})`);
  }

  const data = (await res.json()) as OsrmResponse;
  const route = data.routes?.[0];
  if (!route) {
    throw new Error('No route found between these points.');
  }

  const maneuvers: RouteManeuver[] = route.legs.flatMap((leg) =>
    leg.steps.map((step) => ({
      instruction: formatManeuverInstruction(step),
      type: step.maneuver.type,
      modifier: step.maneuver.modifier,
      distance: step.distance,
      duration: step.duration,
      location: {
        lng: step.maneuver.location[0],
        lat: step.maneuver.location[1],
      },
      streetName: step.name,
    }))
  );

  return {
    mode,
    distance: route.distance,
    duration: route.duration,
    geometry: route.geometry,
    maneuvers,
    origin,
    destination,
  };
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${Math.max(1, mins)} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function haversineMeters(a: LngLat, b: LngLat): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}
