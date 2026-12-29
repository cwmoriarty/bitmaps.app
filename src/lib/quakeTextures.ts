/**
 * Clean-room procedural retro 256-color palettes and nearest-neighbor textures
 * in the style of 1996 Quake 1 (earthy brown stone, rusted Slipgate techbase steel,
 * gothic ochre windows, cobblestone, swirling liquid, scrolling violet-ochre sky)
 * and 1993 Doom 1 (STARTAN, STONE2, BRICK7, METAL1, STEP2, mountain SKY1).
 */

import { buildFallbackBacktileRgba, buildFallbackSbarRgba } from './quakeHudArt';

function hash2d(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Generates a classic 1996 Quake-style 256-color RGB palette (768 bytes):
 * 14 smooth 16-step dark-to-light ramps (grays, warm stone browns, slate blues,
 * olive moss, brick reds, rusted ochres, amber torches, bone, purple) + 32 fullbrights.
 */
export function buildQuakeStylePalette(): Uint8Array {
  const pal = new Uint8Array(768);
  const ramps: ReadonlyArray<readonly [number, number, number]> = [
    [235, 235, 235], // 0..15: iron / concrete gray
    [215, 170, 120], // 16..31: Quake medieval stone brown
    [175, 185, 215], // 32..47: cold castle slate blue
    [135, 145, 92],  // 48..63: olive / moss green
    [185, 72, 52],   // 64..79: dried blood / terracotta red
    [196, 138, 68],  // 80..95: rusted bronze / ochre
    [235, 190, 95],  // 96..111: torchlight gold
    [224, 178, 148], // 112..127: weathered sandstone
    [168, 128, 178], // 128..143: brooding Quake sky violet
    [195, 140, 122], // 144..159: dusty rose stone
    [118, 168, 162], // 160..175: murky slipgate teal water
    [122, 168, 112], // 176..191: swamp lichen
    [245, 224, 132], // 192..207: parchment / bone yellow
    [110, 148, 220], // 208..223: deep twilight blue
  ];

  for (let r = 0; r < ramps.length; r++) {
    const [mr, mg, mb] = ramps[r];
    for (let s = 0; s < 16; s++) {
      const idx = r * 16 + s;
      const t = (s + 0.6) / 16.6;
      const curve = Math.pow(t, 1.15);
      pal[idx * 3] = clampByte(mr * curve);
      pal[idx * 3 + 1] = clampByte(mg * curve);
      pal[idx * 3 + 2] = clampByte(mb * curve);
    }
  }

  // Indices 224..255: fullbright amber/fire/cyan/white accents
  const fullbrights: ReadonlyArray<readonly [number, number, number]> = [
    [60, 20, 0], [95, 35, 0], [135, 55, 0], [175, 80, 0],
    [215, 110, 10], [240, 145, 25], [255, 185, 55], [255, 225, 110],
    [255, 245, 175], [255, 255, 220], [140, 20, 20], [190, 30, 20],
    [235, 55, 25], [255, 95, 35], [255, 145, 55], [255, 205, 95],
    [25, 70, 95], [40, 110, 145], [60, 155, 195], [95, 205, 235],
    [150, 235, 255], [210, 250, 255], [40, 120, 50], [70, 175, 75],
    [120, 220, 110], [180, 245, 155], [140, 80, 180], [185, 115, 225],
    [225, 160, 250], [220, 220, 220], [240, 240, 240], [255, 255, 255],
  ];
  for (let i = 0; i < 32; i++) {
    const idx = 224 + i;
    pal[idx * 3] = fullbrights[i][0];
    pal[idx * 3 + 1] = fullbrights[i][1];
    pal[idx * 3 + 2] = fullbrights[i][2];
  }
  return pal;
}

/**
 * Builds a Quake 1 / Doom 1 style 64-level shading colormap (64 * 256 bytes).
 * Fullbright entries (224..255) remain glowing even in total darkness.
 */
const paletteLut224Cache = new WeakMap<Uint8Array, Uint8Array>();
const paletteLut256Cache = new WeakMap<Uint8Array, Uint8Array>();

function getPaletteRgb555Lut(palette: Uint8Array, limit: 224 | 256): Uint8Array {
  const cache = limit === 256 ? paletteLut256Cache : paletteLut224Cache;
  const hit = cache.get(palette);
  if (hit) return hit;
  const lut = new Uint8Array(32768);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      const rgOff = (r5 << 10) | (g5 << 5);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let best = 0;
        let bestD = 1e9;
        for (let i = 0; i < limit; i++) {
          const p = i * 3;
          const dr = r - palette[p];
          const dg = g - palette[p + 1];
          const db = b - palette[p + 2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        lut[rgOff | b5] = best;
      }
    }
  }
  cache.set(palette, lut);
  return lut;
}

