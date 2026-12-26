/**
 * Clean-room Quake 1 virtual filesystem assets builder for WebQuake.
 *
 * Generates all required Quake 1 runtime assets procedurally with zero
 * copyrighted id Software files:
 * - gfx/palette.lmp (768 bytes)
 * - gfx/colormap.lmp (16,384 bytes)
 * - gfx/conback.lmp (320x200 console backdrop)
 * - gfx/<menu & hud>.lmp qpics
 * - gfx.wad (WAD2 archive with CONCHARS 128x128 font, SBAR, IBAR, SCOREBAR,
 *   NUM_0..9, ANUM_0..9, FACE1..5, weapon/armor/item icons, BACKTILE, DISC)
 * - progs.dat (from quakeProgsBuilder)
 * - quake.rc (default bindings: WASD + mouselook + jump + crosshair)
 */

import { buildQuakeColormap, buildQuakeStylePalette } from './quakeTextures';
import { buildCleanRoomProgsDat } from './quakeProgsBuilder';

// Compact 5x7 uppercase/ASCII bitmap glyphs packed as 7 rows of 5-bit masks
const FONT_5X7: Record<string, number[]> = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x06, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  '+': [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  ':': [0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  ',': [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  '\\': [0x10, 0x08, 0x08, 0x04, 0x02, 0x02, 0x01],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x06, 0x04, 0x00, 0x04],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '[': [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
  ']': [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
  '=': [0x00, 0x00, 0x1f, 0x00, 0x1f, 0x00, 0x00],
  '_': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f],
  '>': [0x10, 0x08, 0x04, 0x02, 0x04, 0x08, 0x10],
  '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
  '"': [0x0a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x00],
  '\'': [0x04, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00],
  '%': [0x19, 0x1a, 0x02, 0x04, 0x08, 0x0b, 0x13],
  '#': [0x0a, 0x1f, 0x0a, 0x0a, 0x1f, 0x0a, 0x00],
  '*': [0x00, 0x0a, 0x04, 0x1f, 0x04, 0x0a, 0x00],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

function makeQpic(width: number, height: number, fillFn: (x: number, y: number) => number): ArrayBuffer {
  const buf = new ArrayBuffer(8 + width * height);
  const view = new DataView(buf);
  view.setUint32(0, width, true);
  view.setUint32(4, height, true);
  const pix = new Uint8Array(buf, 8);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pix[y * width + x] = fillFn(x, y);
    }
  }
  return buf;
}

function drawGlyphInQpic(
  buf: ArrayBuffer,
  char: string,
  ox: number,
  oy: number,
  scale: number,
  fg: number,
  shadow?: number
): void {
  const view = new DataView(buf);
  const w = view.getUint32(0, true);
  const h = view.getUint32(4, true);
  const pix = new Uint8Array(buf, 8);
  const rows = FONT_5X7[char.toUpperCase()] ?? FONT_5X7[' '];
  for (let r = 0; r < 7; r++) {
    const mask = rows[r];
    for (let c = 0; c < 5; c++) {
      if ((mask & (1 << (4 - c))) === 0) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const px = ox + c * scale + sx;
          const py = oy + r * scale + sy;
          if (shadow !== undefined && px + 1 < w && py + 1 < h) {
            pix[(py + 1) * w + (px + 1)] = shadow;
          }
          if (px >= 0 && px < w && py >= 0 && py < h) {
            pix[py * w + px] = fg;
          }
        }
      }
    }
  }
}

function drawTextInQpic(
  buf: ArrayBuffer,
  text: string,
  ox: number,
  oy: number,
  scale: number,
  fg: number,
  shadow?: number
): void {
  for (let i = 0; i < text.length; i++) {
    drawGlyphInQpic(buf, text[i], ox + i * 6 * scale, oy, scale, fg, shadow);
  }
}

function buildConchars(): ArrayBuffer {
  const buf = new ArrayBuffer(128 * 128);
  const data = new Uint8Array(buf);
  // 16x16 grid of 8x8 glyphs. 0..127 = warm parchment white, 128..255 = Quake amber/gold
  for (let code = 0; code < 256; code++) {
    const gx = (code & 15) * 8;
    const gy = (code >> 4) * 8;
    const baseCode = code & 127;
    const isGold = code >= 128;
    const ch = baseCode >= 32 && baseCode < 127 ? String.fromCharCode(baseCode) : '';
    const rows = FONT_5X7[ch.toUpperCase()];
    if (baseCode === 11) {
      // Console cursor block
      for (let y = 1; y < 7; y++) {
        for (let x = 1; x < 7; x++) data[(gy + y) * 128 + gx + x] = 198;
      }
      continue;
    }
    if (baseCode === 13) {
      // Menu arrow >
      const arrow = FONT_5X7['>'];
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (arrow[r] & (1 << (4 - c))) data[(gy + r) * 128 + gx + c + 1] = 200;
        }
      }
      continue;
    }
    if (baseCode >= 18 && baseCode <= 27) {
      // Quake HUD miniature bronze/gold digits for top IBAR ammo counters (Sbar reads charCode - 30)
      const digitRows = FONT_5X7[String(baseCode - 18)];
      for (let r = 0; r < 7; r++) {
        const mask = digitRows[r];
        for (let c = 0; c < 5; c++) {
          if ((mask & (1 << (4 - c))) !== 0) {
            data[(gy + r) * 128 + gx + c + 1] = isGold ? 236 : 198 - (r >> 1);
          }
        }
      }
      continue;
    }
    if (baseCode === 16 || baseCode === 17) {
      const chB = baseCode === 16 ? '[' : ']';
      const bRows = FONT_5X7[chB];
      for (let r = 0; r < 7; r++) {
        const mask = bRows[r];
        for (let c = 0; c < 5; c++) {
          if ((mask & (1 << (4 - c))) !== 0) data[(gy + r) * 128 + gx + c + 1] = 198;
        }
      }
      continue;
    }
    if (!rows) continue;
    for (let r = 0; r < 7; r++) {
      const mask = rows[r];
      for (let c = 0; c < 5; c++) {
        if ((mask & (1 << (4 - c))) !== 0) {
          const idx = isGold ? 198 - (r >> 1) : 13 - (r >> 2);
          data[(gy + r) * 128 + gx + c + 1] = idx;
        }
      }
    }
  }
  return buf;
}

