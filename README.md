# bitmaps.app

Open-data vector maps and turn-by-turn navigation PWA hosted on GitHub Pages, backed by Cloudflare Workers, R2, and Firebase.

## Structure

- `src/` — React + TypeScript + Vite PWA using MapLibre GL JS, OpenFreeMap vector tiles, optional R2 PMTiles, and Firebase Auth/Firestore.
- `apps/ios/` — Native iOS & iPadOS SwiftUI package (MapLibre Native + VGA UI Kit + Cloudflare Worker API client).
- `apps/android/` — Native Android phone & tablet Jetpack Compose app (MapLibre Native + VGA UI Kit).
- `shared/styles/` — Shared MapLibre JSON vector styles (`vga-dark.json`).
- `workers/api-proxy/` — Cloudflare Worker proxying Photon geocoding and OSRM routing with CORS, edge caching, rate limiting, and optional R2 PMTiles serving.
- `firestore.rules` & `firebase.json` — User-scoped Firestore security rules.
- `.github/workflows/deploy.yml` — Static build and GitHub Pages deployment.

## Local Development

```bash
cp .env.example .env
npm install
npm run dev
```

To run the Cloudflare Worker locally:

```bash
cd workers/api-proxy
npm install
npm run dev
```

Set `VITE_API_PROXY_URL=http://localhost:8787` in `.env` to route geocoding and directions through the local Worker. Without it, the app falls back to public Photon and OSRM endpoints directly.

## 1. Cloudflare DNS for GitHub Pages (`bitmaps.app`)

In Cloudflare DNS for `bitmaps.app`, create the following records (set **Proxy status** to **DNS only** while GitHub verifies TLS, or use Full SSL once verified):

| Type | Name | Target |
| --- | --- | --- |
| `A` | `@` | `185.199.108.153` |
| `A` | `@` | `185.199.109.153` |
| `A` | `@` | `185.199.110.153` |
| `A` | `@` | `185.199.111.153` |
| `CNAME` | `www` | `<your-github-username>.github.io` |

In your GitHub repository: **Settings → Pages → Source: GitHub Actions**, and confirm custom domain `bitmaps.app` (`public/CNAME` is included).

## 2. Deploy the Cloudflare Worker & Optional R2 PMTiles

```bash
cd workers/api-proxy
npx wrangler login
npm run deploy
```

- Attach a custom domain (e.g., `api.bitmaps.app`) to `bitmaps-api-proxy` in the Cloudflare dashboard.
- To swap to self-hosted Photon or OSRM instances, update `PHOTON_BASE_URL` and `OSRM_BASE_URL` in `workers/api-proxy/wrangler.jsonc` (or set them via `wrangler secret` / dashboard variables).
- **Optional R2 PMTiles:**
  1. Create a bucket: `npx wrangler r2 bucket create bitmaps-tiles`.
  2. Upload a `.pmtiles` archive (e.g., `planet.pmtiles`).
  3. Uncomment the `r2_buckets` block in `workers/api-proxy/wrangler.jsonc` and redeploy, or expose the bucket via a public R2 custom domain (e.g., `https://tiles.bitmaps.app/planet.pmtiles`).
  4. Set `VITE_PMTILES_URL` or paste the URL into the **R2 PMTiles** option in the app drawer.

## 3. Firebase & GitHub Actions Secrets

1. Create a Firebase project and enable **Authentication** (Google and Anonymous providers) and **Cloud Firestore**.
2. Add `bitmaps.app` to **Authentication → Settings → Authorized domains**.
3. Deploy the Firestore security rules:
   ```bash
   npx firebase-tools deploy --only firestore:rules
   ```
4. Add these secrets in GitHub (**Settings → Secrets and variables → Actions**):
   - `VITE_API_PROXY_URL`
   - `VITE_PMTILES_URL` (optional)
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
