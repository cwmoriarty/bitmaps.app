import { PRESET_SHORT_LABELS, type MapStylePreset } from '../types/map';

function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): boolean {
  try {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = filename;
        link.href = url;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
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

function compositeVisibleCanvases(
  ctx: CanvasRenderingContext2D,
  root: HTMLElement,
  destX: number,
  destY: number,
  destW: number,
  destH: number
): boolean {
  const gameRoot = root.querySelector('.game-mode-root') as HTMLElement | null;
  const searchRoot = gameRoot ?? root;
  const rawCanvases: Array<{ canvas: HTMLCanvasElement; rect: DOMRect }> = [];

  for (const c of Array.from(searchRoot.querySelectorAll('canvas'))) {
    if (c.width === 0 || c.height === 0) continue;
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
  const tag = preset.startsWith('usgs')
    ? 'bitmaps.app · USGS National Map · © OpenStreetMap contributors'
    : 'bitmaps.app · © OpenStreetMap contributors';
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
  return downloadCanvasPng(out, filename);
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
  bearing?: number;
}): boolean {
  const root = document.querySelector('.app-shell') as HTMLElement | null;
  if (!root) return false;

  const vw = Math.max(320, Math.round(root.clientWidth || window.innerWidth));
  const vh = Math.max(240, Math.round(root.clientHeight || window.innerHeight));
  const aspect = vh / vw;

  // Cap longest edge at 2240px so mobile portrait viewports stay within Safari GPU limits
  const mapW = aspect > 1 ? Math.max(1200, Math.round(2240 / aspect)) : 2240;
  const mapH = aspect > 1 ? 2240 : Math.round(2240 * aspect);
  const scaleK = Math.min(1, mapW / 1800);
  const margin = Math.round(80 * scaleK);
  const footerH = Math.round(190 * scaleK);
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
  ctx.lineWidth = Math.max(2, 4 * scaleK);
  ctx.strokeRect(24 * scaleK, 24 * scaleK, totalW - 48 * scaleK, totalH - 48 * scaleK);
  ctx.lineWidth = Math.max(1, 1.5 * scaleK);
  ctx.strokeRect(34 * scaleK, 34 * scaleK, totalW - 68 * scaleK, totalH - 68 * scaleK);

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
  ctx.lineWidth = Math.max(2, 3 * scaleK);
  ctx.strokeRect(margin - 1.5, margin - 1.5, mapW + 3, mapH + 3);

  // Compute mathematically accurate graphic scale bar & denominator
  const mPerCssPx = (156543.03392 * Math.cos((opts.lat * Math.PI) / 180)) / Math.pow(2, opts.zoom);
  const mPerPosterPx = mPerCssPx * (vw / mapW);
  const scaleDenom = Math.max(500, Math.round(mPerCssPx / 0.000264583));
  const targetPx = Math.round(280 * scaleK);
  const maxBarPx = Math.round(400 * scaleK);
  const niceSteps = [
    10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000,
    1000000, 2000000,
  ];
  let barM = niceSteps[0];
  let bestDiff = Infinity;
  for (const s of niceSteps) {
    const px = s / mPerPosterPx;
    if (px <= maxBarPx) {
      const diff = Math.abs(px - targetPx);
      if (diff < bestDiff) {
        bestDiff = diff;
        barM = s;
      }
    }
  }
  const barPx = Math.max(40, Math.round(barM / mPerPosterPx));
  const barLabel = barM >= 1000 ? `${barM / 1000} km` : `${barM} m`;

  // Graphic scale bar (right side of footer)
  const fy = margin + mapH + Math.round(42 * scaleK);
  const sx = totalW - margin - barPx - Math.round(104 * scaleK);
  const sy = fy + Math.round(24 * scaleK);
  const textMaxW = Math.max(240, sx - margin - Math.round(32 * scaleK));

  // Colophon footer
  const titleText = (opts.title || PRESET_SHORT_LABELS[opts.preset]).toUpperCase();
  ctx.fillStyle = '#18201b';
  ctx.font = `700 ${Math.round(42 * scaleK)}px Georgia, "Times New Roman", serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(titleText, margin, fy, textMaxW);

  ctx.fillStyle = '#455048';
  ctx.font = `500 ${Math.round(21 * scaleK)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(
    `${formatDmsShort(opts.lat, 'N', 'S')} · ${formatDmsShort(opts.lng, 'E', 'W')} · SCALE 1:${scaleDenom.toLocaleString()} · ${PRESET_SHORT_LABELS[opts.preset]}`,
    margin,
    fy + Math.round(56 * scaleK),
    textMaxW
  );

  ctx.fillStyle = '#606b63';
  ctx.font = `400 ${Math.round(17 * scaleK)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(
    'bitmaps.app · © OpenStreetMap contributors · OpenMapTiles · USGS National Map / AWS Terrain',
    margin,
    fy + Math.round(94 * scaleK),
    textMaxW
  );

  ctx.fillStyle = '#18201b';
  ctx.fillRect(sx, sy, barPx / 2, Math.round(12 * scaleK));
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = Math.max(1.5, 2 * scaleK);
  ctx.strokeRect(sx, sy, barPx, Math.round(12 * scaleK));
  ctx.font = `600 ${Math.round(17 * scaleK)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText('0', sx, sy + Math.round(18 * scaleK));
  ctx.textAlign = 'right';
  ctx.fillText(barLabel, sx + barPx, sy + Math.round(18 * scaleK));
  ctx.textAlign = 'left';

  // Crisp North Arrow rotated accurately to current map bearing
  const nx = totalW - margin - Math.round(36 * scaleK);
  const ny = fy + Math.round(44 * scaleK);
  const bearRad = (-(opts.bearing ?? 0) * Math.PI) / 180;
  ctx.save();
  ctx.translate(nx, ny);
  ctx.rotate(bearRad);
  ctx.beginPath();
  ctx.moveTo(0, -32 * scaleK);
  ctx.lineTo(13 * scaleK, 10 * scaleK);
  ctx.lineTo(0, 0);
  ctx.lineTo(-13 * scaleK, 10 * scaleK);
  ctx.closePath();
  ctx.fillStyle = '#2d6a4f';
  ctx.fill();
  ctx.strokeStyle = '#18201b';
  ctx.lineWidth = Math.max(1.5, 2 * scaleK);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#18201b';
  ctx.font = `700 ${Math.round(20 * scaleK)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny + Math.round(16 * scaleK));

  const filename = `bitmaps-poster-${opts.preset}-${opts.lat.toFixed(4)}_${opts.lng.toFixed(4)}.png`;
  return downloadCanvasPng(out, filename);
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
