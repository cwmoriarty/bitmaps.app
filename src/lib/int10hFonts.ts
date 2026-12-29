import type { DisplayMode, ResolutionMode } from '../types/map';

export interface ComputerFontSpec {
  /** CSS @font-face family name (exact int10h.org font). */
  family: string;
  /** Asset file under /fonts/. */
  file: string;
  /** Optional same-cell-size int10h fallback (used for Web437 fonts missing ©, ×, −). */
  fallbackFamily?: string;
  /** Hardware character cell width in native pixels. */
  cellW: number;
  /** Hardware character cell height in native pixels (equals exact 1:1 CSS px size). */
  cellH: number;
  /** Exact CSS font-size in pixels (always matches cellH so 100 font units === 1 pixel). */
  fontSizePx: number;
  /** Exact CSS line-height in pixels. */
  lineHeightPx: number;
}

export const INT10H_FONTS = {
  ibmCga8x8: {
    family: 'IBM CGA 8x8',
    file: 'WebPlus_IBM_CGA.woff',
    cellW: 8,
    cellH: 8,
    fontSizePx: 8,
    lineHeightPx: 10,
  },
  ibmBios8x8: {
    family: 'IBM BIOS 8x8',
    file: 'WebPlus_IBM_BIOS.woff',
    cellW: 8,
    cellH: 8,
    fontSizePx: 8,
    lineHeightPx: 10,
  },
  ibmBios2y: {
    family: 'IBM BIOS 2x2',
    file: 'WebPlus_IBM_BIOS-2y.woff',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  ibmEga8x8: {
    family: 'IBM EGA 8x8',
    file: 'WebPlus_IBM_EGA_8x8.woff',
    cellW: 8,
    cellH: 8,
    fontSizePx: 8,
    lineHeightPx: 10,
  },
  hp100lx8x8: {
    family: 'HP 100LX 8x8',
    file: 'WebPlus_HP_100LX_8x8.woff',
    cellW: 8,
    cellH: 8,
    fontSizePx: 8,
    lineHeightPx: 10,
  },
  toshibaSat8x8: {
    family: 'ToshibaSat 8x8',
    file: 'WebPlus_ToshibaSat_8x8.woff',
    cellW: 8,
    cellH: 8,
    fontSizePx: 8,
    lineHeightPx: 10,
  },
  ibmMda9x14: {
    family: 'IBM MDA 9x14',
    file: 'WebPlus_IBM_MDA.woff',
    cellW: 9,
    cellH: 14,
    fontSizePx: 14,
    lineHeightPx: 16,
  },
  ibmEga8x14: {
    family: 'IBM EGA 8x14',
    file: 'WebPlus_IBM_EGA_8x14.woff2',
    cellW: 8,
    cellH: 14,
    fontSizePx: 14,
    lineHeightPx: 16,
  },
  ibmVga8x14: {
    family: 'IBM VGA 8x14',
    file: 'WebPlus_IBM_VGA_8x14.woff',
    cellW: 8,
    cellH: 14,
    fontSizePx: 14,
    lineHeightPx: 16,
  },
  toshibaSat8x14: {
    family: 'ToshibaSat 8x14',
    file: 'WebPlus_ToshibaSat_8x14.woff',
    cellW: 8,
    cellH: 14,
    fontSizePx: 14,
    lineHeightPx: 16,
  },
  ibmCga2y: {
    family: 'IBM CGA 2x2',
    file: 'WebPlus_IBM_CGA-2y.woff2',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  ibmVga8x16: {
    family: 'IBM VGA 8x16',
    file: 'WebPlus_IBM_VGA_8x16.woff2',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  ibmVga9x16: {
    family: 'IBM QBasic 9x16',
    file: 'WebPlus_IBM_VGA_9x16.woff2',
    cellW: 9,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  compaqPort3: {
    family: 'Compaq Port3 8x16',
    file: 'Web437_Compaq_Port3.woff',
    fallbackFamily: 'ToshibaSat 8x16',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  ibmPgc8x16: {
    family: 'IBM PGC 8x16',
    file: 'Web437_IBM_PGC.woff',
    fallbackFamily: 'IBM VGA 8x16',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  ati8x16: {
    family: 'ATI 8x16',
    file: 'Web437_ATI_8x16.woff',
    fallbackFamily: 'IBM VGA 8x16',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  toshibaSat8x16: {
    family: 'ToshibaSat 8x16',
    file: 'WebPlus_ToshibaSat_8x16.woff',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  toshibaTxL18x16: {
    family: 'ToshibaTxL1 8x16',
    file: 'WebPlus_ToshibaTxL1_8x16.woff',
    cellW: 8,
    cellH: 16,
    fontSizePx: 16,
    lineHeightPx: 18,
  },
  ibmXgaAi12x20: {
    family: 'IBM XGA-AI 12x20',
    file: 'WebPlus_IBM_XGA-AI_12x20.woff',
    cellW: 12,
    cellH: 20,
    fontSizePx: 20,
    lineHeightPx: 22,
  },
} as const satisfies Record<string, ComputerFontSpec>;

/**
 * Resolves the authentic int10h.org Oldschool PC Font Pack font matching BOTH
 * the selected computer video hardware adapter AND the selected screen resolution.
 * Returns null only for the modern `native` display mode.
 */
export function resolveComputerFont(
  displayMode: DisplayMode,
  resolutionMode: ResolutionMode
): ComputerFontSpec | null {
  if (displayMode === 'native') return null;

  // 320x200: 40x25 text grid -> exact 8x8 ROM fonts (font-size: 8px)
  if (resolutionMode === '320x200') {
    if (displayMode === 'stnlcd') return INT10H_FONTS.hp100lx8x8;
    if (displayMode === 'plasma') return INT10H_FONTS.toshibaSat8x8;
    if (displayMode === 'ega' || displayMode === 'vga' || displayMode === 'svga') {
      return INT10H_FONTS.ibmEga8x8;
    }
    if (displayMode === 'mono' || displayMode === 'amber' || displayMode === 'zxclash' || displayMode === 'xyvector') {
      return INT10H_FONTS.ibmBios8x8;
    }
    return INT10H_FONTS.ibmCga8x8;
  }

  // 640x350: 80x25 text grid -> exact 8x14 / 9x14 ROM fonts (font-size: 14px)
  if (resolutionMode === '640x350') {
    if (displayMode === 'mono' || displayMode === 'amber' || displayMode === 'xyvector') {
      return INT10H_FONTS.ibmMda9x14;
    }
    if (displayMode === 'plasma' || displayMode === 'stnlcd') return INT10H_FONTS.toshibaSat8x14;
    if (displayMode === 'vga' || displayMode === 'svga') return INT10H_FONTS.ibmVga8x14;
    return INT10H_FONTS.ibmEga8x14;
  }

  // 640x480 / 800x600: exact 8x16 / 9x16 ROM fonts (font-size: 16px)
  if (resolutionMode === '640x480' || resolutionMode === '800x600') {
    if (displayMode === 'cga' || displayMode === 'cgarg') return INT10H_FONTS.ibmCga2y;
    if (displayMode === 'zxclash') return INT10H_FONTS.ibmBios2y;
    if (displayMode === 'mono' || displayMode === 'amber') return INT10H_FONTS.ibmVga9x16;
    if (displayMode === 'plasma') return INT10H_FONTS.compaqPort3;
    if (displayMode === 'stnlcd') return INT10H_FONTS.toshibaTxL18x16;
    if (displayMode === 'xyvector') return INT10H_FONTS.ibmPgc8x16;
    if (displayMode === 'svga') return INT10H_FONTS.ati8x16;
    return INT10H_FONTS.ibmVga8x16;
  }

  // 1024x768 / 1280x720 / 1920x1080: IBM XGA-AI 12x20 high-res Adapter Interface font (font-size: 20px)
  if (
    resolutionMode === '1024x768' ||
    resolutionMode === '1280x720' ||
    resolutionMode === '1920x1080'
  ) {
    return INT10H_FONTS.ibmXgaAi12x20;
  }

  // Native resolution with a retro video adapter: match the adapter's canonical ROM font
  switch (displayMode) {
    case 'cga':
    case 'cgarg':
      return INT10H_FONTS.ibmCga2y;
    case 'zxclash':
      return INT10H_FONTS.ibmBios2y;
    case 'mono':
    case 'amber':
      return INT10H_FONTS.ibmMda9x14;
    case 'ega':
      return INT10H_FONTS.ibmEga8x14;
    case 'plasma':
      return INT10H_FONTS.compaqPort3;
    case 'stnlcd':
      return INT10H_FONTS.toshibaTxL18x16;
    case 'xyvector':
      return INT10H_FONTS.ibmPgc8x16;
    case 'svga':
      return INT10H_FONTS.ibmXgaAi12x20;
    default:
      return INT10H_FONTS.ibmVga8x16;
  }
}

export function getComputerFontCssFamily(spec: ComputerFontSpec): string {
  const fb = spec.fallbackFamily ? `, '${spec.fallbackFamily}'` : '';
  return `'${spec.family}'${fb}, 'IBM VGA 8x16', ui-monospace, monospace`;
}

export function getComputerCanvasFontSpec(spec: ComputerFontSpec): string {
  const fb = spec.fallbackFamily ? `, "${spec.fallbackFamily}"` : '';
  return `${spec.fontSizePx}px "${spec.family}"${fb}, "IBM VGA 8x16", monospace`;
}
