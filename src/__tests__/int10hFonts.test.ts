import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DISPLAY_MODES, CRT_RESOLUTIONS } from '../types/map';
import { INT10H_FONTS, resolveComputerFont } from '../lib/int10hFonts';

const FONTS_DIR = resolve(process.cwd(), 'public/fonts');

describe('int10h video hardware & resolution fonts', () => {
  it('bundles every referenced font file in public/fonts', () => {
    for (const spec of Object.values(INT10H_FONTS)) {
      const fullPath = resolve(FONTS_DIR, spec.file);
      expect(existsSync(fullPath), `Missing font file: ${spec.file}`).toBe(true);
      expect(spec.fontSizePx).toBe(spec.cellH);
      expect(spec.lineHeightPx).toBeGreaterThanOrEqual(spec.cellH);
    }
  });

  it('returns null only for modern native display mode', () => {
    for (const res of CRT_RESOLUTIONS) {
      expect(resolveComputerFont('native', res.id)).toBeNull();
    }
    for (const display of DISPLAY_MODES) {
      if (display === 'native') continue;
      for (const res of CRT_RESOLUTIONS) {
        const spec = resolveComputerFont(display, res.id);
        expect(spec, `${display} @ ${res.id} should resolve to an int10h font`).not.toBeNull();
        expect(spec!.fontSizePx).toBe(spec!.cellH);
      }
    }
  });

  it('matches cell heights strictly to each CRT resolution', () => {
    for (const display of DISPLAY_MODES) {
      if (display === 'native') continue;
      expect(resolveComputerFont(display, '320x200')?.cellH).toBe(8);
      expect(resolveComputerFont(display, '640x350')?.cellH).toBe(14);
      expect(resolveComputerFont(display, '640x480')?.cellH).toBe(16);
      expect(resolveComputerFont(display, '800x600')?.cellH).toBe(16);
      expect(resolveComputerFont(display, '1024x768')?.cellH).toBe(20);
      expect(resolveComputerFont(display, '1280x720')?.cellH).toBe(20);
      expect(resolveComputerFont(display, '1920x1080')?.cellH).toBe(20);
    }
  });

  it('maps each video hardware adapter to its authentic int10h ROM font', () => {
    expect(resolveComputerFont('cga', '320x200')?.family).toBe('IBM CGA 8x8');
    expect(resolveComputerFont('cga', '640x480')?.family).toBe('IBM CGA 2x2');
    expect(resolveComputerFont('ega', '640x350')?.family).toBe('IBM EGA 8x14');
    expect(resolveComputerFont('ega', '320x200')?.family).toBe('IBM EGA 8x8');
    expect(resolveComputerFont('mono', '640x350')?.family).toBe('IBM MDA 9x14');
    expect(resolveComputerFont('amber', '640x350')?.family).toBe('IBM MDA 9x14');
    expect(resolveComputerFont('plasma', '640x480')?.family).toBe('Compaq Port3 8x16');
    expect(resolveComputerFont('stnlcd', '320x200')?.family).toBe('HP 100LX 8x8');
    expect(resolveComputerFont('stnlcd', '640x480')?.family).toBe('ToshibaTxL1 8x16');
    expect(resolveComputerFont('vga', '640x350')?.family).toBe('IBM VGA 8x14');
    expect(resolveComputerFont('vga', '640x480')?.family).toBe('IBM VGA 8x16');
    expect(resolveComputerFont('xyvector', '640x480')?.family).toBe('IBM PGC 8x16');
    expect(resolveComputerFont('svga', '640x480')?.family).toBe('ATI 8x16');
    expect(resolveComputerFont('svga', '1024x768')?.family).toBe('IBM XGA-AI 12x20');
  });
});
