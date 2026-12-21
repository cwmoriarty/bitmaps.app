export interface Env {
  ALLOWED_ORIGINS: string;
  PHOTON_BASE_URL: string;
  OSRM_BASE_URL: string;
  RATE_LIMIT_PER_MINUTE?: string;
  TILES_BUCKET?: R2Bucket;
}

const ALLOWED_PROFILES = new Set(['driving', 'cycling', 'foot']);
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || '*';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, ETag',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function checkRateLimit(request: Request, env: Env): { ok: boolean; retryAfter: number } {
  const limit = Number(env.RATE_LIMIT_PER_MINUTE || '90');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const windowMs = 60_000;

  const entry = rateBuckets.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (rateBuckets.size > 1000) {
      for (const [k, v] of rateBuckets) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    rateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }

  if (entry.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }

  entry.count += 1;
  return { ok: true, retryAfter: 0 };
}

interface NominatimItem {
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  type?: string;
  address?: {
    house_number?: string;
    road?: string;
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    country?: string;
  };
}

function nominatimToPhotonFeature(item: NominatimItem) {
  const lat = Number.parseFloat(item.lat ?? '');
  const lon = Number.parseFloat(item.lon ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const addr = item.address ?? {};
  const fallbackName = item.display_name?.split(',')[0]?.trim();
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      osm_id: item.osm_id,
      name: item.name || fallbackName,
      housenumber: addr.house_number,
      street: addr.road,
      city: addr.city || addr.town || addr.village || addr.municipality,
      state: addr.state,
      country: addr.country,
      osm_value: item.type,
    },
  };
}

