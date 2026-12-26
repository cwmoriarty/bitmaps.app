import { PRESET_SHORT_LABELS, type MapStylePreset } from '../types/map';

function compositeVisibleCanvases(
  ctx: CanvasRenderingContext2D,
  root: HTMLElement,
  destX: number,
  destY: number,
  destW: number,
  destH: number
): boolean {
  const allCanvases = Array.from(root.querySelectorAll('canvas')).filter((c) => {
    if (c.width === 0 || c.height === 0) return false;
    const style = window.getComputedStyle(c);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = c.getBoundingClientRect();
    return rect.width >= 32 && rect.height >= 32;
  });

  if (allCanvases.length === 0) return false;

  const rootRect = root.getBoundingClientRect();
  const scaleX = destW / Math.max(1, rootRect.width);
  const scaleY = destH / Math.max(1, rootRect.height);

  for (const canvas of allCanvases) {
    if (canvas.classList.contains('sc2k-minimap-canvas')) continue;
    const rect = canvas.getBoundingClientRect();
    const dx = destX + Math.round((rect.left - rootRect.left) * scaleX);
    const dy = destY + Math.round((rect.top - rootRect.top) * scaleY);
    const dw = Math.round(rect.width * scaleX);
    const dh = Math.round(rect.height * scaleY);
    const style = window.getComputedStyle(canvas);
    const pixelated =
      style.imageRendering === 'pixelated' ||
      style.imageRendering === 'crisp-edges' ||
      canvas.classList.contains('hw-quantizer-overlay') ||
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

  const vw = Math.round(root.clientWidth || window.innerWidth);
  const vh = Math.round(root.clientHeight || window.innerHeight);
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

  // Stamp clean attribution watermark in bottom-right corner
  ctx.save();
  ctx.font = `${Math.round(11 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const tag = `bitmaps.app · © OpenStreetMap contributors`;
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

  const filename = `bitmaps-${preset}-${lat.toFixed(4)}_${lng.toFixed(4)}.png`;
  const link = document.createElement('a');
  link.download = filename;
  link.href = out.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}

function formatDmsShort(val: number, pos: string, neg: string): string {
  const hemi = val >= 0 ? pos : neg;
  const abs = Math.abs(val);
  const deg = Math.floor(abs);
  const min = (abs - deg) * 60;
  return `${deg}°${min.toFixed(2)}'${hemi}`;
}

/**
 * Exports a high-resolution (2400px-wide print-ready) framed cartographic poster PNG
 * with double neatline border, title block, DMS coordinates, scale bar, and north arrow.
 */
export function exportPosterPng(opts: {
  preset: MapStylePreset;
  title?: string | null;
  lat: number;
  lng: number;
  zoom: number;
}): boolean {
  const root = document.querySelector('.app-shell') as HTMLElement | null;
  if (!root) return false;

  const vw = Math.max(320, Math.round(root.clientWidth || window.innerWidth));
  const vh = Math.max(240, Math.round(root.clientHeight || window.innerHeight));
  const aspect = vh / vw;

  const mapW = 2240;
  const mapH = Math.round(mapW * aspect);
  const margin = 80;
  const footerH = 190;
  const totalW = mapW + margin * 2;
  const totalH = mapH + margin * 2 + footerH;

  const out = document.createElement('canvas');
  out.width = totalW;
  out.height = totalH;
  const ctx = out.getContext('2d');
  if (!ctx) return false;

  // Archival warm rag paper sheet
  ctx.fillStyle = '#f6f2e7';
  ctx.fillRect(0, 0, totalW, totalH);

  // Outer double cartographic neatline
  ctx.strokeStyle = '#1d241f';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, totalW - 56, totalH - 56);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(38, 38, totalW - 76, totalH - 76);

  // Map frame area
  ctx.save();
  ctx.beginPath();
  ctx.rect(margin, margin, mapW, mapH);
  ctx.clip();
  ctx.fillStyle = '#0c130f';
  ctx.fillRect(margin, margin, mapW, mapH);
  const ok = compositeVisibleCanvases(ctx, root, margin, margin, mapW, mapH);
  ctx.restore();
  if (!ok) return false;

  // Crisp neatline directly around the map window
  ctx.strokeStyle = '#1d241f';
  ctx.lineWidth = 3;
  ctx.strokeRect(margin - 1.5, margin - 1.5, mapW + 3, mapH + 3);

  // Compute scale bar & denominator
  const mPerCssPx = (156543.03392 * Math.cos((opts.lat * Math.PI) / 180)) / Math.pow(2, opts.zoom);
  const mPerPosterPx = mPerCssPx * (vw / mapW);
  const scaleDenom = Math.max(500, Math.round(mPerCssPx / 0.000264583));
  const targetBarM = mPerPosterPx * 300;
  const niceSteps = [100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000];
  let barM = niceSteps[0];
  for (const s of niceSteps) {
    if (s <= targetBarM * 1.4) barM = s;
  }
  const barPx = Math.max(120, Math.min(440, Math.round(barM / mPerPosterPx)));
  const barLabel = barM >= 1000 ? `${barM / 1000} km` : `${barM} m`;

  // Colophon footer
  const fy = margin + mapH + 46;
  const titleText = (opts.title || PRESET_SHORT_LABELS[opts.preset]).toUpperCase();
  ctx.fillStyle = '#18201b';
  ctx.font = '700 44px Georgia, "Times New Roman", serif';
  ctx.textBaseline = 'top';
  ctx.fillText(titleText, margin, fy);

  ctx.fillStyle = '#455048';
  ctx.font = '500 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `${formatDmsShort(opts.lat, 'N', 'S')} · ${formatDmsShort(opts.lng, 'E', 'W')} · SCALE 1:${scaleDenom.toLocaleString()} · ${PRESET_SHORT_LABELS[opts.preset]}`,
    margin,
    fy + 58
  );

  ctx.fillStyle = '#606b63';
  ctx.font = '400 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    'bitmaps.app · © OpenStreetMap contributors · OpenMapTiles · USGS National Map / AWS Terrain',
    margin,
    fy + 96
  );

  // Graphic scale bar (right side of footer)
  const sx = totalW - margin - barPx - 110;
  const sy = fy + 26;
  ctx.fillStyle = '#18201b';
  ctx.fillRect(sx, sy, barPx / 2, 12);
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = 2;
  ctx.strokeRect(sx, sy, barPx, 12);
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('0', sx, sy + 20);
  ctx.textAlign = 'right';
  ctx.fillText(barLabel, sx + barPx, sy + 20);
  ctx.textAlign = 'left';

  // Crisp North Arrow right next to scale bar
  const nx = totalW - margin - 38;
  const ny = fy + 48;
  ctx.beginPath();
  ctx.moveTo(nx, ny - 34);
  ctx.lineTo(nx + 14, ny + 10);
  ctx.lineTo(nx, ny);
  ctx.lineTo(nx - 14, ny + 10);
  ctx.closePath();
  ctx.fillStyle = '#2d6a4f';
  ctx.fill();
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#18201b';
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny + 16);

  const filename = `bitmaps-poster-${opts.preset}-${opts.lat.toFixed(4)}_${opts.lng.toFixed(4)}.png`;
  const link = document.createElement('a');
  link.download = filename;
  link.href = out.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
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
