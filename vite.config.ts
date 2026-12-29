import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function getBuildMeta() {
  const sha =
    process.env.GITHUB_SHA ||
    (() => {
      try {
        return execSync('git log -1 --format=%H', { encoding: 'utf8' }).trim();
      } catch {
        return 'main';
      }
    })();

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const updated = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}`;

  return { sha, updated };
}

const buildMeta = getBuildMeta();

export default defineConfig({
  base: '/',
  define: {
    __BUILD_SHA__: JSON.stringify(buildMeta.sha),
    __BUILD_UPDATED__: JSON.stringify(buildMeta.updated),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/maplibre-gl')) return 'vendor-maplibre';
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'vendor-firebase';
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'vendor-react';
          if (id.includes('node_modules/pmtiles')) return 'vendor-pmtiles';
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: [],
      manifest: {
        name: 'bitmaps.app',
        short_name: 'bitmaps',
        description: 'Open-data vector maps, GIS workstations, drafting sheets, classic game views, and CRT display modes.',
        theme_color: '#2d6a4f',
        background_color: '#0f1412',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
        navigateFallback: null,
        // Precache ONLY the core boot shell (~465 KB gzip instead of 1.13 MB); manifest icons are included automatically
        globPatterns: [
          'assets/index-*.{js,css}',
          'assets/vendor-react-*.js',
          'assets/vendor-maplibre-*.{js,css}',
          'fonts/WebPlus_IBM_VGA_8x16.woff2',
        ],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'bitmaps-html-nav',
              networkTimeoutSeconds: 3,
              matchOptions: { ignoreSearch: true },
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
            },
          },
          {
            // Cache lazy JS chunks, on-demand int10h/drafting fonts, and 3D textures only when actually used
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin &&
              (url.pathname.startsWith('/assets/') ||
                url.pathname.startsWith('/fonts/') ||
                url.pathname.startsWith('/textures/')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'bitmaps-lazy-assets',
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            // OpenFreeMap /planet TileJSON rotates weekly; never pin stale snapshot URLs with 7d CacheFirst
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/planet(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'openfreemap-tilejson',
              networkTimeoutSeconds: 3,
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 60 * 60 * 6,
              },
            },
          },
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/fonts\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'openfreemap-fonts',
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 150,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/planet\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'openfreemap-tiles',
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 60 * 24 * 14,
              },
            },
          },
          {
            urlPattern: /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'terrarium-dem-tiles',
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 400,
                maxAgeSeconds: 60 * 60 * 24 * 14,
              },
            },
          },
          {
            urlPattern: /^https:\/\/basemap\.nationalmap\.gov\/arcgis\/rest\/services\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'usgs-nationalmap-tiles',
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 400,
                maxAgeSeconds: 60 * 60 * 24 * 14,
              },
            },
          },
        ],
      },
    }),
  ],
});