// Bold 18x20 chunky id-style beveled bitmap glyphs for SBAR/ANUM digits
const QUAKE_NUM_FONT: Record<string, string[]> = {
  '0': [
    '.################.',
    '##################',
    '#####........#####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '#####........#####',
    '##################',
    '.################.',
  ],
  '1': [
    '......######......',
    '....########......',
    '..##########......',
    '.###########......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '......######......',
    '..##############..',
    '##################',
    '##################',
  ],
  '2': [
    '.################.',
    '##################',
    '#####........#####',
    '..............####',
    '..............####',
    '.............#####',
    '..........#######.',
    '.......#########..',
    '....##########....',
    '..#########.......',
    '.#######..........',
    '#####.............',
    '####..............',
    '####..............',
    '####..............',
    '##################',
    '##################',
    '##################',
  ],
  '3': [
    '.################.',
    '##################',
    '####.........#####',
    '..............####',
    '..............####',
    '.............#####',
    '.......###########',
    '.......##########.',
    '.......###########',
    '.............#####',
    '..............####',
    '..............####',
    '..............####',
    '####.........#####',
    '##################',
    '.################.',
    '..##############..',
    '..................',
  ],
  '4': [
    '..........######..',
    '........########..',
    '.......#########..',
    '.....#####..####..',
    '....#####...####..',
    '...####.....####..',
    '..####......####..',
    '.####.......####..',
    '####........####..',
    '##################',
    '##################',
    '##################',
    '............####..',
    '............####..',
    '............####..',
    '............####..',
    '............####..',
    '............####..',
  ],
  '5': [
    '##################',
    '##################',
    '####..............',
    '####..............',
    '####..............',
    '################..',
    '##################',
    '.............#####',
    '..............####',
    '..............####',
    '..............####',
    '..............####',
    '..............####',
    '####..........####',
    '#####........#####',
    '##################',
    '.################.',
    '..................',
  ],
  '6': [
    '..##############..',
    '.################.',
    '####..........####',
    '####..............',
    '####..............',
    '####..............',
    '################..',
    '##################',
    '#####........#####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '#####........#####',
    '##################',
    '.################.',
    '..................',
  ],
  '7': [
    '##################',
    '##################',
    '####.........#####',
    '.............####.',
    '............####..',
    '...........####...',
    '..........####....',
    '.........####.....',
    '........####......',
    '........####......',
    '.......####.......',
    '.......####.......',
    '......####........',
    '......####........',
    '......####........',
    '......####........',
    '......####........',
    '......####........',
  ],
  '8': [
    '.################.',
    '##################',
    '#####........#####',
    '####..........####',
    '####..........####',
    '#####........#####',
    '.################.',
    '..##############..',
    '.################.',
    '#####........#####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '#####........#####',
    '##################',
    '.################.',
    '..................',
  ],
  '9': [
    '.################.',
    '##################',
    '#####........#####',
    '####..........####',
    '####..........####',
    '####..........####',
    '####..........####',
    '#####........#####',
    '##################',
    '.#################',
    '..............####',
    '..............####',
    '..............####',
    '####..........####',
    '#####........#####',
    '##################',
    '.################.',
    '..................',
  ],
  '-': [
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '..##############..',
    '..##############..',
    '..##############..',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
  ],
  ':': [
    '..................',
    '..................',
    '......######......',
    '......######......',
    '......######......',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
    '......######......',
    '......######......',
    '......######......',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
  ],
  '/': [
    '.............####.',
    '............#####.',
    '...........#####..',
    '..........#####...',
    '.........#####....',
    '........#####.....',
    '.......#####......',
    '......#####.......',
    '.....#####........',
    '....#####.........',
    '...#####..........',
    '..#####...........',
    '.#####............',
    '.####.............',
    '..................',
    '..................',
    '..................',
    '..................',
  ],
};

function buildNumPic(char: string, altRed: boolean): ArrayBuffer {
  const rows = QUAKE_NUM_FONT[char] ?? QUAKE_NUM_FONT['0'];
  const buf = makeQpic(24, 24, () => 255);
  const pix = new Uint8Array(buf, 8);
  const ox = 3;
  const oy = 3;

  const isOn = (r: number, c: number) =>
    r >= 0 && r < rows.length && c >= 0 && c < 18 && rows[r][c] === '#';

  // Drop shadow pass (+2, +2) and deep dark bevel outline
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < 18; c++) {
      if (!isOn(r, c)) continue;
      if (ox + c + 2 < 24 && oy + r + 2 < 24) pix[(oy + r + 2) * 24 + ox + c + 2] = 0;
      if (ox + c + 1 < 24 && oy + r + 1 < 24) pix[(oy + r + 1) * 24 + ox + c + 1] = 16;
    }
  }
  // Sculpted copper/ivory Quake digits (top-left bevel crest -> bronze body -> shadowed bottom rim)
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < 18; c++) {
      if (!isOn(r, c)) continue;
      const topEdge = !isOn(r - 1, c) || !isOn(r, c - 1);
      const bottomEdge = !isOn(r + 1, c) || !isOn(r, c + 1);
      let col: number;
      if (altRed) {
        col = topEdge ? 239 : bottomEdge ? 71 : r < 8 ? 237 : 235;
      } else {
        col = topEdge ? 204 : bottomEdge ? 87 : r < 8 ? 123 : 91 + (((r ^ c) & 1) === 0 ? 1 : 0);
      }
      pix[(oy + r) * 24 + ox + c] = col;
    }
  }
  return buf;
}