async function geocodeWithFallback(
  cacheUrl: string,
  photonUrl: string,
  nominatimUrl: string,
  isReverse: boolean,
  ttlSeconds: number,
  corsHeaders: Record<string, string>,
  ctx: ExecutionContext
): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(cacheUrl, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    const headers = new Headers(cached.headers);
    for (const [k, v] of Object.entries(corsHeaders)) {
      headers.set(k, v);
    }
    headers.set('X-Cache', 'HIT');
    return new Response(cached.body, { status: cached.status, headers });
  }

  const reqHeaders = {
    'User-Agent': 'bitmaps.app/0.1 (+https://bitmaps.app; contact@cwmoriarty.com)',
    Accept: 'application/json',
  };

  // Try configured Photon backend first (short timeout so dead upstreams fail over quickly to Nominatim)
  try {
    const photonRes = await fetch(photonUrl, {
      headers: reqHeaders,
      signal: AbortSignal.timeout(2500),
    });
    if (photonRes.ok) {
      const body = await photonRes.arrayBuffer();
      const headers = new Headers({
        'Content-Type': photonRes.headers.get('Content-Type') || 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${ttlSeconds}`,
        'X-Cache': 'MISS',
        'X-Geocoder': 'photon',
        ...corsHeaders,
      });
      const response = new Response(body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    }
  } catch {
    // Fall through to Nominatim fallback
  }

  const nomRes = await fetch(nominatimUrl, { headers: reqHeaders });
  if (!nomRes.ok) {
    return new Response(JSON.stringify({ error: `Geocoding upstream error (${nomRes.status})` }), {
      status: nomRes.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders },
    });
  }

  const raw = (await nomRes.json()) as NominatimItem | NominatimItem[];
  const items = isReverse ? (raw && !Array.isArray(raw) ? [raw] : []) : Array.isArray(raw) ? raw : [];
  const features = items.map(nominatimToPhotonFeature).filter((f): f is NonNullable<typeof f> => f !== null);
  const body = JSON.stringify({ type: 'FeatureCollection', features });

  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${ttlSeconds}`,
    'X-Cache': 'MISS',
    'X-Geocoder': 'nominatim',
    ...corsHeaders,
  });
  const response = new Response(body, { status: 200, headers });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

async function proxyWithEdgeCache(
  request: Request,
  upstreamUrl: string,
  ttlSeconds: number,
  corsHeaders: Record<string, string>,
  ctx: ExecutionContext
): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(upstreamUrl, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    const headers = new Headers(cached.headers);
    for (const [k, v] of Object.entries(corsHeaders)) {
      headers.set(k, v);
    }
    headers.set('X-Cache', 'HIT');
    return new Response(cached.body, { status: cached.status, headers });
  }

  const upstream = await fetch(upstreamUrl, {
    headers: {
      'User-Agent': 'bitmaps.app/0.1 (+https://bitmaps.app)',
      Accept: 'application/json',
    },
  });

  const body = await upstream.arrayBuffer();
  const headers = new Headers({
    'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
    'Cache-Control': upstream.ok ? `public, max-age=${ttlSeconds}` : 'no-store',
    'X-Cache': 'MISS',
    ...corsHeaders,
  });

  const response = new Response(body, { status: upstream.status, headers });
  if (upstream.ok) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

async function handleR2Tile(
  request: Request,
  key: string,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  if (!env.TILES_BUCKET) {
    return new Response(JSON.stringify({ error: 'R2 tiles bucket is not configured.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const rangeHeader = request.headers.get('Range');
  const object = await env.TILES_BUCKET.get(key, {
    range: rangeHeader ? request.headers : undefined,
  });

  if (!object) {
    return new Response('Not found', { status: 404, headers: corsHeaders });
  }

  const headers = new Headers(corsHeaders);
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=86400');

  let status = 200;
  if (rangeHeader && object.range) {
    status = 206;
    const r = object.range as { offset?: number; length?: number; suffix?: number };
    const start =
      typeof r.offset === 'number'
        ? r.offset
        : typeof r.suffix === 'number'
          ? Math.max(0, object.size - r.suffix)
          : 0;
    const len = typeof r.length === 'number' ? r.length : object.size - start;
    const end = Math.max(start, start + len - 1);
    headers.set('Content-Range', `bytes ${start}-${end}/${object.size}`);
    headers.set('Content-Length', String(Math.max(0, end - start + 1)));
  } else {
    headers.set('Content-Length', String(object.size));
  }
  return new Response(request.method === 'HEAD' ? null : object.body, { status, headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ status: 'ok', service: 'bitmaps-api-proxy' }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    if (url.pathname === '/api/ip-geo') {
      const cf = request.cf;
      const rawLat = Number.parseFloat(String(cf?.latitude ?? ''));
      const rawLng = Number.parseFloat(String(cf?.longitude ?? ''));
      const valid =
        Number.isFinite(rawLat) &&
        Math.abs(rawLat) <= 90 &&
        Number.isFinite(rawLng) &&
        Math.abs(rawLng) <= 180;

      if (!valid) {
        return new Response(JSON.stringify({ error: 'IP geolocation unavailable' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'private, no-store',
            ...corsHeaders,
          },
        });
      }

      // Return coarse 2-decimal (~1.1 km) city-level coordinates only (no IP or postal PII)
      const body = JSON.stringify({
        lat: Number(rawLat.toFixed(2)),
        lng: Number(rawLng.toFixed(2)),
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, no-store',
          ...corsHeaders,
        },
      });
    }

    if (url.pathname.startsWith('/tiles/')) {
      const key = url.pathname.slice('/tiles/'.length);
      return handleR2Tile(request, key, env, corsHeaders);
    }

    const rate = checkRateLimit(request, env);
    if (!rate.ok) {
      return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(rate.retryAfter),
          ...corsHeaders,
        },
      });
    }

    const photonBase = (env.PHOTON_BASE_URL || 'https://photon.komoot.io').replace(/\/+$/, '');
    const osrmBase = (env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/+$/, '');

    if (url.pathname === '/api/geocode') {
      const q = url.searchParams.get('q')?.trim();
      if (!q) {
        return new Response(JSON.stringify({ error: 'Missing query parameter q' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const rawLimit = Number.parseInt(url.searchParams.get('limit') || '6', 10);
      const limit = String(Number.isFinite(rawLimit) ? Math.max(1, Math.min(15, rawLimit)) : 6);
      const params = new URLSearchParams({ q, limit });
      const cacheParams = new URLSearchParams({ q: q.toLowerCase(), limit });
      const lat = url.searchParams.get('lat');
      const lon = url.searchParams.get('lon');
      if (lat && lon) {
        const latNum = Number.parseFloat(lat);
        const lonNum = Number.parseFloat(lon);
        if (Number.isFinite(latNum) && Number.isFinite(lonNum)) {
          params.set('lat', lat);
          params.set('lon', lon);
          cacheParams.set('lat', latNum.toFixed(2));
          cacheParams.set('lon', lonNum.toFixed(2));
        }
      }
      const photonUrl = `${photonBase}/api?${params.toString()}`;
      const nomParams = new URLSearchParams({ q, limit, format: 'jsonv2', addressdetails: '1' });
      const nomUrl = `https://nominatim.openstreetmap.org/search?${nomParams.toString()}`;
      return geocodeWithFallback(
        `https://cache.bitmaps.app/geocode?${cacheParams.toString()}`,
        photonUrl,
        nomUrl,
        false,
        300,
        corsHeaders,
        ctx
      );
    }

    if (url.pathname === '/api/reverse') {
      const lat = url.searchParams.get('lat');
      const lon = url.searchParams.get('lon');
      if (!lat || !lon) {
        return new Response(JSON.stringify({ error: 'Missing lat/lon parameters' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const photonUrl = `${photonBase}/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&format=jsonv2&addressdetails=1`;
      return geocodeWithFallback(
        `https://cache.bitmaps.app/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
        photonUrl,
        nomUrl,
        true,
        600,
        corsHeaders,
        ctx
      );
    }

    if (url.pathname === '/api/route') {
      const profile = url.searchParams.get('profile') || 'driving';
      const coords = url.searchParams.get('coords') || '';
      if (!ALLOWED_PROFILES.has(profile)) {
        return new Response(JSON.stringify({ error: 'Invalid travel profile' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?;-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(coords)) {
        return new Response(JSON.stringify({ error: 'Invalid coords format' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const upstream = `${osrmBase}/route/v1/${profile}/${coords}?overview=full&geometries=geojson&steps=true`;
      return proxyWithEdgeCache(request, upstream, 120, corsHeaders, ctx);
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  },
} satisfies ExportedHandler<Env>;
