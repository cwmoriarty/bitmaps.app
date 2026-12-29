import { PRESET_SHORT_LABELS, PRESET_URL_SLUGS, type MapStylePreset } from '../types/map';
import { buildMultiPagePdf, canvasToJpegBytes, type PdfRasterPage } from './pdfWriter';

export type PaperSizeId = 'letter' | 'legal' | 'tabloid' | 'a4' | 'a3';
export type PageOrientation = 'landscape' | 'portrait';

export interface PaperSizeSpec {
  id: PaperSizeId;
  label: string;
  widthIn: number; // short edge in inches
  heightIn: number; // long edge in inches
}

export const PAPER_SIZES: ReadonlyArray<PaperSizeSpec> = [
  { id: 'letter', label: 'Letter', widthIn: 8.5, heightIn: 11 },
  { id: 'legal', label: 'Legal', widthIn: 8.5, heightIn: 14 },
  { id: 'tabloid', label: 'Tabloid', widthIn: 11, heightIn: 17 },
  { id: 'a4', label: 'A4', widthIn: 8.2677, heightIn: 11.6929 },
  { id: 'a3', label: 'A3', widthIn: 11.6929, heightIn: 16.5354 },
];

export interface PosterGridOption {
  id: string;
  label: string;
  cols: number;
  rows: number;
}

export const POSTER_GRIDS: ReadonlyArray<PosterGridOption> = [
  { id: '2x2', label: '2×2', cols: 2, rows: 2 },
  { id: '3x2', label: '3×2', cols: 3, rows: 2 },
  { id: '3x3', label: '3×3', cols: 3, rows: 3 },
  { id: '4x3', label: '4×3', cols: 4, rows: 3 },
  { id: '4x4', label: '4×4', cols: 4, rows: 4 },
];

export interface PosterExportOptions {
  preset: MapStylePreset;
  title?: string | null;
  subtitle?: string | null;
  lat: number;
  lng: number;
  zoom: number;
  bearing?: number;
  paper?: PaperSizeId;
  orientation?: PageOrientation;
  cols?: number;
  rows?: number;
  overlapIn?: number;
  marginIn?: number;
  frame?: boolean;
  cropMarks?: boolean;
  pageLabels?: boolean;
  includeIndex?: boolean;
}

export interface PosterTileSpec {
  id: string; // A1, A2, B1...
  index: number; // 1-based
  col: number; // 0-based
  row: number; // 0-based
  /** Fractional crop rect [0..1] inside the assembled master poster */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  hasLeftOverlap: boolean;
  hasRightOverlap: boolean;
  hasTopOverlap: boolean;
  hasBottomOverlap: boolean;
}

export interface TiledPosterPlan {
  paper: PaperSizeSpec;
  orientation: PageOrientation;
  pageWIn: number;
  pageHIn: number;
  pageWPt: number;
  pageHPt: number;
  marginIn: number;
  overlapIn: number;
  printWIn: number;
  printHIn: number;
  cols: number;
  rows: number;
  assembledWIn: number;
  assembledHIn: number;
  tiles: PosterTileSpec[];
}

export function getPaperSizeSpec(id: PaperSizeId = 'letter'): PaperSizeSpec {
  return PAPER_SIZES.find((p) => p.id === id) ?? PAPER_SIZES[0];
}

export function formatDmsShort(val: number, pos: string, neg: string): string {
  const hemi = val >= 0 ? pos : neg;
  const abs = Math.abs(val);
  const deg = Math.floor(abs);
  const min = (abs - deg) * 60;
  return `${deg}°${min.toFixed(2)}'${hemi}`;
}

export function computeScaleBar(
  lat: number,
  zoom: number,
  viewportCssW: number,
  mapRenderedPxW: number,
  targetPx: number,
  maxBarPx: number
): { barPx: number; barMeters: number; barLabel: string; scaleDenom: number } {
  const mPerCssPx =
    (156543.03392 * Math.max(0.05, Math.cos((lat * Math.PI) / 180))) / Math.pow(2, zoom);
  const mPerMapPx = mPerCssPx * (viewportCssW / Math.max(1, mapRenderedPxW));
  const scaleDenom = Math.max(500, Math.round(mPerCssPx / 0.000264583));

  const niceSteps = [
    10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000,
    1000000, 2000000,
  ];
  let barMeters = niceSteps[0];
  let bestDiff = Infinity;
  for (const s of niceSteps) {
    const px = s / mPerMapPx;
    if (px <= maxBarPx) {
      const diff = Math.abs(px - targetPx);
      if (diff < bestDiff) {
        bestDiff = diff;
        barMeters = s;
      }
    }
  }
  const barPx = Math.max(40, Math.round(barMeters / mPerMapPx));
  const barLabel = barMeters >= 1000 ? `${barMeters / 1000} km` : `${barMeters} m`;
  return { barPx, barMeters, barLabel, scaleDenom };
}

