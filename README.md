# bitmaps.app

Open-data vector maps, vintage cartography, hand-drafted sheets, terrain tools, and poster printing in a static PWA hosted at [https://bitmaps.app](https://bitmaps.app).

## Capabilities

- **Map Modes (53 presets):**
  - **GIS & CAD:** Pro GIS, Desktop GIS 9, Open GIS 3, Workstation 91, CAD R14, Globe 3D 04
  - **Topo & Charts:** USGS US Topo, USGS Hybrid, USGS Relief, Topo 3DEP, Topo Quad 7.5, VFR Sectional, Marine ENC, Handheld GPS
  - **Retro Atlases:** TIGER, World Atlas 98, Web Atlas 98, Web Maps 05, Atlas 95, 8-Bit Atlas, GPS 99, Basic Print, optional R2 PMTiles
  - **Drafting Sheets:** Parchment, Realm Atlas (DEM-driven mountain ridges & leagues scale), Watercolor, Blueprint, Woodcut, Ukiyo-e, Graphite, Risograph
  - **Classic Game Views:** World Map 90, Iso Blast 96, Crypt ARPG 96, Overworld 91, Pocket GBA 02, Star RTS 98, Empires 99, Civ Iso 96, Wasteland 97, Metro 2D 99, Command 95, Park Tycoon 99, Radar Ops 98
  - **3D & Sims:** Flight simulators (Prop Flight 89, Pacific 1942, Strike Jet 92, Viper Sim 98, Owl Fly II) and 3D/isometric world renderers (BSP 3D, 90s 3D FPS, Sector FPS, Iso City 94)
- **Display Hardware & ANSI Art:** 15 display adapters (`Native`, `SVGA`, `VGA 256`, `EGA 16`, `CGA`, `12-Bit OCS`, `1-Bit DTP`, `Mono P39`, `Amber P3`, `Plasma`, `STN LCD`, `ZX Clash`, `VFD`, `XY Vector`), 8 resolutions, CRT scanlines, and a multi-scale perceptual CP437 ANSI art renderer (Truecolor, 12-bit, VGA-256, EGA-16, and monochrome/CGA palettes).
- **Navigation & Terrain Tools:** Geocoding autocomplete, turn-by-turn driving/cycling/walking routing, live GPS tracking, interactive distance/area/DEM elevation profiler with `.gpx` drag-and-drop import and export, slope angle shading, and contour overlays.
- **Poster & Multi-Page PDF Print Studio:** Single-sheet framed or borderless posters and multi-page tiled wall maps (`2×2` up to `4×4` on Letter, Legal, Tabloid, A4, or A3) exported as high-res PNG or real multi-page PDF with overlap guides, crop marks, sheet labels, and an assembly index page.

## Repository Layout

- `src/` — React 19 + TypeScript + Vite PWA (MapLibre GL JS, WebGL retro shaders, procedural drafting canvas, CP437 ANSI engine, zero-dependency multi-page PDF writer, Firebase Auth/Firestore/App Check).
- `src/__tests__/` — Vitest unit tests covering URL slugs, trademark hygiene, CP437 ANSI encoding, GPX/DEM math, tiled PDF layout, and Cloudflare Worker handlers.
- `workers/api-proxy/` — Cloudflare Worker (`api.bitmaps.app`) proxying geocoding, routing, IP geolocation, and optional R2 PMTiles with edge caching and per-IP rate limiting.
- `firestore.rules` & `firebase.json` — User-scoped Firestore security rules.
- `apps/ios/` & `apps/android/` — Native SwiftUI (iOS/iPadOS + CarPlay) and Jetpack Compose (Android + Android Auto) client packages.
- `.github/workflows/deploy.yml` — Typecheck, Vitest test run, static production build, and GitHub Pages deploy.

## Local Development & Testing

```bash
cp .env.example .env
npm install
npm run dev
```

Run checks locally:

```bash
npm run typecheck
npm test
npm run build
```

Run the Cloudflare Worker locally (`VITE_API_PROXY_URL=http://localhost:8787` in `.env`):

```bash
cd workers/api-proxy
npm install
npm run dev
```

## Deployment

### 1. Cloudflare DNS for GitHub Pages (`bitmaps.app`)

Point `bitmaps.app` to GitHub Pages (`public/CNAME` is included):

| Type | Name | Target |
| --- | --- | --- |
| `A` | `@` | `185.199.108.153` |
| `A` | `@` | `185.199.109.153` |
| `A` | `@` | `185.199.110.153` |
| `A` | `@` | `185.199.111.153` |
| `CNAME` | `www` | `cwmoriarty.github.io` |

### 2. Cloudflare Worker (`api.bitmaps.app`) & Optional R2 PMTiles

```bash
cd workers/api-proxy
npx wrangler login
npm run deploy
```

- Swap `PHOTON_BASE_URL` and `OSRM_BASE_URL` in `workers/api-proxy/wrangler.jsonc` to point at dedicated/self-hosted geocoding and routing backends for production traffic.
- **Optional R2 PMTiles:** Enable R2 in the Cloudflare dashboard, run `npx wrangler r2 bucket create bitmaps-tiles`, upload a `.pmtiles` archive, uncomment `r2_buckets` in `workers/api-proxy/wrangler.jsonc`, and redeploy.

### 3. Firebase & GitHub Actions Secrets

1. Enable **Authentication** (Google + Anonymous), **Cloud Firestore**, and optional **App Check** (reCAPTCHA v3).
2. Add `bitmaps.app` under **Authentication → Settings → Authorized domains**.
3. Deploy security rules: `npx firebase-tools deploy --only firestore:rules`.
4. Configure GitHub Actions repository secrets:
   - `VITE_API_PROXY_URL`
   - `VITE_PMTILES_URL` (optional)
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_APPCHECK_SITE_KEY` (optional)

## Data & License Notes

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), vector tiles via [OpenFreeMap](https://openfreemap.org/) / [OpenMapTiles](https://openmaptiles.org/), US topo & elevation data via [USGS National Map](https://apps.nationalmap.gov/) and AWS Open Data Terrain Tiles.
- IBM PC BIOS 8×16 CP437 font data derived from VileR's Oldschool PC Font Pack (CC-BY-SA 4.0, see `public/fonts/LICENSE-int10h.txt`).
- `public/webquake/` is licensed under GNU GPLv2 (`public/webquake/GNU.md`).
