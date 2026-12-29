export interface Env {
  ALLOWED_ORIGINS: string;
  PHOTON_BASE_URL: string;
  OSRM_BASE_URL: string;
  OSRM_BIKE_BASE_URL?: string;
  OSRM_FOOT_BASE_URL?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  GEOCODER_API_KEY?: string;
  GEOCODER_AUTH_HEADER?: string;
  ROUTING_API_KEY?: string;
  ROUTING_AUTH_HEADER?: string;
  API_RATE_LIMITER?: RateLimit;
  TILE_RATE_LIMITER?: RateLimit;
  TILES_BUCKET?: R2Bucket;
}

const DEFAULT_OSRM_CAR = 'https://routing.openstreetmap.de/routed-car';
const DEFAULT_OSRM_BIKE = 'https://routing.openstreetmap.de/routed-bike';
const DEFAULT_OSRM_FOOT = 'https://routing.openstreetmap.de/routed-foot';
const FALLBACK_OSRM_DEMO = 'https://router.project-osrm.org';

/**
 * Resolves profile-accurate OSRM routing endpoints.
 * The public `router.project-osrm.org` demo only hosts a car graph, so cycling and foot
 * requests route to dedicated FOSSGIS OpenStreetMap.de bike/foot instances unless custom
 * self-hosted OSRM URLs are configured.
 */
export function resolveRouteUpstreams(
  profile: string,
  qCoords: string,
  env: Env
): { primary: string; fallback?: string } {
  const qs = 'overview=full&geometries=geojson&steps=true';
  const configuredBase = (env.OSRM_BASE_URL || FALLBACK_OSRM_DEMO).replace(/\/+$/, '');
  const isPublicDefault =
    configuredBase === FALLBACK_OSRM_DEMO || configuredBase === DEFAULT_OSRM_CAR;

  const formatEndpoint = (base: string, prof: string): string => {
    const clean = base.replace(/\/+$/, '');
    const pathProfile = clean.includes('routing.openstreetmap.de/routed-') ? 'driving' : prof;
    return `${clean}/route/v1/${pathProfile}/${qCoords}?${qs}`;
  };

  if (profile === 'cycling') {
    if (env.OSRM_BIKE_BASE_URL) {
      return {
        primary: formatEndpoint(env.OSRM_BIKE_BASE_URL, 'cycling'),
        fallback: formatEndpoint(DEFAULT_OSRM_BIKE, 'cycling'),
      };
    }
    if (isPublicDefault) {
      return {
        primary: formatEndpoint(DEFAULT_OSRM_BIKE, 'cycling'),
        fallback: formatEndpoint(FALLBACK_OSRM_DEMO, 'cycling'),
      };
    }
    return { primary: formatEndpoint(configuredBase, 'cycling') };
  }

  if (profile === 'foot') {
    if (env.OSRM_FOOT_BASE_URL) {
      return {
        primary: formatEndpoint(env.OSRM_FOOT_BASE_URL, 'foot'),
        fallback: formatEndpoint(DEFAULT_OSRM_FOOT, 'foot'),
      };
    }
    if (isPublicDefault) {
      return {
        primary: formatEndpoint(DEFAULT_OSRM_FOOT, 'foot'),
        fallback: formatEndpoint(FALLBACK_OSRM_DEMO, 'foot'),
      };
    }
    return { primary: formatEndpoint(configuredBase, 'foot') };
  }

  // driving
  if (configuredBase === DEFAULT_OSRM_CAR) {
    return {
      primary: formatEndpoint(DEFAULT_OSRM_CAR, 'driving'),
      fallback: formatEndpoint(FALLBACK_OSRM_DEMO, 'driving'),
    };
  }
  if (configuredBase === FALLBACK_OSRM_DEMO) {
    return {
      primary: formatEndpoint(FALLBACK_OSRM_DEMO, 'driving'),
      fallback: formatEndpoint(DEFAULT_OSRM_CAR, 'driving'),
    };
  }
  return { primary: formatEndpoint(configuredBase, 'driving') };
}

