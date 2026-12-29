/**
 * Authentic 1996 id Software Quake 1 style pixel-art HUD renderer (320x24 SBAR).
 * Shared by both QuakeFPSMode (direct nearest-neighbor WebGL/2D canvas) and
 * WebQuakeMode (compiled into WAD2 lumps: SBAR, BACKTILE, FACE1..5, NUM_0..9, SB_ARMOR1..3).
 */

import type { ProceduralTexture } from './quakeTextures';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function hash2(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/**
 * Heavy 1996 id Software carved gothic-industrial 18x20 numeral bitmaps
 * (centered inside 24x24 sprites with top-left ivory bevel, weathered bronze pitting,
 * and deep 2px iron drop shadow).
 */
const QUAKE_BIG_GLYPHS: Record<string, readonly string[]> = {
  '0': [
    '....##########....',
    '..##############..',
    '.################.',
    '.#####......#####.',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '.#####......#####.',
    '.################.',
    '..##############..',
    '....##########....',
  ],
  '1': [
    '.......#####......',
    '.....#######......',
    '...#########......',
    '..##########......',
    '..####.#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.......#####......',
    '.....#########....',
    '...#############..',
    '...#############..',
    '...#############..',
  ],
  '2': [
    '...############...',
    '.################.',
    '##################',
    '#####........#####',
    '####..........####',
    '.............#####',
    '............######',
    '..........#######.',
    '........########..',
    '......########....',
    '....########......',
    '..########........',
    '.#######..........',
    '######............',
    '#####.............',
    '#####.............',
    '##################',
    '##################',
    '##################',
    '##################',
  ],
  '3': [
    '..##############..',
    '.################.',
    '##################',
    '####.........#####',
    '.............#####',
    '............######',
    '..........#######.',
    '......##########..',
    '......###########.',
    '......###########.',
    '...........#######',
    '.............#####',
    '.............#####',
    '.............#####',
    '####.........#####',
    '#####.......######',
    '##################',
    '.################.',
    '..##############..',
    '....##########....',
  ],
  '4': [
    '..........######..',
    '.........#######..',
    '........########..',
    '.......#########..',
    '......##########..',
    '.....#####.#####..',
    '....#####..#####..',
    '...#####...#####..',
    '..#####....#####..',
    '.#####.....#####..',
    '##################',
    '##################',
    '##################',
    '##################',
    '...........#####..',
    '...........#####..',
    '...........#####..',
    '.........#########',
    '.........#########',
    '.........#########',
  ],
  '5': [
    '.################.',
    '.################.',
    '.################.',
    '.#####............',
    '.#####............',
    '.#####............',
    '.#############....',
    '.###############..',
    '.################.',
    '............######',
    '.............#####',
    '.............#####',
    '.............#####',
    '.............#####',
    '####.........#####',
    '#####.......######',
    '##################',
    '.################.',
    '..##############..',
    '....##########....',
  ],
  '6': [
    '.....###########..',
    '...##############.',
    '..###############.',
    '.######...........',
    '#####.............',
    '#####.............',
    '#####.............',
    '###############...',
    '#################.',
    '##################',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '.#####......#####.',
    '.################.',
    '..##############..',
    '....##########....',
  ],
  '7': [
    '##################',
    '##################',
    '##################',
    '####........######',
    '...........######.',
    '..........######..',
    '.........######...',
    '........######....',
    '.......######.....',
    '......######......',
    '......#####.......',
    '.....######.......',
    '.....#####........',
    '....######........',
    '....#####.........',
    '....#####.........',
    '....#####.........',
    '....#####.........',
    '....#####.........',
    '....#####.........',
  ],
  '8': [
    '...############...',
    '.################.',
    '##################',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '.#####......#####.',
    '..##############..',
    '...############...',
    '..##############..',
    '.#####......#####.',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '##################',
    '.################.',
    '...############...',
  ],
  '9': [
    '....##########....',
    '..##############..',
    '.################.',
    '.#####......#####.',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '##################',
    '.#################',
    '...###############',
    '.............#####',
    '.............#####',
    '.............#####',
    '............######',
    '..###############.',
    '..##############..',
    '...############...',
    '.....########.....',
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
    '.################.',
    '.################.',
    '..##############..',
    '..................',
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
    '..................',
    '......######......',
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
    '......######......',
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
    '#####.............',
    '####..............',
    '..................',
    '..................',
    '..................',
    '..................',
    '..................',
  ],
};

/**
 * Renders an authentic 24x24 carved stone/bronze Quake 1 numeral into an RGBA buffer
 * (alpha=0 for transparent background pixels).
 */
export function renderQuakeBigCharRgba(char: string, altRed = false): Uint8Array {
  const out = new Uint8Array(24 * 24 * 4);
  const rows = QUAKE_BIG_GLYPHS[char] ?? QUAKE_BIG_GLYPHS['0'];
  const ox = 3;
  const oy = 2;

  const isOn = (r: number, c: number) =>
    r >= 0 && r < rows.length && c >= 0 && c < 18 && rows[r][c] === '#';

  const setPx = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || x >= 24 || y < 0 || y >= 24) return;
    const o = (y * 24 + x) << 2;
    out[o] = clampByte(r);
    out[o + 1] = clampByte(g);
    out[o + 2] = clampByte(b);
    out[o + 3] = a;
  };

  // Pass 1: Heavy 2px forged dark drop-shadow + 1px dark rim
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < 18; c++) {
      if (!isOn(r, c)) continue;
      setPx(ox + c + 2, oy + r + 2, 10, 7, 5, 235);
      setPx(ox + c + 1, oy + r + 2, 12, 8, 6, 220);
      setPx(ox + c + 2, oy + r + 1, 12, 8, 6, 220);
      setPx(ox + c + 1, oy + r + 1, 20, 13, 9, 255);
      if (!isOn(r - 1, c)) setPx(ox + c, oy + r - 1, 18, 12, 8, 220);
      if (!isOn(r, c - 1)) setPx(ox + c - 1, oy + r, 18, 12, 8, 220);
    }
  }

  // Pass 2: Carved hammered stone/ivory-bronze (or crimson-blood damaged) beveled numeral body
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < 18; c++) {
      if (!isOn(r, c)) continue;
      const top = !isOn(r - 1, c);
      const left = !isOn(r, c - 1);
      const bot = !isOn(r + 1, c);
      const right = !isOn(r, c + 1);
      const innerTop = !top && !isOn(r - 2, c);
      const pit = (hash2(c + char.charCodeAt(0) * 7, r, 91) - 0.5) * 28;
      const vGrad = 1.12 - (r / rows.length) * 0.34;

      let cr: number, cg: number, cb: number;
      if (altRed) {
        if (top || left) {
          cr = 250 + pit * 0.4; cg = 132 + pit * 0.3; cb = 74;
        } else if (bot || right) {
          cr = 92 + pit * 0.3; cg = 18; cb = 12;
        } else {
          cr = (204 * vGrad) + pit;
          cg = (46 * vGrad) + pit * 0.4;
          cb = (28 * vGrad) + pit * 0.3;
        }
      } else {
        // Authentic 1996 Quake 1 weathered bone-ivory & tarnished bronze numerals
        if (top && left) {
          cr = 248; cg = 232; cb = 186;
        } else if (top || left) {
          cr = 232 + pit * 0.4; cg = 204 + pit * 0.35; cb = 148 + pit * 0.25;
        } else if (bot && right) {
          cr = 58; cg = 38; cb = 20;
        } else if (bot || right) {
          cr = 94 + pit * 0.3; cg = 64 + pit * 0.25; cb = 34 + pit * 0.2;
        } else if (innerTop) {
          cr = 212 + pit * 0.5; cg = 178 + pit * 0.4; cb = 118 + pit * 0.3;
        } else {
          cr = (188 * vGrad) + pit;
          cg = (146 * vGrad) + pit * 0.85;
          cb = (92 * vGrad) + pit * 0.6;
        }
      }
      setPx(ox + c, oy + r, cr, cg, cb, 255);
    }
  }
  return out;
}

