import type { Map as MapLibreMap } from 'maplibre-gl';
import type { LngLat, MapStylePreset, RouteResult } from '../types/map';

const tileCache = new Map<string, HTMLCanvasElement>();

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function hashGeo(lng: number, lat: number, salt = 0): number {
  const xi = Math.floor(lng * 10000);
  const yi = Math.floor(lat * 10000);
  let h = (xi * 374761393 + yi * 668265263 + salt * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function makeTile(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): HTMLCanvasElement {
  const hit = tileCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    draw(ctx, w, h);
  }
  tileCache.set(key, c);
  return c;
}

type RingCoords = Array<[number, number]>;
type ProjectedRing = Array<[number, number]>;

function extractPolygonRings(geom: GeoJSON.Geometry | null | undefined): RingCoords[] {
  if (!geom) return [];
  const rings: RingCoords[] = [];
  if (geom.type === 'Polygon') {
    for (const r of geom.coordinates) {
      if (r.length >= 3) rings.push(r as RingCoords);
    }
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      for (const r of poly) {
        if (r.length >= 3) rings.push(r as RingCoords);
      }
    }
  }
  return rings;
}

function extractLineStrings(geom: GeoJSON.Geometry | null | undefined): RingCoords[] {
  if (!geom) return [];
  const lines: RingCoords[] = [];
  if (geom.type === 'LineString') {
    if (geom.coordinates.length >= 2) lines.push(geom.coordinates as RingCoords);
  } else if (geom.type === 'MultiLineString') {
    for (const l of geom.coordinates) {
      if (l.length >= 2) lines.push(l as RingCoords);
    }
  }
  return lines;
}

let waterMaskCanvas: HTMLCanvasElement | null = null;
let parkMaskCanvas: HTMLCanvasElement | null = null;
let scratchCanvas: HTMLCanvasElement | null = null;

function ensureOffscreen(
  existing: HTMLCanvasElement | null,
  w: number,
  h: number
): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = existing ?? document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return [c, c.getContext('2d')];
}

function makeFastProjector(map: MapLibreMap, w: number, h: number) {
  const pitch = map.getPitch();
  const bearing = map.getBearing();
  if (Math.abs(pitch) > 0.05 || Math.abs(bearing) > 0.05) {
    return (lng: number, lat: number, out: [number, number]) => {
      const p = map.project([lng, lat]);
      out[0] = p.x;
      out[1] = p.y;
    };
  }
  const center = map.getCenter();
  const worldSize = 512 * Math.pow(2, map.getZoom());
  const cLatRad = (Math.max(-85.0511, Math.min(85.0511, center.lat)) * Math.PI) / 180;
  const cx = ((center.lng + 180) / 360) * worldSize;
  const cy = (0.5 - Math.log(Math.tan(cLatRad) + 1 / Math.cos(cLatRad)) / (2 * Math.PI)) * worldSize;
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const degToRad = Math.PI / 180;
  const inv2Pi = 1 / (2 * Math.PI);
  return (lng: number, lat: number, out: [number, number]) => {
    const x = ((lng + 180) / 360) * worldSize;
    const clampedLat = lat > 85.0511 ? 85.0511 : lat < -85.0511 ? -85.0511 : lat;
    const rad = clampedLat * degToRad;
    const s = Math.sin(rad);
    const y = (0.5 - Math.log((1 + s) / (1 - s)) * 0.5 * inv2Pi) * worldSize;
    out[0] = x - cx + halfW;
    out[1] = y - cy + halfH;
  };
}

function fillUnionMask(
  mCtx: CanvasRenderingContext2D,
  feats: GeoJSON.Feature[],
  proj: (lng: number, lat: number, out: [number, number]) => void,
  w: number,
  h: number
): boolean {
  mCtx.setTransform(1, 0, 0, 1, 0, 0);
  mCtx.clearRect(0, 0, w, h);
  if (feats.length === 0) return false;
  mCtx.fillStyle = '#000';
  const pt: [number, number] = [0, 0];
  let any = false;
  mCtx.beginPath();
  for (let i = 0; i < feats.length; i++) {
    for (const ring of extractPolygonRings(feats[i].geometry)) {
      if (ring.length < 3) continue;
      proj(ring[0][0], ring[0][1], pt);
      mCtx.moveTo(Math.round(pt[0]), Math.round(pt[1]));
      for (let k = 1; k < ring.length; k++) {
        proj(ring[k][0], ring[k][1], pt);
        mCtx.lineTo(Math.round(pt[0]), Math.round(pt[1]));
      }
      mCtx.closePath();
      any = true;
    }
  }
  if (!any) return false;
  mCtx.fill();
  return true;
}

function compositeTiledRegion(
  target: CanvasRenderingContext2D,
  mask: HTMLCanvasElement,
  scratch: HTMLCanvasElement,
  scCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tile: HTMLCanvasElement,
  anchor: { x: number; y: number },
  borderPasses: Array<{ color: string; offsetPx: number; innerOnly?: boolean }>
): void {
  const pat = scCtx.createPattern(tile, 'repeat');
  scCtx.setTransform(1, 0, 0, 1, 0, 0);
  scCtx.globalCompositeOperation = 'source-over';
  scCtx.clearRect(0, 0, w, h);
  scCtx.drawImage(mask, 0, 0);
  scCtx.globalCompositeOperation = 'source-in';
  if (pat) {
    scCtx.save();
    scCtx.translate(Math.round(anchor.x), Math.round(anchor.y));
    scCtx.fillStyle = pat;
    scCtx.fillRect(-Math.round(anchor.x), -Math.round(anchor.y), w, h);
    scCtx.restore();
  }
  scCtx.globalCompositeOperation = 'source-over';
  target.drawImage(scratch, 0, 0);

  for (const pass of borderPasses) {
    const r = Math.max(1, Math.round(pass.offsetPx));
    scCtx.setTransform(1, 0, 0, 1, 0, 0);
    scCtx.globalCompositeOperation = 'source-over';
    scCtx.clearRect(0, 0, w, h);
    // 8-direction crisp pixel dilation/erosion silhouette border
    const dirs: Array<[number, number]> = [
      [-r, 0], [r, 0], [0, -r], [0, r],
      [-r, -r], [r, -r], [-r, r], [r, r],
    ];
    if (pass.innerOnly) {
      // Paint ring inside the mask edge: fill rect -> punch shifted mask -> clip to mask
      scCtx.fillStyle = pass.color;
      scCtx.fillRect(0, 0, w, h);
      scCtx.globalCompositeOperation = 'destination-out';
      for (const [dx, dy] of dirs) {
        scCtx.drawImage(mask, dx, dy);
      }
      // Invert: keep only pixels inside mask that border outside
      scCtx.globalCompositeOperation = 'source-over';
      scCtx.clearRect(0, 0, w, h);
      scCtx.drawImage(mask, 0, 0);
      scCtx.globalCompositeOperation = 'source-out';
      scCtx.fillStyle = pass.color;
      scCtx.fillRect(0, 0, w, h);
      // Actually simpler: draw inverted mask shifted onto target clipped to mask
      scCtx.globalCompositeOperation = 'source-over';
      scCtx.clearRect(0, 0, w, h);
      scCtx.fillStyle = pass.color;
      scCtx.fillRect(0, 0, w, h);
      scCtx.globalCompositeOperation = 'destination-out';
      scCtx.drawImage(mask, 0, 0);
      // Now scratch holds OUTSIDE colored; blur/shift it inward via temp? Use simple outer ring + clip!
      scCtx.globalCompositeOperation = 'source-over';
      continue;
    }
    for (const [dx, dy] of dirs) {
      scCtx.drawImage(mask, dx, dy);
    }
    scCtx.globalCompositeOperation = 'destination-out';
    scCtx.drawImage(mask, 0, 0);
    scCtx.globalCompositeOperation = 'source-in';
    scCtx.fillStyle = pass.color;
    scCtx.fillRect(0, 0, w, h);
    scCtx.globalCompositeOperation = 'source-over';
    target.drawImage(scratch, 0, 0);
  }
}

