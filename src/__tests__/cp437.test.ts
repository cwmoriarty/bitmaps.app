import { describe, expect, it } from 'vitest';
import {
  CP437_UNICODE,
  buildAnsiPaletteQuantizer,
  buildRgb444AnsiQuantizer,
  buildTruecolorAnsiQuantizer,
  convertRgbaToCp437Grid,
  encodeCp437String,
  popcnt32,
  quantizeRgbToAnsiAbgr,
  rasterizeCp437BufferToAbgr,
  stampCp437Label,
} from '../lib/cp437';

const EGA16: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0], [0, 0, 170], [0, 170, 0], [0, 170, 170],
  [170, 0, 0], [170, 0, 170], [170, 85, 0], [170, 170, 170],
  [85, 85, 85], [85, 85, 255], [85, 255, 85], [85, 255, 255],
  [255, 85, 85], [255, 85, 255], [255, 255, 85], [255, 255, 255],
];

describe('CP437 multi-scale ANSI art encoder', () => {
  it('encodes CP437 strings and guillemets accurately', () => {
    const encoded = encodeCp437String('« Boston »', false);
    expect(encoded[0]).toBe(0xae);
    expect(encoded[encoded.length - 1]).toBe(0xaf);
    expect(CP437_UNICODE[0xae]).toBe(0x00ab);
    expect(CP437_UNICODE[0xaf]).toBe(0x00bb);
    expect(popcnt32(0xffffffff)).toBe(32);
    expect(popcnt32(0x80000001)).toBe(2);
  });

  it('matches horizontal 2px streets cleanly with box-drawing line ─', () => {
    const cols = 12;
    const rows = 4;
    const pw = cols * 8;
    const ph = rows * 16;
    const rgba = new Uint8ClampedArray(pw * ph * 4);
    for (let y = 0; y < ph; y++) {
      const road = y % 16 === 7 || y % 16 === 8;
      for (let x = 0; x < pw; x++) {
        const o = (y * pw + x) * 4;
        rgba[o] = road ? 255 : 10;
        rgba[o + 1] = road ? 220 : 12;
        rgba[o + 2] = road ? 60 : 14;
        rgba[o + 3] = 255;
      }
    }
    const ch = new Uint8Array(cols * rows);
    const fg = new Uint32Array(cols * rows);
    const bg = new Uint32Array(cols * rows);
    convertRgbaToCp437Grid(rgba, cols, rows, buildTruecolorAnsiQuantizer(), [10, 12, 14], ch, fg, bg);

    for (let i = 0; i < ch.length; i++) {
      expect(ch[i]).toBe(0xc4); // ─
    }
  });

  it('achieves high Truecolor PSNR and never emits distracting letters or digits as map pixels', () => {
    const cols = 24;
    const rows = 12;
    const pw = cols * 8;
    const ph = rows * 16;
    const rgba = new Uint8ClampedArray(pw * ph * 4);
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const o = (y * pw + x) * 4;
        const diag = Math.abs((x + y) % 41) < 2;
        if (diag) {
          rgba[o] = 245; rgba[o + 1] = 170; rgba[o + 2] = 45;
        } else {
          rgba[o] = Math.round(70 + (x / pw) * 140);
          rgba[o + 1] = Math.round(95 + (y / ph) * 110);
          rgba[o + 2] = 175;
        }
        rgba[o + 3] = 255;
      }
    }

    const qTc = buildTruecolorAnsiQuantizer();
    const ch = new Uint8Array(cols * rows);
    const fg = new Uint32Array(cols * rows);
    const bg = new Uint32Array(cols * rows);
    convertRgbaToCp437Grid(rgba, cols, rows, qTc, [0, 0, 0], ch, fg, bg);

    // Ensure no alphanumeric ASCII letters/digits (0-9, A-Z, a-z) appear as map geometry
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      const isAlphaNum =
        (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
      expect(isAlphaNum).toBe(false);
    }

    const out = new Uint32Array(pw * ph);
    rasterizeCp437BufferToAbgr(ch, fg, bg, cols, rows, out);
    let mse = 0;
    for (let i = 0; i < pw * ph; i++) {
      const abgr = out[i];
      const dr = rgba[i * 4] - (abgr & 255);
      const dg = rgba[i * 4 + 1] - ((abgr >> 8) & 255);
      const db = rgba[i * 4 + 2] - ((abgr >> 16) & 255);
      mse += dr * dr + dg * dg + db * db;
    }
    const psnr = 10 * Math.log10((255 * 255) / (mse / (pw * ph * 3)));
    expect(psnr).toBeGreaterThan(21);
  });

  it('quantizes RGB444 and EGA16 palettes accurately and prevents overlapping label stamps', () => {
    const q444 = buildRgb444AnsiQuantizer();
    const qEga = buildAnsiPaletteQuantizer(EGA16);
    expect(quantizeRgbToAnsiAbgr(q444, 255, 0, 17)).toBe(((255 << 24) | (17 << 16) | 255) >>> 0);
    expect(quantizeRgbToAnsiAbgr(qEga, 250, 250, 250)).toBe(0xffffffff);

    const cols = 20;
    const rows = 5;
    const ch = new Uint8Array(cols * rows);
    const fg = new Uint32Array(cols * rows);
    const bg = new Uint32Array(cols * rows);
    const occ = new Uint8Array(cols * rows);
    const word = encodeCp437String('BOSTON', true);
    expect(stampCp437Label(word, 10, 2, cols, rows, 0xffffffff, 0xff000000, ch, fg, bg, occ)).toBe(true);
    // Overlapping second stamp at same row/col is cleanly rejected
    expect(stampCp437Label(word, 10, 2, cols, rows, 0xffffffff, 0xff000000, ch, fg, bg, occ)).toBe(false);
  });
});
