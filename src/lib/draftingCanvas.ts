import type { ColorScheme } from './theme';
import type { MapStylePreset } from '../types/map';

const paperPatternCache = new Map<string, HTMLCanvasElement>();

function makeNoiseTile(
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void
): HTMLCanvasElement {
  const existing = paperPatternCache.get(key);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, size);
  paperPatternCache.set(key, c);
  return c;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function getPaperTile(preset: MapStylePreset, scheme: ColorScheme): HTMLCanvasElement | null {
  const key = `${preset}:${scheme}`;
  if (preset === 'parchment') {
    return makeNoiseTile(key, 192, (ctx, s) => {
      const rand = seededRand(0x50a1c4);
      const isDark = scheme === 'dark';
      ctx.clearRect(0, 0, s, s);
      // Warm organic vellum fibers & subtle aged speckling
      for (let i = 0; i < 620; i++) {
        const x = rand() * s;
        const y = rand() * s;
        const len = 3 + rand() * 14;
        const ang = (rand() - 0.5) * 0.65;
        ctx.strokeStyle = isDark
          ? `rgba(215, 185, 138, ${0.02 + rand() * 0.035})`
          : `rgba(110, 78, 38, ${0.03 + rand() * 0.045})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      for (let i = 0; i < 160; i++) {
        const x = rand() * s;
        const y = rand() * s;
        const r = 0.5 + rand() * 1.4;
        ctx.fillStyle = isDark
          ? `rgba(235, 200, 145, ${0.025 + rand() * 0.035})`
          : `rgba(122, 82, 34, ${0.035 + rand() * 0.045})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  if (preset === 'watercolor') {
    return makeNoiseTile(key, 160, (ctx, s) => {
      const rand = seededRand(0x7a7e2c);
      const isDark = scheme === 'dark';
      ctx.clearRect(0, 0, s, s);
      // Cold-press cotton paper dimple tooth
      for (let i = 0; i < 950; i++) {
        const x = rand() * s;
        const y = rand() * s;
        const r = 0.7 + rand() * 2.1;
        ctx.fillStyle = isDark
          ? i % 2 === 0
            ? 'rgba(255, 250, 240, 0.028)'
            : 'rgba(0, 0, 0, 0.06)'
          : i % 2 === 0
            ? 'rgba(92, 82, 68, 0.035)'
            : 'rgba(255, 255, 255, 0.06)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  if (preset === 'woodcut') {
    return makeNoiseTile(key, 160, (ctx, s) => {
      const rand = seededRand(0x300dc7);
      const isDark = scheme === 'dark';
      ctx.clearRect(0, 0, s, s);
      // Horizontal laid-paper wire lines + vertical chain lines
      ctx.strokeStyle = isDark ? 'rgba(235, 228, 212, 0.032)' : 'rgba(55, 45, 32, 0.042)';
      ctx.lineWidth = 1;
      for (let y = 0; y < s; y += 5) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(s, y + 0.5);
        ctx.stroke();
      }
      ctx.strokeStyle = isDark ? 'rgba(235, 228, 212, 0.045)' : 'rgba(55, 45, 32, 0.055)';
      for (let x = 20; x < s; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, s);
        ctx.stroke();
      }
      // Subtle printing ink flecks
      for (let i = 0; i < 220; i++) {
        ctx.fillStyle = isDark ? 'rgba(240, 232, 216, 0.03)' : 'rgba(25, 22, 18, 0.035)';
        ctx.fillRect(rand() * s, rand() * s, 1.2, 1.2);
      }
    });
  }

  if (preset === 'blueprint') {
    return makeNoiseTile(key, 192, (ctx, s) => {
      const rand = seededRand(0xb10e97);
      ctx.clearRect(0, 0, s, s);
      // Cyanotype ferric-salt tonal variation
      for (let i = 0; i < 360; i++) {
        const x = rand() * s;
        const y = rand() * s;
        const r = 1 + rand() * 3.5;
        ctx.fillStyle =
          i % 2 === 0 ? 'rgba(180, 225, 255, 0.022)' : 'rgba(2, 16, 40, 0.045)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  return null;
}

/**
 * Renders smooth, full-DPI hand-drafted paper grain, grids, and archival borders
 * on top of the antialiased native WebGL map (zero WebGL readback).
 */
export function renderDraftingOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  preset: MapStylePreset,
  scheme: ColorScheme
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const isDark = scheme === 'dark';

  // 1. Subtle procedural paper / cyanotype / laid-rag texture tile
  const tile = getPaperTile(preset, scheme);
  if (tile) {
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      ctx.save();
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  // 2. Preset-specific archival framing, drafting grids, and paper edge patina
  if (preset === 'parchment') {
    // Soft warm vellum deckle vignette
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.34,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.56
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, isDark ? 'rgba(10, 6, 2, 0.38)' : 'rgba(116, 82, 36, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (w > 180 && h > 160) {
      const ink = isDark ? 'rgba(220, 194, 148, 0.72)' : 'rgba(56, 36, 18, 0.78)';
      const m1 = 8;
      const m2 = 15;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(m1 + 0.5, m1 + 0.5, w - m1 * 2 - 1, h - m1 * 2 - 1);
      ctx.lineWidth = 1;
      ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

      // Alternating cartographic degree-scale bars along the neatline frame
      const seg = 36;
      ctx.fillStyle = ink;
      for (let x = m2, idx = 0; x < w - m2; x += seg, idx++) {
        const bw = Math.min(seg, w - m2 - x);
        if (idx % 2 === 0) {
          ctx.fillRect(x, m1 + 2, bw, m2 - m1 - 3);
          ctx.fillRect(x, h - m2 + 1, bw, m2 - m1 - 3);
        }
      }
      for (let y = m2, idx = 0; y < h - m2; y += seg, idx++) {
        const bh = Math.min(seg, h - m2 - y);
        if (idx % 2 === 0) {
          ctx.fillRect(m1 + 2, y, m2 - m1 - 3, bh);
          ctx.fillRect(w - m2 + 1, y, m2 - m1 - 3, bh);
        }
      }

      // Corner square medallions
      const corners = [
        [m1, m1],
        [w - m2, m1],
        [m1, h - m2],
        [w - m2, h - m2],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillStyle = isDark ? '#241a10' : '#f4e8cd';
        ctx.fillRect(cx, cy, m2 - m1, m2 - m1);
        ctx.strokeStyle = ink;
        ctx.strokeRect(cx + 0.5, cy + 0.5, m2 - m1 - 1, m2 - m1 - 1);
        ctx.fillStyle = ink;
        ctx.fillRect(cx + 2.5, cy + 2.5, m2 - m1 - 5, m2 - m1 - 5);
      }
    }
    return;
  }

  if (preset === 'watercolor') {
    // Soft warm cold-press margin wash
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.38,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.58
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, isDark ? 'rgba(8, 12, 18, 0.30)' : 'rgba(130, 118, 98, 0.14)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (w > 160 && h > 140) {
      // Hand-inked sketchbook frame with architectural overshot corner strokes
      const m = 12;
      const overshoot = 7;
      ctx.strokeStyle = isDark ? 'rgba(220, 214, 200, 0.55)' : 'rgba(46, 42, 38, 0.62)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      // Top & bottom ruled pen strokes with slight organic breaks
      ctx.moveTo(m - overshoot, m + 0.5);
      ctx.lineTo(w - m + overshoot, m + 0.5);
      ctx.moveTo(m - overshoot, h - m + 0.5);
      ctx.lineTo(w - m + overshoot, h - m + 0.5);
      // Left & right ruled pen strokes
      ctx.moveTo(m + 0.5, m - overshoot);
      ctx.lineTo(m + 0.5, h - m + overshoot);
      ctx.moveTo(w - m + 0.5, m - overshoot);
      ctx.lineTo(w - m + 0.5, h - m + overshoot);
      ctx.stroke();

      // Secondary faint graphite inner pencil guide
      ctx.strokeStyle = isDark ? 'rgba(220, 214, 200, 0.2)' : 'rgba(60, 56, 50, 0.22)';
      ctx.lineWidth = 0.75;
      ctx.strokeRect(m + 4.5, m + 4.5, w - (m + 4) * 2 - 1, h - (m + 4) * 2 - 1);
    }
    return;
  }

  if (preset === 'blueprint') {
    // Crisp technical drafting millimeter + centimeter grid
    const minorStep = 24;
    const majorStep = 96;
    ctx.strokeStyle = isDark ? 'rgba(140, 201, 255, 0.08)' : 'rgba(210, 236, 255, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = minorStep; x < w; x += minorStep) {
      if (x % majorStep === 0) continue;
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = minorStep; y < h; y += minorStep) {
      if (y % majorStep === 0) continue;
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = isDark ? 'rgba(158, 211, 255, 0.18)' : 'rgba(232, 246, 255, 0.22)';
    ctx.beginPath();
    for (let x = majorStep; x < w; x += majorStep) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = majorStep; y < h; y += majorStep) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    if (w > 200 && h > 160) {
      const lineCol = isDark ? 'rgba(176, 222, 255, 0.72)' : 'rgba(235, 247, 255, 0.82)';
      const m1 = 8;
      const m2 = 20;
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(m1 + 0.5, m1 + 0.5, w - m1 * 2 - 1, h - m1 * 2 - 1);
      ctx.lineWidth = 1;
      ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

      // Architectural sheet zone divisions (1..N across top/bottom, A..F along left/right)
      ctx.fillStyle = lineCol;
      ctx.font = '600 9px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const xZones = Math.max(4, Math.min(8, Math.floor((w - m2 * 2) / 140)));
      const xSpan = (w - m2 * 2) / xZones;
      for (let i = 0; i < xZones; i++) {
        const zX = m2 + i * xSpan;
        if (i > 0) {
          ctx.beginPath();
          ctx.moveTo(zX + 0.5, m1);
          ctx.lineTo(zX + 0.5, m2);
          ctx.moveTo(zX + 0.5, h - m2);
          ctx.lineTo(zX + 0.5, h - m1);
          ctx.stroke();
        }
        ctx.fillText(String(i + 1), zX + xSpan / 2, (m1 + m2) / 2);
        ctx.fillText(String(i + 1), zX + xSpan / 2, h - (m1 + m2) / 2);
      }

      const yZones = Math.max(3, Math.min(6, Math.floor((h - m2 * 2) / 140)));
      const ySpan = (h - m2 * 2) / yZones;
      for (let i = 0; i < yZones; i++) {
        const zY = m2 + i * ySpan;
        const letter = String.fromCharCode(65 + i);
        if (i > 0) {
          ctx.beginPath();
          ctx.moveTo(m1, zY + 0.5);
          ctx.lineTo(m2, zY + 0.5);
          ctx.moveTo(w - m2, zY + 0.5);
          ctx.lineTo(w - m1, zY + 0.5);
          ctx.stroke();
        }
        ctx.fillText(letter, (m1 + m2) / 2, zY + ySpan / 2);
        ctx.fillText(letter, w - (m1 + m2) / 2, zY + ySpan / 2);
      }
    }
    return;
  }

  if (preset === 'woodcut') {
    // Subtle letterpress impression border vignette
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.36,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.56
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, isDark ? 'rgba(0, 0, 0, 0.36)' : 'rgba(34, 28, 20, 0.14)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (w > 180 && h > 160) {
      const ink = isDark ? 'rgba(238, 232, 218, 0.82)' : 'rgba(20, 18, 15, 0.86)';
      const m1 = 8;
      const m2 = 16;
      // Bold outer carved woodblock border + fine inner cut
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(m1 + 1.5, m1 + 1.5, w - m1 * 2 - 3, h - m1 * 2 - 3);
      ctx.lineWidth = 1;
      ctx.strokeRect(m2 + 0.5, m2 + 0.5, w - m2 * 2 - 1, h - m2 * 2 - 1);

      // Decorative carved diamond rosettes in the 4 frame corners
      const span = m2 - m1;
      const corners = [
        [m1, m1],
        [w - m2, m1],
        [m1, h - m2],
        [w - m2, h - m2],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillStyle = isDark ? '#151412' : '#f4efe2';
        ctx.fillRect(cx, cy, span, span);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx + 0.5, cy + 0.5, span - 1, span - 1);
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.moveTo(cx + span / 2, cy + 1.5);
        ctx.lineTo(cx + span - 1.5, cy + span / 2);
        ctx.lineTo(cx + span / 2, cy + span - 1.5);
        ctx.lineTo(cx + 1.5, cy + span / 2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}
