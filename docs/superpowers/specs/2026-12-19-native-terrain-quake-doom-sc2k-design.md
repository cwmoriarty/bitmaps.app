# Bitmaps.app: Native Adapter, Drafting Overhaul, Terrarium DEM, Quake 1, Quake FPS, Doom 1 & SimCity 2000

## Goals
1. **Native / Neutral Adapter (`native`) & Drafting Overhaul**
   - Add a `NATIVE` neutral adapter in `Adapter` (`displayMode = 'native'`, default resolution `'native'`).
   - Selecting any `Drafting` preset (`parchment`, `watercolor`, `blueprint`, `woodcut`) automatically sets `displayMode = 'native'`, `resolutionMode = 'native'`, and `ansiMode = false`.
   - Allow toggling MapLibre's hard 1-bit pixel-vector shader off at runtime (`u_pixelHard = 0.0` in `native` mode) so `NATIVE` and `Drafting` modes render smooth, full-DPI cartography with seamless high-DPI paper/linen/cyanotype/woodcut overlays and antialiased typography.

2. **Free Open Elevation & CalTopo-Style Terrain Models (`src/lib/elevation.ts`)**
   - Fetch CORS-open AWS Terrain Tiles (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, backed by USGS 3DEP / NED / SRTM) directly in the browser with an in-memory tile LRU cache.
   - Decode elevation in meters `(R * 256 + G + B / 256) - 32768`.
   - Compute Horn-gradient terrain normals, slope angles in degrees, CalTopo-style **Slope Angle Shading** bands (`27–29°` yellow, `30–31°` orange, `32–34°` red-orange, `35–45°` red, `46–50°` purple, `51°+` blue), multidirectional hillshade, and marching-squares elevation contours.
   - Add `TOPO 3DEP` (`topo`) cartography preset + terse `SLOPE` and `CONTOURS` toggles in `Render`, and feed the shared DEM grid into all four 3D/isometric game modes.

3. **Live-Tile Quake FPS (`quakefps`)**
   - Continuous WebGL first-person engine over live OpenFreeMap OSM buildings/roads/water/parks + real Terrarium DEM terrain mesh.
   - Auto-streams new chunks as the player moves across the map (no fixed district boundary) and syncs player coordinates back to MapLibre.
   - Quake air-strafe/bunnyhop movement, building collision, procedural Quake-style 64×64/128×128 nearest-neighbor textures (`stone_brick`, `tech_metal`, `gothic_win`, `rust_wall`, `road_cobble`, `*water`, scrolling `sky1`), weapon viewmodel (rocket launcher + shotgun with rocket-jumping), classic brown stone Quake HUD, and optional `Adapter`/`Resolution` pixel quantization.

4. **Real Quake 1 Engine — WebQuake GPLv2 (`quake1`)**
   - Vendor `Triang3l/WebQuake` (GPLv2, with full license notice) into `public/webquake/` and host inside an isolated same-origin iframe (`public/webquake/host.html`) for clean WebGL/audio/input teardown and zero React bundle bloat.
   - Intercept `COM.LoadFile` with an in-memory virtual filesystem populated via `postMessage` transferables:
     - Runtime-compiled Quake 1 `.bsp` v29 (`maps/bitmaps.bsp`) from live OSM buildings/roads/water + Terrarium DEM heightfield, complete with `ENTITIES`, `PLANES`, `TEXTURES` (4-level mipmaps), `VERTICES`, `VISIBILITY`, `NODES`, `TEXINFO`, `FACES`, `LIGHTING`, `CLIPNODES` (hull 1/2 player collision), `LEAVES`, `MARKSURFACES`, `EDGES`, `SURFEDGES`, and `MODELS`.
     - Minimal clean-room compiled QuakeC v6 `progs.dat` (`worldspawn`, `info_player_start`, `PutClientInServer`, `PlayerPreThink`, `StartFrame`, etc.).
     - Clean-room Quake palette (`gfx/palette.lmp`), colormap (`gfx/colormap.lmp`), `gfx.wad`, and `quake.rc` (zero copyrighted id Software `.pak` data).
   - Provide a `Rebuild Here` button and automatic district-edge notice so users can jump anywhere on Earth and recompile a fresh Quake 1 BSP.

5. **Doom 1 Mode (`doom1`)**
   - Classic 2.5D stepped-sector software/canvas renderer (320×200 base or `Resolution`-scaled) driven by live OSM footprints + DEM elevation steps.
   - Authentic 256-color Doom palette + distance `COLORMAP` darkness falloff, procedural Doom wall/flat textures, scrolling `SKY1` mountain backdrop, bottom status bar with animated mugshot, weapon bob + fire (`1`–`3`), and `TAB` classic vector automap.

6. **SimCity 2000 Mode (`simcity2000`)**
   - Authentic 2:1 dimetric isometric (`26.565°`) renderer converting Terrarium DEM into smoothed SC2K sloped/terraced terrain tiles (flat, ramps, inner/outer corners, cliffs, coastlines) and OSM roads, highways, rails, parks, water, and height-categorized buildings into isometric tiles & sprites.
   - Classic SC2K title bar, floating vertical tool palette (zoom, rotate 90°, query OSM/DEM tile inspector, underground/contour view), and interactive minimap.

## Constraints
- Flat 2D Mercator across all 2D map modes.
- Terse 1-word drawer headers (`Cartography`, `Drafting`, `Games`, `Adapter`, `Resolution`, `Render`); no unconfigured notices or empty-state filler.
- No copyrighted Quake/Doom/SimCity commercial assets — all textures, sprites, palette tables, and QuakeC bytecode are procedural or open-source (GPLv2 WebQuake clearly attributed).
- `milkweed.app` green accent in neutral/native mode (`#2d6a4f` light / `#74c69d` dark).