export function buildQuakeColormap(palette: Uint8Array): Uint8Array {
  const map = new Uint8Array(64 * 256);
  const lut224 = getPaletteRgb555Lut(palette, 224);

  for (let level = 0; level < 64; level++) {
    // Quake colormap: level 0 = brightest (2x), level 32 = normal (1x), level 63 = near-black
    const scale = Math.max(0.05, (63 - level) / 36);
    const rowOff = level * 256;
    for (let i = 0; i < 256; i++) {
      if (i >= 224) {
        map[rowOff + i] = i;
        continue;
      }
      const r = clampByte(palette[i * 3] * scale);
      const g = clampByte(palette[i * 3 + 1] * scale);
      const b = clampByte(palette[i * 3 + 2] * scale);
      map[rowOff + i] = lut224[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
    }
  }
  return map;
}

export function quantizeRgbaToPalette(
  rgba: Uint8Array,
  palette: Uint8Array,
  allowFullbright = true
): Uint8Array {
  const count = rgba.length >> 2;
  const out = new Uint8Array(count);
  const lut224 = getPaletteRgb555Lut(palette, 224);
  const lut256 = allowFullbright ? getPaletteRgb555Lut(palette, 256) : lut224;
  for (let p = 0; p < count; p++) {
    const off = p << 2;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const isEmissive = allowFullbright && ((r >= 170 && r - b >= 45) || Math.max(r, g, b) >= 210);
    const idx = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    out[p] = isEmissive ? lut256[idx] : lut224[idx];
  }
  return out;
}

export interface ProceduralTexture {
  name: string;
  width: number;
  height: number;
  rgba: Uint8Array;
}

function makeTex(
  name: string,
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number]
): ProceduralTexture {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y);
      const off = (y * width + x) << 2;
      rgba[off] = clampByte(r);
      rgba[off + 1] = clampByte(g);
      rgba[off + 2] = clampByte(b);
      rgba[off + 3] = 255;
    }
  }
  return { name, width, height, rgba };
}

export interface QuakeTexturePack {
  palette: Uint8Array;
  isRealPhotoPack: boolean;
  stoneBrick: ProceduralTexture;
  mossyStone: ProceduralTexture;
  ironBase: ProceduralTexture;
  techMetal: ProceduralTexture;
  gothicWin: ProceduralTexture;
  rustWall: ProceduralTexture;
  woodEaves: ProceduralTexture;
  doorWood: ProceduralTexture;
  roofSlate: ProceduralTexture;
  roadCobble: ProceduralTexture;
  groundMoss: ProceduralTexture;
  water: ProceduralTexture;
  lavaGrate: ProceduralTexture;
  axeSkin: ProceduralTexture;
  sbarBg: ProceduralTexture;
  sbarBacktile: ProceduralTexture;
  sky: ProceduralTexture;
  buildingWalls: readonly ProceduralTexture[];
}

let cachedQuakePack: QuakeTexturePack | null = null;
let cachedRealQuakePackPromise: Promise<QuakeTexturePack> | null = null;