/**
 * Pure geometric layout planner for both 1x1 posters and NxM tiled multi-page wall posters.
 */
export function computeTiledPosterPlan(opts: {
  paper?: PaperSizeId;
  orientation?: PageOrientation;
  cols?: number;
  rows?: number;
  marginIn?: number;
  overlapIn?: number;
}): TiledPosterPlan {
  const paper = getPaperSizeSpec(opts.paper ?? 'letter');
  const orientation: PageOrientation = opts.orientation ?? 'landscape';
  const pageWIn = orientation === 'landscape' ? paper.heightIn : paper.widthIn;
  const pageHIn = orientation === 'landscape' ? paper.widthIn : paper.heightIn;
  const cols = Math.max(1, Math.min(6, Math.round(opts.cols ?? 1)));
  const rows = Math.max(1, Math.min(6, Math.round(opts.rows ?? 1)));
  const marginIn = Math.max(0.2, Math.min(1.0, opts.marginIn ?? 0.35));
  const printWIn = Math.max(1, pageWIn - marginIn * 2);
  const printHIn = Math.max(1, pageHIn - marginIn * 2);
  const overlapIn =
    cols === 1 && rows === 1
      ? 0
      : Math.max(0, Math.min(Math.min(printWIn, printHIn) * 0.25, opts.overlapIn ?? 0.25));

  const stepWIn = printWIn - overlapIn;
  const stepHIn = printHIn - overlapIn;
  const assembledWIn = printWIn + (cols - 1) * stepWIn;
  const assembledHIn = printHIn + (rows - 1) * stepHIn;

  const tiles: PosterTileSpec[] = [];
  let idx = 1;
  for (let r = 0; r < rows; r++) {
    const rowLetter = String.fromCharCode(65 + r);
    const y0 = r * stepHIn;
    const y1 = y0 + printHIn;
    for (let c = 0; c < cols; c++) {
      const x0 = c * stepWIn;
      const x1 = x0 + printWIn;
      tiles.push({
        id: `${rowLetter}${c + 1}`,
        index: idx++,
        col: c,
        row: r,
        u0: x0 / assembledWIn,
        v0: y0 / assembledHIn,
        u1: x1 / assembledWIn,
        v1: y1 / assembledHIn,
        hasLeftOverlap: c > 0 && overlapIn > 0,
        hasRightOverlap: c < cols - 1 && overlapIn > 0,
        hasTopOverlap: r > 0 && overlapIn > 0,
        hasBottomOverlap: r < rows - 1 && overlapIn > 0,
      });
    }
  }

  return {
    paper,
    orientation,
    pageWIn,
    pageHIn,
    pageWPt: pageWIn * 72,
    pageHPt: pageHIn * 72,
    marginIn,
    overlapIn,
    printWIn,
    printHIn,
    cols,
    rows,
    assembledWIn,
    assembledHIn,
    tiles,
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): boolean {
  try {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (!blob) return;
        triggerBlobDownload(blob, filename);
      }, 'image/png');
      return true;
    }
    const url = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

function collectVisibleCanvases(root: HTMLElement): Array<{ canvas: HTMLCanvasElement; rect: DOMRect }> {
  const gameRoot = root.querySelector('.game-mode-root') as HTMLElement | null;
  const searchRoot = gameRoot ?? root;
  const rawCanvases: Array<{ canvas: HTMLCanvasElement; rect: DOMRect }> = [];

  for (const c of Array.from(searchRoot.querySelectorAll('canvas'))) {
    if (c.width === 0 || c.height === 0) continue;
    if (c.closest('.poster-modal')) continue;
    const style = window.getComputedStyle(c);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
    const rect = c.getBoundingClientRect();
    if (rect.width >= 32 && rect.height >= 32) {
      rawCanvases.push({ canvas: c, rect });
    }
  }

  // Support same-origin WebQuake iframe canvas when BSP 3D mode is active
  if (rawCanvases.length === 0 && gameRoot) {
    const iframe = gameRoot.querySelector('iframe');
    try {
      const doc = iframe?.contentDocument;
      const iframeRect = iframe?.getBoundingClientRect();
      if (doc && iframeRect) {
        for (const c of Array.from(doc.querySelectorAll('canvas'))) {
          if (c.width === 0 || c.height === 0) continue;
          rawCanvases.push({ canvas: c, rect: iframeRect });
        }
      }
    } catch {
      // Cross-origin iframe
    }
  }

  return rawCanvases;
}