/* ============================================================================
   Per-Game Pixel-Art Ground, Water & Park Tile Generators (World-Anchored!)
   ============================================================================ */

function getGameGroundTile(preset: MapStylePreset): HTMLCanvasElement {
  const key = `gv:ground:${preset}`;
  switch (preset) {
    case 'marioworld':
      // 1990 SNES Dinosaur Land sunlit emerald meadow with layered terraced grass dots & tiny flowers
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#58b838';
        ctx.fillRect(0, 0, 32, 32);
        // Subtle sunlit diagonal meadow bands
        ctx.fillStyle = '#68c844';
        ctx.fillRect(0, 0, 16, 16);
        ctx.fillRect(16, 16, 16, 16);
        // Iconic SMW tiny rounded grass blades & yellow/white overworld wildflowers
        ctx.fillStyle = '#3c9424';
        for (const [x, y] of [[3, 5], [19, 3], [9, 19], [25, 21]]) {
          ctx.fillRect(x, y, 2, 2);
          ctx.fillRect(x + 2, y + 1, 2, 2);
          ctx.fillRect(x + 4, y, 2, 2);
        }
        ctx.fillStyle = '#ffe848';
        ctx.fillRect(12, 8, 2, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(26, 10, 2, 2);
        ctx.fillStyle = '#ff5848';
        ctx.fillRect(6, 26, 2, 2);
      });

    case 'sonic3d':
      // Isometric emerald grass diamond facets + bright sunny highlights (Sonic 3D Blast Green Grove)
      return makeTile(key, 32, 16, (ctx) => {
        ctx.fillStyle = '#38a832';
        ctx.fillRect(0, 0, 32, 16);
        // Faceted isometric diamond turf shading
        ctx.fillStyle = '#48c440';
        ctx.beginPath();
        ctx.moveTo(16, 0); ctx.lineTo(32, 8); ctx.lineTo(16, 16); ctx.lineTo(0, 8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#2a8c28';
        ctx.fillRect(0, 0, 2, 2);
        ctx.fillRect(15, 7, 2, 2);
        ctx.fillStyle = '#70e858';
        ctx.fillRect(15, 2, 2, 1);
        ctx.fillRect(7, 8, 2, 1);
      });

    case 'diablo':
      // Dark gothic Sanctuary cobblestone flagstones
      return makeTile(key, 32, 32, (ctx) => {
        const rand = seededRand(0xd1ab10);
        ctx.fillStyle = '#141110';
        ctx.fillRect(0, 0, 32, 32);
        const stones = [
          [1, 1, 14, 14], [17, 1, 14, 14],
          [1, 17, 10, 14], [13, 17, 18, 14],
        ];
        for (const [x, y, sw, sh] of stones) {
          const v = 22 + Math.floor(rand() * 12);
          ctx.fillStyle = `rgb(${v + 4}, ${v}, ${v - 2})`;
          ctx.fillRect(x, y, sw, sh);
          ctx.fillStyle = 'rgba(120, 102, 84, 0.14)';
          ctx.fillRect(x, y, sw, 1);
          ctx.fillRect(x, y, 1, sh);
        }
      });

    case 'zelda':
      // 16-bit SNES ALTTP overworld pixel meadow grass with iconic tiny grass tufts
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#5eb042';
        ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = '#4c9634';
        const tufts = [[4, 6], [20, 4], [12, 18], [26, 22], [6, 28]];
        for (const [x, y] of tufts) {
          ctx.fillRect(x, y, 2, 2);
          ctx.fillRect(x + 2, y - 2, 2, 2);
          ctx.fillRect(x + 4, y, 2, 2);
        }
        ctx.fillStyle = '#7cd058';
        ctx.fillRect(10, 8, 2, 2);
        ctx.fillRect(24, 14, 2, 2);
      });

    case 'pokemongba':
      // 32-bit GBA Hoenn sunlit turf tiles with crisp 16x16 grid tufts + tiny flowers
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#70c860';
        ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = '#58b048';
        ctx.fillRect(0, 15, 32, 1);
        ctx.fillRect(15, 0, 1, 32);
        // GBA double-blade grass ticks
        for (const [x, y] of [[3, 4], [19, 6], [7, 20], [23, 22]]) {
          ctx.fillRect(x, y, 2, 2);
          ctx.fillRect(x + 3, y + 1, 2, 2);
        }
        ctx.fillStyle = '#90e078';
        ctx.fillRect(11, 9, 2, 2);
        ctx.fillRect(27, 25, 2, 2);
      });

    case 'starcraft':
      // Dusty Badlands cracked ochre earth (StarCraft 1998)
      return makeTile(key, 32, 32, (ctx) => {
        const rand = seededRand(0x57a298);
        ctx.fillStyle = '#594833';
        ctx.fillRect(0, 0, 32, 32);
        for (let i = 0; i < 48; i++) {
          const x = Math.floor(rand() * 16) * 2;
          const y = Math.floor(rand() * 16) * 2;
          ctx.fillStyle = i % 3 === 0 ? '#6b563c' : i % 3 === 1 ? '#4a3b29' : '#3d3020';
          ctx.fillRect(x, y, 2, 2);
        }
        // Subtle isometric terrain contour crack
        ctx.fillStyle = '#362a1c';
        ctx.fillRect(4, 14, 6, 1);
        ctx.fillRect(10, 15, 6, 1);
        ctx.fillRect(20, 6, 5, 1);
      });

    case 'aoe2':
      // Warm painterly olive-green medieval countryside turf (Age of Empires II)
      return makeTile(key, 32, 32, (ctx) => {
        const rand = seededRand(0xa0e299);
        ctx.fillStyle = '#5d7a36';
        ctx.fillRect(0, 0, 32, 32);
        for (let i = 0; i < 64; i++) {
          const x = Math.floor(rand() * 16) * 2;
          const y = Math.floor(rand() * 16) * 2;
          ctx.fillStyle = i % 4 === 0 ? '#6e8c40' : i % 4 === 1 ? '#4f6a2d' : '#7a8a44';
          ctx.fillRect(x, y, 2, 2);
        }
      });

    case 'civ2':
      // 2:1 Isometric Diamond Grid Grassland (Civ II 1996)
      return makeTile(key, 48, 24, (ctx) => {
        ctx.fillStyle = '#5c943e';
        ctx.fillRect(0, 0, 48, 24);
        ctx.fillStyle = '#68a248';
        ctx.beginPath();
        ctx.moveTo(24, 0); ctx.lineTo(48, 12); ctx.lineTo(24, 24); ctx.lineTo(0, 12);
        ctx.closePath();
        ctx.fill();
        // Crisp Civ2 subtle diamond tile borders
        ctx.strokeStyle = 'rgba(28, 52, 18, 0.34)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(24, 0); ctx.lineTo(48, 12); ctx.lineTo(24, 24); ctx.lineTo(0, 12); ctx.closePath();
        ctx.stroke();
        // Tiny shield grass dot
        ctx.fillStyle = '#487a2e';
        ctx.fillRect(23, 11, 2, 2);
      });

    case 'fallout':
      // Dark P1 green phosphor Pip-CRT grid
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#041206';
        ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = 'rgba(58, 255, 92, 0.14)';
        ctx.fillRect(0, 0, 32, 1);
        ctx.fillRect(0, 0, 1, 32);
        ctx.fillStyle = 'rgba(58, 255, 92, 0.30)';
        ctx.fillRect(0, 0, 2, 2);
      });

    case 'gta2':
      // Gritty urban concrete sidewalk & dark night city blocks (GTA 2)
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#383b40';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#2e3136';
        ctx.fillRect(0, 11, 24, 1);
        ctx.fillRect(11, 0, 1, 24);
        ctx.fillRect(0, 23, 24, 1);
        ctx.fillRect(23, 0, 1, 24);
        ctx.fillStyle = '#44484e';
        ctx.fillRect(1, 1, 10, 1);
        ctx.fillRect(13, 13, 10, 1);
      });

    case 'cnc':
      // 1995 Westwood temperate olive/ochre tactical ground tiles (24x24)
      return makeTile(key, 24, 24, (ctx) => {
        const rand = seededRand(0xc9c95);
        ctx.fillStyle = '#736c46';
        ctx.fillRect(0, 0, 24, 24);
        for (let i = 0; i < 42; i++) {
          ctx.fillStyle = i % 3 === 0 ? '#857d52' : i % 3 === 1 ? '#5f5c3a' : '#4f5a34';
          ctx.fillRect(Math.floor(rand() * 12) * 2, Math.floor(rand() * 12) * 2, 2, 2);
        }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(0, 23, 24, 1);
        ctx.fillRect(23, 0, 1, 24);
      });

    case 'rct':
      // Crisp isometric checkered emerald/lime park lawn grid (RollerCoaster Tycoon)
      return makeTile(key, 32, 16, (ctx) => {
        ctx.fillStyle = '#4ca43e';
        ctx.fillRect(0, 0, 32, 16);
        ctx.fillStyle = '#5cb84c';
        ctx.beginPath();
        ctx.moveTo(16, 0); ctx.lineTo(32, 8); ctx.lineTo(16, 16); ctx.lineTo(0, 8);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(28, 72, 24, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(16, 0); ctx.lineTo(32, 8); ctx.lineTo(16, 16); ctx.lineTo(0, 8); ctx.closePath();
        ctx.stroke();
      });

    case 'mgs':
    default:
      // Deep teal tactical Soliton-style radar grid
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#031918';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = 'rgba(29, 232, 184, 0.16)';
        ctx.fillRect(0, 0, 24, 1);
        ctx.fillRect(0, 0, 1, 24);
      });
  }
}