function buildFacePic(faceNum: number, pain: boolean): ArrayBuffer {
  // Note: Sbar.Init loads FACE(5 - i), so faceNum=1 is 100 HP healthy Ranger, faceNum=5 is <20 HP battered!
  const damage = faceNum - 1; // 0 = 100HP healthy, 4 = critical
  return makeQpic(24, 24, (x, y) => {
    if (x === 0 || y === 0 || x === 23 || y === 23) return 16;
    if (x === 1 || y === 1) return 26;
    const dx = x - 12;
    const dy = y - 12;

    // Dark recessed steel frame corners
    if (Math.abs(dx) >= 10 && Math.abs(dy) >= 10) return 18;

    // Olive-steel Ranger combat helmet dome & cheek guards
    const inHead = dx * dx * 1.15 + dy * dy <= 96;
    if (!inHead) return 19 + (((x * 13) ^ (y * 23)) & 1);

    // Metallic dome + center helmet crest (y = 2..8)
    if (y <= 8) {
      if (y === 8 && Math.abs(dx) <= 7) return 110; // Brass/steel brow visor rim
      if (Math.abs(dx) <= 1 && y >= 3) return 11;    // Center ridge highlight
      const shade = Math.max(0, 8 - Math.abs(dx));
      return pain ? 75 : 53 + (shade >> 1) + ((y < 5) ? 2 : 0);
    }

    // Cheek helmet earpieces
    if (Math.abs(dx) >= 7 && y <= 17) return 52 + ((x + y) & 1);

    // Shadowed brow & intense Ranger eyes (y = 9..13)
    if (y === 9 && Math.abs(dx) <= 6) return 17;
    if (y >= 10 && y <= 12 && Math.abs(dx) >= 2 && Math.abs(dx) <= 5) {
      if (y === 11 && Math.abs(dx) === 3) return pain ? 236 : 231; // Eye gleam
      return 16;
    }

    // Nose bridge & nostrils
    if (Math.abs(dx) <= 1 && y >= 10 && y <= 15) {
      return y === 15 ? 24 : 122;
    }

    // Stern grimace / jaw scar & progressive damage cuts ONLY when injured (damage >= 2)
    if (y === 17 && Math.abs(dx) <= 3) return pain ? 235 : 18;
    if (y === 18 && Math.abs(dx) <= 2) return damage >= 3 ? 75 : 119;
    if (damage >= 2 && ((x === 8 && y >= 13 && y <= 16) || (damage >= 3 && x === 15 && y >= 14 && y <= 18))) {
      return 74; // Cheek battle cut at <60 HP
    }

    return pain ? 76 : y >= 18 ? 118 : 122;
  });
}

function buildStatusBar(): ArrayBuffer {
  // Exact Sbar.js panel map (320x24):
  // [0..23 Armor Icon] [24..95 Armor Num] |112..135 Face| [136..207 Health Num] |224..247 Ammo Icon| [248..319 Ammo Num]
  const isDigitWell = (x: number) =>
    (x >= 25 && x <= 94) || (x >= 137 && x <= 206) || (x >= 249 && x <= 318);

  return makeQpic(320, 24, (x, y) => {
    if (y === 0) return 108;
    if (y === 1) return 28;
    if (y === 23) return 16;

    // Divider seams separating the three main Quake HUD bays
    if (x === 0 || x === 96 || x === 111 || x === 136 || x === 208 || x === 223 || x === 319) {
      return 16;
    }
    if (x === 1 || x === 97 || x === 112 || x === 137 || x === 209 || x === 224) {
      return 27;
    }

    // Corner bronze rivets on metal struts
    if ((y === 4 || y === 19) && (x === 103 || x === 104 || x === 215 || x === 216)) {
      return 110;
    }

    // Recessed dark charcoal/iron digit wells matching classic Quake SBAR
    if (isDigitWell(x) && y >= 3 && y <= 21) {
      if (y === 3 || x === 25 || x === 137 || x === 249) return 16;
      if (y === 21 || x === 94 || x === 206 || x === 318) return 26;
      return 17 + (((x * 13) ^ (y * 29)) & 1);
    }

    // Hammered dark bronze/stone border trim
    const grain = (((x * 37) ^ (y * 91)) & 7) - 3;
    return Math.max(19, Math.min(28, 22 + (grain >> 1)));
  });
}

function buildInventoryBar(): ArrayBuffer {
  // Exact Sbar.js IBAR layout (320x24):
  // Top y=0..7: 4 small ammo wells at x=6..34, 54..82, 102..130, 150..178
  // Bottom y=8..23: 7 weapon tiles (24px each, x=0..167) + items/keys tray (192..319)
  return makeQpic(320, 24, (x, y) => {
    if (y === 0) return 27;
    if (y === 8) return 108;
    if (y === 23) return 16;
    if (y < 8) {
      const slotX = x % 48;
      const inWell = x < 192 && slotX >= 6 && slotX <= 34 && y >= 1 && y <= 6;
      if (inWell) return 16 + ((x + y) & 1);
      return 20 + (((x * 11) ^ (y * 19)) & 1);
    }
    // Lower weapon rack bay separators every 24px across x=0..168
    if (x <= 168 && x % 24 === 0) return 16;
    if (x <= 168 && x % 24 === 1) return 25;
    if (x === 191 || x === 287 || x === 319) return 16;
    return 18 + (((x * 17) ^ (y * 23)) & 1);
  });
}

function buildStatusGlyphPic(kind: string): ArrayBuffer {
  // 24x24 iconic armor / ammo sprites on dark Quake well background
  return makeQpic(24, 24, (x, y) => {
    if (x === 0 || y === 0 || x === 23 || y === 23) return 17;
    const bg = 18 + ((x ^ y) & 1);

    if (kind.startsWith('ARMOR')) {
      const base = kind === 'ARMOR1' ? 54 : kind === 'ARMOR2' ? 196 : 74;
      const hi = kind === 'ARMOR1' ? 60 : kind === 'ARMOR2' ? 204 : 78;
      const dx = Math.abs(x - 11.5);
      // Quake knight chestplate + shoulder pauldrons
      const inShoulder = y >= 5 && y <= 9 && dx >= 3.5 && dx <= 8.5;
      const inChest = y >= 6 && y <= 18 && dx <= 6.5 - Math.max(0, y - 13) * 0.6;
      const neckCut = y <= 7 && dx <= 2.5;
      if ((inShoulder || inChest) && !neckCut) {
        if (dx <= 1.5 || y === 6) return hi;
        return base + ((x + y) & 1);
      }
      return bg;
    }

    if (kind === 'ROCKET') {
      const dx = Math.abs(x - 11.5);
      // Standing brass/crimson warhead rocket silhouette
      if (y >= 4 && y <= 7 && dx <= (y - 3) * 0.7) return 235; // Red-orange nose cone
      if (y >= 8 && y <= 17 && dx <= 2.6) return dx < 1.2 ? 12 : 9; // Steel fuselage
      if (y >= 15 && y <= 19 && dx >= 2.5 && dx <= 5.0 && y - 14 >= dx - 2) return 75; // Tail fins
      return bg;
    }

    if (kind === 'SHELLS') {
      // Twin upright shotgun shells (gold brass base + crimson hull)
      for (const cx of [8, 15]) {
        if (Math.abs(x - cx) <= 2 && y >= 5 && y <= 19) {
          if (y >= 15) return x === cx ? 110 : 104; // Brass rim
          return x === cx ? 77 : 74; // Red hull
        }
      }
      return bg;
    }

    if (kind === 'NAILS') {
      // Perforated iron nail strip crate
      if (x >= 5 && x <= 18 && y >= 5 && y <= 18) {
        if (x === 5 || x === 18 || y === 5 || y === 18) return 106;
        if (y >= 8 && y <= 15 && ((x - 7) % 3 === 0)) return 12;
        return 22;
      }
      return bg;
    }

    if (kind === 'CELLS') {
      // Glowing cyan plasma cell canister
      if (x >= 6 && x <= 17 && y >= 5 && y <= 18) {
        if (y <= 7 || y >= 16) return 10;
        if (x >= 8 && x <= 15) return (x === 11 || x === 12) ? 246 : 214;
        return 24;
      }
      return bg;
    }

    return bg;
  });
}

