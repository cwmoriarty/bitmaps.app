// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, {
  __resetWorkerStateForTests,
  resolveRouteUpstreams,
  type Env,
} from '../index';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    ALLOWED_ORIGINS: 'https://bitmaps.app,https://www.bitmaps.app',
    PHOTON_BASE_URL: 'https://photon.komoot.io',
    OSRM_BASE_URL: 'https://router.project-osrm.org',
    RATE_LIMIT_PER_MINUTE: '90',
    ...overrides,
  };
}

function makeCtx(): ExecutionContext {
  return {
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
  } as unknown as ExecutionContext;
}

describe('bitmaps-api-proxy Cloudflare Worker', () => {
  const cacheStore = new Map<string, Response>();

  beforeEach(() => {
    cacheStore.clear();
    __resetWorkerStateForTests();
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async (req: Request) => cacheStore.get(req.url)?.clone()),
        put: vi.fn(async (req: Request, res: Response) => {
          cacheStore.set(req.url, res.clone());
        }),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serves /health with valid CORS headers and handles OPTIONS preflight', async () => {
    const env = makeEnv();
    const res = await worker.fetch(
      new Request('https://api.bitmaps.app/health', {
        headers: { Origin: 'https://bitmaps.app' },
      }),
      env,
      makeCtx()
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://bitmaps.app');
    expect(await res.json()).toEqual({ status: 'ok', service: 'bitmaps-api-proxy' });

    const pre = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      }),
      env,
      makeCtx()
    );
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBe('https://bitmaps.app');
  });

  it('validates /api/geocode and /api/route inputs strictly', async () => {
    const env = makeEnv();
    const badGeo = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode', {
        headers: { 'CF-Connecting-IP': '1.2.3.4' },
      }),
      env,
      makeCtx()
    );
    expect(badGeo.status).toBe(400);

    const badProfile = await worker.fetch(
      new Request('https://api.bitmaps.app/api/route?profile=teleport&coords=-71,42;-71.1,42.1', {
        headers: { 'CF-Connecting-IP': '1.2.3.5' },
      }),
      env,
      makeCtx()
    );
    expect(badProfile.status).toBe(400);
  });

  it('returns Cloudflare request.cf coordinates from /api/ip-geo', async () => {
    const req = new Request('https://api.bitmaps.app/api/ip-geo', {
      headers: { 'CF-Connecting-IP': '1.2.3.6' },
    });
    Object.defineProperty(req, 'cf', {
      value: { latitude: '42.3601', longitude: '-71.0589', city: 'Boston', country: 'US' },
    });
    const res = await worker.fetch(req, makeEnv(), makeCtx());
    expect(res.status).toBe(200);
    // IP geolocation intentionally rounds to 2 decimal places (~1.1 km) and omits PII fields
    const body = (await res.json()) as { lat: number; lng: number };
    expect(body.lat).toBeCloseTo(42.36, 2);
    expect(body.lng).toBeCloseTo(-71.06, 2);
  });

  it('protects /tiles/* against path traversal and handles HEAD + 206 Range caching cleanly', async () => {
    const envNoR2 = makeEnv();
    const noR2 = await worker.fetch(
      new Request('https://api.bitmaps.app/tiles/planet.pmtiles', {
        headers: { 'CF-Connecting-IP': '1.2.3.7' },
      }),
      envNoR2,
      makeCtx()
    );
    expect(noR2.status).toBe(404);

    const payload = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
    const fakeBucket = {
      head: vi.fn(async () => ({
        size: payload.byteLength,
        httpEtag: '"etag-1"',
        writeHttpMetadata: (h: Headers) => h.set('Content-Type', 'application/octet-stream'),
      })),
      get: vi.fn(async () => ({
        size: payload.byteLength,
        httpEtag: '"etag-1"',
        range: { offset: 0, length: 4 },
        writeHttpMetadata: (h: Headers) => h.set('Content-Type', 'application/octet-stream'),
        arrayBuffer: async () => payload.slice(0, 4).buffer,
        body: new ReadableStream(),
      })),
    } as unknown as R2Bucket;

    const env = makeEnv({ TILES_BUCKET: fakeBucket });

    const traversal = await worker.fetch(
      new Request('https://api.bitmaps.app/tiles/..%2Fsecret.pmtiles', {
        headers: { 'CF-Connecting-IP': '1.2.3.8' },
      }),
      env,
      makeCtx()
    );
    expect(traversal.status).toBe(400);

    const headRes = await worker.fetch(
      new Request('https://api.bitmaps.app/tiles/planet.pmtiles', {
        method: 'HEAD',
        headers: { 'CF-Connecting-IP': '1.2.3.9' },
      }),
      env,
      makeCtx()
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('Content-Length')).toBe('8');
    expect(fakeBucket.head).toHaveBeenCalledTimes(1);

    // First range request -> 206 MISS (stored as 200 inside caches.default)
    const rangeMiss = await worker.fetch(
      new Request('https://api.bitmaps.app/tiles/planet.pmtiles', {
        headers: { Range: 'bytes=0-3', 'CF-Connecting-IP': '1.2.3.10' },
      }),
      env,
      makeCtx()
    );
    expect(rangeMiss.status).toBe(206);
    expect(rangeMiss.headers.get('X-Cache')).toBe('MISS');
    expect(rangeMiss.headers.get('Content-Range')).toBe('bytes 0-3/8');
    expect(new Uint8Array(await rangeMiss.arrayBuffer())).toEqual(new Uint8Array([10, 20, 30, 40]));

    // Second identical range request -> 206 HIT from edge cache without calling R2 again
    const rangeHit = await worker.fetch(
      new Request('https://api.bitmaps.app/tiles/planet.pmtiles', {
        headers: { Range: 'bytes=0-3', 'CF-Connecting-IP': '1.2.3.11' },
      }),
      env,
      makeCtx()
    );
    expect(rangeHit.status).toBe(206);
    expect(rangeHit.headers.get('X-Cache')).toBe('HIT');
    expect(fakeBucket.get).toHaveBeenCalledTimes(1);
  });

  it('routes cycling and foot profiles to dedicated bike/foot graphs and fails over on primary error', async () => {
    const env = makeEnv();
    const bike = resolveRouteUpstreams('cycling', '-71.0589,42.3601;-71.0922,42.3598', env);
    expect(bike.primary).toContain('routing.openstreetmap.de/routed-bike/route/v1/driving/');
    const foot = resolveRouteUpstreams('foot', '-71.0589,42.3601;-71.0922,42.3598', env);
    expect(foot.primary).toContain('routing.openstreetmap.de/routed-foot/route/v1/driving/');

    // Custom self-hosted OSRM URL is preserved untouched
    const custom = resolveRouteUpstreams(
      'cycling',
      '-71.0589,42.3601;-71.0922,42.3598',
      makeEnv({ OSRM_BASE_URL: 'https://osrm.internal.example' })
    );
    expect(custom.primary).toContain('https://osrm.internal.example/route/v1/cycling/');

    // Verify automatic failover when primary upstream returns 503
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('down', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 1200, duration: 300 }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request(
        'https://api.bitmaps.app/api/route?profile=foot&coords=-71.0589,42.3601;-71.0922,42.3598',
        { headers: { 'CF-Connecting-IP': '1.2.3.12' } }
      ),
      env,
      makeCtx()
    );
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('routed-foot');
    expect(String(fetchMock.mock.calls[1][0])).toContain('router.project-osrm.org');
  });

  it('guarantees distinct bike/foot fallback when wrangler sets FOSSGIS defaults explicitly', () => {
    const prodEnv = makeEnv({
      OSRM_BASE_URL: 'https://routing.openstreetmap.de/routed-car',
      OSRM_BIKE_BASE_URL: 'https://routing.openstreetmap.de/routed-bike',
      OSRM_FOOT_BASE_URL: 'https://routing.openstreetmap.de/routed-foot',
    });
    const bike = resolveRouteUpstreams('cycling', '-71.0589,42.3601;-71.0922,42.3598', prodEnv);
    expect(bike.primary).toContain('routed-bike');
    expect(bike.fallback).toContain('router.project-osrm.org');
    expect(bike.fallback).not.toBe(bike.primary);

    const foot = resolveRouteUpstreams('foot', '-71.0589,42.3601;-71.0922,42.3598', prodEnv);
    expect(foot.primary).toContain('routed-foot');
    expect(foot.fallback).toContain('router.project-osrm.org');
    expect(foot.fallback).not.toBe(foot.primary);
  });

  it('blocks unauthorized Origin headers with 403 before touching upstreams', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode?q=boston', {
        headers: { Origin: 'https://evil.example', 'CF-Connecting-IP': '1.2.3.20' },
      }),
      makeEnv(),
      makeCtx()
    );
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();

    // HEAD on /api/* is rejected with 405
    const headApi = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode?q=boston', {
        method: 'HEAD',
        headers: { Origin: 'https://bitmaps.app', 'CF-Connecting-IP': '1.2.3.21' },
      }),
      makeEnv(),
      makeCtx()
    );
    expect(headApi.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('propagates Retry-After and backs off temporarily when upstream returns 429', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response('rate limited', {
        status: 429,
        headers: { 'Retry-After': '15' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode?q=paris', {
        headers: { Origin: 'https://bitmaps.app', 'CF-Connecting-IP': '1.2.3.22' },
      }),
      makeEnv(),
      makeCtx()
    );
    expect(first.status).toBe(429);
    expect(first.headers.get('Retry-After')).toBe('15');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second request during backoff window returns 429 without hammering upstream again
    const second = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode?q=london', {
        headers: { Origin: 'https://bitmaps.app', 'CF-Connecting-IP': '1.2.3.23' },
      }),
      makeEnv(),
      makeCtx()
    );
    expect(second.status).toBe(429);
    expect(Number(second.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized upstream payloads above 2 MB safely', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response('x', {
        status: 200,
        headers: { 'Content-Length': String(3 * 1024 * 1024) },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode?q=giant', {
        headers: { Origin: 'https://bitmaps.app', 'CF-Connecting-IP': '1.2.3.24' },
      }),
      makeEnv(),
      makeCtx()
    );
    expect(res.status).toBe(502);
  });

  it('sets security headers and blocks localhost Origin in production and malformed /tiles/ paths', async () => {
    const env = makeEnv({
      TILES_BUCKET: {
        head: vi.fn(),
        get: vi.fn(),
      } as unknown as R2Bucket,
    });

    const health = await worker.fetch(
      new Request('https://api.bitmaps.app/health', {
        headers: { Origin: 'https://bitmaps.app' },
      }),
      env,
      makeCtx()
    );
    expect(health.status).toBe(200);
    expect(health.headers.get('Strict-Transport-Security')).toContain('max-age=');
    expect(health.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(health.headers.get('X-Frame-Options')).toBe('DENY');
    expect(health.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');

    const localhostBlocked = await worker.fetch(
      new Request('https://api.bitmaps.app/api/geocode?q=boston', {
        headers: { Origin: 'http://localhost:5173', 'CF-Connecting-IP': '1.2.3.25' },
      }),
      env,
      makeCtx()
    );
    expect(localhostBlocked.status).toBe(403);

    const leadingSlash = await worker.fetch(
      new Request('https://api.bitmaps.app/tiles//planet.pmtiles', {
        headers: { Origin: 'https://bitmaps.app', 'CF-Connecting-IP': '1.2.3.26' },
      }),
      env,
      makeCtx()
    );
    expect(leadingSlash.status).toBe(400);
  });
});
