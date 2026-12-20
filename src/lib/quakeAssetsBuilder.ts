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

function buildNumPic(char: string, altRed: boolean): ArrayBuffer {
  // Use bright weathered sandstone (123) + parchment gold top highlight (205) for normal digits,
  // and fullbright crimson/amber (236 / 239) for low-health / low-ammo warning digits.
  const fg = altRed ? 236 : 123;
  const hi = altRed ? 239 : 205;
  const buf = makeQpic(24, 24, () => 255); // 255 = transparent
  drawGlyphInQpic(buf, char, 4, 2, 3, fg, 17);
  // Subtle top highlight pass for beveled metallic Quake HUD look
  const pix = new Uint8Array(buf, 8);
  for (let y = 2; y < 10; y++) {
    for (let x = 4; x < 20; x++) {
      if (pix[y * 24 + x] === fg) pix[y * 24 + x] = hi;
    }
  }
  return buf;
}

function buildFacePic(level: number, pain: boolean): ArrayBuffer {
  return makeQpic(24, 24, (x, y) => {
    if (x === 0 || y === 0 || x === 23 || y === 23) return 17;
    if (x === 1 || y === 1) return 26;
    const dx = x - 12;
    const dy = y - 12;
    const d2 = dx * dx + dy * dy;
    // Ranger medieval steel-bronze helmet + shaded face
    if (d2 <= 88) {
      if (y < 8) return pain ? 76 : 106 + ((x + y) & 3);
      if (y === 8 && Math.abs(dx) <= 7) return 110; // Helmet brow rim
      // Visor / eyes
      if (y >= 9 && y <= 13 && Math.abs(dx) <= 6) {
        if (Math.abs(dx) >= 2 && Math.abs(dx) <= 4 && y >= 10 && y <= 12) {
          return pain ? 236 : 231; // Glowing amber ranger eyes
        }
        return 17;
      }
      // Lower face / chin armor
      if (y >= 17 && Math.abs(dx) <= 4) {
        return level <= 2 ? 76 : 25;
      }
      return pain ? 75 : 122;
    }
    return 20 + ((x ^ y) & 3);
  });
}

