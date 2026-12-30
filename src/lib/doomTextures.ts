/**
 * Clean-room procedural nearest-neighbor wall, floor, riser, and skyline textures
 * for Sector FPS mode (STARTAN2, STONE2, BRICK7, METAL1, STEP2, mountain SKY1).
 */

function hash2d(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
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

  // 1. Olive-tan riveted base panels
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

  // 2. Gray concrete castle masonry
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

  // 3. Warm brown-red brick with lit industrial window bay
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

  // 4. Riveted dark bronze steel bulkhead with amber/green console slit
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

  // 5. Metallic stair riser for DEM elevation terraces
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

  // Overcast gray-brown mountain skyline skybox (256x128)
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