function buildWeaponTilePic(slotIdx: number, selected: boolean): ArrayBuffer {
  // Crisp 24x16 miniature weapon silhouettes for IBAR slots 0..6
  const bg = selected ? 25 : 19;
  const edgeHi = selected ? 204 : 26;
  const edgeLo = selected ? 102 : 16;
  const metal = selected ? 12 : 9;
  const accent = selected ? 110 : 88;
  return makeQpic(24, 16, (x, y) => {
    if (x === 0 || y === 0) return edgeHi;
    if (x === 23 || y === 15) return edgeLo;
    // Draw horizontal weapon profile centered vertically at y=4..11
    const inBarrel =
      slotIdx === 0 ? (y === 6 && x >= 4 && x <= 19) || (y >= 7 && y <= 10 && x >= 4 && x <= 9) :
      slotIdx === 1 ? (y >= 5 && y <= 7 && x >= 3 && x <= 20) || (y >= 8 && y <= 11 && x >= 3 && x <= 10) :
      slotIdx <= 3 ? (y >= 5 && y <= 9 && x >= 4 && x <= 19) || (y >= 10 && y <= 11 && x >= 6 && x <= 12) :
      slotIdx === 5 ? (y >= 4 && y <= 9 && x >= 4 && x <= 20) || (y >= 10 && y <= 11 && x >= 6 && x <= 14) :
      (y >= 5 && y <= 8 && x >= 4 && x <= 19);
    if (inBarrel) {
      if (y === 5 || y === 4) return accent;
      return metal;
    }
    return bg + (((x + y) & 1) === 0 ? 0 : 1);
  });
}

function buildIconPic(w: number, h: number, baseColor: number, accentColor: number, tag: string): ArrayBuffer {
  const buf = makeQpic(w, h, (x, y) => {
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return 18;
    if (x === 1 || y === 1) return accentColor;
    return baseColor + (((x + y) & 3) > 1 ? 1 : 0);
  });
  if (tag && w >= 16 && h >= 12) {
    drawTextInQpic(buf, tag.slice(0, 3), 3, Math.max(2, (h - 7) >> 1), 1, 13, 2);
  }
  return buf;
}

function buildWad2(entries: Array<{ name: string; type: number; data: ArrayBuffer }>): ArrayBuffer {
  let offset = 12;
  const alignedOffsets: number[] = [];
  for (const e of entries) {
    alignedOffsets.push(offset);
    offset += (e.data.byteLength + 3) & ~3;
  }
  const dirOfs = offset;
  const totalSize = dirOfs + entries.length * 32;
  const out = new ArrayBuffer(totalSize);
  const view = new DataView(out);
  const u8 = new Uint8Array(out);

  // Header: "WAD2"
  view.setUint32(0, 0x32444157, true);
  view.setUint32(4, entries.length, true);
  view.setUint32(8, dirOfs, true);

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    u8.set(new Uint8Array(e.data), alignedOffsets[i]);
    const dp = dirOfs + i * 32;
    view.setUint32(dp, alignedOffsets[i], true);
    view.setUint32(dp + 4, e.data.byteLength, true);
    view.setUint32(dp + 8, e.data.byteLength, true);
    view.setUint8(dp + 12, e.type);
    view.setUint8(dp + 13, 0);
    view.setUint16(dp + 14, 0, true);
    const upper = e.name.toUpperCase();
    for (let c = 0; c < Math.min(15, upper.length); c++) {
      view.setUint8(dp + 16 + c, upper.charCodeAt(c));
    }
  }
  return out;
}

function stringToBuffer(str: string): ArrayBuffer {
  const buf = new ArrayBuffer(str.length);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < str.length; i++) u8[i] = str.charCodeAt(i) & 0xff;
  return buf;
}

/**
 * Builds a valid clean-room Quake 1 Alias MDL v6 ("IDPO") binary box model.
 * Used for `progs/player.mdl` (required by WebQuake SV.CreateBaseline) and
 * `progs/v_rock2.mdl` (procedural dark-metal rocket launcher viewmodel).
 */