function compositeVisibleCanvases(
  ctx: CanvasRenderingContext2D,
  root: HTMLElement,
  destX: number,
  destY: number,
  destW: number,
  destH: number
): boolean {
  const rawCanvases = collectVisibleCanvases(root);
  if (rawCanvases.length === 0) return false;

  const rootRect = root.getBoundingClientRect();
  const scaleX = destW / Math.max(1, rootRect.width);
  const scaleY = destH / Math.max(1, rootRect.height);

  for (const { canvas, rect } of rawCanvases) {
    if (canvas.classList.contains('sc2k-minimap-canvas')) continue;
    const dx = destX + Math.round((rect.left - rootRect.left) * scaleX);
    const dy = destY + Math.round((rect.top - rootRect.top) * scaleY);
    const dw = Math.round(rect.width * scaleX);
    const dh = Math.round(rect.height * scaleY);
    const style = window.getComputedStyle(canvas);
    const pixelated =
      style.imageRendering === 'pixelated' ||
      style.imageRendering === 'crisp-edges' ||
      canvas.classList.contains('hw-quantizer-overlay') ||
      canvas.classList.contains('ansi-overlay') ||
      canvas.classList.contains('game-canvas-pixelated');
    ctx.imageSmoothingEnabled = !pixelated;
    try {
      ctx.drawImage(canvas, dx, dy, dw, dh);
    } catch {
      // Ignore tainted canvas if any external image ever lacks CORS
    }
  }
  return true;
}

/** Captures the live map stage cleanly at full backing resolution (ignoring modal previews). */
export function captureViewportSnapshotCanvas(
  maxEdge = 2800
): { canvas: HTMLCanvasElement; viewportCssW: number; viewportCssH: number; pixelated: boolean } | null {
  const root = document.querySelector('.app-shell') as HTMLElement | null;
  if (!root) return null;

  const rootRect = root.getBoundingClientRect();
  const vw = Math.max(320, Math.round(rootRect.width || window.innerWidth));
  const vh = Math.max(240, Math.round(rootRect.height || window.innerHeight));
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  let outW = Math.round(vw * dpr);
  let outH = Math.round(vh * dpr);
  const longest = Math.max(outW, outH);
  if (longest > maxEdge) {
    const s = maxEdge / longest;
    outW = Math.round(outW * s);
    outH = Math.round(outH * s);
  }

  const snap = document.createElement('canvas');
  snap.width = outW;
  snap.height = outH;
  const ctx = snap.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#0c130f';
  ctx.fillRect(0, 0, outW, outH);

  const visible = collectVisibleCanvases(root);
  const pixelated = visible.some(({ canvas }) => {
    const st = window.getComputedStyle(canvas);
    return (
      st.imageRendering === 'pixelated' ||
      st.imageRendering === 'crisp-edges' ||
      canvas.classList.contains('hw-quantizer-overlay') ||
      canvas.classList.contains('ansi-overlay') ||
      canvas.classList.contains('game-canvas-pixelated')
    );
  });

  if (!compositeVisibleCanvases(ctx, root, 0, 0, outW, outH)) {
    return null;
  }
  return { canvas: snap, viewportCssW: vw, viewportCssH: vh, pixelated };
}

/**
 * Composites all currently visible map / retro / drafting / terrain / label / game canvases
 * into a single clean borderless PNG image (zero UI chrome) and downloads it.
 */