const ALLOWED_PROFILES = new Set(['driving', 'cycling', 'foot']);
const MAX_BUCKETS = 2000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const USER_AGENT = 'bitmaps.app/1.0 (+https://bitmaps.app; contact@cwmoriarty.com)';

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || 'https://bitmaps.app';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, ETag',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function checkRateLimit(
  request: Request,
  env: Env,
  bucketSuffix: string,
  limitOverride?: number
): { ok: boolean; retryAfter: number } {
  const limit = limitOverride ?? Number(env.RATE_LIMIT_PER_MINUTE || '90');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = `${ip}:${bucketSuffix}`;
  const now = Date.now();
  const windowMs = 60_000;

  const entry = rateBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    // O(1) bounded FIFO eviction prevents O(N) CPU spikes under heavy distinct-IP traffic
    if (!entry && rateBuckets.size >= MAX_BUCKETS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }

  if (entry.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }

  entry.count += 1;
  return { ok: true, retryAfter: 0 };
}

function isValidLatLon(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;
}

function withCors(response: Response, corsHeaders: Record<string, string>, cacheStatus: string): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders)) {
    headers.set(k, v);
  }
  headers.set('X-Cache', cacheStatus);
  return new Response(response.body, { status: response.status, headers });
}

function jsonError(status: number, message: string, corsHeaders: Record<string, string>, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

async function enforceRateLimit(
  request: Request,
  env: Env,
  bucketSuffix: string,
  kind: 'api' | 'tiles',
  limitOverride?: number
): Promise<{ ok: boolean; retryAfter: number }> {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const binding = kind === 'tiles' ? env.TILE_RATE_LIMITER : env.API_RATE_LIMITER;
  if (binding) {
    try {
      const { success } = await binding.limit({ key: `${ip}:${bucketSuffix}` });
      if (!success) return { ok: false, retryAfter: 60 };
    } catch {
      // Fall through to local bounded limiter if binding unavailable in local dev
    }
  }
  return checkRateLimit(request, env, bucketSuffix, limitOverride);
}

function buildUpstreamAuthHeaders(apiKey?: string, headerName?: string): Record<string, string> {
  if (!apiKey) return {};
  const name = (headerName || 'Authorization').trim();
  const value = name.toLowerCase() === 'authorization' && !apiKey.includes(' ') ? `Bearer ${apiKey}` : apiKey;
  return { [name]: value };
}

async function proxyJsonWithEdgeCache(
  cacheUrl: string,
  upstreamUrl: string,
  ttlSeconds: number,
  corsHeaders: Record<string, string>,
  ctx: ExecutionContext,
  extraHeaders?: Record<string, string>,
  fallbackUpstreamUrl?: string
): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(cacheUrl, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    return withCors(cached, corsHeaders, 'HIT');
  }

  const attemptFetch = async (targetUrl: string): Promise<Response | null> => {
    try {
      return await fetch(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          ...extraHeaders,
        },
        signal: AbortSignal.timeout(4500),
      });
    } catch {
      return null;
    }
  };

  let upstream = await attemptFetch(upstreamUrl);
  if ((!upstream || !upstream.ok) && fallbackUpstreamUrl && fallbackUpstreamUrl !== upstreamUrl) {
    const fallbackRes = await attemptFetch(fallbackUpstreamUrl);
    if (fallbackRes && (fallbackRes.ok || !upstream)) {
      upstream = fallbackRes;
    }
  }

  if (!upstream) {
    return jsonError(504, 'Upstream service timed out.', corsHeaders);
  }

  let body: ArrayBuffer;
  try {
    body = await upstream.arrayBuffer();
  } catch {
    return jsonError(502, 'Upstream response failed.', corsHeaders);
  }

  if (!upstream.ok) {
    return jsonError(
      upstream.status === 429 ? 429 : 502,
      `Upstream returned ${upstream.status}.`,
      corsHeaders
    );
  }

  // Store in Cloudflare Edge Cache WITHOUT Vary: Origin or requester-specific CORS headers
  const cacheHeaders = new Headers({
    'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${ttlSeconds}`,
  });
  const cacheableResponse = new Response(body, { status: 200, headers: cacheHeaders });
  ctx.waitUntil(cache.put(cacheKey, cacheableResponse.clone()));

  return withCors(cacheableResponse, corsHeaders, 'MISS');
}