/**
 * Gritty chiaroscuro 24x24 Quake 1 Marine / Ranger portrait template (Adrian Carmack style):
 * Dramatic side-lighting from upper-left, heavy shadowed steel helmet brow, fierce narrow eyes
 * inside dark brow sockets, sculpted cheekbone, weathered jaw shadow, stern clenched mouth.
 *
 * Palette legend:
 *   '.' = dark pitted portrait well background
 *   'H' = sunlit helmet highlight   'h' = helmet olive-steel mid   'd' = helmet deep shadow   'v' = helmet brow visor rim
 *   'R' = central metallic helmet crest highlight
 *   'S' = bright sunlit left cheek/nose highlight   's' = weathered warm mid skin   't' = mid-dark skin shade   'u' = deep jaw/right-cheek shadow
 *   'K' = deep black brow/eye socket shadow   'E' = fierce eye glint/iris
 *   'N' = nose underside shadow   'M' = stern mouth shadow   'L' = lower lip highlight   'B' = neck/collar armor shadow
 */
const RANGER_FACE_GRID: readonly string[] = [
  '........................',
  '.......ddhhhhdd.........',
  '.....dhHHHhhhhddd.......',
  '....dhHHHHhhhhdddd......',
  '...dhHHHhhhhhhddddd.....',
  '...dhhHHhhhhhhddddd.....',
  '..ddhhhhhhhhhhdddddd....',
  '..dvvvvvvVVvvvvvvvvd....',
  '..dKKKKKKKKKKKKKKKKd....',
  '..dKKKttKKKKKKKttKKd....',
  '..dKKKtEKKSSKKEuKKKd....',
  '..dhKSSssKSSKKtuuKdd....',
  '..dhKSSsstSSKttuuKdd....',
  '..ddKSSssstNttuuudB.....',
  '...dKtSSssNNttuuudB.....',
  '...ddtsssNNsttuuud......',
  '....dtsssMMMMMuudd......',
  '....duussstLLtuud.......',
  '.....duutstttuud........',
  '......dBuuuuuuB.........',
  '.....BBBdBBBBdBBB.......',
  '....BBBBBBBBBBBBBB......',
  '........................',
  '........................',
];