function buildStatusBar(label?: string): ArrayBuffer {
  const buf = makeQpic(320, 24, (x, y) => {
    if (y === 0) return 108;
    if (y === 1) return 28;
    if (y === 23) return 16;
    const grain = (((x * 37) ^ (y * 91)) & 7) - 3;
    const rivet = (y === 3 || y === 20) && (x % 32 === 4 || x % 32 === 28);
    if (rivet) return 124;
    const panelEdge = x === 0 || x === 112 || x === 224 || x === 319;
    if (panelEdge) return 17;
    if (x === 1 || x === 113 || x === 225) return 27;
    return Math.max(19, Math.min(28, 22 + (grain >> 1)));
  });
  if (label) {
    drawTextInQpic(buf, label, 8, 8, 1, 124, 17);
  }
  return buf;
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
 * Builds a clean-room multi-part Quake 1 Alias MDL v6 ("IDPO") rocket launcher viewmodel:
 * - Tapered octagonal gunmetal barrel extending forward (+X) toward the crosshair
 * - Raised bronze clamp collars + muzzle lip + top iron sight fin
 * - Rear breech tucked cleanly below the lower viewport border (no flat rear cap blocking view)
 */
function buildRocketLauncherMdl(): ArrayBuffer {
  const skinW = 64;
  const skinH = 64;
  const skinBytes = skinW * skinH;

  // World-space vertex builder (+X forward, +Y left, +Z up)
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
    // WebQuake uses gl.cullFace(gl.FRONT), so visible faces use CW winding: dot((v1-v0)x(v2-v0), out) < 0
    if (cx * outX + cy * outY + cz * outZ > 0) {
      rawTris.push([a, c, b]);
    } else {
      rawTris.push([a, b, c]);
    }
  };

  // Octagonal segmented launcher barrel profile along +X:
  // [x, centerZ, radiusY, radiusZ, texU]
  const rings: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [2.0, -11.4, 3.0, 3.0, 2],    // 0: rear breech (below screen bottom)
    [10.0, -10.4, 2.75, 2.75, 14], // 1: breech taper
    [11.5, -10.2, 3.05, 3.05, 20], // 2: rear bronze band
    [14.2, -9.9, 3.05, 3.05, 28],  // 3: rear bronze band end
    [15.2, -9.8, 2.35, 2.35, 32],  // 4: main barrel shaft
    [23.5, -9.1, 2.25, 2.25, 44],  // 5: mid barrel
    [24.5, -9.0, 2.65, 2.65, 49],  // 6: front bronze collar
    [27.2, -8.8, 2.65, 2.65, 56],  // 7: front muzzle lip
    [29.4, -8.6, 2.15, 2.15, 61],  // 8: muzzle crown
  ];

  const SIDES = 8;
  const ringStarts: number[] = [];
  for (let ri = 0; ri < rings.length; ri++) {
    const [rx, cz, radY, radZ, u] = rings[ri];
    ringStarts.push(rawVerts.length);
    for (let s = 0; s < SIDES; s++) {
      const ang = ((s + 0.5) / SIDES) * Math.PI * 2;
      const py = Math.cos(ang) * radY;
      const pz = cz + Math.sin(ang) * radZ;
      const v = Math.round(4 + (s / SIDES) * 54);
      // Normal index hint (top faces brighter in Quake anorm table)
      const ni = Math.sin(ang) > 0.35 ? 20 : Math.sin(ang) < -0.35 ? 4 : 12;
      rawVerts.push({ x: rx, y: py, z: pz, u, v, ni });
    }
  }

  for (let ri = 0; ri < rings.length - 1; ri++) {
    const a0 = ringStarts[ri];
    const b0 = ringStarts[ri + 1];
    for (let s = 0; s < SIDES; s++) {
      const sNext = (s + 1) % SIDES;
      const v00 = a0 + s;
      const v01 = a0 + sNext;
      const v10 = b0 + s;
      const v11 = b0 + sNext;
      const ang = ((s + 1) / SIDES) * Math.PI * 2;
      const oy = Math.cos(ang);
      const oz = Math.sin(ang);
      pushTri(v00, v10, v11, 0, oy, oz);
      pushTri(v00, v11, v01, 0, oy, oz);
    }
  }

  // Front muzzle bore cap (dark center recess)
  const muzzleCenterIdx = rawVerts.length;
  rawVerts.push({ x: 28.4, y: 0, z: -8.6, u: 62, v: 62, ni: 2 });
  const lastRing = ringStarts[rings.length - 1];
  for (let s = 0; s < SIDES; s++) {
    const sNext = (s + 1) % SIDES;
    pushTri(lastRing + s, lastRing + sNext, muzzleCenterIdx, 1, 0, 0);
  }

  // Top iron-sight fin near muzzle
  const fBase = rawVerts.length;
  const finPts: Array<[number, number, number]> = [
    [24.6, -0.35, -6.5],
    [28.4, -0.35, -6.3],
    [28.4, 0.35, -6.3],
    [24.6, 0.35, -6.5],
    [25.6, -0.22, -5.2],
    [28.2, -0.22, -5.2],
    [28.2, 0.22, -5.2],
    [25.6, 0.22, -5.2],
  ];
  for (const [fx, fy, fz] of finPts) {
    rawVerts.push({ x: fx, y: fy, z: fz, u: 52, v: 32, ni: 22 });
  }
  // Top, left, right, front, back of sight fin
  pushTri(fBase + 4, fBase + 5, fBase + 6, 0, 0, 1);
  pushTri(fBase + 4, fBase + 6, fBase + 7, 0, 0, 1);
  pushTri(fBase + 0, fBase + 1, fBase + 5, 0, -1, 0);
  pushTri(fBase + 0, fBase + 5, fBase + 4, 0, -1, 0);
  pushTri(fBase + 3, fBase + 7, fBase + 6, 0, 1, 0);
  pushTri(fBase + 3, fBase + 6, fBase + 2, 0, 1, 0);
  pushTri(fBase + 1, fBase + 2, fBase + 6, 1, 0, 0);
  pushTri(fBase + 1, fBase + 6, fBase + 5, 1, 0, 0);
  pushTri(fBase + 0, fBase + 4, fBase + 7, -1, 0, 0);
  pushTri(fBase + 0, fBase + 7, fBase + 3, -1, 0, 0);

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
  // Gunmetal + hammered bronze bands + specular ridge + dark bore texture
  for (let y = 0; y < skinH; y++) {
    for (let x = 0; x < skinW; x++) {
      let col = 7 + (((x * 13) ^ (y * 29)) & 2);
      const isBronzeBand = (x >= 18 && x <= 30) || (x >= 47 && x <= 57);
      if (x >= 60) {
        col = 1; // Dark muzzle interior
      } else if (isBronzeBand) {
        const rivet = (y & 7) === 4 && (x === 22 || x === 26 || x === 51 || x === 54);
        col = rivet ? 110 : y >= 14 && y <= 24 ? 107 : 88 + ((x ^ y) & 2);
      } else {
        // Steel barrel with bright top specular highlight around y=16..24
        if (y >= 16 && y <= 24) col = 12 + ((x & 3) === 0 ? 1 : 0);
        else if (y >= 42 && y <= 54) col = 4 + ((x & 3) === 0 ? 1 : 0);
        else col = 7 + ((x + y) & 2);
        if ((x === 36 || x === 40) && y % 8 < 3) col = 2; // Cooling vent slots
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
  const weaponTags = ['SG', 'SSG', 'NG', 'SNG', 'RL', 'GL', 'LG'];
  for (let i = 0; i < weaponNames.length; i++) {
    const wn = weaponNames[i];
    const tag = weaponTags[i];
    wadEntries.push({ name: `INV_${wn}`, type: 0x42, data: buildIconPic(24, 16, 20, 26, tag) });
    wadEntries.push({ name: `INV2_${wn}`, type: 0x42, data: buildIconPic(24, 16, 102, 118, tag) });
    for (let f = 1; f <= 5; f++) {
      wadEntries.push({ name: `INVA${f}_${wn}`, type: 0x42, data: buildIconPic(24, 16, 192, 202, tag) });
    }
  }

  // Ammo, armor, keys, powerups, sigils
  wadEntries.push({ name: 'SB_SHELLS', type: 0x42, data: buildIconPic(24, 24, 100, 114, 'SH') });
  wadEntries.push({ name: 'SB_NAILS', type: 0x42, data: buildIconPic(24, 24, 22, 110, 'NL') });
  wadEntries.push({ name: 'SB_ROCKET', type: 0x42, data: buildIconPic(24, 24, 70, 198, 'RK') });
  wadEntries.push({ name: 'SB_CELLS', type: 0x42, data: buildIconPic(24, 24, 148, 214, 'CL') });

  wadEntries.push({ name: 'SB_ARMOR1', type: 0x42, data: buildIconPic(24, 24, 52, 60, 'AR') });
  wadEntries.push({ name: 'SB_ARMOR2', type: 0x42, data: buildIconPic(24, 24, 194, 204, 'AR') });
  wadEntries.push({ name: 'SB_ARMOR3', type: 0x42, data: buildIconPic(24, 24, 72, 250, 'AR') });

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
    wadEntries.push({ name: fn, type: 0x42, data: buildFacePic(5, false) });
  }

  // Bars & utility icons
  wadEntries.push({ name: 'SBAR', type: 0x42, data: buildStatusBar() });
  wadEntries.push({ name: 'IBAR', type: 0x42, data: buildStatusBar('BITMAPS.APP  QUAKE 1 ENGINE') });
  wadEntries.push({ name: 'SCOREBAR', type: 0x42, data: buildStatusBar('BITMAPS.APP') });
  wadEntries.push({ name: 'DISC', type: 0x42, data: buildIconPic(24, 24, 104, 198, 'IO') });
  wadEntries.push({ name: 'NET', type: 0x42, data: buildIconPic(24, 24, 22, 114, 'NET') });
  wadEntries.push({ name: 'TURTLE', type: 0x42, data: buildIconPic(24, 24, 52, 60, 'FPS') });
  wadEntries.push({
    name: 'BACKTILE',
    type: 0x42,
    data: makeQpic(64, 64, (x, y) => {
      const bx = x & 15;
      const by = y & 15;
      if (bx === 0 || by === 0) return 17;
      return 20 + (((x * 13) ^ (y * 29)) & 3);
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
        'viewsize 110',
        'r_novis 1',
        'gl_texturemode GL_NEAREST_MIPMAP_NEAREST',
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