function buildBoxMdl(
  origin: [number, number, number],
  size: [number, number, number],
  skinColorFn: (x: number, y: number) => number
): ArrayBuffer {
  const skinW = 32;
  const skinH = 32;
  const skinBytes = skinW * skinH;
  const numVerts = 8;
  const numTris = 12;

  const totalSize =
    84 + // header
    4 + skinBytes + // 1 skin
    numVerts * 12 + // stverts
    numTris * 16 + // triangles
    4 + 24 + numVerts * 4; // 1 frame

  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);

  // Header: "IDPO", version 6
  view.setUint32(0, 0x4f504449, true);
  view.setUint32(4, 6, true);
  // scale = size / 255, scale_origin = origin
  view.setFloat32(8, size[0] / 255, true);
  view.setFloat32(12, size[1] / 255, true);
  view.setFloat32(16, size[2] / 255, true);
  view.setFloat32(20, origin[0], true);
  view.setFloat32(24, origin[1], true);
  view.setFloat32(28, origin[2], true);
  view.setFloat32(32, Math.hypot(size[0], size[1], size[2]), true); // boundingradius
  view.setFloat32(36, 0, true);
  view.setFloat32(40, 0, true);
  view.setFloat32(44, 0, true);
  view.setUint32(48, 1, true); // numskins
  view.setUint32(52, skinW, true);
  view.setUint32(56, skinH, true);
  view.setUint32(60, numVerts, true);
  view.setUint32(64, numTris, true);
  view.setUint32(68, 1, true); // numframes
  view.setUint32(72, 0, true); // synctype
  view.setUint32(76, 0, true); // flags
  view.setFloat32(80, 1.0, true); // size

  let p = 84;
  // Single skin (group = 0)
  view.setUint32(p, 0, true);
  p += 4;
  for (let y = 0; y < skinH; y++) {
    for (let x = 0; x < skinW; x++) {
      u8[p + y * skinW + x] = x === 0 && y === 0 ? 0 : skinColorFn(x, y);
    }
  }
  p += skinBytes;

  // 8 box stverts
  const st: Array<[number, number]> = [
    [2, 2], [30, 2], [30, 30], [2, 30],
    [2, 2], [30, 2], [30, 30], [2, 30],
  ];
  for (let i = 0; i < numVerts; i++) {
    view.setUint32(p, 0, true); // onseam
    view.setUint32(p + 4, st[i][0], true);
    view.setUint32(p + 8, st[i][1], true);
    p += 12;
  }

  // 12 outward-facing CW triangles for unit cube 0..7
  // Bottom: 0(0,0,0) 1(1,0,0) 2(1,1,0) 3(0,1,0)
  // Top:    4(0,0,1) 5(1,0,1) 6(1,1,1) 7(0,1,1)
  const tris: Array<[number, number, number]> = [
    [4, 7, 6], [4, 6, 5], // +Z top
    [0, 1, 2], [0, 2, 3], // -Z bottom
    [1, 5, 6], [1, 6, 2], // +X front
    [0, 3, 7], [0, 7, 4], // -X back
    [3, 2, 6], [3, 6, 7], // +Y left
    [0, 4, 5], [0, 5, 1], // -Y right
  ];
  for (const [a, b, c] of tris) {
    view.setUint32(p, 1, true); // facesfront
    view.setUint32(p + 4, a, true);
    view.setUint32(p + 8, b, true);
    view.setUint32(p + 12, c, true);
    p += 16;
  }

  // Single frame (type = 0)
  view.setUint32(p, 0, true);
  p += 4;
  // bboxmin (4 bytes), bboxmax (4 bytes), name (16 bytes)
  u8[p] = 0; u8[p + 1] = 0; u8[p + 2] = 0; u8[p + 3] = 0;
  u8[p + 4] = 255; u8[p + 5] = 255; u8[p + 6] = 255; u8[p + 7] = 0;
  u8[p + 8] = 105; u8[p + 9] = 100; u8[p + 10] = 108; u8[p + 11] = 101; // "idle"
  p += 24;

  const verts: Array<[number, number, number, number]> = [
    [0, 0, 0, 10],
    [255, 0, 0, 12],
    [255, 255, 0, 14],
    [0, 255, 0, 16],
    [0, 0, 255, 20],
    [255, 0, 255, 22],
    [255, 255, 255, 24],
    [0, 255, 255, 26],
  ];
  for (const [vx, vy, vz, ni] of verts) {
    u8[p] = vx;
    u8[p + 1] = vy;
    u8[p + 2] = vz;
    u8[p + 3] = ni;
    p += 4;
  }
  return buf;
}

/**
 * Builds a sleek, angular clean-room Quake 1 Alias MDL v6 ("IDPO") viewmodel:
 * Positioned cleanly low-right like GLQuake/id Quake 1 with sharp faceted steel barrel,
 * recessed dark twin rails, hammered bronze breech clamp, and crisp brass iron sight
 * over a 128x128 high-contrast machined gunmetal skin.
 */
