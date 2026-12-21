import type { LngLat, Place, RouteManeuver, RouteResult, TravelMode } from '../types/map';

const DEFAULT_WORKER_PROXY = 'https://api.bitmaps.app';
const PROXY_BASE =
  (import.meta.env.VITE_API_PROXY_URL as string | undefined)?.replace(/\/+$/, '') ||
  DEFAULT_WORKER_PROXY;
const DIRECT_PHOTON = 'https://photon.komoot.io';
const DIRECT_OSRM = 'https://router.project-osrm.org';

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

export async function searchPlaces(
  query: string,
  bias?: LngLat,
  signal?: AbortSignal
): Promise<Place[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const params = new URLSearchParams({ q: trimmed, limit: '6' });
  if (bias) {
    params.set('lat', bias.lat.toFixed(5));
    params.set('lon', bias.lng.toFixed(5));
  }

  const url = PROXY_BASE
    ? `${PROXY_BASE}/api/geocode?${params.toString()}`
    : `${DIRECT_PHOTON}/api?${params.toString()}`;

  const res = await fetch(url, { signal });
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

  const url = PROXY_BASE
    ? `${PROXY_BASE}/api/reverse?${params.toString()}`
    : `${DIRECT_PHOTON}/reverse?${params.toString()}`;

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

  const url = PROXY_BASE
    ? `${PROXY_BASE}/api/route?profile=${encodeURIComponent(profile)}&coords=${encodeURIComponent(coordsParam)}`
    : `${DIRECT_OSRM}/route/v1/${profile}/${coordsParam}?overview=full&geometries=geojson&steps=true`;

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