const RANGER_PALETTE: Record<string, readonly [number, number, number]> = {
  H: [122, 126, 92],  // Sunlit battered olive-steel helmet dome catch-light
  h: [78, 82, 56],    // Helmet weathered olive-steel midtone
  d: [38, 40, 28],    // Helmet deep shadow
  R: [148, 150, 120], // Subtle helmet highlight
  v: [110, 92, 58],   // Worn tarnished bronze brow visor
  V: [148, 126, 82],  // Brow visor glint
  K: [14, 10, 8],     // Deep overhanging brow / eye socket shadow
  S: [192, 146, 108], // Sunlit left cheekbone / nose bridge
  s: [152, 108, 76],  // Weathered Quake marine skin mid
  t: [110, 76, 52],   // Shaded face plane & stubble
  u: [68, 44, 30],    // Deep right-jaw chiaroscuro shadow
  N: [54, 34, 22],    // Nose shadow / furrow
  M: [30, 18, 14],    // Grim clenched mouth line
  L: [132, 92, 66],   // Lower lip catch-light
  E: [184, 174, 152], // Fierce narrow eye glint inside shadowed socket
  B: [30, 24, 18],    // Dark armored collar & neck recess
};

/**
 * Renders a gritty 24x24 Adrian Carmack-style chiaroscuro Quake 1 Ranger portrait.
 * Supports subtle eye glance (`lookDir`), axe-chop snarl (`grimace`), injury (`damage` 0..4), and `pain`.
 */