export function exportViewportPng(
  preset: MapStylePreset,
  lat: number,
  lng: number
): boolean {
  const root = document.querySelector('.app-shell') as HTMLElement | null;
  if (!root) return false;

  const rootRect = root.getBoundingClientRect();
  const vw = Math.round(rootRect.width || window.innerWidth);
  const vh = Math.round(rootRect.height || window.innerHeight);
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));

  const out = document.createElement('canvas');
  out.width = Math.round(vw * dpr);
  out.height = Math.round(vh * dpr);
  const ctx = out.getContext('2d');
  if (!ctx) return false;

  ctx.fillStyle = '#0c130f';
  ctx.fillRect(0, 0, out.width, out.height);

  if (!compositeVisibleCanvases(ctx, root, 0, 0, out.width, out.height)) {
    return false;
  }

  ctx.save();
  ctx.font = `${Math.round(11 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const tag = preset.startsWith('usgs')
    ? 'bitmaps.app · USGS National Map · © OpenStreetMap · © OpenMapTiles'
    : 'bitmaps.app · © OpenStreetMap · © OpenMapTiles · OpenFreeMap';
  const pad = Math.round(8 * dpr);
  const tw = ctx.measureText(tag).width;
  const bh = Math.round(20 * dpr);
  const bx = out.width - tw - pad * 3;
  const by = out.height - bh - pad;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.fillRect(bx, by, tw + pad * 2, bh);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, bx + pad, by + bh * 0.5);
  ctx.restore();

  const slug = PRESET_URL_SLUGS[preset] || preset;
  const filename = `bitmaps-${slug}-${lat.toFixed(4)}_${lng.toFixed(4)}.png`;
  return downloadCanvasPng(out, filename);
}

/**
 * Renders the complete poster artwork (framed archival sheet or borderless wall map)
 * onto an offscreen canvas sized proportionally to the target assembled dimensions.
 */
export function renderPosterMasterCanvas(
  opts: PosterExportOptions,
  snapshot?: { canvas: HTMLCanvasElement; viewportCssW: number; viewportCssH: number; pixelated: boolean } | null,
  maxEdgePx?: number
): HTMLCanvasElement | null {
  const snap = snapshot ?? captureViewportSnapshotCanvas(2800);
  if (!snap) return null;

  const plan = computeTiledPosterPlan({
    paper: opts.paper ?? 'letter',
    orientation: opts.orientation ?? 'landscape',
    cols: opts.cols ?? 1,
    rows: opts.rows ?? 1,
    marginIn: opts.marginIn ?? 0.35,
    overlapIn: opts.overlapIn ?? 0.25,
  });

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const capEdge = maxEdgePx ?? (isMobile ? 2200 : 3200);
  const aspect = plan.assembledHIn / plan.assembledWIn;
  const minEdge = Math.min(320, Math.round(capEdge * 0.25));
  const totalW = aspect > 1 ? Math.max(minEdge, Math.round(capEdge / aspect)) : capEdge;
  const totalH = aspect > 1 ? capEdge : Math.max(minEdge, Math.round(capEdge * aspect));

  const out = document.createElement('canvas');
  out.width = totalW;
  out.height = totalH;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  const framed = opts.frame !== false;
  const scaleK = Math.min(totalW, totalH) / 1600;

  if (!framed) {
    // Borderless full-bleed wall poster with centered cover crop + subtle attribution
    ctx.fillStyle = '#0c130f';
    ctx.fillRect(0, 0, totalW, totalH);
    const coverScale = Math.max(totalW / snap.canvas.width, totalH / snap.canvas.height);
    const drawW = snap.canvas.width * coverScale;
    const drawH = snap.canvas.height * coverScale;
    const drawX = (totalW - drawW) * 0.5;
    const drawY = (totalH - drawH) * 0.5;
    ctx.imageSmoothingEnabled = !snap.pixelated;
    ctx.drawImage(snap.canvas, drawX, drawY, drawW, drawH);

    // Compact bottom-right colophon bar
    ctx.save();
    const fontPx = Math.max(14, Math.round(18 * scaleK));
    ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const tag = `${(opts.title || PRESET_SHORT_LABELS[opts.preset]).toUpperCase()} · bitmaps.app · © OpenStreetMap · © OpenMapTiles · OpenFreeMap`;
    const pad = Math.round(12 * scaleK);
    const tw = Math.min(totalW - pad * 4, ctx.measureText(tag).width);
    const bh = fontPx + pad * 1.4;
    ctx.fillStyle = 'rgba(12, 18, 15, 0.72)';
    ctx.fillRect(totalW - tw - pad * 3, totalH - bh - pad, tw + pad * 2, bh);
    ctx.fillStyle = '#f6f2e7';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, totalW - tw - pad * 2, totalH - bh * 0.5 - pad, tw);
    ctx.restore();
    return out;
  }

  // Archival framed poster sheet
  const margin = Math.round(76 * scaleK);
  const footerH = Math.round(176 * scaleK);
  const mapW = Math.max(200, totalW - margin * 2);
  const mapH = Math.max(200, totalH - margin * 2 - footerH);

  ctx.fillStyle = '#f6f2e7';
  ctx.fillRect(0, 0, totalW, totalH);

  // Outer double cartographic neatline
  ctx.strokeStyle = '#1d241f';
  ctx.lineWidth = Math.max(2, 3.8 * scaleK);
  ctx.strokeRect(22 * scaleK, 22 * scaleK, totalW - 44 * scaleK, totalH - 44 * scaleK);
  ctx.lineWidth = Math.max(1, 1.4 * scaleK);
  ctx.strokeRect(32 * scaleK, 32 * scaleK, totalW - 64 * scaleK, totalH - 64 * scaleK);

  // Centered cover-fit map image inside neatline window
  const coverScale = Math.max(mapW / snap.canvas.width, mapH / snap.canvas.height);
  const drawW = snap.canvas.width * coverScale;
  const drawH = snap.canvas.height * coverScale;
  const drawX = margin + (mapW - drawW) * 0.5;
  const drawY = margin + (mapH - drawH) * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(margin, margin, mapW, mapH);
  ctx.clip();
  ctx.fillStyle = '#0c130f';
  ctx.fillRect(margin, margin, mapW, mapH);
  ctx.imageSmoothingEnabled = !snap.pixelated;
  ctx.drawImage(snap.canvas, drawX, drawY, drawW, drawH);
  ctx.restore();

  // Crisp inner neatline around map window
  ctx.strokeStyle = '#1d241f';
  ctx.lineWidth = Math.max(2, 2.8 * scaleK);
  ctx.strokeRect(margin - 1.5, margin - 1.5, mapW + 3, mapH + 3);

  // Accurate graphic scale bar based on actual rendered map width
  const { barPx, barLabel, scaleDenom } = computeScaleBar(
    opts.lat,
    opts.zoom,
    snap.viewportCssW,
    drawW,
    Math.round(250 * scaleK),
    Math.round(360 * scaleK)
  );

  const fy = margin + mapH + Math.round(34 * scaleK);
  const sx = totalW - margin - barPx - Math.round(98 * scaleK);
  const sy = fy + Math.round(22 * scaleK);
  const textMaxW = Math.max(200, sx - margin - Math.round(28 * scaleK));

  const titleText = (opts.title?.trim() || PRESET_SHORT_LABELS[opts.preset]).toUpperCase();
  const defaultSub = `${formatDmsShort(opts.lat, 'N', 'S')} · ${formatDmsShort(opts.lng, 'E', 'W')} · 1:${scaleDenom.toLocaleString()} · ${PRESET_SHORT_LABELS[opts.preset]}`;
  const subtitleText = opts.subtitle?.trim() || defaultSub;

  ctx.fillStyle = '#18201b';
  ctx.font = `700 ${Math.round(40 * scaleK)}px Georgia, "Times New Roman", serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(titleText, margin, fy, textMaxW);

  ctx.fillStyle = '#455048';
  ctx.font = `500 ${Math.round(20 * scaleK)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(subtitleText, margin, fy + Math.round(52 * scaleK), textMaxW);

  ctx.fillStyle = '#606b63';
  ctx.font = `400 ${Math.round(16 * scaleK)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const attrib = opts.preset.startsWith('usgs')
    ? 'bitmaps.app · USGS National Map · © OpenStreetMap contributors · OpenMapTiles'
    : 'bitmaps.app · © OpenStreetMap contributors · OpenMapTiles · AWS Terrain';
  ctx.fillText(attrib, margin, fy + Math.round(88 * scaleK), textMaxW);

  // Scale bar
  const barH = Math.round(11 * scaleK);
  ctx.fillStyle = '#18201b';
  ctx.fillRect(sx, sy, barPx * 0.5, barH);
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = Math.max(1.4, 2 * scaleK);
  ctx.strokeRect(sx, sy, barPx, barH);
  ctx.font = `600 ${Math.round(16 * scaleK)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText('0', sx, sy + Math.round(16 * scaleK));
  ctx.textAlign = 'right';
  ctx.fillText(barLabel, sx + barPx, sy + Math.round(16 * scaleK));
  ctx.textAlign = 'left';

  // Rotated North Arrow
  const nx = totalW - margin - Math.round(34 * scaleK);
  const ny = fy + Math.round(42 * scaleK);
  const bearRad = (-(opts.bearing ?? 0) * Math.PI) / 180;
  ctx.save();
  ctx.translate(nx, ny);
  ctx.rotate(bearRad);
  ctx.beginPath();
  ctx.moveTo(0, -30 * scaleK);
  ctx.lineTo(12 * scaleK, 9 * scaleK);
  ctx.lineTo(0, 0);
  ctx.lineTo(-12 * scaleK, 9 * scaleK);
  ctx.closePath();
  ctx.fillStyle = '#2d6a4f';
  ctx.fill();
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = Math.max(1.4, 1.8 * scaleK);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#18201b';
  ctx.font = `700 ${Math.round(18 * scaleK)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny + Math.round(15 * scaleK));
  ctx.textAlign = 'left';

  return out;
}

