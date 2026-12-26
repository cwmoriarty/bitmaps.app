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
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png', 'og-card.png', 'CNAME'],
      manifest: {
        name: 'bitmaps.app',
        short_name: 'bitmaps',
        description: 'Open-data vector maps, GIS workstations, drafting sheets, and classic CRT display modes.',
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
            purpose: 'any maskable',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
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
        globPatterns: ['**/*.{js,css,svg,png,woff2}'],
        globIgnores: [
          'webquake/**',
          'og-card.png',
          'assets/vendor-firebase*.js',
          'assets/WebQuakeMode*.js',
          'assets/QuakeFPSMode*.js',
          'assets/DoomMode*.js',
          'assets/SimCity2000Mode*.js',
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
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'openfreemap-tiles',
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 60 * 24 * 7,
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