function buildRocketLauncherMdl(): ArrayBuffer {
  const skinW = 128;
  const skinH = 128;
  const skinBytes = skinW * skinH;

  type MdlVert = { x: number; y: number; z: number; u: number; v: number; ni: number };
  const rawVerts: MdlVert[] = [];
  const rawTris: Array<[number, number, number]> = [];

  const pushTri = (a: number, b: number, c: number, outX: number, outY: number, outZ: number) => {
    const va = rawVerts[a];
    const vb = rawVerts[b];
    const vc = rawVerts[c];
    const e1x = vb.x - va.x, e1y = vb.y - va.y, e1z = vb.z - va.z;
    const e2x = vc.x - va.x, e2y = vc.y - va.y, e2z = vc.z - va.z;
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    if (cx * outX + cy * outY + cz * outZ > 0) {
      rawTris.push([a, c, b]);
    } else {
      rawTris.push([a, b, c]);
    }
  };

  // Smooth octagonal cylinder extending along +X in Quake view space (+X forward, +Y left, +Z up)
  const addOctTube = (
    cy: number, cz: number,
    x0: number, x1: number,
    r0: number, r1: number,
    u0: number, u1: number,
    vBandStart: number, vBandSpan: number
  ) => {
    const sides = 8;
    const startIdx = rawVerts.length;
    for (let s = 0; s < sides; s++) {
      const a = ((s + 0.5) / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Circumferential shade band (top bright -> bottom shadow)
      const vCoord = Math.round(vBandStart + ((1 - sa) * 0.5) * vBandSpan);
      const ni = sa > 0.4 ? 22 : sa < -0.4 ? 14 : 8;
      rawVerts.push({ x: x0, y: cy + ca * r0, z: cz + sa * r0, u: u0, v: vCoord, ni });
      rawVerts.push({ x: x1, y: cy + ca * r1, z: cz + sa * r1, u: u1, v: vCoord, ni });
    }
    for (let s = 0; s < sides; s++) {
      const a0 = ((s + 1) / sides) * Math.PI * 2;
      const ny = Math.cos(a0);
      const nz = Math.sin(a0);
      const i0 = startIdx + s * 2;
      const i1 = i0 + 1;
      const next = (s + 1) % sides;
      const i2 = startIdx + next * 2;
      const i3 = i2 + 1;
      pushTri(i0, i1, i3, 0, ny, nz);
      pushTri(i0, i3, i2, 0, ny, nz);
    }
    // Close front & rear caps cleanly so cylinder faces stay opaque
    const rearC = rawVerts.length;
    rawVerts.push({ x: x0, y: cy, z: cz, u: Math.max(2, u0), v: vBandStart + (vBandSpan >> 1), ni: 143 });
    const frontC = rawVerts.length;
    rawVerts.push({ x: x1, y: cy, z: cz, u: u1, v: 64, ni: 24 });
    for (let s = 0; s < sides; s++) {
      const i0 = startIdx + s * 2;
      const i2 = startIdx + ((s + 1) % sides) * 2;
      pushTri(rearC, i2, i0, -1, 0, 0);
      pushTri(frontC, i0 + 1, i2 + 1, 1, 0, 0);
    }
  };

  const addBoxPart = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    u0: number, u1: number,
    v0: number, v1: number
  ) => {
    const base = rawVerts.length;
    const pts: Array<[number, number, number, number, number, number]> = [
      [x0, y0, z0, u0, v1, 6],
      [x1, y0, z0, u1, v1, 8],
      [x1, y1, z0, u1, v0, 10],
      [x0, y1, z0, u0, v0, 6],
      [x0, y0, z1, u0, v1, 22],
      [x1, y0, z1, u1, v1, 24],
      [x1, y1, z1, u1, v0, 24],
      [x0, y1, z1, u0, v0, 22],
    ];
    for (const [x, y, z, u, v, ni] of pts) {
      rawVerts.push({ x, y, z, u, v, ni });
    }
    pushTri(base + 4, base + 5, base + 6, 0, 0, 1);
    pushTri(base + 4, base + 6, base + 7, 0, 0, 1);
    pushTri(base + 0, base + 2, base + 1, 0, 0, -1);
    pushTri(base + 0, base + 3, base + 2, 0, 0, -1);
    pushTri(base + 0, base + 1, base + 5, 0, -1, 0);
    pushTri(base + 0, base + 5, base + 4, 0, -1, 0);
    pushTri(base + 3, base + 7, base + 6, 0, 1, 0);
    pushTri(base + 3, base + 6, base + 2, 0, 1, 0);
    pushTri(base + 1, base + 2, base + 6, 1, 0, 0);
    pushTri(base + 1, base + 6, base + 5, 1, 0, 0);
    pushTri(base + 0, base + 4, base + 7, -1, 0, 0);
    pushTri(base + 0, base + 7, base + 3, -1, 0, 0);
  };

  // Canonical Quake 1 chunky right-side octagonal Rocket Launcher (cy=-6.2 places barrel on lower-right!)
  const cy = -6.2;
  const cz = -10.8;
  // Main heavy tapered octagonal tube
  addOctTube(cy, cz, 7, 30, 2.75, 2.25, 12, 114, 4, 44);
  // Heavy rear breech drum & collar
  addOctTube(cy, cz, 2, 10, 3.25, 3.05, 4, 40, 4, 44);
  // Raised hammered bronze clamp rings around launcher
  addOctTube(cy, cz, 11.5, 14.5, 3.05, 3.05, 18, 52, 70, 26);
  addOctTube(cy, cz, 21.0, 23.8, 2.72, 2.72, 60, 92, 70, 26);
  // Flared muzzle shroud & recessed bore rim
  addOctTube(cy, cz, 28.5, 31.2, 2.58, 2.48, 96, 122, 4, 44);
  // Raised black-steel top sighting rail & brass front blade
  addBoxPart(10, 29, cy - 0.55, cy + 0.55, cz + 2.55, cz + 3.2, 20, 106, 52, 66);
  addBoxPart(28.5, 30.2, cy - 0.25, cy + 0.25, cz + 3.2, cz + 4.15, 96, 114, 72, 92);
  // Side bronze exhaust manifold & dark walnut/steel stock lug
  addBoxPart(11, 20, cy + 2.4, cy + 3.35, cz - 1.1, cz + 1.0, 24, 82, 72, 96);
  addBoxPart(3, 12, cy - 2.3, cy + 1.8, cz - 4.2, cz - 1.8, 8, 52, 100, 124);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const v of rawVerts) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  const spanX = Math.max(0.01, maxX - minX);
  const spanY = Math.max(0.01, maxY - minY);
  const spanZ = Math.max(0.01, maxZ - minZ);

  const numVerts = rawVerts.length;
  const numTris = rawTris.length;
  const totalSize = 84 + 4 + skinBytes + numVerts * 12 + numTris * 16 + 4 + 24 + numVerts * 4;

  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);

  view.setUint32(0, 0x4f504449, true); // "IDPO"
  view.setUint32(4, 6, true);
  view.setFloat32(8, spanX / 255, true);
  view.setFloat32(12, spanY / 255, true);
  view.setFloat32(16, spanZ / 255, true);
  view.setFloat32(20, minX, true);
  view.setFloat32(24, minY, true);
  view.setFloat32(28, minZ, true);
  view.setFloat32(32, Math.hypot(spanX, spanY, spanZ), true);
  view.setUint32(48, 1, true);
  view.setUint32(52, skinW, true);
  view.setUint32(56, skinH, true);
  view.setUint32(60, numVerts, true);
  view.setUint32(64, numTris, true);
  view.setUint32(68, 1, true);
  view.setFloat32(80, 1.0, true);

  let p = 84;
  view.setUint32(p, 0, true);
  p += 4;
  // Crisp 128x128 machined gunmetal / bronze clamp / walnut stock skin
  for (let y = 0; y < skinH; y++) {
    for (let x = 0; x < skinW; x++) {
      let col = 6 + (((x * 17) ^ (y * 31)) & 1);
      if (y < 48) {
        // Brushed steel rocket tube: top-lit (small y) -> mid side -> shadowed belly
        if (y <= 16) col = 10 + ((x & 3) === 0 ? 2 : (x & 1));
        else if (y <= 32) col = 7 + ((x + y) & 1);
        else col = 5 + ((x ^ y) & 1);
        if (x > 116) col = 3; // Dark recessed muzzle bore
      } else if (y < 68) {
        // Dark ribbed sighting rail
        col = (x & 3) === 0 ? 4 : 8;
      } else if (y < 98) {
        if (x >= 92) {
          // Bright brass front sight bead
          col = 109;
        } else {
          // Hammered bronze breech & barrel clamp with rivets
          const rivet = (y === 76 || y === 92) && (x & 7) === 4;
          col = rivet ? 110 : y < 82 ? 91 : 85 + ((x ^ y) & 1);
        }
      } else {
        // Dark checkered walnut wood stock
        const grain = ((x + (y >> 1)) & 3) === 0 ? 22 : 25;
        col = grain + ((x ^ y) & 1);
      }
      u8[p + y * skinW + x] = col;
    }
  }
  p += skinBytes;

  for (const v of rawVerts) {
    view.setUint32(p, 0, true);
    view.setUint32(p + 4, v.u, true);
    view.setUint32(p + 8, v.v, true);
    p += 12;
  }

  for (const [a, b, c] of rawTris) {
    view.setUint32(p, 1, true);
    view.setUint32(p + 4, a, true);
    view.setUint32(p + 8, b, true);
    view.setUint32(p + 12, c, true);
    p += 16;
  }

  view.setUint32(p, 0, true);
  p += 4;
  u8[p] = 0; u8[p + 1] = 0; u8[p + 2] = 0; u8[p + 3] = 0;
  u8[p + 4] = 255; u8[p + 5] = 255; u8[p + 6] = 255; u8[p + 7] = 0;
  u8[p + 8] = 105; u8[p + 9] = 100; u8[p + 10] = 108; u8[p + 11] = 101;
  p += 24;

  for (const v of rawVerts) {
    u8[p] = Math.max(0, Math.min(255, Math.round(((v.x - minX) / spanX) * 255)));
    u8[p + 1] = Math.max(0, Math.min(255, Math.round(((v.y - minY) / spanY) * 255)));
    u8[p + 2] = Math.max(0, Math.min(255, Math.round(((v.z - minZ) / spanZ) * 255)));
    u8[p + 3] = v.ni;
    p += 4;
  }

  return buf;
}