/** Draws a fast live preview of the poster + page grid overlay into a studio preview canvas. */
export function renderPosterPreview(
  previewCanvas: HTMLCanvasElement,
  opts: PosterExportOptions,
  snapshot: { canvas: HTMLCanvasElement; viewportCssW: number; viewportCssH: number; pixelated: boolean } | null
): void {
  const ctx = previewCanvas.getContext('2d');
  if (!ctx) return;

  const plan = computeTiledPosterPlan({
    paper: opts.paper ?? 'letter',
    orientation: opts.orientation ?? 'landscape',
    cols: opts.cols ?? 1,
    rows: opts.rows ?? 1,
    marginIn: opts.marginIn ?? 0.35,
    overlapIn: opts.overlapIn ?? 0.25,
  });

  const master = renderPosterMasterCanvas(opts, snapshot, 960);
  const boxW = previewCanvas.width;
  const boxH = previewCanvas.height;

  ctx.fillStyle = '#1b221e';
  ctx.fillRect(0, 0, boxW, boxH);
  if (!master) return;

  const pad = 16;
  const fitScale = Math.min((boxW - pad * 2) / master.width, (boxH - pad * 2) / master.height);
  const dw = Math.round(master.width * fitScale);
  const dh = Math.round(master.height * fitScale);
  const dx = Math.round((boxW - dw) * 0.5);
  const dy = Math.round((boxH - dh) * 0.5);

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(dx + 4, dy + 4, dw, dh);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(master, dx, dy, dw, dh);

  // Overlay multi-page tile split lines + A1..D4 labels
  if (plan.tiles.length > 1) {
    ctx.save();
    for (const t of plan.tiles) {
      const tx0 = dx + t.u0 * dw;
      const ty0 = dy + t.v0 * dh;
      const tw = (t.u1 - t.u0) * dw;
      const th = (t.v1 - t.v0) * dh;

      // Subtle overlap band shading on right/bottom shared seams
      if (t.hasRightOverlap) {
        const ovW = (plan.overlapIn / plan.assembledWIn) * dw;
        ctx.fillStyle = 'rgba(45, 106, 79, 0.24)';
        ctx.fillRect(tx0 + tw - ovW, ty0, ovW, th);
      }
      if (t.hasBottomOverlap) {
        const ovH = (plan.overlapIn / plan.assembledHIn) * dh;
        ctx.fillStyle = 'rgba(45, 106, 79, 0.24)';
        ctx.fillRect(tx0, ty0 + th - ovH, tw, ovH);
      }

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(tx0 + 0.5, ty0 + 0.5, tw - 1, th - 1);

      // Tile badge (A1, B2...)
      ctx.setLineDash([]);
      const badgeW = 28;
      const badgeH = 16;
      const bx = tx0 + (tw - badgeW) * 0.5;
      const by = ty0 + (th - badgeH) * 0.5;
      ctx.fillStyle = 'rgba(18, 28, 22, 0.84)';
      ctx.fillRect(bx, by, badgeW, badgeH);
      ctx.strokeStyle = '#74c69d';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, badgeW - 1, badgeH - 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.id, bx + badgeW * 0.5, by + badgeH * 0.5 + 0.5);
    }
    ctx.restore();
  }
}