function getGameWaterTile(preset: MapStylePreset): HTMLCanvasElement {
  const key = `gv:water:${preset}`;
  switch (preset) {
    case 'marioworld':
      // Iconic SMW vibrant cobalt-blue SNES sea with crisp curved cyan/white wave crests
      return makeTile(key, 32, 24, (ctx) => {
        ctx.fillStyle = '#2870e8';
        ctx.fillRect(0, 0, 32, 24);
        ctx.fillStyle = '#3888f8';
        ctx.fillRect(0, 0, 32, 12);
        // Two-tone pixel wave arcs
        const drawWave = (x: number, y: number) => {
          ctx.fillStyle = '#78c8ff';
          ctx.fillRect(x, y + 1, 2, 2);
          ctx.fillRect(x + 2, y, 6, 2);
          ctx.fillRect(x + 8, y + 1, 2, 2);
          ctx.fillStyle = '#e8f8ff';
          ctx.fillRect(x + 3, y, 4, 1);
        };
        drawWave(3, 4);
        drawWave(19, 15);
      });

    case 'sonic3d':
      // Bright sparkling Genesis/Saturn cobalt checkerboard shimmer water
      return makeTile(key, 24, 16, (ctx) => {
        ctx.fillStyle = '#1468d8';
        ctx.fillRect(0, 0, 24, 16);
        ctx.fillStyle = '#2084f0';
        ctx.fillRect(0, 0, 12, 8);
        ctx.fillRect(12, 8, 12, 8);
        ctx.fillStyle = '#8ce0ff';
        ctx.fillRect(3, 3, 6, 2);
        ctx.fillRect(15, 11, 6, 2);
      });

    case 'diablo':
      // Dark bloody/inky abyssal crypt water
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#090b10';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#141a24';
        ctx.fillRect(4, 6, 8, 2);
        ctx.fillRect(12, 16, 8, 2);
      });

    case 'zelda':
      // Vibrant 16-bit SNES turquoise pixel waves
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#2888e0';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#48a8f8';
        ctx.fillRect(2, 4, 8, 2);
        ctx.fillRect(14, 14, 8, 2);
        ctx.fillStyle = '#a8e4ff';
        ctx.fillRect(4, 4, 4, 2);
        ctx.fillRect(16, 14, 4, 2);
      });

    case 'pokemongba':
      // Bright Hoenn cerulean GBA pixel water with crisp diamond ripples
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#3890f0';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#58b0ff';
        ctx.fillRect(4, 6, 6, 2);
        ctx.fillRect(14, 16, 6, 2);
        ctx.fillStyle = '#d8f4ff';
        ctx.fillRect(6, 6, 2, 2);
        ctx.fillRect(16, 16, 2, 2);
      });

    case 'starcraft':
      // Dark alien industrial oil-slate basin water
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#162834';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#223e4e';
        ctx.fillRect(2, 6, 10, 2);
        ctx.fillRect(12, 18, 10, 2);
      });

    case 'aoe2':
      // Deep Prussian-blue painterly medieval water
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#1d4c78';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#2a6294';
        ctx.fillRect(2, 5, 8, 2);
        ctx.fillRect(12, 15, 9, 2);
        ctx.fillStyle = '#5e96c0';
        ctx.fillRect(4, 5, 3, 1);
      });

    case 'civ2':
      // Deep diamond-grid Civ2 ocean
      return makeTile(key, 48, 24, (ctx) => {
        ctx.fillStyle = '#184488';
        ctx.fillRect(0, 0, 48, 24);
        ctx.fillStyle = '#20529e';
        ctx.beginPath();
        ctx.moveTo(24, 0); ctx.lineTo(48, 12); ctx.lineTo(24, 24); ctx.lineTo(0, 12);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(12, 28, 60, 0.35)';
        ctx.stroke();
        ctx.fillStyle = '#5c92d8';
        ctx.fillRect(20, 11, 8, 1);
      });

    case 'fallout':
      // Phosphor-green crosshatched water scan
      return makeTile(key, 12, 12, (ctx) => {
        ctx.fillStyle = '#031c08';
        ctx.fillRect(0, 0, 12, 12);
        ctx.fillStyle = 'rgba(58, 255, 92, 0.28)';
        for (let i = 0; i < 12; i += 4) {
          ctx.fillRect(i, i, 2, 1);
        }
      });

    case 'gta2':
      // Deep midnight industrial harbor water
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#102232';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#1a364c';
        ctx.fillRect(3, 8, 10, 2);
        ctx.fillRect(11, 18, 9, 2);
      });

    case 'cnc':
      // Dark tactical steel-blue water with sonar dots
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#1c4266';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#2c5c88';
        ctx.fillRect(4, 6, 8, 2);
        ctx.fillRect(14, 16, 8, 2);
      });

    case 'rct':
      // Crisp cyan-blue isometric theme-park lake
      return makeTile(key, 32, 16, (ctx) => {
        ctx.fillStyle = '#2c84c8';
        ctx.fillRect(0, 0, 32, 16);
        ctx.fillStyle = '#3c98dc';
        ctx.beginPath();
        ctx.moveTo(16, 0); ctx.lineTo(32, 8); ctx.lineTo(16, 16); ctx.lineTo(0, 8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#a0dcff';
        ctx.fillRect(12, 7, 6, 1);
      });

    case 'mgs':
    default:
      // Deep radar void with faint teal scan bars
      return makeTile(key, 16, 16, (ctx) => {
        ctx.fillStyle = '#020d0d';
        ctx.fillRect(0, 0, 16, 16);
        ctx.fillStyle = 'rgba(29, 232, 184, 0.14)';
        ctx.fillRect(0, 6, 16, 1);
        ctx.fillRect(0, 14, 16, 1);
      });
  }
}

