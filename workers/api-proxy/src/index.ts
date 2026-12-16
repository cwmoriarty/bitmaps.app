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
    rateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }

  if (entry.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }

  entry.count += 1;
  return { ok: true, retryAfter: 0 };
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

  const status = rangeHeader && object.range ? 206 : 200;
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
      const params = new URLSearchParams({
        q,
        limit: url.searchParams.get('limit') || '6',
      });
      const lat = url.searchParams.get('lat');
      const lon = url.searchParams.get('lon');
      if (lat && lon) {
        params.set('lat', lat);
        params.set('lon', lon);
      }
      const upstream = `${photonBase}/api?${params.toString()}`;
      return proxyWithEdgeCache(request, upstream, 300, corsHeaders, ctx);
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
      const upstream = `${photonBase}/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
      return proxyWithEdgeCache(request, upstream, 600, corsHeaders, ctx);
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