let cachedBaseVfs: Record<string, ArrayBuffer> | null = null;

/**
 * Returns the static clean-room Quake 1 VFS files (cached across BSP rebuilds).
 */
export function buildQuakeBaseVfs(): Record<string, ArrayBuffer> {
  if (cachedBaseVfs) return cachedBaseVfs;

  const palette = buildQuakeStylePalette();
  const colormap = buildQuakeColormap(palette);

  const wadEntries: Array<{ name: string; type: number; data: ArrayBuffer }> = [];
  wadEntries.push({ name: 'CONCHARS', type: 0x40, data: buildConchars() });

  // Status bar numbers
  for (let i = 0; i < 10; i++) {
    wadEntries.push({ name: `NUM_${i}`, type: 0x42, data: buildNumPic(String(i), false) });
    wadEntries.push({ name: `ANUM_${i}`, type: 0x42, data: buildNumPic(String(i), true) });
  }
  wadEntries.push({ name: 'NUM_MINUS', type: 0x42, data: buildNumPic('-', false) });
  wadEntries.push({ name: 'ANUM_MINUS', type: 0x42, data: buildNumPic('-', true) });
  wadEntries.push({ name: 'NUM_COLON', type: 0x42, data: buildNumPic(':', false) });
  wadEntries.push({ name: 'NUM_SLASH', type: 0x42, data: buildNumPic('/', false) });

  // Weapons (3 states: normal, selected, flash 1..5)
  const weaponNames = ['SHOTGUN', 'SSHOTGUN', 'NAILGUN', 'SNAILGUN', 'RLAUNCH', 'SRLAUNCH', 'LIGHTNG'];
  for (let i = 0; i < weaponNames.length; i++) {
    const wn = weaponNames[i];
    wadEntries.push({ name: `INV_${wn}`, type: 0x42, data: buildWeaponTilePic(i, false) });
    wadEntries.push({ name: `INV2_${wn}`, type: 0x42, data: buildWeaponTilePic(i, i === 5) });
    for (let f = 1; f <= 5; f++) {
      wadEntries.push({ name: `INVA${f}_${wn}`, type: 0x42, data: buildWeaponTilePic(i, true) });
    }
  }

  // Ammo, armor, keys, powerups, sigils
  wadEntries.push({ name: 'SB_SHELLS', type: 0x42, data: buildStatusGlyphPic('SHELLS') });
  wadEntries.push({ name: 'SB_NAILS', type: 0x42, data: buildStatusGlyphPic('NAILS') });
  wadEntries.push({ name: 'SB_ROCKET', type: 0x42, data: buildStatusGlyphPic('ROCKET') });
  wadEntries.push({ name: 'SB_CELLS', type: 0x42, data: buildStatusGlyphPic('CELLS') });

  wadEntries.push({ name: 'SB_ARMOR1', type: 0x42, data: buildStatusGlyphPic('ARMOR1') });
  wadEntries.push({ name: 'SB_ARMOR2', type: 0x42, data: buildStatusGlyphPic('ARMOR2') });
  wadEntries.push({ name: 'SB_ARMOR3', type: 0x42, data: buildStatusGlyphPic('ARMOR3') });

  for (const name of ['SB_KEY1', 'SB_KEY2', 'SB_INVIS', 'SB_INVULN', 'SB_SUIT', 'SB_QUAD']) {
    wadEntries.push({ name, type: 0x42, data: buildIconPic(16, 16, 104, 198, '') });
  }
  for (let s = 1; s <= 4; s++) {
    wadEntries.push({ name: `SB_SIGIL${s}`, type: 0x42, data: buildIconPic(8, 16, 106, 200, '') });
  }

  // Faces
  for (let i = 1; i <= 5; i++) {
    wadEntries.push({ name: `FACE${i}`, type: 0x42, data: buildFacePic(i, false) });
    wadEntries.push({ name: `FACE_P${i}`, type: 0x42, data: buildFacePic(i, true) });
  }
  for (const fn of ['FACE_INVIS', 'FACE_INVUL2', 'FACE_INV2', 'FACE_QUAD']) {
    wadEntries.push({ name: fn, type: 0x42, data: buildFacePic(1, false) });
  }

  // Bars & utility icons
  wadEntries.push({ name: 'SBAR', type: 0x42, data: buildStatusBar() });
  wadEntries.push({ name: 'IBAR', type: 0x42, data: buildInventoryBar() });
  wadEntries.push({ name: 'SCOREBAR', type: 0x42, data: buildStatusBar() });
  wadEntries.push({ name: 'DISC', type: 0x42, data: buildIconPic(24, 24, 104, 198, 'IO') });
  wadEntries.push({ name: 'NET', type: 0x42, data: buildIconPic(24, 24, 22, 114, 'NET') });
  wadEntries.push({ name: 'TURTLE', type: 0x42, data: buildIconPic(24, 24, 52, 60, 'FPS') });
  wadEntries.push({
    name: 'BACKTILE',
    type: 0x42,
    data: makeQpic(64, 64, (x, y) => {
      const bx = x & 31;
      const by = y & 31;
      if (bx === 0 || by === 0) return 16;
      if (bx === 1 || by === 1) return 22;
      const rivet = (bx === 4 || bx === 28) && (by === 4 || by === 28);
      if (rivet) return 25;
      return 17 + (((x * 13) ^ (y * 29)) & 1);
    }),
  });

  const wadBuf = buildWad2(wadEntries);

  // Console backdrop (320x200)
  const conback = makeQpic(320, 200, (x, y) => {
    const border = x < 4 || y < 4 || x >= 316 || y >= 196;
    if (border) return 104;
    const brick = (y & 15) === 0 || ((x + ((y >> 4) & 1) * 16) & 31) === 0;
    if (brick) return 17;
    const n = ((x * 31) ^ (y * 17)) & 3;
    return 19 + n;
  });
  drawTextInQpic(conback, 'BITMAPS.APP // QUAKE 1', 26, 22, 2, 198, 2);
  drawTextInQpic(conback, 'REAL OSM + USGS 3DEP BSP', 42, 46, 1, 118, 2);

  const makeBannerPic = (w: number, h: number, title: string): ArrayBuffer => {
    const pic = makeQpic(w, h, (x, y) => {
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return 112;
      return 20 + (((x ^ y) & 3) > 1 ? 1 : 0);
    });
    drawTextInQpic(pic, title, 8, Math.max(4, (h - 7) >> 1), 1, 198, 2);
    return pic;
  };

  const makeBoxTile = (w: number, h: number): ArrayBuffer =>
    makeQpic(w, h, (x, y) => (x === 0 || y === 0 || x === w - 1 || y === h - 1 ? 112 : 20));

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return copy.buffer;
}

  const vfs: Record<string, ArrayBuffer> = {
    'gfx/palette.lmp': toArrayBuffer(palette),
    'gfx/colormap.lmp': toArrayBuffer(colormap),
    'gfx/conback.lmp': conback,
    'gfx.wad': wadBuf,
    'progs.dat': buildCleanRoomProgsDat(),
    'progs/player.mdl': buildBoxMdl(
      [-12, -12, -24],
      [24, 24, 52],
      (x, y) => (y < 10 ? 104 : ((x ^ y) & 4) ? 24 : 21)
    ),
    'progs/v_rock2.mdl': buildRocketLauncherMdl(),
    'gfx/loading.lmp': makeBannerPic(128, 24, 'LOADING BSP'),
    'gfx/pause.lmp': makeBannerPic(96, 24, 'PAUSED'),
    'gfx/ranking.lmp': makeBannerPic(128, 24, 'RANKING'),
    'gfx/complete.lmp': makeBannerPic(128, 24, 'COMPLETE'),
    'gfx/inter.lmp': makeBannerPic(128, 24, 'INTERMISSION'),
    'gfx/finale.lmp': makeBannerPic(128, 24, 'FINALE'),
    'gfx/qplaque.lmp': makeBannerPic(32, 128, 'Q1'),
    'gfx/ttl_main.lmp': makeBannerPic(160, 24, 'BITMAPS QUAKE'),
    'gfx/mainmenu.lmp': makeBannerPic(160, 96, 'USE ESC TO PLAY'),
    'gfx/ttl_sgl.lmp': makeBannerPic(160, 24, 'SINGLE PLAYER'),
    'gfx/sp_menu.lmp': makeBannerPic(160, 64, 'LIVE OSM MAP'),
    'gfx/p_load.lmp': makeBannerPic(96, 24, 'LOAD'),
    'gfx/p_save.lmp': makeBannerPic(96, 24, 'SAVE'),
    'gfx/p_multi.lmp': makeBannerPic(128, 24, 'MULTIPLAYER'),
    'gfx/p_option.lmp': makeBannerPic(128, 24, 'OPTIONS'),
    'gfx/ttl_cstm.lmp': makeBannerPic(128, 24, 'CUSTOMIZE'),
    'gfx/bigbox.lmp': makeBoxTile(64, 64),
    'gfx/menuplyr.lmp': makeBoxTile(64, 64),
    'gfx/box_tl.lmp': makeBoxTile(8, 8),
    'gfx/box_ml.lmp': makeBoxTile(8, 8),
    'gfx/box_bl.lmp': makeBoxTile(8, 8),
    'gfx/box_tm.lmp': makeBoxTile(8, 8),
    'gfx/box_mm.lmp': makeBoxTile(8, 8),
    'gfx/box_mm2.lmp': makeBoxTile(8, 8),
    'gfx/box_bm.lmp': makeBoxTile(8, 8),
    'gfx/box_tr.lmp': makeBoxTile(8, 8),
    'gfx/box_mr.lmp': makeBoxTile(8, 8),
    'gfx/box_br.lmp': makeBoxTile(8, 8),
    'quake.rc': stringToBuffer(
      [
        'unbindall',
        'bind w +forward',
        'bind s +back',
        'bind a +moveleft',
        'bind d +moveright',
        'bind UPARROW +forward',
        'bind DOWNARROW +back',
        'bind LEFTARROW +left',
        'bind RIGHTARROW +right',
        'bind SPACE +jump',
        'bind SHIFT +speed',
        'bind CTRL +movedown',
        'bind e +moveup',
        'bind MOUSE1 +attack',
        'bind MOUSE2 +jump',
        'bind n noclip',
        'bind ` toggleconsole',
        'bind ~ toggleconsole',
        'bind ESCAPE togglemenu',
        '+mlook',
        'cl_forwardspeed 360',
        'cl_backspeed 320',
        'cl_sidespeed 350',
        'sv_maxspeed 360',
        'sv_gravity 780',
        'sensitivity 4.5',
        'crosshair 1',
        'fov 90',
        'viewsize 100',
        'r_novis 1',
        'gl_texturemode GL_NEAREST_MIPMAP_LINEAR',
        'map bitmaps',
        '',
      ].join('\n')
    ),
  };

  for (let i = 1; i <= 6; i++) {
    vfs[`gfx/menudot${i}.lmp`] = buildIconPic(16, 16, 102, 198, '>');
  }
  for (let i = 0; i <= 5; i++) {
    vfs[`gfx/help${i}.lmp`] = makeBannerPic(220, 120, 'WASD MOVE SPACE JUMP');
  }

  cachedBaseVfs = vfs;
  return vfs;
}