function drawCropAndOverlapMarks(
  ctx: CanvasRenderingContext2D,
  pageH: number,
  marginPx: number,
  printW: number,
  printH: number,
  overlapPx: number,
  tile: PosterTileSpec,
  totalPages: number,
  plan: TiledPosterPlan,
  drawMarks: boolean,
  drawLabel: boolean
): void {
  const x0 = marginPx;
  const y0 = marginPx;
  const x1 = marginPx + printW;
  const y1 = marginPx + printH;

  if (drawMarks) {
    const tick = Math.max(14, Math.round(marginPx * 0.55));
    const gap = Math.max(5, Math.round(marginPx * 0.16));
    ctx.save();
    ctx.strokeStyle = '#18201b';
    ctx.lineWidth = 1.5;

    // 4 outer corner crop marks
    const corners: Array<[number, number, number, number]> = [
      [x0, y0, -1, -1],
      [x1, y0, 1, -1],
      [x0, y1, -1, 1],
      [x1, y1, 1, 1],
    ];
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of corners) {
      ctx.moveTo(cx + sx * gap, cy);
      ctx.lineTo(cx + sx * (gap + tick), cy);
      ctx.moveTo(cx, cy + sy * gap);
      ctx.lineTo(cx, cy + sy * (gap + tick));
    }
    ctx.stroke();

    // Dashed glue/alignment guides along shared overlap edges
    if (overlapPx > 2) {
      ctx.strokeStyle = 'rgba(45, 106, 79, 0.85)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      if (tile.hasRightOverlap) {
        const ox = x1 - overlapPx;
        ctx.moveTo(ox, y0);
        ctx.lineTo(ox, y1);
      }
      if (tile.hasBottomOverlap) {
        const oy = y1 - overlapPx;
        ctx.moveTo(x0, oy);
        ctx.lineTo(x1, oy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  if (drawLabel) {
    ctx.save();
    const fontPx = Math.max(12, Math.round(marginPx * 0.32));
    ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#3c4841';
    ctx.textBaseline = 'middle';
    const label =
      totalPages > 1
        ? `SHEET ${tile.id} (${tile.index}/${totalPages}) · ${plan.paper.label.toUpperCase()} ${plan.orientation.toUpperCase()}${plan.overlapIn > 0 ? ` · OVERLAP ${plan.overlapIn}"` : ''}`
        : `${plan.paper.label.toUpperCase()} ${plan.orientation.toUpperCase()} · bitmaps.app`;
    ctx.fillText(label, x0, Math.round(marginPx * 0.5));
    ctx.textAlign = 'right';
    ctx.fillText('bitmaps.app', x1, pageH - Math.round(marginPx * 0.5));
    ctx.restore();
  }
}

function drawPhysicalScaleCheckBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  actualDpi: number
): void {
  const oneInchPx = Math.max(40, Math.round(actualDpi));
  const barH = Math.max(8, Math.round(actualDpi * 0.075));
  const fontPx = Math.max(10, Math.round(actualDpi * 0.08));

  ctx.save();
  ctx.strokeStyle = '#18201b';
  ctx.fillStyle = '#18201b';
  ctx.lineWidth = Math.max(1.2, actualDpi * 0.01);

  // Outer 1.0 inch / 25.4 mm verification bar with half-inch fill and quarter-inch ticks
  ctx.strokeRect(x, y, oneInchPx, barH);
  ctx.fillRect(x, y, oneInchPx * 0.5, barH);
  ctx.beginPath();
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const tx = x + oneInchPx * frac;
    ctx.moveTo(tx, y - barH * 0.45);
    ctx.lineTo(tx, y + barH);
  }
  ctx.stroke();

  ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('100% SCALE CHECK: 1 IN (25.4 MM)', x + oneInchPx + Math.round(actualDpi * 0.08), y + barH * 0.5);
  ctx.restore();
}

