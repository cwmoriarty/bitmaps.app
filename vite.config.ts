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
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'CNAME'],
      manifest: {
        name: 'bitmaps.app',
        short_name: 'bitmaps',
        description: 'Open-data vector maps and turn-by-turn navigation.',
        theme_color: '#2d6a4f',
        background_color: '#0f1412',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: null,
        globPatterns: ['**/*.{js,css,svg,png,woff2}'],
        globIgnores: ['webquake/**'],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'bitmaps-html-nav',
              networkTimeoutSeconds: 3,
            },
          },
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'openfreemap-tiles',
              expiration: {
                maxEntries: 250,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
            },
          },
        ],
      },
    }),
  ],
});