async function handleR2Tile(
  request: Request,
  key: string,
  env: Env,
  corsHeaders: Record<string, string>,
  ctx: ExecutionContext
): Promise<Response> {
  if (!env.TILES_BUCKET) {
    return jsonError(404, 'R2 tiles bucket is not configured.', corsHeaders);
  }

  // Strict key validation: prevent traversal and restrict to .pmtiles archives
  if (key.includes('..') || !/^[a-zA-Z0-9._/-]+\.pmtiles$/.test(key)) {
    return jsonError(400, 'Invalid tile archive path.', corsHeaders);
  }

  const rangeHeader = request.headers.get('Range') || '';
  const cache = caches.default;
  const cacheKeyUrl = `https://api.bitmaps.app/__cache/tiles/${encodeURIComponent(key)}?r=${encodeURIComponent(rangeHeader)}`;
  const cacheKey = new Request(cacheKeyUrl, { method: 'GET' });

  if (request.method === 'HEAD') {
    const headObj = await env.TILES_BUCKET.head(key);
    if (!headObj) {
      return jsonError(404, 'Not found', corsHeaders);
    }
    const headers = new Headers();
    headObj.writeHttpMetadata(headers);
    headers.set('ETag', headObj.httpEtag);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Length', String(headObj.size));
    headers.set('Cache-Control', 'public, max-age=86400');
    return withCors(new Response(null, { status: 200, headers }), corsHeaders, 'BYPASS');
  }

  if (request.method === 'GET' && rangeHeader) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const hitHeaders = new Headers(cached.headers);
      return withCors(new Response(cached.body, { status: 206, headers: hitHeaders }), corsHeaders, 'HIT');
    }
  }

  let object: R2ObjectBody | null;
  try {
    object = await env.TILES_BUCKET.get(key, {
      range: rangeHeader ? request.headers : undefined,
    });
  } catch {
    return jsonError(416, 'Invalid Range header.', corsHeaders);
  }

  if (!object) {
    return jsonError(404, 'Not found', corsHeaders);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=86400');

  let status = 200;
  let chunkBytes = object.size;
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
    chunkBytes = Math.max(0, end - start + 1);
    headers.set('Content-Range', `bytes ${start}-${end}/${object.size}`);
    headers.set('Content-Length', String(chunkBytes));
  } else {
    headers.set('Content-Length', String(object.size));
  }

  // Stream full-object or large responses directly to avoid Worker RAM OOM on multi-GB PMTiles
  if (status !== 206 || chunkBytes > 4 * 1024 * 1024) {
    return withCors(new Response(object.body, { status, headers }), corsHeaders, 'BYPASS');
  }

  // caches.default.put rejects status 206; cache the range chunk as 200 under range-scoped key and serve 206
  const bodyBytes = await object.arrayBuffer();
  ctx.waitUntil(cache.put(cacheKey, new Response(bodyBytes, { status: 200, headers })));
  return withCors(new Response(bodyBytes, { status: 206, headers }), corsHeaders, 'MISS');
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonError(405, 'Method not allowed', corsHeaders);
    }

    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ status: 'ok', service: 'bitmaps-api-proxy' }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
      });
    }

    if (url.pathname === '/api/ip-geo') {
      const geoRate = await enforceRateLimit(request, env, 'geo', 'api', 60);
      if (!geoRate.ok) {
        return jsonError(429, 'Rate limit exceeded', corsHeaders, {
          'Retry-After': String(geoRate.retryAfter),
        });
      }
      const cf = request.cf;
      const rawLat = Number.parseFloat(String(cf?.latitude ?? ''));
      const rawLng = Number.parseFloat(String(cf?.longitude ?? ''));
      if (!isValidLatLon(rawLat, rawLng)) {
        return jsonError(404, 'IP geolocation unavailable', corsHeaders);
      }

      // Coarse 2-decimal (~1.1 km) city-level coordinates only (no IP or postal PII)
      return new Response(
        JSON.stringify({
          lat: Number(rawLat.toFixed(2)),
          lng: Number(rawLng.toFixed(2)),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'private, no-store',
            ...corsHeaders,
          },
        }
      );
    }

    if (url.pathname.startsWith('/tiles/')) {
      const tileRate = await enforceRateLimit(request, env, 'tiles', 'tiles', 400);
      if (!tileRate.ok) {
        return jsonError(429, 'Rate limit exceeded', corsHeaders, {
          'Retry-After': String(tileRate.retryAfter),
        });
      }
      const key = url.pathname.slice('/tiles/'.length);
      return handleR2Tile(request, key, env, corsHeaders, ctx);
    }

    const rate = await enforceRateLimit(request, env, 'api', 'api');
    if (!rate.ok) {
      return jsonError(429, 'Rate limit exceeded', corsHeaders, {
        'Retry-After': String(rate.retryAfter),
      });
    }

    const photonBase = (env.PHOTON_BASE_URL || 'https://photon.komoot.io').replace(/\/+$/, '');
    const geocoderAuth = buildUpstreamAuthHeaders(env.GEOCODER_API_KEY, env.GEOCODER_AUTH_HEADER);
    const routingAuth = buildUpstreamAuthHeaders(env.ROUTING_API_KEY, env.ROUTING_AUTH_HEADER);

    // Autocomplete / Forward Geocoding: Photon only (never dumps as-you-type autocomplete onto OSM Nominatim)
    if (url.pathname === '/api/geocode') {
      const rawQ = (url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
      if (!rawQ || rawQ.length > 200) {
        return jsonError(400, 'Query parameter q must be 1..200 characters.', corsHeaders);
      }
      const rawLimit = Number.parseInt(url.searchParams.get('limit') || '6', 10);
      const limit = String(Number.isFinite(rawLimit) ? Math.max(1, Math.min(15, rawLimit)) : 6);
      const params = new URLSearchParams({ q: rawQ, limit });
      const cacheParams = new URLSearchParams({ q: rawQ.toLowerCase(), limit });

      const lat = url.searchParams.get('lat');
      const lon = url.searchParams.get('lon');
      if (lat !== null && lon !== null) {
        const latNum = Number.parseFloat(lat);
        const lonNum = Number.parseFloat(lon);
        if (!isValidLatLon(latNum, lonNum)) {
          return jsonError(400, 'Invalid lat/lon bias coordinates.', corsHeaders);
        }
        const qLat = latNum.toFixed(1);
        const qLon = lonNum.toFixed(1);
        params.set('lat', qLat);
        params.set('lon', qLon);
        cacheParams.set('lat', qLat);
        cacheParams.set('lon', qLon);
      }

      const photonUrl = `${photonBase}/api?${params.toString()}`;
      const cacheUrl = `https://api.bitmaps.app/__cache/geocode?${cacheParams.toString()}`;
      return proxyJsonWithEdgeCache(cacheUrl, photonUrl, 3600, corsHeaders, ctx, geocoderAuth);
    }

    // Reverse Geocoding: quantized to 4 decimals (~11 m) for high edge-cache hit rate
    if (url.pathname === '/api/reverse') {
      const latNum = Number.parseFloat(url.searchParams.get('lat') ?? '');
      const lonNum = Number.parseFloat(url.searchParams.get('lon') ?? '');
      if (!isValidLatLon(latNum, lonNum)) {
        return jsonError(400, 'Invalid lat/lon parameters.', corsHeaders);
      }
      const qLat = latNum.toFixed(4);
      const qLon = lonNum.toFixed(4);
      const photonUrl = `${photonBase}/reverse?lat=${qLat}&lon=${qLon}`;
      const cacheUrl = `https://api.bitmaps.app/__cache/reverse?lat=${qLat}&lon=${qLon}`;
      return proxyJsonWithEdgeCache(cacheUrl, photonUrl, 86400, corsHeaders, ctx, geocoderAuth);
    }

    // Turn-by-Turn Routing: quantized to 4 decimals (~11 m) and cached 15 minutes
    if (url.pathname === '/api/route') {
      const profile = url.searchParams.get('profile') || 'driving';
      const coords = url.searchParams.get('coords') || '';
      if (!ALLOWED_PROFILES.has(profile)) {
        return jsonError(400, 'Invalid travel profile.', corsHeaders);
      }
      const match = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(
        coords
      );
      if (!match) {
        return jsonError(400, 'Invalid coords format.', corsHeaders);
      }
      const lon1 = Number.parseFloat(match[1]);
      const lat1 = Number.parseFloat(match[2]);
      const lon2 = Number.parseFloat(match[3]);
      const lat2 = Number.parseFloat(match[4]);
      if (!isValidLatLon(lat1, lon1) || !isValidLatLon(lat2, lon2)) {
        return jsonError(400, 'Route coordinates out of range.', corsHeaders);
      }
      const qCoords = `${lon1.toFixed(4)},${lat1.toFixed(4)};${lon2.toFixed(4)},${lat2.toFixed(4)}`;
      const { primary, fallback } = resolveRouteUpstreams(profile, qCoords, env);
      const cacheUrl = `https://api.bitmaps.app/__cache/route/${profile}/${qCoords}`;
      return proxyJsonWithEdgeCache(cacheUrl, primary, 900, corsHeaders, ctx, routingAuth, fallback);
    }

    return jsonError(404, 'Not found', corsHeaders);
  },
} satisfies ExportedHandler<Env>;