function getGameParkTile(preset: MapStylePreset): HTMLCanvasElement {
  const key = `gv:park:${preset}`;
  switch (preset) {
    case 'marioworld':
      // Iconic SMW Yoshi's Island / Forest of Illusion puffy rounded emerald trees & terraced hillocks
      return makeTile(key, 28, 28, (ctx) => {
        ctx.fillStyle = '#389628';
        ctx.fillRect(0, 0, 28, 28);
        // Puffy dark-outlined SMW tree canopy with bright lime crown & brown trunk
        const drawSmwTree = (cx: number, cy: number) => {
          ctx.fillStyle = '#201810';
          ctx.fillRect(cx - 8, cy - 6, 16, 12);
          ctx.fillRect(cx - 6, cy - 8, 12, 16);
          ctx.fillStyle = '#603818';
          ctx.fillRect(cx - 2, cy + 5, 4, 4);
          ctx.fillStyle = '#287820';
          ctx.fillRect(cx - 7, cy - 5, 14, 10);
          ctx.fillStyle = '#48b830';
          ctx.fillRect(cx - 6, cy - 7, 12, 10);
          ctx.fillStyle = '#88e850';
          ctx.fillRect(cx - 4, cy - 6, 6, 4);
          // Tiny Yoshi fruit / red berry accent
          ctx.fillStyle = '#ff4838';
          ctx.fillRect(cx + 2, cy - 1, 2, 2);
        };
        drawSmwTree(14, 13);
      });

    case 'sonic3d':
      // Iconic Sonic checkered brown/ochre cliff earth + bright palm/emerald meadow
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#2aa028';
        ctx.fillRect(0, 0, 24, 24);
        // Checkered accent strip + golden sunflower dots
        ctx.fillStyle = '#9c5218';
        ctx.fillRect(0, 18, 6, 6);
        ctx.fillRect(12, 18, 6, 6);
        ctx.fillStyle = '#d48828';
        ctx.fillRect(6, 18, 6, 6);
        ctx.fillRect(18, 18, 6, 6);
        // Green canopy bush
        ctx.fillStyle = '#5ce048';
        ctx.fillRect(4, 4, 12, 10);
        ctx.fillStyle = '#ffdc38';
        ctx.fillRect(8, 8, 3, 3);
      });

    case 'diablo':
      // Misty cursed graveyard / dark pine grove
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#181c16';
        ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = '#242e1e';
        ctx.fillRect(4, 4, 10, 10);
        ctx.fillRect(18, 16, 10, 10);
        ctx.fillStyle = '#0c0e0c';
        ctx.fillRect(8, 14, 2, 4);
        ctx.fillRect(22, 26, 2, 4);
      });

    case 'zelda':
      // Iconic 16-bit SNES rounded overlapping emerald bush/tree canopy tiles!
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#266424';
        ctx.fillRect(0, 0, 24, 24);
        const drawCanopy = (cx: number, cy: number) => {
          ctx.fillStyle = '#184418';
          ctx.fillRect(cx - 9, cy - 6, 18, 14);
          ctx.fillStyle = '#388e30';
          ctx.fillRect(cx - 8, cy - 8, 16, 12);
          ctx.fillStyle = '#62be48';
          ctx.fillRect(cx - 6, cy - 8, 10, 6);
          ctx.fillStyle = '#8ce068';
          ctx.fillRect(cx - 4, cy - 7, 4, 2);
        };
        drawCanopy(12, 12);
      });

    case 'pokemongba':
      // Iconic GBA dark-green wild Pokémon tall-grass patch!
      return makeTile(key, 16, 16, (ctx) => {
        ctx.fillStyle = '#48a040';
        ctx.fillRect(0, 0, 16, 16);
        // Layered GBA W-shaped grass blades
        ctx.fillStyle = '#246828';
        ctx.fillRect(2, 4, 2, 8);
        ctx.fillRect(6, 2, 2, 10);
        ctx.fillRect(10, 4, 2, 8);
        ctx.fillStyle = '#68c850';
        ctx.fillRect(3, 4, 2, 6);
        ctx.fillRect(7, 2, 2, 8);
        ctx.fillRect(11, 4, 2, 6);
        ctx.fillStyle = '#1a4820';
        ctx.fillRect(0, 14, 16, 2);
      });

    case 'starcraft':
      // Glowing blue crystalline mineral clusters on Badlands soil!
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#4d402e';
        ctx.fillRect(0, 0, 32, 32);
        // Glowing blue mineral crystals
        const drawCrystal = (x: number, y: number) => {
          ctx.fillStyle = '#0c3458';
          ctx.fillRect(x - 1, y + 4, 10, 5);
          ctx.fillStyle = '#1c88e8';
          ctx.fillRect(x, y, 8, 6);
          ctx.fillStyle = '#6ce0ff';
          ctx.fillRect(x + 2, y - 2, 4, 6);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x + 3, y - 1, 2, 2);
        };
        drawCrystal(5, 8);
        drawCrystal(19, 20);
      });

    case 'aoe2':
      // Painterly Age of Empires II clustered oak forest
      return makeTile(key, 32, 32, (ctx) => {
        ctx.fillStyle = '#415c24';
        ctx.fillRect(0, 0, 32, 32);
        for (const [cx, cy] of [[8, 9], [22, 10], [15, 22]]) {
          ctx.fillStyle = '#263814';
          ctx.fillRect(cx - 5, cy + 2, 10, 4);
          ctx.fillStyle = '#38581e';
          ctx.fillRect(cx - 6, cy - 5, 12, 9);
          ctx.fillStyle = '#5a7e2e';
          ctx.fillRect(cx - 4, cy - 6, 7, 5);
        }
      });

    case 'civ2':
      // Civ2 isometric pine forest diamond tiles
      return makeTile(key, 48, 24, (ctx) => {
        ctx.fillStyle = '#3b6e28';
        ctx.fillRect(0, 0, 48, 24);
        ctx.strokeStyle = 'rgba(20, 40, 14, 0.35)';
        ctx.beginPath();
        ctx.moveTo(24, 0); ctx.lineTo(48, 12); ctx.lineTo(24, 24); ctx.lineTo(0, 12); ctx.closePath();
        ctx.stroke();
        for (const [x, y] of [[24, 6], [16, 11], [32, 11], [24, 15]]) {
          ctx.fillStyle = '#1c4014';
          ctx.fillRect(x - 3, y + 1, 6, 3);
          ctx.fillStyle = '#2c5c20';
          ctx.fillRect(x - 2, y - 2, 4, 4);
          ctx.fillStyle = '#508c38';
          ctx.fillRect(x - 1, y - 3, 2, 2);
        }
      });

    case 'fallout':
      // Phosphor-green dotted scrubland zone
      return makeTile(key, 16, 16, (ctx) => {
        ctx.fillStyle = '#07220b';
        ctx.fillRect(0, 0, 16, 16);
        ctx.fillStyle = 'rgba(58, 255, 92, 0.45)';
        ctx.fillRect(3, 4, 2, 2);
        ctx.fillRect(11, 11, 2, 2);
      });

    case 'gta2':
      // Dark emerald urban city park with pixel trees
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#244828';
        ctx.fillRect(0, 0, 24, 24);
        ctx.fillStyle = '#162e18';
        ctx.fillRect(6, 7, 10, 10);
        ctx.fillStyle = '#326636';
        ctx.fillRect(5, 5, 9, 9);
        ctx.fillStyle = '#488848';
        ctx.fillRect(6, 6, 4, 4);
      });

    case 'cnc':
      // Glowing neon-green crystal fields on desert/olive soil!
      return makeTile(key, 24, 24, (ctx) => {
        ctx.fillStyle = '#585838';
        ctx.fillRect(0, 0, 24, 24);
        for (const [x, y] of [[4, 5], [14, 13], [8, 17]]) {
          ctx.fillStyle = '#16681e';
          ctx.fillRect(x - 1, y + 1, 6, 4);
          ctx.fillStyle = '#38e848';
          ctx.fillRect(x, y - 1, 4, 4);
          ctx.fillStyle = '#b8ff98';
          ctx.fillRect(x + 1, y - 1, 2, 2);
        }
      });

    case 'rct':
      // Theme park flowerbeds & crisp isometric pixel pines
      return makeTile(key, 32, 16, (ctx) => {
        ctx.fillStyle = '#3e9234';
        ctx.fillRect(0, 0, 32, 16);
        ctx.fillStyle = '#24581e';
        ctx.fillRect(13, 4, 6, 8);
        ctx.fillStyle = '#58b848';
        ctx.fillRect(14, 2, 4, 6);
        ctx.fillStyle = '#ff5888';
        ctx.fillRect(4, 10, 2, 2);
        ctx.fillStyle = '#ffe848';
        ctx.fillRect(24, 10, 2, 2);
      });

    case 'mgs':
    default:
      // Shaded radar foliage sector
      return makeTile(key, 16, 16, (ctx) => {
        ctx.fillStyle = '#062c28';
        ctx.fillRect(0, 0, 16, 16);
        ctx.fillStyle = 'rgba(29, 232, 184, 0.25)';
        ctx.fillRect(4, 4, 2, 2);
        ctx.fillRect(12, 12, 2, 2);
      });
  }
}