export function renderQuakeRangerFaceRgba(opts: {
  lookDir?: -1 | 0 | 1;
  grimace?: boolean;
  pain?: boolean;
  damage?: number;
} = {}): Uint8Array {
  const { lookDir = 0, grimace = false, pain = false, damage = 0 } = opts;
  const out = new Uint8Array(24 * 24 * 4);

  for (let y = 0; y < 24; y++) {
    const row = RANGER_FACE_GRID[y];
    for (let x = 0; x < 24; x++) {
      const o = (y * 24 + x) << 2;
      // Crisp beveled bronze portrait frame border
      if (x === 0 || y === 0 || x === 23 || y === 23) {
        out[o] = 16; out[o + 1] = 11; out[o + 2] = 8; out[o + 3] = 255;
        continue;
      }
      if (x === 1 || y === 1) {
        out[o] = 136; out[o + 1] = 102; out[o + 2] = 62; out[o + 3] = 255;
        continue;
      }
      if (x === 22 || y === 22) {
        out[o] = 34; out[o + 1] = 24; out[o + 2] = 16; out[o + 3] = 255;
        continue;
      }

      let ch = row[x];
      // Shift fierce eye glint symmetrically left/right inside the shadowed eye sockets
      if (y === 10) {
        if (ch === 'E') ch = 'K';
        const leftPupilX = 7 + lookDir;
        const rightPupilX = 15 + lookDir;
        if (x === leftPupilX || x === rightPupilX) ch = 'E';
      }

      // Battle snarl / gritted teeth during axe chop swing!
      if (grimace && y === 16 && x >= 9 && x <= 14) {
        const tooth = (x & 1) === 0;
        out[o] = tooth ? 214 : 46;
        out[o + 1] = tooth ? 196 : 24;
        out[o + 2] = tooth ? 156 : 18;
        out[o + 3] = 255;
        continue;
      }

      if (ch === '.') {
        // Dark pitted forged-iron recessed backdrop
        const g = (hash2(x, y, 41) - 0.5) * 14;
        out[o] = clampByte(24 + g);
        out[o + 1] = clampByte(18 + g * 0.8);
        out[o + 2] = clampByte(14 + g * 0.7);
        out[o + 3] = 255;
        continue;
      }

      let [r, g, b] = RANGER_PALETTE[ch] ?? [40, 30, 22];
      const grit = (hash2(x, y, 63) - 0.5) * 14;
      r += grit;
      g += grit * 0.9;
      b += grit * 0.8;

      // Progressive battle scratches / dried blood streaks at low health
      if (damage >= 1 && ((x === 7 && y >= 12 && y <= 15) || (damage >= 2 && x === 14 && y >= 11 && y <= 15))) {
        r = 128; g = 24; b = 18;
      }
      if (damage >= 3 && y === 17 && x >= 11 && x <= 13) {
        r = 148; g = 22; b = 16;
      }

      // Pain flash shifts skin toward fierce crimson
      if (pain && (ch === 'S' || ch === 's' || ch === 't' || ch === 'u' || ch === 'E')) {
        r = Math.min(255, r * 1.25 + 48);
        g *= 0.55;
        b *= 0.45;
      }

      out[o] = clampByte(r);
      out[o + 1] = clampByte(g);
      out[o + 2] = clampByte(b);
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Gritty 24x24 Quake 1 Medieval Armored Breastplate / Cuirass sprite (`SB_ARMOR1..3`).
 * Broad flanged shoulder pauldrons, V-neck gorget, sculpted pectoral plates,
 * central riveted sternum ridge, and tapered armored waist.
 */
const ARMOR_GRID: readonly string[] = [
  '........................',
  '........................',
  '....ddd..........ddd....',
  '...dHHhd........dhhdk...',
  '..dHHHHhd......dhhdddk..',
  '..dHHHhhhddddddhhhdddk..',
  '..dHHhHHHHhsshhhhdddk...',
  '...dHhHHHHhsshhhhddk....',
  '...dHhHHhhhsshhhdddk....',
  '....dHHhhhhsshhhddk.....',
  '....dHHhHHhsshhdddk.....',
  '....dHHhhhhsshhhddk.....',
  '.....dHHhhhsshhddk......',
  '.....dHddddssddddk......',
  '.....dHHhhhsshhddk......',
  '.....dHHhhhhhhhddk......',
  '......dHHhhhhhddk.......',
  '.......dHHhhhddk........',
  '........dHHhddk.........',
  '.........ddddk..........',
  '........................',
  '........................',
  '........................',
  '........................',
];

export function renderQuakeArmorIconRgba(tier: 0 | 1 | 2 = 1): Uint8Array {
  const out = new Uint8Array(24 * 24 * 4);
  const tones: Record<0 | 1 | 2, { H: [number, number, number]; h: [number, number, number]; d: [number, number, number] }> = {
    0: { H: [128, 164, 96], h: [76, 108, 56], d: [34, 52, 26] },  // Green armor
    1: { H: [224, 188, 96], h: [158, 120, 48], d: [72, 50, 20] }, // Yellow/Bronze armor (iconic 100!)
    2: { H: [212, 86, 62], h: [148, 42, 30], d: [68, 18, 14] },   // Red heavy armor
  };
  const pal = tones[tier];

  for (let y = 0; y < 24; y++) {
    const row = ARMOR_GRID[y];
    for (let x = 0; x < 24; x++) {
      const ch = row[x];
      const o = (y * 24 + x) << 2;
      if (ch === '.') {
        // Dark forged-iron well backdrop inside the 2..21 interior so icon reads sharply
        if (x >= 2 && x <= 21 && y >= 2 && y <= 21) {
          const g = (hash2(x, y, 103) - 0.5) * 10;
          out[o] = clampByte(22 + g);
          out[o + 1] = clampByte(17 + g * 0.85);
          out[o + 2] = clampByte(13 + g * 0.7);
          out[o + 3] = 255;
        }
        continue;
      }
      const grit = (hash2(x, y, 109) - 0.5) * 18;
      let r = 20, g = 14, b = 10;
      if (ch === 'H') [r, g, b] = pal.H;
      else if (ch === 'h') [r, g, b] = pal.h;
      else if (ch === 'd') [r, g, b] = pal.d;
      else if (ch === 's') [r, g, b] = [184, 174, 152]; // Steel sternum ridge
      else if (ch === 'B') [r, g, b] = [44, 32, 20];    // Dark leather belt
      else if (ch === 'G') [r, g, b] = [212, 168, 86];  // Brass buckle
      else if (ch === 'k') [r, g, b] = [12, 8, 6];      // Drop shadow
      out[o] = clampByte(r + grit);
      out[o + 1] = clampByte(g + grit * 0.9);
      out[o + 2] = clampByte(b + grit * 0.8);
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Gritty 24x24 hammered bronze Quake 1 Compass / Navigation Dial emblem for the right SBAR bay.
 */
const COMPASS_ICON_GRID: readonly string[] = [
  '........................',
  '........................',
  '........dddddd..........',
  '......ddHHHHHHdd........',
  '.....dHHh....hHHd.......',
  '....dHH..RRRR..HHd......',
  '...dHH...RRRR...HHd.....',
  '...dH....RRRR....Hd.....',
  '..dHH.....RR.....HHd....',
  '..dH..s...RR...s..Hd....',
  '..dH.ss..gGGg..ss.Hd....',
  '..dH.ss..GggG..ss.Hd....',
  '..dH..s...ss...s..Hd....',
  '..dHH.....ss.....HHd....',
  '...dH.....ss.....Hd.....',
  '...dHH....ss....HHd.....',
  '....dHH...ss...HHd......',
  '.....dHHh....hHHd.......',
  '......ddhhhhhhdd........',
  '........dddddd..........',
  '........................',
  '........................',
  '........................',
  '........................',
];

export function renderQuakeCompassIconRgba(): Uint8Array {
  const out = new Uint8Array(24 * 24 * 4);
  for (let y = 0; y < 24; y++) {
    const row = COMPASS_ICON_GRID[y];
    for (let x = 0; x < 24; x++) {
      const o = (y * 24 + x) << 2;
      const ch = row[x];
      if (ch === '.') {
        if (x >= 2 && x <= 21 && y >= 2 && y <= 21) {
          const g = (hash2(x, y, 131) - 0.5) * 10;
          out[o] = clampByte(22 + g);
          out[o + 1] = clampByte(17 + g * 0.85);
          out[o + 2] = clampByte(13 + g * 0.7);
          out[o + 3] = 255;
        }
        continue;
      }
      const grit = (hash2(x, y, 137) - 0.5) * 16;
      let r = 14, g = 10, b = 8;
      if (ch === 'H') [r, g, b] = [208, 168, 92];      // Hammered bronze bezel highlight
      else if (ch === 'h') [r, g, b] = [138, 102, 52]; // Bronze midtone
      else if (ch === 'd') [r, g, b] = [62, 42, 22];   // Dark forged bezel edge
      else if (ch === 'R') [r, g, b] = [214, 72, 46];  // Crimson North needle
      else if (ch === 's') [r, g, b] = [166, 158, 138];// Bone/iron South-East-West needles
      else if (ch === 'G') [r, g, b] = [232, 206, 138];// Center brass pin highlight
      else if (ch === 'g') [r, g, b] = [128, 96, 48];  // Center brass pin ring
      out[o] = clampByte(r + grit);
      out[o + 1] = clampByte(g + grit * 0.9);
      out[o + 2] = clampByte(b + grit * 0.8);
      out[o + 3] = 255;
    }
  }
  return out;
}

// Compact 5x7 uppercase bitmap glyphs for authentic Quake 8x8 copper-bronze CONCHARS telemetry
const CON_5X7: Record<string, readonly number[]> = {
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
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  ':': [0x00, 0x0c, 0x0c, 0x00, 0x0c, 0x0c, 0x00],
  '°': [0x06, 0x09, 0x06, 0x00, 0x00, 0x00, 0x00],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

function blitRgba(
  dst: Uint8Array | Uint8ClampedArray,
  dstW: number,
  dstH: number,
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number
): void {
  for (let y = 0; y < srcH; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dstH) continue;
    for (let x = 0; x < srcW; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dstW) continue;
      const si = (y * srcW + x) << 2;
      const a = src[si + 3];
      if (a === 0) continue;
      const di = (ty * dstW + tx) << 2;
      if (a >= 250) {
        dst[di] = src[si];
        dst[di + 1] = src[si + 1];
        dst[di + 2] = src[si + 2];
        dst[di + 3] = 255;
      } else {
        const t = a / 255;
        dst[di] = clampByte(dst[di] * (1 - t) + src[si] * t);
        dst[di + 1] = clampByte(dst[di + 1] * (1 - t) + src[si + 1] * t);
        dst[di + 2] = clampByte(dst[di + 2] * (1 - t) + src[si + 2] * t);
        dst[di + 3] = 255;
      }
    }
  }
}

export function drawQuakeConTextRgba(
  dst: Uint8Array | Uint8ClampedArray,
  dstW: number,
  dstH: number,
  text: string,
  x0: number,
  y0: number,
  bronzeTint = true
): void {
  const up = text.toUpperCase();
  for (let ci = 0; ci < up.length; ci++) {
    const glyph = CON_5X7[up[ci]] ?? CON_5X7[' '];
    const gx = x0 + ci * 6;
    for (let r = 0; r < 7; r++) {
      const bits = glyph[r];
      for (let c = 0; c < 5; c++) {
        if ((bits & (1 << (4 - c))) === 0) continue;
        // 1px dark drop shadow
        const sx = gx + c + 1;
        const sy = y0 + r + 1;
        if (sx >= 0 && sx < dstW && sy >= 0 && sy < dstH) {
          const so = (sy * dstW + sx) << 2;
          dst[so] = 12; dst[so + 1] = 8; dst[so + 2] = 6; dst[so + 3] = 255;
        }
        const px = gx + c;
        const py = y0 + r;
        if (px >= 0 && px < dstW && py >= 0 && py < dstH) {
          const po = (py * dstW + px) << 2;
          const k = 1.08 - r * 0.06;
          if (bronzeTint) {
            dst[po] = clampByte(216 * k);
            dst[po + 1] = clampByte(168 * k);
            dst[po + 2] = clampByte(102 * k);
          } else {
            dst[po] = clampByte(188 * k);
            dst[po + 1] = clampByte(174 * k);
            dst[po + 2] = clampByte(148 * k);
          }
          dst[po + 3] = 255;
        }
      }
    }
  }
}

// Cached pre-rendered 24x24 glyphs for zero-allocation 60fps HUD updates
const cachedBigNums = new Map<string, Uint8Array>();
function getCachedBigNum(ch: string, altRed: boolean): Uint8Array {
  const key = `${altRed ? 'r' : 'n'}:${ch}`;
  let hit = cachedBigNums.get(key);
  if (!hit) {
    hit = renderQuakeBigCharRgba(ch, altRed);
    cachedBigNums.set(key, hit);
  }
  return hit;
}

const cachedArmorIcons = new Map<number, Uint8Array>();
function getCachedArmorIcon(tier: 0 | 1 | 2): Uint8Array {
  let hit = cachedArmorIcons.get(tier);
  if (!hit) {
    hit = renderQuakeArmorIconRgba(tier);
    cachedArmorIcons.set(tier, hit);
  }
  return hit;
}

let cachedCompassIcon: Uint8Array | null = null;
function getCachedCompassIcon(): Uint8Array {
  if (!cachedCompassIcon) cachedCompassIcon = renderQuakeCompassIconRgba();
  return cachedCompassIcon;
}

const cachedFaces = new Map<string, Uint8Array>();
function getCachedFace(lookDir: -1 | 0 | 1, grimace: boolean, pain: boolean, damage: number): Uint8Array {
  const key = `${lookDir}|${grimace ? 1 : 0}|${pain ? 1 : 0}|${damage}`;
  let hit = cachedFaces.get(key);
  if (!hit) {
    hit = renderQuakeRangerFaceRgba({ lookDir, grimace, pain, damage });
    cachedFaces.set(key, hit);
  }
  return hit;
}

/** Generates a fallback 320x24 Quake hammered-bronze SBAR when sbar_bg.png is still loading. */
export function buildFallbackSbarRgba(): Uint8Array {
  const w = 320;
  const h = 24;
  const out = new Uint8Array(w * h * 4);
  const bays = [[24, 96], [136, 208], [248, 318]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const g = (hash2(x, y, 223) - 0.5) * 22;
      let r = 82 + g, gr = 58 + g * 0.8, b = 36 + g * 0.6;
      for (const [x0, x1] of bays) {
        if (x >= x0 && x < x1 && y >= 2 && y <= 21) {
          if (y === 2 || x === x0) { r = 14; gr = 10; b = 8; }
          else if (y === 21 || x === x1 - 1) { r = 122; gr = 90; b = 54; }
          else { r = 24 + g * 0.3; gr = 18 + g * 0.25; b = 14 + g * 0.2; }
        }
      }
      if (y === 0) { r = 152; gr = 114; b = 68; }
      else if (y === 23) { r = 16; gr = 11; b = 8; }
      const i = (y * w + x) << 2;
      out[i] = clampByte(r); out[i + 1] = clampByte(gr); out[i + 2] = clampByte(b); out[i + 3] = 255;
    }
  }
  return out;
}

/** Generates a fallback 64x64 dark umber-stone Quake BACKTILE when sbar_backtile.png is loading. */
export function buildFallbackBacktileRgba(): Uint8Array {
  const w = 64;
  const h = 64;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const bx = x & 31;
      const by = y & 31;
      const g = (hash2(x, y, 251) - 0.5) * 18;
      let r = 46 + g, gr = 32 + g * 0.8, b = 22 + g * 0.6;
      if (bx === 0 || by === 0) { r = 18; gr = 12; b = 9; }
      else if (bx === 1 || by === 1) { r += 14; gr += 10; b += 6; }
      const i = (y * w + x) << 2;
      out[i] = clampByte(r); out[i + 1] = clampByte(gr); out[i + 2] = clampByte(b); out[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Composites the complete authentic 320x24 Quake 1 SBAR onto a 2D canvas context
 * (scaled up cleanly with CSS `image-rendering: pixelated` in QuakeFPSMode).
 */
export function renderQuakeStatusBarCanvas(
  ctx: CanvasRenderingContext2D,
  sbarBg: ProceduralTexture | null,
  stats: {
    armor: number;
    health: number;
    speedUps: number;
    elevM: number;
    heading: number;
    lookDir: -1 | 0 | 1;
    grimace: boolean;
    pain: boolean;
  }
): void {
  const w = 320;
  const h = 24;
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
  }
  const img = ctx.createImageData(w, h);
  const dst = img.data;

  if (sbarBg && sbarBg.width === w && sbarBg.height === h) {
    dst.set(sbarBg.rgba);
  } else {
    dst.set(buildFallbackSbarRgba());
  }

  const drawNumRightAligned = (xLeft: number, val: number, digits: number, altRed: boolean) => {
    const clamped = Math.max(-99, Math.min(999, Math.round(val)));
    const str = String(clamped);
    const startSlot = Math.max(0, digits - str.length);
    for (let i = 0; i < str.length && startSlot + i < digits; i++) {
      const sprite = getCachedBigNum(str[i], altRed);
      blitRgba(dst, w, h, sprite, 24, 24, xLeft + (startSlot + i) * 24, 0);
    }
  };

  // Left bay: Armor cuirass icon (0..23) + carved 24x24 Armor digits (24..95)
  const armorTier: 0 | 1 | 2 = stats.armor >= 150 ? 2 : stats.armor >= 75 ? 1 : 0;
  blitRgba(dst, w, h, getCachedArmorIcon(armorTier), 24, 24, 0, 0);
  drawNumRightAligned(24, stats.armor, 3, stats.armor <= 25);

  // Center bay: Gritty chiaroscuro Ranger portrait (112..135) + carved 24x24 Health digits (136..207)
  const damage = stats.health >= 80 ? 0 : stats.health >= 60 ? 1 : stats.health >= 40 ? 2 : stats.health >= 20 ? 3 : 4;
  blitRgba(dst, w, h, getCachedFace(stats.lookDir, stats.grimace, stats.pain, damage), 24, 24, 112, 0);
  drawNumRightAligned(136, stats.health, 3, stats.health <= 25);

  // Right bay: Hammered bronze compass dial (224..247) + carved 24x24 heading/speed readout (248..319)
  blitRgba(dst, w, h, getCachedCompassIcon(), 24, 24, 224, 0);
  const thirdVal = stats.speedUps >= 15 ? stats.speedUps : stats.heading;
  drawNumRightAligned(248, thirdVal, 3, false);

  ctx.putImageData(img, 0, 0);
}