function tileNoise2d(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  const gx = ((x % periodX) + periodX) % periodX;
  const gy = ((y % periodY) + periodY) % periodY;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = (x0 + 1) % periodX;
  const y1 = (y0 + 1) % periodY;
  const fx = gx - x0;
  const fy = gy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(x0, y0, seed);
  const b = hash2d(x1, y0, seed);
  const c = hash2d(x0, y1, seed);
  const d = hash2d(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tileFbm(x: number, y: number, sizeX: number, sizeY: number, baseFreq: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let freq = baseFreq;
  for (let oct = 0; oct < 4; oct++) {
    const px = Math.max(2, Math.round(freq));
    const py = Math.max(2, Math.round(freq * (sizeY / sizeX)));
    sum += tileNoise2d((x / sizeX) * px, (y / sizeY) * py, px, py, seed + oct * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function getQuakeTexturePack(): QuakeTexturePack {
  if (cachedQuakePack) return cachedQuakePack;

  const palette = buildQuakeStylePalette();

  // 1. Authentic Quake medieval irregular ashlar stone masonry with deep carved bevels & weeping grime
  const stoneBrick = makeTex('stone_brick', 64, 64, (x, y) => {
    // 4 courses of varied heights (16px each) with irregular per-row stone lengths
    const row = y >> 4;
    const by = y & 15;
    const rowShift = [0, 19, 7, 27][row & 3];
    const ox = (x + rowShift) & 63;
    // Irregular stone joints per row (2 or 3 blocks of uneven width)
    const joints = row % 2 === 0 ? [0, 26, 46] : [0, 18, 42];
    let blockIdx = 0;
    let blockStart = 0;
    let blockEnd = 64;
    for (let i = 0; i < joints.length; i++) {
      const next = i + 1 < joints.length ? joints[i + 1] : 64;
      if (ox >= joints[i] && ox < next) {
        blockIdx = i;
        blockStart = joints[i];
        blockEnd = next;
        break;
      }
    }
    const bx = ox - blockStart;
    const bw = blockEnd - blockStart;

    const fbm = tileFbm(x, y, 64, 64, 8, 11) - 0.5;
    const micro = (hash2d(x, y, 17) - 0.5) * 16;
    const stoneHue = (hash2d(blockIdx + row * 11, row, 23) - 0.5) * 28;
    const bayer = ((((x & 1) * 2 + (y & 1)) ^ ((x & 2) >> 1)) - 1.5) * 3.5;

    // Deep dark mortar joints
    if (bx === 0 || by === 0) {
      return [20 + micro * 0.25, 16 + micro * 0.25, 13 + micro * 0.2];
    }
    // Carved 2px stone face bevel (top/left highlight, bottom/right deep chisel shadow)
    let bevel = 0;
    if (bx === 1 || by === 1) bevel += 22;
    else if (bx === 2 || by === 2) bevel += 8;
    if (bx >= bw - 1 || by === 15) bevel -= 24;
    else if (bx === bw - 2 || by === 14) bevel -= 12;

    // Weeping grime streaks beneath upper mortar seams + subtle moss tint
    const streak = tileFbm(x, y * 0.25, 64, 64, 12, 41);
    const grime = streak > 0.60 ? -(streak - 0.60) * 64 : 0;
    const moss = by <= 3 && streak > 0.58 ? 14 : 0;

    return [
      94 + stoneHue + bevel + fbm * 34 + micro + bayer + grime,
      77 + stoneHue * 0.85 + bevel * 0.9 + fbm * 28 + micro * 0.85 + bayer + grime + moss,
      58 + stoneHue * 0.65 + bevel * 0.75 + fbm * 22 + micro * 0.7 + bayer * 0.7 + grime,
    ];
  });

  // 2. Quake E1M1 Slipgate heavy riveted industrial armor plating with recessed intake grates
  const techMetal = makeTex('tech_metal', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 6, 71) - 0.5;
    const micro = (hash2d(x, y, 79) - 0.5) * 10;
    const rust = Math.max(0, tileFbm(x, y, 64, 64, 8, 83) - 0.56) * 105;

    // Heavy horizontal riveted girder beam at y = 0..4 and y = 30..34
    if (y <= 4 || (y >= 30 && y <= 34)) {
      const ly = y <= 4 ? y : y - 30;
      if (ly === 0 || ly === 4) return [22, 20, 19];
      const rivet = ly === 2 && (x & 7) === 4;
      if (rivet) return [134, 118, 96];
      const hi = ly === 1 ? 18 : ly === 3 ? -14 : 0;
      return [70 + hi + rust * 0.4 + micro, 64 + hi + rust * 0.2 + micro, 56 + hi + micro];
    }

    const px = x & 31;
    const py = y < 30 ? y - 5 : y - 35; // 0..24 / 0..28
    if (px === 0 || px === 31) return [24, 22, 21];
    if (px === 1 || py === 0) return [108 + micro, 102 + micro, 94 + micro];
    if (px === 30 || py === 24 || y === 63) return [42 + micro, 40 + micro, 38 + micro];

    // Corner armor bolts
    const isBolt = (px === 4 || px === 27) && (py === 3 || py === 21);
    if (isBolt) return [142, 128, 106];

    // Recessed dark industrial vent slats on upper-left and lower-right plates
    const hasVent = (y < 30 && x < 32) || (y > 34 && x >= 32);
    if (hasVent && px >= 6 && px <= 25 && py >= 6 && py <= 18) {
      if (px === 6 || px === 25 || py === 6 || py === 18) return [20, 20, 20];
      const slot = py % 3;
      const v = slot === 0 ? 18 : slot === 1 ? 66 : 42;
      return [v + micro * 0.5, v * 0.96 + micro * 0.4, v * 0.9];
    }

    return [
      78 + fbm * 26 + micro + rust * 0.55,
      76 + fbm * 24 + micro + rust * 0.18,
      72 + fbm * 22 + micro - rust * 0.12,
    ];
  });

  // 3. Quake gothic castle / urban dressed-stone facade with recessed arched glowing amber windows
  const gothicWin = makeTex('gothic_win', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 8, 101) - 0.5;
    const micro = (hash2d(x, y, 107) - 0.5) * 12;
    const wx = x & 31;
    const wy = y & 31;
    const bayX = x >> 5;
    const bayY = y >> 5;
    const isLit = (bayX + bayY) % 2 === 0;

    // Horizontal stone stringcourse molding at bottom of each floor bay
    if (wy === 30 || wy === 31) {
      return wy === 30 ? [98 + micro, 86 + micro, 72 + micro] : [30, 26, 22];
    }

    // Recessed Gothic arched window opening (wx 8..23, wy 5..25)
    const archDx = wx - 15.5;
    const archDy = wy - 11;
    const inOpening = wx >= 8 && wx <= 23 && wy <= 25 && (wy >= 11 || archDx * archDx + archDy * archDy <= 58);
    const inSurround = wx >= 6 && wx <= 25 && wy <= 27 && (wy >= 11 || archDx * archDx + archDy * archDy <= 86);

    if (inOpening) {
      const isMullion = wx === 8 || wx === 23 || wy === 25 || wx === 15 || wx === 16 || wy === 16 || wy === 21;
      if (isMullion) return [24, 20, 18];
      if (isLit) {
        const rad = Math.hypot((wx - 15.5) / 8, (wy - 17) / 10);
        const glow = Math.max(0.28, 1.0 - rad * 0.62);
        return [
          228 * glow + micro * 0.3,
          156 * glow + micro * 0.3,
          56 * glow,
        ];
      }
      // Dark reflective glass with subtle storm-sky sheen
      const glint = (wx + wy) % 9 === 0 ? 10 : 0;
      return [22 + glint + micro * 0.3, 27 + glint + micro * 0.3, 35 + glint + micro * 0.3];
    }

    if (inSurround) {
      // Deep carved stone window surround + warm sill bounce under lit windows
      const isSill = wy >= 26;
      const bounce = isLit && isSill ? 24 : 0;
      return [
        52 + bounce + micro * 0.6,
        45 + bounce * 0.7 + micro * 0.5,
        39 + bounce * 0.25 + micro * 0.4,
      ];
    }

    // Dressed dark ashlar piers
    const bx = x & 15;
    const by = y & 15;
    if (bx === 0 || by === 0) return [24, 21, 19];
    const bevel = bx === 1 || by === 1 ? 12 : bx === 15 || by === 15 ? -14 : 0;
    return [
      72 + bevel + fbm * 26 + micro,
      64 + bevel + fbm * 22 + micro,
      56 + bevel + fbm * 18 + micro,
    ];
  });

  // 4. Quake E2/E3 staggered dark copper-bronze & iron citadel masonry (zero waffle grids!)
  const rustWall = makeTex('rust_wall', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 8, 131) - 0.5;
    const micro = (hash2d(x, y, 139) - 0.5) * 14;
    const patina = Math.max(0, tileFbm(x, y, 64, 64, 6, 149) - 0.52) * 55;
    const bayer = ((((x & 1) * 2 + (y & 1)) ^ ((x & 2) >> 1)) - 1.5) * 3.0;

    // Alternating staggered heavy stone/bronze courses (row height = 16px, offset every other course)
    const row = y >> 4;
    const by = y & 15;
    const shift = [0, 32, 16, 48][row & 3];
    const ox = (x + shift) & 63;
    const bx = ox & 31;

    // Mid-height riveted iron stringcourse girder without closed square waffle borders
    const isIronBand = y >= 28 && y <= 35;
    if (isIronBand) {
      const ly = y - 28;
      if (ly === 0 || ly === 7) return [18, 14, 12];
      if ((ly === 3 || ly === 4) && (x & 7) === 3) return [132, 102, 70];
      const bevelBand = ly === 1 ? 16 : ly === 6 ? -14 : 0;
      return [54 + bevelBand + micro * 0.6, 46 + bevelBand * 0.8 + micro * 0.5, 40 + bevelBand * 0.6 + micro * 0.4];
    }

    if (bx === 0 || by === 0) return [20, 15, 13];
    const bevel = bx === 1 || by === 1 ? 15 : bx === 31 || by === 15 ? -18 : 0;
    const blockTint = (hash2d((ox >> 5) + row * 7, row, 157) - 0.5) * 22;
    const streak = tileFbm(x, y * 0.3, 64, 64, 10, 161);
    const grime = streak > 0.62 ? -(streak - 0.62) * 52 : 0;

    return [
      76 + blockTint + bevel + fbm * 28 + micro + bayer + grime + patina * 0.5,
      54 + blockTint * 0.8 + bevel * 0.85 + fbm * 22 + micro * 0.85 + bayer + grime + patina * 0.25,
      39 + blockTint * 0.6 + bevel * 0.7 + fbm * 16 + micro * 0.7 + bayer * 0.6 + grime,
    ];
  });

  // 5. Heavy beveled dark granite flagstones (sidewalks & roofs, clearly distinct from brick walls!)
  const roofSlate = makeTex('roof_slate', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 8, 163) - 0.5;
    const micro = (hash2d(x, y, 167) - 0.5) * 10;
    const row = y >> 4;
    const ox = (x + (row & 1) * 16) & 63;
    const bx = ox & 31;
    const by = y & 15;
    if (bx === 0 || by === 0) return [18, 18, 20];
    const bevel = bx === 1 || by === 1 ? 14 : bx === 31 || by === 15 ? -12 : 0;
    const tone = (hash2d(ox >> 5, row, 173) - 0.5) * 14;
    return [64 + tone + bevel + fbm * 20 + micro, 62 + tone + bevel + fbm * 18 + micro, 60 + tone + bevel + fbm * 18 + micro];
  });

  // 6. Dark worn basalt street cobblestones (low-noise contrast vs brick walls & sidewalks)
  const roadCobble = makeTex('road_cobble', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 8, 179) - 0.5;
    const micro = (hash2d(x, y, 181) - 0.5) * 9;
    const row = y >> 3;
    const ox = (x + (row & 1) * 6) & 63;
    const bx = ox & 15;
    const by = y & 7;
    if (bx === 0 || by === 0) {
      return [17 + micro * 0.25, 16 + micro * 0.25, 16 + micro * 0.25];
    }
    const stone = (hash2d(ox >> 4, row, 191) - 0.5) * 12;
    const topHi = by === 1 ? 8 : by === 7 ? -7 : 0;
    return [37 + stone + topHi + fbm * 16 + micro, 35 + stone + topHi + fbm * 14 + micro, 34 + stone + topHi + fbm * 14 + micro];
  });

  // 7. Deep earthy Quake courtyard moss & damp soil
  const groundMoss = makeTex('ground_moss', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 8, 211) - 0.5;
    const micro = (hash2d(x, y, 223) - 0.5) * 14;
    const patch = tileFbm(x, y, 64, 64, 4, 227);
    const soil = patch > 0.58 ? 1 : 0;
    return [
      44 + fbm * 24 + micro + soil * 14,
      54 + fbm * 28 + micro - soil * 8,
      32 + fbm * 18 + micro,
    ];
  });

  // 8. Swirling dark Slipgate *water
  const water = makeTex('*water', 64, 64, (x, y) => {
    const fbm = tileFbm(x, y, 64, 64, 4, 239);
    const wave =
      Math.sin((x / 64) * Math.PI * 4 + fbm * 3.2) * 14 +
      Math.cos((y / 64) * Math.PI * 4 - fbm * 2.6) * 10;
    return [22 + wave * 0.4 + fbm * 16, 54 + wave * 0.8 + fbm * 24, 62 + wave * 0.9 + fbm * 28];
  });

  // 9. Authentic brooding Quake 1 Episode 1 storm sky (256x128 for WebQuake R_InitSky!)
  // Left 128x128 = dark swirling foreground storm clouds (index 0 = transparent gaps)
  // Right 128x128 = deep brooding twilight-violet/burnt-umber storm backdrop
  const sky = makeTex('sky1', 256, 128, (x, y) => {
    const lx = x & 127;
    const isFore = x < 128;
    const n1 = tileFbm(lx, y, 128, 128, 4, isFore ? 257 : 269);
    const n2 = tileFbm(lx + 37, y + 19, 128, 128, 8, isFore ? 277 : 283);
    const cloud = n1 * 0.7 + n2 * 0.3;

    if (isFore) {
      // Transparent storm rifts revealing glowing dark backdrop beneath
      if (cloud < 0.48) return [0, 0, 0];
      const t = Math.min(1, (cloud - 0.48) / 0.44);
      // Dark stormy slate-charcoal cloud bellies with subtle brooding plum edge
      return [
        22 + t * 52,
        18 + t * 38,
        28 + t * 48,
      ];
    }

    // Back sky: deep obsidian-indigo storm with smoldering dark copper-violet horizon glow
    const rift = Math.max(0, cloud - 0.42) * 1.65;
    return [
      20 + rift * 78,
      15 + rift * 46,
      26 + rift * 56,
    ];
  });

  // Fallback 256x256 Quake 1 axe skin before real CC0 axe_skin.png finishes loading
  const axeSkin = makeTex('axe_skin', 128, 128, (x, y) => {
    const u = x / 128;
    const g = (hash2d(x, y, 277) - 0.5) * 20;
    if (y < 48) {
      const tone = 92 + u * 110;
      const blood = u > 0.62 && y > 14 && y < 44 && hash2d(x >> 2, y >> 2, 281) > 0.52;
      return blood ? [108 + g, 24, 18] : [tone + g, tone + 2 + g, tone + 6 + g];
    }
    if (y < 72) return [72 + g, 72 + g, 76 + g];
    if (y < 96) return [124 + g, 82 + g * 0.7, 46 + g * 0.5];
    if (x < 64) return [78 + g * 0.6, 74 + g * 0.6, 48 + g * 0.5];
    return [148 + g * 0.5, 108 + g * 0.4, 82 + g * 0.4];
  });

  const sbarBg: ProceduralTexture = {
    name: 'sbar_bg',
    width: 320,
    height: 24,
    rgba: buildFallbackSbarRgba(),
  };
  const sbarBacktile: ProceduralTexture = {
    name: 'sbar_backtile',
    width: 64,
    height: 64,
    rgba: buildFallbackBacktileRgba(),
  };

  cachedQuakePack = {
    palette,
    isRealPhotoPack: false,
    stoneBrick,
    mossyStone: stoneBrick,
    ironBase: techMetal,
    techMetal,
    gothicWin,
    rustWall,
    woodEaves: rustWall,
    doorWood: rustWall,
    roofSlate,
    roadCobble,
    groundMoss,
    water,
    lavaGrate: rustWall,
    axeSkin,
    sbarBg,
    sbarBacktile,
    sky,
    buildingWalls: [stoneBrick, techMetal, gothicWin, rustWall],
  };
  return cachedQuakePack;
}