function renderIndexCoverPage(
  pageCanvas: HTMLCanvasElement,
  master: HTMLCanvasElement,
  plan: TiledPosterPlan,
  opts: PosterExportOptions,
  actualDpi: number
): void {
  const ctx = pageCanvas.getContext('2d');
  if (!ctx) return;
  const w = pageCanvas.width;
  const h = pageCanvas.height;
  const m = Math.round(Math.min(w, h) * 0.06);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#18201b';
  ctx.font = `700 ${Math.round(m * 0.52)}px Georgia, serif`;
  ctx.textBaseline = 'top';
  const title = (opts.title?.trim() || PRESET_SHORT_LABELS[opts.preset]).toUpperCase();
  ctx.fillText(`${title} — ASSEMBLY KEY`, m, m, w - m * 2);

  ctx.fillStyle = '#455048';
  ctx.font = `500 ${Math.round(m * 0.28)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const cmW = (plan.assembledWIn * 2.54).toFixed(1);
  const cmH = (plan.assembledHIn * 2.54).toFixed(1);
  ctx.fillText(
    `${plan.cols}×${plan.rows} GRID (${plan.tiles.length} SHEETS) · ${plan.paper.label.toUpperCase()} ${plan.orientation.toUpperCase()} · ASSEMBLED ${plan.assembledWIn.toFixed(1)}" × ${plan.assembledHIn.toFixed(1)}" (${cmW} × ${cmH} cm) · OVERLAP ${plan.overlapIn}"`,
    m,
    m + Math.round(m * 0.68),
    w - m * 2
  );

  // Thumbnail + numbered grid
  const topY = m + Math.round(m * 1.25);
  const availW = w - m * 2;
  const availH = h - topY - m * 1.4;
  const s = Math.min(availW / master.width, availH / master.height);
  const dw = Math.round(master.width * s);
  const dh = Math.round(master.height * s);
  const dx = Math.round((w - dw) * 0.5);
  const dy = topY + Math.round((availH - dh) * 0.5);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(master, dx, dy, dw, dh);
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = 2;
  ctx.strokeRect(dx, dy, dw, dh);

  for (const t of plan.tiles) {
    const tx0 = dx + t.u0 * dw;
    const ty0 = dy + t.v0 * dh;
    const tw = (t.u1 - t.u0) * dw;
    const th = (t.v1 - t.v0) * dh;
    ctx.strokeStyle = '#2d6a4f';
    ctx.lineWidth = 2;
    ctx.strokeRect(tx0, ty0, tw, th);

    const bw = Math.round(m * 0.9);
    const bh = Math.round(m * 0.52);
    const bx = tx0 + (tw - bw) * 0.5;
    const by = ty0 + (th - bh) * 0.5;
    ctx.fillStyle = 'rgba(24, 32, 27, 0.88)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(m * 0.3)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.id, bx + bw * 0.5, by + bh * 0.5);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#455048';
  ctx.font = `400 ${Math.round(m * 0.24)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(
    'Print at 100% scale (Actual Size). Trim outer crop marks and align dashed overlap edges.',
    m,
    h - Math.round(m * 0.78),
    w - m * 2
  );
  drawPhysicalScaleCheckBar(ctx, m, h - Math.round(m * 0.52), actualDpi);
}

/**
 * Exports a single-sheet or multi-page tiled raster PDF at exact physical page dimensions.
 */
export async function exportPosterPdf(
  opts: PosterExportOptions,
  snapshot?: { canvas: HTMLCanvasElement; viewportCssW: number; viewportCssH: number; pixelated: boolean } | null
): Promise<boolean> {
  const snap = snapshot ?? captureViewportSnapshotCanvas(2800);
  if (!snap) return false;

  const plan = computeTiledPosterPlan({
    paper: opts.paper ?? 'letter',
    orientation: opts.orientation ?? 'landscape',
    cols: opts.cols ?? 1,
    rows: opts.rows ?? 1,
    marginIn: opts.marginIn ?? 0.35,
    overlapIn: opts.overlapIn ?? 0.25,
  });

  const isMulti = plan.tiles.length > 1;
  const master = renderPosterMasterCanvas(opts, snap, isMulti ? 3600 : 2600);
  if (!master) return false;

  // Keep each rasterized page crisp (~150-180 DPI) while capped safely below Safari limits
  const targetDpi = isMulti ? 150 : 180;
  const rawPageW = Math.round(plan.pageWIn * targetDpi);
  const rawPageH = Math.round(plan.pageHIn * targetDpi);
  const maxPageEdge = 2100;
  const pageScale = Math.min(1, maxPageEdge / Math.max(rawPageW, rawPageH));
  const pageW = Math.round(rawPageW * pageScale);
  const pageH = Math.round(rawPageH * pageScale);
  const actualDpi = targetDpi * pageScale;
  const marginPx = Math.round(plan.marginIn * actualDpi);
  const printW = pageW - marginPx * 2;
  const printH = pageH - marginPx * 2;
  const overlapPx = Math.round(plan.overlapIn * actualDpi);

  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = pageW;
  pageCanvas.height = pageH;
  const pCtx = pageCanvas.getContext('2d');
  if (!pCtx) return false;

  const pages: PdfRasterPage[] = [];

  if (isMulti && opts.includeIndex !== false) {
    renderIndexCoverPage(pageCanvas, master, plan, opts, actualDpi);
    const jpegBytes = await canvasToJpegBytes(pageCanvas, 0.9);
    pages.push({
      widthPt: plan.pageWPt,
      heightPt: plan.pageHPt,
      imgW: pageW,
      imgH: pageH,
      jpegBytes,
    });
  }

  const drawMarks = opts.cropMarks !== false && isMulti;
  const drawLabels = opts.pageLabels !== false && isMulti;

  for (const tile of plan.tiles) {
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(0, 0, pageW, pageH);

    const sx = tile.u0 * master.width;
    const sy = tile.v0 * master.height;
    const sw = (tile.u1 - tile.u0) * master.width;
    const sh = (tile.v1 - tile.v0) * master.height;

    pCtx.imageSmoothingEnabled = !snap.pixelated;
    pCtx.drawImage(master, sx, sy, sw, sh, marginPx, marginPx, printW, printH);

    drawCropAndOverlapMarks(
      pCtx,
      pageH,
      marginPx,
      printW,
      printH,
      overlapPx,
      tile,
      plan.tiles.length,
      plan,
      drawMarks,
      drawLabels
    );

    if (!isMulti || tile.index === 1) {
      drawPhysicalScaleCheckBar(
        pCtx,
        marginPx,
        pageH - Math.max(18, Math.round(marginPx * 0.65)),
        actualDpi
      );
    }

    const jpegBytes = await canvasToJpegBytes(pageCanvas, 0.92);
    pages.push({
      widthPt: plan.pageWPt,
      heightPt: plan.pageHPt,
      imgW: pageW,
      imgH: pageH,
      jpegBytes,
    });
  }

  const pdfBytes = buildMultiPagePdf(pages, {
    title: opts.title?.trim() || PRESET_SHORT_LABELS[opts.preset],
    creator: 'bitmaps.app',
  });
  const gridTag = isMulti ? `-${plan.cols}x${plan.rows}` : '';
  const slug = PRESET_URL_SLUGS[opts.preset] || opts.preset;
  const filename = `bitmaps-poster-${slug}${gridTag}-${opts.lat.toFixed(4)}_${opts.lng.toFixed(4)}.pdf`;
  const pdfCopy = new Uint8Array(pdfBytes.byteLength);
  pdfCopy.set(pdfBytes);
  triggerBlobDownload(new Blob([pdfCopy.buffer], { type: 'application/pdf' }), filename);
  return true;
}

/**
 * Exports a high-resolution poster PNG using the configured poster options.
 */
export function exportPosterPng(
  opts: PosterExportOptions,
  snapshot?: { canvas: HTMLCanvasElement; viewportCssW: number; viewportCssH: number; pixelated: boolean } | null
): boolean {
  const master = renderPosterMasterCanvas(opts, snapshot);
  if (!master) return false;
  const slug = PRESET_URL_SLUGS[opts.preset] || opts.preset;
  const filename = `bitmaps-poster-${slug}-${opts.lat.toFixed(4)}_${opts.lng.toFixed(4)}.png`;
  return downloadCanvasPng(master, filename);
}

export async function copyCurrentShareUrl(): Promise<boolean> {
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}
