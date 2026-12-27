import { describe, expect, it } from 'vitest';
import { computeScaleBar, computeTiledPosterPlan } from '../lib/exportMap';
import { buildMultiPagePdf } from '../lib/pdfWriter';

describe('Poster tiling layout, scale bar, and multi-page PDF writer', () => {
  it('computes exact single-sheet and multi-page overlap tiling geometry', () => {
    const single = computeTiledPosterPlan({ paper: 'letter', orientation: 'landscape', cols: 1, rows: 1 });
    expect(single.tiles).toHaveLength(1);
    expect(single.overlapIn).toBe(0);
    expect(single.pageWPt).toBeCloseTo(792, 2);
    expect(single.pageHPt).toBeCloseTo(612, 2);
    expect(single.tiles[0].u0).toBe(0);
    expect(single.tiles[0].u1).toBe(1);

    const grid = computeTiledPosterPlan({
      paper: 'letter',
      orientation: 'portrait',
      cols: 3,
      rows: 2,
      marginIn: 0.35,
      overlapIn: 0.25,
    });
    expect(grid.tiles).toHaveLength(6);
    expect(grid.tiles.map((t) => t.id)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);
    // Print width per sheet = 8.5 - 0.7 = 7.8"; 3 cols with 0.25" overlap = 7.8 + 2*(7.8 - 0.25) = 22.9"
    expect(grid.assembledWIn).toBeCloseTo(22.9, 4);
    expect(grid.tiles[0].hasRightOverlap).toBe(true);
    expect(grid.tiles[0].hasLeftOverlap).toBe(false);
    expect(grid.tiles[5].hasRightOverlap).toBe(false);
    expect(grid.tiles[5].hasBottomOverlap).toBe(false);
    expect(grid.tiles[5].u1).toBeCloseTo(1, 6);
    expect(grid.tiles[5].v1).toBeCloseTo(1, 6);
  });

  it('computes realistic scale bars across city and continental zoom levels', () => {
    const street = computeScaleBar(42.36, 16, 1440, 2200, 260, 380);
    expect(street.barMeters).toBeLessThanOrEqual(500);
    expect(street.barLabel).toMatch(/m$/);

    const world = computeScaleBar(42.36, 3, 1440, 2200, 260, 380);
    expect(world.barMeters).toBeGreaterThanOrEqual(500000);
    expect(world.barLabel).toMatch(/km$/);
  });

  it('builds a valid multi-page binary PDF 1.4 with accurate xref offsets', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdf = buildMultiPagePdf(
      [
        { widthPt: 792, heightPt: 612, imgW: 1650, imgH: 1275, jpegBytes: fakeJpeg },
        { widthPt: 792, heightPt: 612, imgW: 1650, imgH: 1275, jpegBytes: fakeJpeg },
        { widthPt: 792, heightPt: 612, imgW: 1650, imgH: 1275, jpegBytes: fakeJpeg },
      ],
      { title: 'Boston (A1-A3)' }
    );
    const text = new TextDecoder('latin1').decode(pdf);

    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.includes('/Count 3')).toBe(true);
    expect(text.includes('/MediaBox [0 0 792.00 612.00]')).toBe(true);
    expect(text.includes('/Title (Boston \\(A1-A3\\))')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

    // Verify startxref points directly to "xref\n" and object 1 offset points to "1 0 obj"
    const startxrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
    expect(startxrefMatch).not.toBeNull();
    const xrefPos = Number(startxrefMatch![1]);
    expect(text.slice(xrefPos, xrefPos + 5)).toBe('xref\n');

    const obj1Match = /0000000000 65535 f \n(\d{10}) 00000 n /.exec(text.slice(xrefPos));
    expect(obj1Match).not.toBeNull();
    const obj1Pos = Number(obj1Match![1]);
    expect(text.slice(obj1Pos, obj1Pos + 7)).toBe('1 0 obj');
  });
});
