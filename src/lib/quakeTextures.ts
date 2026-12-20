/**
 * Clean-room procedural retro 256-color palettes and nearest-neighbor textures
 * in the style of 1996 Quake 1 (earthy brown stone, rusted Slipgate techbase steel,
 * gothic ochre windows, cobblestone, swirling liquid, scrolling violet-ochre sky)
 * and 1993 Doom 1 (STARTAN, STONE2, BRICK7, METAL1, STEP2, mountain SKY1).
 */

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
export function buildQuakeColormap(palette: Uint8Array): Uint8Array {
  const map = new Uint8Array(64 * 256);
  const nearest = (r: number, g: number, b: number, maxIdx: number): number => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < maxIdx; i++) {
      const dr = r - palette[i * 3];
      const dg = g - palette[i * 3 + 1];
      const db = b - palette[i * 3 + 2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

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
      map[rowOff + i] = nearest(r, g, b, 224);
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
  const limit = allowFullbright ? 256 : 224;
  for (let p = 0; p < count; p++) {
    const off = p << 2;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < limit; i++) {
      const dr = r - palette[i * 3];
      const dg = g - palette[i * 3 + 1];
      const db = b - palette[i * 3 + 2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    out[p] = best;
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
  stoneBrick: ProceduralTexture;
  techMetal: ProceduralTexture;
  gothicWin: ProceduralTexture;
  rustWall: ProceduralTexture;
  roofSlate: ProceduralTexture;
  roadCobble: ProceduralTexture;
  groundMoss: ProceduralTexture;
  water: ProceduralTexture;
  sky: ProceduralTexture;
  buildingWalls: readonly ProceduralTexture[];
}

let cachedQuakePack: QuakeTexturePack | null = null;

export function getQuakeTexturePack(): QuakeTexturePack {
  if (cachedQuakePack) return cachedQuakePack;

  const palette = buildQuakeStylePalette();

  // 1. Medieval Quake brown-ochre stone bricks with bevels, chisel noise, and moss crevices
  const stoneBrick = makeTex('stone_brick', 64, 64, (x, y) => {
    const row = y >> 4;
    const ox = (x + (row & 1) * 16) & 63;
    const bx = ox & 31;
    const by = y & 15;
    const brickSeed = row * 7 + (ox >> 5);
    const brickTone = (hash2d(brickSeed, 3, 11) - 0.5) * 26;
    const grain = (hash2d(x, y, 17) - 0.5) * 20 + (hash2d(x >> 1, y >> 1, 29) - 0.5) * 14;

    if (bx === 0 || by === 0) {
      return [38 + grain * 0.4, 31 + grain * 0.4, 24 + grain * 0.3];
    }
    let shade = 0;
    if (bx === 1 || by === 1) shade += 22;
    if (bx === 31 || by === 15) shade -= 24;
    // Grime drip near bottom of stone course
    const grime = by > 11 && hash2d(x >> 1, row, 41) > 0.55 ? -16 : 0;
    const moss = by <= 2 && hash2d(x, row, 53) > 0.72 ? 18 : 0;
    return [
      116 + brickTone + shade + grain + grime,
      92 + brickTone * 0.8 + shade + grain + grime + moss,
      68 + brickTone * 0.6 + shade + grain * 0.7 + grime,
    ];
  });

  // 2. Quake E1M1 Slipgate riveted steel & copper-rust industrial wall panels
  const techMetal = makeTex('tech_metal', 64, 64, (x, y) => {
    const px = x & 31;
    const py = y & 31;
    const grain = (hash2d(x, y, 71) - 0.5) * 16;
    const rustPatch = hash2d(x >> 2, y >> 2, 83) > 0.66 ? 1 : 0;

    // Panel borders & dark recessed grooves
    if (px === 0 || py === 0) return [30, 28, 26];
    if (px === 31 || py === 31) return [46, 44, 42];
    if (px === 1 || py === 1) return [132 + grain, 124 + grain, 112 + grain];

    // Recessed corner rivets
    const isRivet =
      (px === 4 || px === 27) && (py === 4 || py === 27);
    if (isRivet) return [168, 152, 128];

    // Center ribbed vent band
    if (py >= 12 && py <= 19 && px >= 6 && px <= 25) {
      const rib = (py & 1) === 0 ? 44 : 88;
      return [rib + grain * 0.5, rib * 0.92 + grain * 0.4, rib * 0.85];
    }

    // Subtle orange-ochre hazard trim stripe near bottom
    if (y >= 56 && y <= 59 && ((x + y) & 7) < 4) {
      return [178 + grain, 114 + grain * 0.5, 42];
    }

    const r = 98 + grain + rustPatch * 22;
    const g = 94 + grain + rustPatch * 4;
    const b = 88 + grain - rustPatch * 12;
    return [r, g, b];
  });

  // 3. Gothic cathedral / urban Quake stone facade with warm glowing amber windows
  const gothicWin = makeTex('gothic_win', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 101) - 0.5) * 18;
    const wx = x & 31;
    const wy = y & 31;
    const cellLit = hash2d(x >> 5, y >> 5, 109) > 0.32;

    // Arched gothic window frame inside each 32x32 bay
    const inRect = wx >= 8 && wx <= 23 && wy >= 7 && wy <= 25;
    const archDx = wx - 15.5;
    const archDy = wy - 11;
    const inArch = wy >= 11 || archDx * archDx + archDy * archDy <= 64;

    if (inRect && inArch) {
      const isFrame = wx === 8 || wx === 23 || wy === 25 || wx === 15 || wx === 16 || wy === 15;
      if (isFrame) return [36, 30, 26];
      if (cellLit) {
        const glow = 1 - Math.abs(wx - 15.5) * 0.03 - Math.abs(wy - 16) * 0.025;
        return [238 * glow + grain * 0.3, 178 * glow + grain * 0.3, 72 * glow];
      }
      return [28 + grain * 0.4, 34 + grain * 0.4, 44 + grain * 0.4];
    }

    // Surrounding carved dark Quake ashlar blocks
    const bx = x & 15;
    const by = y & 15;
    if (bx === 0 || by === 0) return [34, 30, 28];
    const bevel = bx === 1 || by === 1 ? 14 : bx === 15 || by === 15 ? -16 : 0;
    return [84 + bevel + grain, 74 + bevel + grain, 66 + bevel + grain];
  });

  // 4. Weathered bronze/rust corrugated Quake fortress concrete & steel siding
  const rustWall = makeTex('rust_wall', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 131) - 0.5) * 20;
    const rib = Math.sin((x / 8) * Math.PI * 2) * 16;
    const seamY = y === 0 || y === 32;
    if (seamY) return [32, 24, 18];
    const drip = hash2d(x >> 1, y >> 3, 149) > 0.62 ? 24 : 0;
    return [
      108 + rib + grain + drip,
      78 + rib * 0.8 + grain * 0.8 + drip * 0.35,
      54 + rib * 0.6 + grain * 0.6,
    ];
  });

  // 5. Dark slate/tar rooftop slabs
  const roofSlate = makeTex('roof_slate', 64, 64, (x, y) => {
    const grain = (hash2d(x, y, 163) - 0.5) * 18;
    const seam = (x & 15) === 0 || (y & 15) === 0 ? -18 : 0;
    return [62 + grain + seam, 58 + grain + seam, 55 + grain + seam];
  });

  // 6. Quake flagstone / dark asphalt street pavement
  const roadCobble = makeTex('road_cobble', 64, 64, (x, y) => {
    const row = y >> 3;
    const ox = (x + (row & 1) * 8) & 63;
    const grain = (hash2d(x, y, 179) - 0.5) * 18;
    const isJoint = (ox & 15) === 0 || (y & 7) === 0;
    if (isJoint) return [32 + grain * 0.3, 30 + grain * 0.3, 28 + grain * 0.3];
    const stone = (hash2d(ox >> 4, row, 191) - 0.5) * 18;
    return [68 + stone + grain, 64 + stone + grain, 60 + stone + grain];
  });

  // 7. Mossy Quake earth / parkland terrain
  const groundMoss = makeTex('ground_moss', 64, 64, (x, y) => {
    const n1 = (hash2d(x, y, 211) - 0.5) * 24;
    const n2 = (hash2d(x >> 2, y >> 2, 223) - 0.5) * 26;
    return [72 + n1 + n2 * 0.6, 84 + n1 + n2, 52 + n1 * 0.6 + n2 * 0.4];
  });

  // 8. Swirling murky Quake *water (dark teal-slate liquid)
  const water = makeTex('*water', 64, 64, (x, y) => {
    const wave =
      Math.sin((x / 64) * Math.PI * 4 + Math.cos((y / 64) * Math.PI * 2) * 1.4) * 18 +
      Math.cos((y / 64) * Math.PI * 6) * 12;
    const ripple = (hash2d(x, y, 241) - 0.5) * 12;
    return [34 + wave * 0.5 + ripple, 74 + wave + ripple, 86 + wave * 1.2 + ripple];
  });

  // 9. Quake 1 dual-layer scrolling brooding violet-ochre sky (256x128 for WebQuake R_InitSky!)
  // WebQuake expects sky textures to be 256x128: left 128x128 = transparent foreground clouds, right 128x128 = solid back clouds
  const sky = makeTex('sky1', 256, 128, (x, y) => {
    const lx = x & 127;
    const isFore = x < 128;
    const w1 = Math.sin((lx / 128) * Math.PI * 4 + (y / 128) * Math.PI * 2);
    const w2 = Math.cos((lx / 128) * Math.PI * 6 - (y / 128) * Math.PI * 4);
    const w3 = Math.sin((lx / 128) * Math.PI * 10 + (y / 128) * Math.PI * 8) * 0.45;
    const cloud = (w1 + w2 + w3) * 0.32 + (hash2d(lx >> 1, y >> 1, isFore ? 257 : 269) - 0.5) * 0.35;
    if (isFore && cloud < 0.08) {
      // Index 0 (pure black) is treated as transparent in Quake's foreground sky layer!
      return [0, 0, 0];
    }
    const t = Math.max(0, Math.min(1, 0.5 + cloud * 0.65));
    return [
      54 + t * 88,
      38 + t * 56,
      58 + t * 72,
    ];
  });

  cachedQuakePack = {
    palette,
    stoneBrick,
    techMetal,
    gothicWin,
    rustWall,
    roofSlate,
    roadCobble,
    groundMoss,
    water,
    sky,
    buildingWalls: [stoneBrick, techMetal, gothicWin, rustWall],
  };
  return cachedQuakePack;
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