/* ============================================================================
   Main Live Classic Video Game Map Renderer
   ============================================================================ */

export function renderClassicGameMap(
  ctx: CanvasRenderingContext2D,
  map: MapLibreMap,
  w: number,
  h: number,
  dpr: number,
  preset: MapStylePreset,
  route: RouteResult | null = null,
  measurePoints?: ReadonlyArray<LngLat>
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;

  // World-space anchor so pixel tiles never swim as you pan!
  const center = map.getCenter();
  const mercScale = 512 * Math.pow(2, map.getZoom());
  const cRad = (Math.max(-85.0511, Math.min(85.0511, center.lat)) * Math.PI) / 180;
  const worldCx = ((center.lng + 180) / 360) * mercScale;
  const worldCy = (0.5 - Math.log(Math.tan(cRad) + 1 / Math.cos(cRad)) / (2 * Math.PI)) * mercScale;
  const anchor = {
    x: -(((worldCx - w * 0.5) % 96 + 96) % 96),
    y: -(((worldCy - h * 0.5) % 96 + 96) % 96),
  };

  // 1. World-anchored pixel-art terrain ground tile
  const groundPat = ctx.createPattern(getGameGroundTile(preset), 'repeat');
  if (groundPat) {
    ctx.save();
    ctx.translate(Math.round(anchor.x), Math.round(anchor.y));
    ctx.fillStyle = groundPat;
    ctx.fillRect(-Math.round(anchor.x), -Math.round(anchor.y), w, h);
    ctx.restore();
  }

  if (!map.isStyleLoaded()) return;

  const proj = makeFastProjector(map, w, h);
  const pt: [number, number] = [0, 0];

  const ALL_LAYERS = [
    'parks-fill',
    'water-fill',
    'waterway-lines',
    'drafting-buildings',
    'decode-buildings-anchor',
    'boundaries',
    'railroads',
    'roads-minor',
    'roads-major',
    'roads-highway',
  ];
  const presentLayers = ALL_LAYERS.filter((id) => Boolean(map.getLayer(id)));
  const byLayer = new Map<string, GeoJSON.Feature[]>();
  if (presentLayers.length > 0) {
    try {
      const all = map.queryRenderedFeatures({ layers: presentLayers }) as unknown as Array<
        GeoJSON.Feature & { layer?: { id?: string } }
      >;
      for (let i = 0; i < all.length; i++) {
        const id = all[i].layer?.id;
        if (!id) continue;
        let arr = byLayer.get(id);
        if (!arr) {
          arr = [];
          byLayer.set(id, arr);
        }
        arr.push(all[i]);
      }
    } catch {
      // Ignore transient style reload states
    }
  }
  const getFeats = (ids: string[]) => {
    const out: GeoJSON.Feature[] = [];
    for (const id of ids) {
      const arr = byLayer.get(id);
      if (arr) for (let i = 0; i < arr.length; i++) out.push(arr[i]);
    }
    return out;
  };

  const mw = Math.max(64, Math.round(w));
  const mh = Math.max(64, Math.round(h));
  const [wmCanvas, wmCtx] = ensureOffscreen(waterMaskCanvas, mw, mh);
  waterMaskCanvas = wmCanvas;
  const [pmCanvas, pmCtx] = ensureOffscreen(parkMaskCanvas, mw, mh);
  parkMaskCanvas = pmCanvas;
  const [scCanvas, scCtx] = ensureOffscreen(scratchCanvas, mw, mh);
  scratchCanvas = scCanvas;

  // 2. Seamless Parks / Forests / Mineral Fields / Tall Grass
  const parkFeats = getFeats(['parks-fill']);
  if (pmCtx && scCtx && fillUnionMask(pmCtx, parkFeats, proj, mw, mh)) {
    const parkBorder =
      preset === 'marioworld'
        ? [
            { color: '#1e5818', offsetPx: 3 },
            { color: '#181818', offsetPx: 1 },
          ]
        : preset === 'zelda'
        ? [{ color: '#184418', offsetPx: 2 }]
        : preset === 'pokemongba'
          ? [{ color: '#1e5822', offsetPx: 2 }]
          : preset === 'sonic3d'
            ? [{ color: '#9c5218', offsetPx: 3 }]
            : preset === 'fallout'
              ? [{ color: '#3aff5c', offsetPx: 1 }]
              : preset === 'mgs'
                ? [{ color: '#1de8b8', offsetPx: 1 }]
                : [{ color: 'rgba(0,0,0,0.4)', offsetPx: 1 }];
    compositeTiledRegion(ctx, pmCanvas, scCanvas, scCtx, mw, mh, getGameParkTile(preset), anchor, parkBorder);
  }

  // 3. Seamless Water + Signature Pixel Shorelines
  const waterFeats = getFeats(['water-fill']);
  if (wmCtx && scCtx && fillUnionMask(wmCtx, waterFeats, proj, mw, mh)) {
    const shorePasses =
      preset === 'marioworld'
        ? [
            // Iconic SMW multi-band island cliff/sand beach shoreline
            { color: '#f4d888', offsetPx: 5 },
            { color: '#b87028', offsetPx: 3 },
            { color: '#182440', offsetPx: 1 },
          ]
        : preset === 'zelda'
        ? [
            { color: '#e8d088', offsetPx: 4 },
            { color: '#987438', offsetPx: 2 },
          ]
        : preset === 'pokemongba'
          ? [
              { color: '#f0e0a8', offsetPx: 3 },
              { color: '#1c58a8', offsetPx: 1 },
            ]
          : preset === 'sonic3d'
            ? [
                { color: '#d48828', offsetPx: 4 },
                { color: '#783c10', offsetPx: 2 },
              ]
            : preset === 'aoe2' || preset === 'cnc'
              ? [{ color: '#c4ab72', offsetPx: 3 }]
              : preset === 'rct'
                ? [{ color: '#d8dcd8', offsetPx: 2 }]
                : preset === 'fallout'
                  ? [{ color: '#3aff5c', offsetPx: 1 }]
                  : preset === 'mgs'
                    ? [{ color: '#1de8b8', offsetPx: 1 }]
                    : preset === 'diablo'
                      ? [{ color: '#5c4c38', offsetPx: 2 }]
                      : [{ color: '#0f2448', offsetPx: 2 }];
    compositeTiledRegion(ctx, wmCanvas, scCanvas, scCtx, mw, mh, getGameWaterTile(preset), anchor, shorePasses);
  }

  // 4. Waterways
  const waterwayFeats = getFeats(['waterway-lines']);
  if (waterwayFeats.length > 0) {
    ctx.save();
    ctx.strokeStyle =
      preset === 'fallout'
        ? '#2ad84c'
        : preset === 'mgs'
          ? '#16b898'
          : preset === 'diablo'
            ? '#2a3848'
            : preset === 'zelda' || preset === 'pokemongba'
              ? '#3898f0'
              : '#2868a8';
    ctx.lineWidth = preset === 'zelda' || preset === 'pokemongba' ? 3 : 2;
    ctx.beginPath();
    for (let i = 0; i < Math.min(200, waterwayFeats.length); i++) {
      for (const line of extractLineStrings(waterwayFeats[i].geometry)) {
        proj(line[0][0], line[0][1], pt);
        ctx.moveTo(Math.round(pt[0]), Math.round(pt[1]));
        for (let k = 1; k < line.length; k++) {
          proj(line[k][0], line[k][1], pt);
          ctx.lineTo(Math.round(pt[0]), Math.round(pt[1]));
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // 5. Roads, Railroads & Signature Game Path Styling
  const traceLines = (feats: GeoJSON.Feature[], limit: number) => {
    ctx.beginPath();
    const cap = Math.min(limit, feats.length);
    for (let i = 0; i < cap; i++) {
      for (const line of extractLineStrings(feats[i].geometry)) {
        proj(line[0][0], line[0][1], pt);
        ctx.moveTo(Math.round(pt[0]), Math.round(pt[1]));
        for (let k = 1; k < line.length; k++) {
          proj(line[k][0], line[k][1], pt);
          ctx.lineTo(Math.round(pt[0]), Math.round(pt[1]));
        }
      }
    }
  };

  const minorFeats = getFeats(['roads-minor']);
  const majorFeats = getFeats(['roads-major']);
  const hwyFeats = getFeats(['roads-highway']);
  const railFeats = getFeats(['railroads']);

  const drawRoad = (
    feats: GeoJSON.Feature[],
    cap: number,
    casing: string | null,
    cw: number,
    core: string,
    wCore: number,
    dash?: [number, number],
    dashColor?: string
  ) => {
    if (feats.length === 0) return;
    ctx.save();
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    traceLines(feats, cap);
    if (casing && cw > 0) {
      ctx.strokeStyle = casing;
      ctx.lineWidth = cw;
      ctx.stroke();
    }
    ctx.strokeStyle = core;
    ctx.lineWidth = wCore;
    ctx.stroke();
    if (dash && dashColor) {
      ctx.strokeStyle = dashColor;
      ctx.lineWidth = Math.max(1, Math.round(wCore * 0.3));
      ctx.setLineDash(dash);
      ctx.stroke();
    }
    ctx.restore();
  };

  if (preset === 'marioworld') {
    // Iconic SMW overworld sandy dirt paths + bold yellow/red circular level stage nodes!
    drawRoad(minorFeats, 500, '#603810', 4, '#f0cc78', 2);
    drawRoad(majorFeats, 350, '#48280c', 6, '#f8d880', 4, [3, 3], '#d89c44');
    drawRoad(hwyFeats, 220, '#381c08', 8, '#ffe478', 5, [5, 4], '#e84830');

    // Stamp iconic SMW circular yellow (normal stage) & red (2-exit secret stage) level dots!
    const placedDots: Array<[number, number]> = [];
    const candidates = [...hwyFeats.slice(0, 40), ...majorFeats.slice(0, 40)];
    for (let i = 0; i < candidates.length && placedDots.length < 22; i++) {
      const line = extractLineStrings(candidates[i].geometry)[0];
      if (!line || line.length < 2) continue;
      const mid = line[Math.floor(line.length * 0.5)];
      proj(mid[0], mid[1], pt);
      const dx = Math.round(pt[0]);
      const dy = Math.round(pt[1]);
      if (dx < 24 || dx > w - 24 || dy < 38 || dy > h - 28) continue;
      if (placedDots.some(([ox, oy]) => (ox - dx) ** 2 + (oy - dy) ** 2 < 46 * 46)) continue;
      placedDots.push([dx, dy]);
      const isRed = i % 3 === 0;
      // Classic flat beveled oval SMW stage tile on the path
      ctx.fillStyle = '#181818';
      ctx.fillRect(dx - 6, dy - 4, 12, 8);
      ctx.fillRect(dx - 5, dy - 5, 10, 10);
      ctx.fillStyle = isRed ? '#b81c14' : '#c88c10';
      ctx.fillRect(dx - 5, dy - 3, 10, 6);
      ctx.fillStyle = isRed ? '#ff4430' : '#ffe828';
      ctx.fillRect(dx - 4, dy - 4, 8, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(dx - 3, dy - 3, 3, 2);
    }
  } else if (preset === 'gta2') {
    // Classic GTA 2 dark urban asphalt with crisp white dashed lane dividers & yellow curbs
    drawRoad(minorFeats, 650, '#5a5e64', 5, '#1c1e22', 3);
    drawRoad(majorFeats, 420, '#d8b848', 8, '#1a1c20', 6, [6, 6], '#e8e8e8');
    drawRoad(hwyFeats, 260, '#f0c838', 11, '#16181c', 9, [8, 6], '#ffffff');
    // Colorful 3x5 pixel cars along highways!
    const carColors = ['#ff3838', '#ffe038', '#38b8ff', '#48e868', '#ff8828', '#ffffff'];
    for (let i = 0; i < Math.min(80, hwyFeats.length); i++) {
      const lines = extractLineStrings(hwyFeats[i].geometry);
      if (lines.length === 0) continue;
      const line = lines[0];
      if (line.length < 2) continue;
      const mid = line[Math.floor(line.length / 2)];
      proj(mid[0], mid[1], pt);
      if (pt[0] < 8 || pt[0] > w - 8 || pt[1] < 8 || pt[1] > h - 8) continue;
      ctx.fillStyle = '#000000';
      ctx.fillRect(Math.round(pt[0]) - 2, Math.round(pt[1]) - 1, 6, 4);
      ctx.fillStyle = carColors[i % carColors.length];
      ctx.fillRect(Math.round(pt[0]) - 3, Math.round(pt[1]) - 2, 5, 3);
    }
  } else if (preset === 'sonic3d') {
    // Checkered ochre raceways + floating golden rings!
    drawRoad(minorFeats, 500, '#783c10', 4, '#d89838', 2);
    drawRoad(majorFeats, 350, '#6c340c', 6, '#e8b048', 4, [4, 4], '#9c5218');
    drawRoad(hwyFeats, 220, '#582808', 8, '#f0c048', 5, [6, 6], '#ff4838');
    // Stamp iconic spinning golden rings along highways
    for (let i = 0; i < Math.min(45, hwyFeats.length); i++) {
      const lines = extractLineStrings(hwyFeats[i].geometry);
      const line = lines[0];
      if (!line || line.length < 2) continue;
      const p0 = line[Math.floor(line.length * 0.5)];
      proj(p0[0], p0[1], pt);
      const rx = Math.round(pt[0]);
      const ry = Math.round(pt[1]);
      if (rx < 10 || rx > w - 10 || ry < 10 || ry > h - 10) continue;
      ctx.fillStyle = '#8c4c00';
      ctx.fillRect(rx - 3, ry - 3, 6, 6);
      ctx.fillStyle = '#ffe828';
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
      ctx.fillStyle = '#38a832';
      ctx.fillRect(rx - 1, ry - 1, 2, 2);
    }
  } else if (preset === 'diablo') {
    // Translucent gothic wireframe Automap paths + warm amber intersection torchlight pools!
    drawRoad(minorFeats, 550, null, 0, 'rgba(138, 114, 82, 0.52)', 1);
    drawRoad(majorFeats, 360, '#2a1c12', 4, '#9a7e56', 2);
    drawRoad(hwyFeats, 240, '#3a140c', 5, '#c89e64', 2, [4, 4], '#a82818');
    // Warm flickering torch pools along major roads
    ctx.save();
    for (let i = 0; i < Math.min(28, majorFeats.length); i += 2) {
      const line = extractLineStrings(majorFeats[i].geometry)[0];
      if (!line || line.length < 2) continue;
      proj(line[0][0], line[0][1], pt);
      if (pt[0] < 0 || pt[0] > w || pt[1] < 0 || pt[1] > h) continue;
      const g = ctx.createRadialGradient(pt[0], pt[1], 1, pt[0], pt[1], 24);
      g.addColorStop(0, 'rgba(255, 168, 56, 0.28)');
      g.addColorStop(1, 'rgba(255, 100, 20, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(pt[0] - 24, pt[1] - 24, 48, 48);
    }
    ctx.restore();
  } else if (preset === 'zelda') {
    drawRoad(minorFeats, 500, '#8c6a34', 4, '#e0c480', 2);
    drawRoad(majorFeats, 350, '#785828', 6, '#edd490', 4);
    drawRoad(hwyFeats, 220, '#64481e', 8, '#f4df9e', 5, [6, 6], '#d8b468');
  } else if (preset === 'pokemongba') {
    drawRoad(minorFeats, 550, '#a89c78', 4, '#f4ecd0', 2);
    drawRoad(majorFeats, 360, '#7c745c', 6, '#f8f2dc', 4);
    drawRoad(hwyFeats, 220, '#385898', 8, '#f8d858', 5, [6, 4], '#ffffff');
  } else if (preset === 'starcraft') {
    drawRoad(minorFeats, 500, '#2a241c', 3, '#7a6850', 1);
    drawRoad(majorFeats, 350, '#1e1a14', 5, '#9c8a6c', 3);
    drawRoad(hwyFeats, 220, '#18242c', 7, '#a8b8c4', 4, [5, 5], '#48ff78');
  } else if (preset === 'aoe2') {
    drawRoad(minorFeats, 500, '#4a3c24', 3, '#a89268', 1.5);
    drawRoad(majorFeats, 350, '#3c2e1a', 5, '#c8b080', 3);
    drawRoad(hwyFeats, 220, '#2c2010', 7, '#d8c494', 4, [3, 3], '#8a7652');
  } else if (preset === 'civ2') {
    drawRoad(minorFeats, 500, '#483c24', 3, '#b8a070', 1.5);
    drawRoad(majorFeats, 350, '#383020', 4, '#d4bc88', 2.5);
    drawRoad(hwyFeats, 220, '#202020', 6, '#e8e8e8', 3, [4, 4], '#202020');
  } else if (preset === 'fallout') {
    drawRoad(minorFeats, 550, null, 0, 'rgba(58, 255, 92, 0.38)', 1);
    drawRoad(majorFeats, 380, null, 0, 'rgba(58, 255, 92, 0.72)', 2);
    drawRoad(hwyFeats, 240, '#0a3a14', 5, '#58ff78', 2, [6, 4], '#b8ff98');
  } else if (preset === 'cnc') {
    drawRoad(minorFeats, 500, '#383624', 4, '#928c6c', 2);
    drawRoad(majorFeats, 350, '#282820', 6, '#a8a490', 4);
    drawRoad(hwyFeats, 220, '#1c1c18', 8, '#c8c4b0', 5, [5, 5], '#ffcc28');
  } else if (preset === 'rct') {
    // Checkered tan/brick park guest footpaths + colorful striped steel coaster tracks on highways!
    drawRoad(minorFeats, 500, '#6e5238', 4, '#d8b48c', 2);
    drawRoad(majorFeats, 350, '#5a3c28', 6, '#e4c49c', 4, [3, 3], '#c4966c');
    drawRoad(hwyFeats, 220, '#202028', 7, '#e83838', 4, [4, 4], '#ffe838');
  } else {
    // mgs Soliton tactical radar corridors
    drawRoad(minorFeats, 500, null, 0, 'rgba(29, 232, 184, 0.28)', 1);
    drawRoad(majorFeats, 360, null, 0, 'rgba(29, 232, 184, 0.56)', 2);
    drawRoad(hwyFeats, 220, '#063834', 5, '#38ffd0', 2);
  }

  // Railroads (Civ2 iconic black-and-white striped rail; RCT blue coaster track)
  if (railFeats.length > 0) {
    if (preset === 'civ2') {
      drawRoad(railFeats, 180, '#181818', 4, '#f0f0f0', 2, [3, 3], '#181818');
    } else if (preset === 'rct') {
      drawRoad(railFeats, 180, '#142444', 5, '#3898ff', 3, [3, 3], '#ffffff');
    } else if (preset === 'fallout') {
      drawRoad(railFeats, 180, null, 0, 'rgba(58, 255, 92, 0.55)', 1.5, [3, 3], '#041206');
    } else if (preset === 'mgs') {
      drawRoad(railFeats, 180, null, 0, 'rgba(56, 255, 208, 0.45)', 1.5, [4, 4], '#031918');
    } else {
      drawRoad(railFeats, 180, '#222222', 3, '#b8b8b8', 1.5, [3, 3], '#222222');
    }
  }

  // 6. Signature Game Buildings (at zoom >= 13.5)
  const zoom = map.getZoom();
  if (zoom >= 13.5) {
    const bldgFeats = getFeats(['drafting-buildings', 'decode-buildings-anchor']);
    if (bldgFeats.length > 0) {
      const limit = preset === 'gta2' ? 900 : 1200;
      const projBldgs: Array<{ ring: ProjectedRing; cx: number; cy: number; hash: number }> = [];
      for (let i = 0; i < bldgFeats.length && projBldgs.length < limit; i++) {
        for (const ring of extractPolygonRings(bldgFeats[i].geometry)) {
          if (projBldgs.length >= limit) break;
          const pr: ProjectedRing = [];
          let sx = 0, sy = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [lng, lat] of ring) {
            proj(lng, lat, pt);
            const px = Math.round(pt[0]);
            const py = Math.round(pt[1]);
            pr.push([px, py]);
            sx += px; sy += py;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
          if (maxX < -8 || minX > w + 8 || maxY < -8 || minY > h + 8) continue;
          if (maxX - minX < 3 && maxY - minY < 3) continue;
          projBldgs.push({
            ring: pr,
            cx: sx / pr.length,
            cy: sy / pr.length,
            hash: hashGeo(ring[0][0], ring[0][1], 19),
          });
        }
      }

      if (preset === 'marioworld') {
    // Iconic SMW overworld sandy dirt paths + bold yellow/red circular level stage nodes!
    drawRoad(minorFeats, 500, '#603810', 4, '#f0cc78', 2);
    drawRoad(majorFeats, 350, '#48280c', 6, '#f8d880', 4, [3, 3], '#d89c44');
    drawRoad(hwyFeats, 220, '#381c08', 8, '#ffe478', 5, [5, 4], '#e84830');

    // Stamp iconic SMW circular yellow (normal stage) & red (2-exit secret stage) level dots!
    const placedDots: Array<[number, number]> = [];
    const candidates = [...hwyFeats.slice(0, 40), ...majorFeats.slice(0, 40)];
    for (let i = 0; i < candidates.length && placedDots.length < 22; i++) {
      const line = extractLineStrings(candidates[i].geometry)[0];
      if (!line || line.length < 2) continue;
      const mid = line[Math.floor(line.length * 0.5)];
      proj(mid[0], mid[1], pt);
      const dx = Math.round(pt[0]);
      const dy = Math.round(pt[1]);
      if (dx < 24 || dx > w - 24 || dy < 38 || dy > h - 28) continue;
      if (placedDots.some(([ox, oy]) => (ox - dx) ** 2 + (oy - dy) ** 2 < 46 * 46)) continue;
      placedDots.push([dx, dy]);
      const isRed = i % 3 === 0;
      // Classic flat beveled oval SMW stage tile on the path
      ctx.fillStyle = '#181818';
      ctx.fillRect(dx - 6, dy - 4, 12, 8);
      ctx.fillRect(dx - 5, dy - 5, 10, 10);
      ctx.fillStyle = isRed ? '#b81c14' : '#c88c10';
      ctx.fillRect(dx - 5, dy - 3, 10, 6);
      ctx.fillStyle = isRed ? '#ff4430' : '#ffe828';
      ctx.fillRect(dx - 4, dy - 4, 8, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(dx - 3, dy - 3, 3, 2);
    }
  } else if (preset === 'gta2') {
        // True GTA 1/2 radial top-down 2.5D perspective rooftop extrusion!
        const vcx = w * 0.5;
        const vcy = h * 0.5;
        // Sort back-to-front by distance from center so nearer roofs overlap properly
        projBldgs.sort((a, b) => Math.hypot(b.cx - vcx, b.cy - vcy) - Math.hypot(a.cx - vcx, a.cy - vcy));
        const roofCols = ['#5c5854', '#68584c', '#4c545c', '#6e6458', '#524e56'];
        const wallCols = ['#363230', '#443830', '#2c343c', '#484038', '#302c34'];
        for (const b of projBldgs) {
          const ext = 0.045 + b.hash * 0.075;
          const roof: ProjectedRing = b.ring.map(([x, y]) => [
            Math.round(x + (x - vcx) * ext),
            Math.round(y + (y - vcy) * ext),
          ]);
          const ci = Math.floor(b.hash * roofCols.length) % roofCols.length;
          // Extruded concrete/brick side walls
          ctx.fillStyle = wallCols[ci];
          ctx.strokeStyle = '#18181a';
          ctx.lineWidth = 1;
          for (let k = 0; k < b.ring.length - 1; k++) {
            const a0 = b.ring[k];
            const a1 = b.ring[k + 1];
            const r0 = roof[k];
            const r1 = roof[k + 1];
            ctx.beginPath();
            ctx.moveTo(a0[0], a0[1]);
            ctx.lineTo(a1[0], a1[1]);
            ctx.lineTo(r1[0], r1[1]);
            ctx.lineTo(r0[0], r0[1]);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          // Elevated rooftop slab + skylight/vent detail
          ctx.fillStyle = roofCols[ci];
          ctx.beginPath();
          ctx.moveTo(roof[0][0], roof[0][1]);
          for (let k = 1; k < roof.length; k++) ctx.lineTo(roof[k][0], roof[k][1]);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#888480';
          ctx.stroke();
        }
      } else {
        // Stylized pixel-art building footprints with drop shadows & iconic game roofs
        const roofPalettes: Record<string, { roofs: string[]; border: string; shadow: string }> = {
          marioworld: { roofs: ['#e83828', '#f8d028', '#d8d8e0', '#3898f0'], border: '#181820', shadow: 'rgba(18,36,12,0.45)' },
          sonic3d: { roofs: ['#d84028', '#2878e8', '#e8b828', '#e8e8e8'], border: '#182440', shadow: 'rgba(0,0,0,0.42)' },
          diablo: { roofs: ['rgba(38,30,24,0.75)'], border: '#b89664', shadow: 'rgba(0,0,0,0.65)' },
          zelda: { roofs: ['#c83828', '#3878c8', '#c88838', '#a84830'], border: '#241810', shadow: 'rgba(18,32,12,0.45)' },
          pokemongba: { roofs: ['#e04038', '#3878d8', '#d87840', '#58a0c8'], border: '#202838', shadow: 'rgba(20,40,28,0.38)' },
          starcraft: { roofs: ['#68747c', '#58646c', '#7c8890'], border: '#28343c', shadow: 'rgba(0,0,0,0.52)' },
          aoe2: { roofs: ['#8c5c34', '#3054a8', '#a83428', '#786854'], border: '#241a10', shadow: 'rgba(16,20,8,0.45)' },
          civ2: { roofs: ['#c8bca0', '#b8a888'], border: '#382c1c', shadow: 'rgba(0,0,0,0.38)' },
          fallout: { roofs: ['rgba(18,68,26,0.65)'], border: '#3aff5c', shadow: 'rgba(0,0,0,0)' },
          cnc: { roofs: ['#787c78', '#686c68', '#8a887c'], border: '#242624', shadow: 'rgba(0,0,0,0.48)' },
          rct: { roofs: ['#e84848', '#4888e8', '#f0c838', '#48c888', '#d868c8'], border: '#282428', shadow: 'rgba(16,32,16,0.38)' },
          mgs: { roofs: ['rgba(16,136,112,0.42)'], border: '#38ffd0', shadow: 'rgba(0,0,0,0)' },
        };
        const pal = roofPalettes[preset] ?? roofPalettes.zelda;

        // Batched pixel drop shadows
        if (pal.shadow !== 'rgba(0,0,0,0)') {
          ctx.fillStyle = pal.shadow;
          ctx.beginPath();
          for (const { ring } of projBldgs) {
            ctx.moveTo(ring[0][0] + 2, ring[0][1] + 3);
            for (let k = 1; k < ring.length; k++) ctx.lineTo(ring[k][0] + 2, ring[k][1] + 3);
            ctx.closePath();
          }
          ctx.fill();
        }

        // Roofs grouped by palette index
        for (let rIdx = 0; rIdx < pal.roofs.length; rIdx++) {
          ctx.fillStyle = pal.roofs[rIdx];
          ctx.beginPath();
          for (const b of projBldgs) {
            if (Math.floor(b.hash * pal.roofs.length) % pal.roofs.length !== rIdx) continue;
            ctx.moveTo(b.ring[0][0], b.ring[0][1]);
            for (let k = 1; k < b.ring.length; k++) ctx.lineTo(b.ring[k][0], b.ring[k][1]);
            ctx.closePath();
          }
          ctx.fill();
        }

        // Crisp pixel borders
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = preset === 'diablo' || preset === 'mgs' || preset === 'fallout' ? 1.25 : 1;
        ctx.beginPath();
        for (const { ring } of projBldgs) {
          ctx.moveTo(ring[0][0], ring[0][1]);
          for (let k = 1; k < ring.length; k++) ctx.lineTo(ring[k][0], ring[k][1]);
          ctx.closePath();
        }
        ctx.stroke();
      }
    }
  }

  // 7. Special Game-Specific Tactical / Atmospheric Overlays
  if (preset === 'mgs') {
    // Soliton-style concentric range rings + glowing tactical blue/amber vision cones
    ctx.save();
    ctx.strokeStyle = 'rgba(29, 232, 184, 0.22)';
    ctx.lineWidth = 1;
    const cx = Math.round(w * 0.5);
    const cy = Math.round(h * 0.5);
    for (const r of [60, 130, 210, 300]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Vision cones projected from major road nodes
    for (let i = 0; i < Math.min(8, majorFeats.length); i++) {
      const line = extractLineStrings(majorFeats[i].geometry)[0];
      if (!line || line.length < 2) continue;
      proj(line[0][0], line[0][1], pt);
      const sx = Math.round(pt[0]);
      const sy = Math.round(pt[1]);
      if (sx < 40 || sx > w - 40 || sy < 40 || sy > h - 40) continue;
      const ang = (hashGeo(line[0][0], line[0][1], 31) * Math.PI * 2);
      const coneLen = 42;
      const coneHalf = 0.38;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 210, 64, 0.24)' : 'rgba(56, 178, 255, 0.26)';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.arc(sx, sy, coneLen, ang - coneHalf, ang + coneHalf);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = i % 3 === 0 ? '#ffe048' : '#ff4848';
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
    }
    ctx.restore();
  } else if (preset === 'diablo') {
    // Moody gothic dungeon radial vignette
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.22, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.58);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(4, 2, 2, 0.58)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (preset === 'fallout') {
    // Subtle CRT phosphor vignette + corner grid ticks
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.6);
    grad.addColorStop(0, 'rgba(58,255,92,0.03)');
    grad.addColorStop(1, 'rgba(0, 10, 2, 0.48)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // 8. Active Route / Measure Track in matching game ink
  if (route && route.geometry.coordinates.length >= 2) {
    ctx.save();
    ctx.beginPath();
    const coords = route.geometry.coordinates;
    proj(coords[0][0], coords[0][1], pt);
    ctx.moveTo(Math.round(pt[0]), Math.round(pt[1]));
    for (let i = 1; i < coords.length; i++) {
      proj(coords[i][0], coords[i][1], pt);
      ctx.lineTo(Math.round(pt[0]), Math.round(pt[1]));
    }
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle =
      preset === 'fallout'
        ? '#88ff98'
        : preset === 'mgs'
          ? '#ffe838'
          : preset === 'diablo'
            ? '#ff3828'
            : '#ffe838';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  }

  if (measurePoints && measurePoints.length >= 2) {
    ctx.save();
    ctx.beginPath();
    proj(measurePoints[0].lng, measurePoints[0].lat, pt);
    ctx.moveTo(Math.round(pt[0]), Math.round(pt[1]));
    for (let i = 1; i < measurePoints.length; i++) {
      proj(measurePoints[i].lng, measurePoints[i].lat, pt);
      ctx.lineTo(Math.round(pt[0]), Math.round(pt[1]));
    }
    ctx.strokeStyle = '#ff4848';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();
  }
}
