// Crisp 5x7 1-bit pixel bitmap glyphs (each row is a 5-bit mask, bit 4 = leftmost pixel)
// Plotted directly into the quantized hardware framebuffer so font pixels align 100% with vector pixels.
const GLYPHS_5X7: Record<string, readonly number[]> = {
  A: [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  B: [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
  C: [0b01111, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b01111],
  D: [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
  E: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  F: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  G: [0b01111, 0b10000, 0b10000, 0b10011, 0b10001, 0b10001, 0b01111],
  H: [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  I: [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  J: [0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b10010, 0b01100],
  K: [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
  L: [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  M: [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  N: [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
  O: [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  P: [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  Q: [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
  R: [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  S: [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  T: [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  U: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  V: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
  W: [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001],
  X: [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
  Y: [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
  Z: [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
  '0': [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  '1': [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  '2': [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
  '3': [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  '4': [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  '5': [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  '6': [0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110],
  '7': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  '8': [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  '9': [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00001, 0b01110],
  '-': [0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000],
  '.': [0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b01100, 0b01100],
  "'": [0b00100, 0b00100, 0b00000, 0b00000, 0b00000, 0b00000, 0b00000],
  '/': [0b00001, 0b00010, 0b00010, 0b00100, 0b01000, 0b01000, 0b10000],
  '(': [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010],
  ')': [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000],
  '[': [0b01110, 0b01000, 0b01000, 0b01000, 0b01000, 0b01000, 0b01110],
  ']': [0b01110, 0b00010, 0b00010, 0b00010, 0b00010, 0b00010, 0b01110],
  '+': [0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000],
  ':': [0b00000, 0b01100, 0b01100, 0b00000, 0b01100, 0b01100, 0b00000],
  ',': [0b00000, 0b00000, 0b00000, 0b00000, 0b00110, 0b00010, 0b00100],
  '#': [0b01010, 0b11111, 0b01010, 0b01010, 0b11111, 0b01010, 0b00000],
  '&': [0b01100, 0b10010, 0b01100, 0b01101, 0b10010, 0b10010, 0b01101],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

export function normalizeAsciiUpper(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function measureBitmapTextCells(text: string): { w: number; h: number } {
  const len = text.length;
  return { w: len > 0 ? len * 6 - 1 : 0, h: 7 };
}

export function hexToAbgr32(hex: string): number {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/**
 * Plots a 1-bit 5x7 uppercase string with a 1-cell 8-neighbor hard halo directly into
 * a Uint32Array(cols * rows) framebuffer so text and vector pixels share one exact grid.
 */
export function plotBitmapText(
  u32: Uint32Array,
  cols: number,
  rows: number,
  rawText: string,
  centerX: number,
  centerY: number,
  fgAbgr: number,
  haloAbgr: number
): void {
  const text = normalizeAsciiUpper(rawText);
  const { w, h } = measureBitmapTextCells(text);
  if (w === 0) return;

  const startX = Math.round(centerX - w / 2);
  const startY = Math.round(centerY - h / 2);

  // Pass 1: 8-neighbor 1-pixel halo
  for (let idx = 0; idx < text.length; idx++) {
    const glyph = GLYPHS_5X7[text[idx]] ?? GLYPHS_5X7[' '];
    const gx0 = startX + idx * 6;
    for (let gy = 0; gy < 7; gy++) {
      const rowBits = glyph[gy];
      if (!rowBits) continue;
      for (let gx = 0; gx < 5; gx++) {
        if ((rowBits & (1 << (4 - gx))) === 0) continue;
        const px = gx0 + gx;
        const py = startY + gy;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = py + dy;
          if (ny < 0 || ny >= rows) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = px + dx;
            if (nx >= 0 && nx < cols) {
              u32[ny * cols + nx] = haloAbgr;
            }
          }
        }
      }
    }
  }

  // Pass 2: crisp 1-bit foreground glyph pixels
  for (let idx = 0; idx < text.length; idx++) {
    const glyph = GLYPHS_5X7[text[idx]] ?? GLYPHS_5X7[' '];
    const gx0 = startX + idx * 6;
    for (let gy = 0; gy < 7; gy++) {
      const rowBits = glyph[gy];
      if (!rowBits) continue;
      const py = startY + gy;
      if (py < 0 || py >= rows) continue;
      for (let gx = 0; gx < 5; gx++) {
        if ((rowBits & (1 << (4 - gx))) === 0) continue;
        const px = gx0 + gx;
        if (px >= 0 && px < cols) {
          u32[py * cols + px] = fgAbgr;
        }
      }
    }
  }
}
