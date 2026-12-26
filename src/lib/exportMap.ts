import type { MapStylePreset } from '../types/map';

/**
 * Composites all currently visible map / retro / drafting / terrain / label / game canvases
 * into a single clean PNG image (zero UI chrome) and downloads it.
 */
export function exportViewportPng(
  preset: MapStylePreset,
  lat: number,
  lng: number
): boolean {
  const root = document.querySelector('.app-shell') as HTMLElement | null;
  if (!root) return false;

  // Gather visible canvases in paint order (skip hidden WebGL base when retro/drafting/game covers it)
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

  const rootRect = root.getBoundingClientRect();
  for (const canvas of allCanvases) {
    // Skip tiny minimap canvas inside Iso City so only the main viewport composites cleanly
    if (canvas.classList.contains('sc2k-minimap-canvas')) continue;
    const rect = canvas.getBoundingClientRect();
    const dx = Math.round((rect.left - rootRect.left) * dpr);
    const dy = Math.round((rect.top - rootRect.top) * dpr);
    const dw = Math.round(rect.width * dpr);
    const dh = Math.round(rect.height * dpr);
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

  // Stamp clean attribution watermark in bottom-right corner of exported PNG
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