async function fetchPngTexture(
  name: string,
  fileName: string,
  expectedW: number,
  expectedH: number
): Promise<ProceduralTexture | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const url = `${base}textures/quake/${fileName}`;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Failed to load ${url}`));
      el.src = url;
    });
    const w = expectedW || img.naturalWidth;
    const h = expectedH || img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return {
      name,
      width: w,
      height: h,
      rgba: new Uint8Array(data.buffer.slice(0)),
    };
  } catch (err) {
    console.warn('[QuakeTextures] Falling back for', fileName, err);
    return null;
  }
}

/**
 * Loads the CC0 Poly Haven photo-derived, Quake 1 palette-graded 128x128 textures
 * (plus 256x128 stormy dual-layer sky) from /textures/quake/*.png.
 */
export function loadQuakeRealTexturePack(): Promise<QuakeTexturePack> {
  if (cachedRealQuakePackPromise) return cachedRealQuakePackPromise;
  cachedRealQuakePackPromise = (async () => {
    const fallback = getQuakeTexturePack();
    const [
      mossyStone,
      stoneBrick,
      ironBase,
      rustWall,
      woodEaves,
      gothicWin,
      doorWood,
      roofSlate,
      roadCobble,
      groundMoss,
      water,
      lavaGrate,
      axeSkin,
      sbarBg,
      sbarBacktile,
      sky,
    ] = await Promise.all([
      fetchPngTexture('mossy_stone', 'mossy_stone.png', 128, 128),
      fetchPngTexture('castle_brick', 'castle_brick.png', 128, 128),
      fetchPngTexture('iron_base', 'iron_base.png', 128, 128),
      fetchPngTexture('rust_iron', 'rust_iron.png', 128, 128),
      fetchPngTexture('wood_eaves', 'wood_eaves.png', 128, 128),
      fetchPngTexture('gothic_win', 'gothic_win.png', 128, 128),
      fetchPngTexture('door_wood', 'door_wood.png', 128, 128),
      fetchPngTexture('roof_slate', 'roof_slate.png', 128, 128),
      fetchPngTexture('road_cobble', 'road_cobble.png', 128, 128),
      fetchPngTexture('ground_moss', 'ground_moss.png', 128, 128),
      fetchPngTexture('*water', 'water_slime.png', 128, 128),
      fetchPngTexture('*lava', 'lava_grate.png', 128, 128),
      fetchPngTexture('axe_skin', 'axe_skin.png', 256, 256),
      fetchPngTexture('sbar_bg', 'sbar_bg.png', 320, 24),
      fetchPngTexture('sbar_backtile', 'sbar_backtile.png', 64, 64),
      fetchPngTexture('sky1', 'sky_storm.png', 256, 128),
    ]);

    const realMoss = mossyStone ?? fallback.mossyStone;
    const realBrick = stoneBrick ?? fallback.stoneBrick;
    const realIron = ironBase ?? fallback.ironBase;
    const realRust = rustWall ?? fallback.rustWall;
    const realWood = woodEaves ?? fallback.woodEaves;
    const realGothic = gothicWin ?? fallback.gothicWin;
    const realDoor = doorWood ?? fallback.doorWood;
    const realRoof = roofSlate ?? fallback.roofSlate;
    const realCobble = roadCobble ?? fallback.roadCobble;
    const realGround = groundMoss ?? fallback.groundMoss;
    const realWater = water ?? fallback.water;
    const realLava = lavaGrate ?? fallback.lavaGrate;
    const realAxe = axeSkin ?? fallback.axeSkin;
    const realSbarBg = sbarBg ?? fallback.sbarBg;
    const realSbarBacktile = sbarBacktile ?? fallback.sbarBacktile;
    const realSky = sky ?? fallback.sky;

    return {
      palette: fallback.palette,
      isRealPhotoPack: Boolean(mossyStone && stoneBrick && ironBase),
      stoneBrick: realBrick,
      mossyStone: realMoss,
      ironBase: realIron,
      techMetal: realIron,
      gothicWin: realGothic,
      rustWall: realRust,
      woodEaves: realWood,
      doorWood: realDoor,
      roofSlate: realRoof,
      roadCobble: realCobble,
      groundMoss: realGround,
      water: realWater,
      lavaGrate: realLava,
      axeSkin: realAxe,
      sbarBg: realSbarBg,
      sbarBacktile: realSbarBacktile,
      sky: realSky,
      buildingWalls: [realMoss, realBrick, realGothic, realRust],
    };
  })();
  return cachedRealQuakePackPromise;
}

export interface DoomTexturePack {
  walls: readonly ProceduralTexture[];
  stepRiser: ProceduralTexture;
  floorRoad: ProceduralTexture;
  floorGrass: ProceduralTexture;
  floorWater: ProceduralTexture;
  sky: ProceduralTexture;
}

let cachedDoomPack: DoomTexturePack | null = null;

export function getDoomTexturePack(): DoomTexturePack {
  if (cachedDoomPack) return cachedDoomPack;

  // 1. Classic Doom STARTAN2-style olive-tan UAC base panels
  const startan = makeTex('STARTAN2', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 307) - 0.5) * 14;
    const px = x & 31;
    const py = y & 31;
    if (px === 0 || py === 0) return [42, 38, 28];
    if (px === 1 || py === 1) return [168 + grain, 152 + grain, 108 + grain];
    if (px === 31 || py === 31) return [82 + grain, 74 + grain, 52 + grain];
    const stripe = py >= 12 && py <= 19 ? -18 : 0;
    const bolt = (px === 4 || px === 27) && (py === 4 || py === 27) ? 28 : 0;
    return [138 + stripe + bolt + grain, 126 + stripe + bolt + grain, 86 + stripe + bolt + grain];
  });

  // 2. Classic Doom STONE2 gray concrete castle masonry
  const stone2 = makeTex('STONE2', 64, 64, (x, y) => {
    const row = y >> 4;
    const ox = (x + (row & 1) * 16) & 63;
    const bx = ox & 31;
    const by = y & 15;
    const grain = (hash2d(x, y, 317) - 0.5) * 18;
    const tone = (hash2d(ox >> 5, row, 331) - 0.5) * 20;
    if (bx === 0 || by === 0) return [36, 36, 38];
    const bevel = bx === 1 || by === 1 ? 18 : bx === 31 || by === 15 ? -20 : 0;
    const v = 122 + tone + bevel + grain;
    return [v, v, v + 2];
  });

  // 3. Classic Doom BRICK7 warm brown-red brick with lit industrial window bay
  const brick = makeTex('BRICK7', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 347) - 0.5) * 16;
    if (x >= 18 && x <= 45 && y >= 14 && y <= 44) {
      if (x === 18 || x === 45 || y === 14 || y === 44 || x === 31 || y === 29) {
        return [38, 32, 28];
      }
      return [220 + grain * 0.3, 195 + grain * 0.3, 108 + grain * 0.3];
    }
    const row = y >> 3;
    const ox = (x + (row & 1) * 8) & 63;
    if ((ox & 15) === 0 || (y & 7) === 0) return [48, 34, 28];
    const tone = (hash2d(ox >> 4, row, 353) - 0.5) * 22;
    return [136 + tone + grain, 74 + tone * 0.6 + grain * 0.7, 52 + tone * 0.4 + grain * 0.5];
  });

  // 4. Classic Doom METAL1 riveted dark bronze steel bulkhead with amber/green computer slit
  const metal1 = makeTex('METAL1', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 367) - 0.5) * 14;
    if (y >= 26 && y <= 35 && x >= 10 && x <= 53) {
      if (y === 26 || y === 35 || x === 10 || x === 53) return [24, 24, 24];
      const col = (x & 7) < 4 ? [62, 196, 86] : [224, 156, 48];
      return [col[0], col[1], col[2]];
    }
    const px = x & 15;
    const py = y & 15;
    if (px === 0 || py === 0) return [30, 32, 28];
    const bevel = px === 1 || py === 1 ? 16 : -6;
    return [84 + bevel + grain, 86 + bevel + grain, 76 + bevel + grain];
  });

  // 5. Doom STEP2 metallic stair riser for DEM elevation terraces
  const stepRiser = makeTex('STEP2', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 383) - 0.5) * 14;
    const band = (y & 7) === 0 ? -24 : (y & 7) === 1 ? 20 : 0;
    const tread = (x & 7) === 0 ? -12 : 0;
    return [102 + band + tread + grain, 94 + band + tread + grain, 84 + band + tread + grain];
  });

  const floorRoad = makeTex('FLOOR_ROAD', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 397) - 0.5) * 16;
    const seam = (x & 31) === 0 || (y & 31) === 0 ? -12 : 0;
    return [76 + grain + seam, 76 + grain + seam, 78 + grain + seam];
  });

  const floorGrass = makeTex('FLOOR_GRASS', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 409) - 0.5) * 24;
    return [56 + grain * 0.6, 98 + grain, 44 + grain * 0.5];
  });

  const floorWater = makeTex('FLOOR_WATER', 64, 64, (x, y) => {
    const w = Math.sin((x / 64) * Math.PI * 4) * 18 + Math.cos((y / 64) * Math.PI * 4) * 18;
    return [30 + w * 0.4, 72 + w * 0.8, 152 + w];
  });

  // Classic Doom E1M1 overcast gray-brown mountain skyline skybox (256x128)
  const sky = makeTex('SKY1', 256, 128, (x, y) => {
    const ridge =
      74 +
      Math.sin((x / 256) * Math.PI * 4) * 18 +
      Math.sin((x / 256) * Math.PI * 10 + 1.1) * 9 +
      Math.cos((x / 256) * Math.PI * 22) * 4;
    const grain = (hash2d(x, y, 431) - 0.5) * 12;
    if (y > ridge) {
      const slope = (y - ridge) / Math.max(1, 128 - ridge);
      const crag = Math.sin(x * 0.35 + y * 0.25) * 10;
      return [78 - slope * 28 + crag + grain, 72 - slope * 26 + crag + grain, 66 - slope * 24 + crag + grain];
    }
    const t = y / 128;
    const cloud = Math.sin(x * 0.08 + y * 0.14) * 14 + Math.cos(x * 0.04 - y * 0.1) * 10;
    return [136 + t * 38 + cloud + grain, 134 + t * 34 + cloud + grain, 130 + t * 28 + cloud + grain];
  });

  cachedDoomPack = {
    walls: [startan, stone2, brick, metal1],
    stepRiser,
    floorRoad,
    floorGrass,
    floorWater,
    sky,
  };
  return cachedDoomPack;
}
