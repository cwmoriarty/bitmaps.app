import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { PixelIcon, useUiHiRes } from './PixelIcon';

interface CompassRoseProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  showZoomButtons?: boolean;
  onUserInteract?: () => void;
}

function normalizeBearing(deg: number): number {
  const mod = ((((deg + 180) % 360) + 360) % 360) - 180;
  return Math.abs(mod) < 0.2 ? 0 : mod;
}

function toHeading360(bearing: number): number {
  return ((Math.round(bearing) % 360) + 360) % 360;
}

function RoseDialSvg({ size, hiRes }: { size: 32 | 64; hiRes: boolean }) {
  if (hiRes) {
    const isLarge = size === 64;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        {/* Outer & inner graduated bezel rings */}
        <circle
          cx="32"
          cy="32"
          r="28.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={isLarge ? '1.3' : '1.8'}
          opacity="0.48"
        />
        <circle
          cx="32"
          cy="32"
          r="23.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={isLarge ? '0.75' : '1'}
          opacity="0.24"
        />

        {/* Degree ring tick marks */}
        <g stroke="currentColor" strokeLinecap="round" opacity="0.55">
          {/* 45-degree intercardinal ticks */}
          <line x1="48.6" y1="15.4" x2="51.4" y2="12.6" strokeWidth={isLarge ? '1.2' : '1.6'} />
          <line x1="15.4" y1="15.4" x2="12.6" y2="12.6" strokeWidth={isLarge ? '1.2' : '1.6'} />
          <line x1="48.6" y1="48.6" x2="51.4" y2="51.4" strokeWidth={isLarge ? '1.2' : '1.6'} />
          <line x1="15.4" y1="48.6" x2="12.6" y2="51.4" strokeWidth={isLarge ? '1.2' : '1.6'} />
          {isLarge && (
            <>
              {/* Fine 22.5-degree ticks on expanded wheel */}
              <line x1="41.4" y1="9.3" x2="42.7" y2="6.1" strokeWidth="0.9" opacity="0.6" />
              <line x1="54.7" y1="22.6" x2="57.9" y2="21.3" strokeWidth="0.9" opacity="0.6" />
              <line x1="54.7" y1="41.4" x2="57.9" y2="42.7" strokeWidth="0.9" opacity="0.6" />
              <line x1="41.4" y1="54.7" x2="42.7" y2="57.9" strokeWidth="0.9" opacity="0.6" />
              <line x1="22.6" y1="54.7" x2="21.3" y2="57.9" strokeWidth="0.9" opacity="0.6" />
              <line x1="9.3" y1="41.4" x2="6.1" y2="42.7" strokeWidth="0.9" opacity="0.6" />
              <line x1="9.3" y1="22.6" x2="6.1" y2="21.3" strokeWidth="0.9" opacity="0.6" />
              <line x1="22.6" y1="9.3" x2="21.3" y2="6.1" strokeWidth="0.9" opacity="0.6" />
            </>
          )}
        </g>

        {/* Subtle intercardinal minor star points */}
        <polygon
          points="32,32 42.5,21.5 34.8,32 42.5,42.5 32,34.8 21.5,42.5 29.2,32 21.5,21.5 32,29.2"
          fill="currentColor"
          opacity="0.22"
        />

        {/* East / West / South faceted cartographic needles */}
        {/* East */}
        <polygon points="32,32 54.5,32 35.5,28.5" fill="currentColor" opacity="0.72" />
        <polygon points="32,32 54.5,32 35.5,35.5" fill="currentColor" opacity="0.34" />
        {/* West */}
        <polygon points="32,32 9.5,32 28.5,35.5" fill="currentColor" opacity="0.72" />
        <polygon points="32,32 9.5,32 28.5,28.5" fill="currentColor" opacity="0.34" />
        {/* South */}
        <polygon points="32,32 32,55.5 28.2,35.8" fill="currentColor" opacity="0.82" />
        <polygon points="32,32 32,55.5 35.8,35.8" fill="currentColor" opacity="0.38" />

        {/* North faceted crimson/accent pointer */}
        <polygon points="32,7.5 36.2,32 32,32" className="compass-north-fill" />
        <polygon points="32,7.5 27.8,32 32,32" className="compass-north-fill" opacity="0.62" />

        {/* Crisp center pivot */}
        <circle cx="32" cy="32" r="3.4" fill="currentColor" />
        <circle cx="32" cy="32" r="1.6" fill="var(--surface, #ffffff)" />
      </svg>
    );
  }

  if (size === 32) {
    return (
      <svg
        width={24}
        height={24}
        viewBox="0 0 24 24"
        shapeRendering="crispEdges"
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        {/* Crisp 1:1 virtual-pixel 24x24 octagonal bezel ring (never fractionally scaled at any CRT res) */}
        <path
          d="M8 1h8v1H8zM6 2h2v1H6zM16 2h2v1h-2zM4 3h2v1H4zM18 3h2v1h-2zM3 4h1v2H3zM20 4h1v2h-1zM2 6h1v2H2zM21 6h1v2h-1zM1 8h1v8H1zM22 8h1v8h-1zM2 16h1v2H2zM21 16h1v2h-1zM3 18h1v2H3zM20 18h1v2h-1zM4 20h2v1H4zM18 20h2v1h-2zM6 21h2v1H6zM16 21h2v1h-2zM8 22h8v1H8z"
          fill="currentColor"
          opacity="0.72"
        />
        {/* 1px intercardinal ticks */}
        <path
          d="M5 5h1v1H5zM18 5h1v1h-1zM5 18h1v1H5zM18 18h1v1h-1z"
          fill="currentColor"
          opacity="0.6"
        />
        {/* Crisp 1px East, West, and South needles */}
        <path d="M14 11h6v2h-6zM15 10h2v1h-2zM15 13h2v1h-2z" fill="currentColor" opacity="0.85" />
        <path d="M4 11h6v2H4zM7 10h2v1H7zM7 13h2v1H7z" fill="currentColor" opacity="0.85" />
        <path d="M11 14h2v6h-2zM10 15h1v2h-1zM13 15h1v2h-1z" fill="currentColor" opacity="0.85" />
        {/* Crisp 1px 'N' glyph + North pointer */}
        <path
          d="M10 3h1v4h-1zM11 4h1v1h-1zM12 5h1v1h-1zM13 3h1v4h-1zM11 8h2v2h-2zM10 9h1v1h-1zM13 9h1v1h-1z"
          className="compass-north-fill"
        />
        {/* 1:1 center jewel pivot */}
        <rect x="10" y="10" width="4" height="4" fill="currentColor" />
        <rect x="11" y="11" width="2" height="2" className="compass-north-fill" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      {/* Crisp 1:1 virtual-pixel octagonal bezel ring matching exact map & 1px UI pixel density */}
      <path
        d="M11 2h10v1H11zM8 3h3v1H8zM21 3h3v1h-3zM6 4h2v1H6zM24 4h2v1h-2zM5 5h1v1H5zM26 5h1v1h-1zM4 6h1v2H4zM27 6h1v2h-1zM3 8h1v3H3zM28 8h1v3h-1zM2 11h1v10H2zM29 11h1v10h-1zM3 21h1v3H3zM28 21h1v3h-1zM4 24h1v2H4zM27 24h1v2h-1zM5 26h1v1H5zM26 26h1v1h-1zM6 27h2v1H6zM24 27h2v1h-2zM8 28h3v1H8zM21 28h3v1h-3zM11 29h10v1H11z"
        fill="currentColor"
        opacity="0.7"
      />

      {/* 1px intercardinal ticks */}
      <path
        d="M7 7h1v1H7zM8 8h1v1H8zM24 7h1v1h-1zM23 8h1v1h-1zM7 24h1v1H7zM8 23h1v1H8zM24 24h1v1h-1zM23 23h1v1h-1z"
        fill="currentColor"
        opacity="0.6"
      />

      {/* Crisp 1px-stepped East, West, and South needles */}
      <path
        d="M18 15h8v2h-8zM26 15h1v2h-1zM19 14h4v1h-4zM19 17h4v1h-4z"
        fill="currentColor"
        opacity="0.85"
      />
      <path
        d="M6 15h8v2H6zM5 15h1v2H5zM9 14h4v1H9zM9 17h4v1H9z"
        fill="currentColor"
        opacity="0.85"
      />
      <path
        d="M15 18h2v8h-2zM15 26h2v1h-2zM14 19h1v4h-1zM17 19h1v4h-1z"
        fill="currentColor"
        opacity="0.85"
      />

      {/* Crisp 1px 'N' glyph + North pointer */}
      <path
        d="M14 4h1v5h-1zM15 5h1v1h-1zM16 6h1v1h-1zM17 4h1v5h-1zM15 10h2v4h-2zM14 11h1v3h-1zM17 11h1v3h-1z"
        className="compass-north-fill"
      />

      {/* Crisp 1:1 center jewel pivot */}
      <rect x="14" y="14" width="4" height="4" fill="currentColor" />
      <rect x="15" y="15" width="2" height="2" className="compass-north-fill" />
    </svg>
  );
}

export function CompassRose({
  mapRef,
  showZoomButtons = true,
  onUserInteract,
}: CompassRoseProps) {
  const hiRes = useUiHiRes();
  const [bearing, setBearing] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [activeToolbarIdx, setActiveToolbarIdx] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const dialRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startAngleRad: number;
    startBearing: number;
    lastBearing: number;
  } | null>(null);

  useEffect(() => {
    let attachedMap: MapLibreMap | null = null;
    let pollTimer = 0;

    const sync = () => {
      const m = mapRef.current;
      if (!m) return;
      setBearing(normalizeBearing(m.getBearing()));
      setPitch(m.getPitch() < 0.2 ? 0 : m.getPitch());
    };

    const attach = () => {
      const m = mapRef.current;
      if (!m) {
        pollTimer = window.setTimeout(attach, 120);
        return;
      }
      attachedMap = m;
      sync();
      m.on('rotate', sync);
      m.on('pitch', sync);
      m.on('moveend', sync);
    };

    attach();

    return () => {
      window.clearTimeout(pollTimer);
      if (attachedMap) {
        attachedMap.off('rotate', sync);
        attachedMap.off('pitch', sync);
        attachedMap.off('moveend', sync);
      }
    };
  }, [mapRef]);

  // Light-dismiss on outside pointerdown or Escape key when expanded
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const supportsNativeFocusGroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

  const isAngled = Math.abs(bearing) >= 0.5 || pitch >= 0.5;
  const isTilted = pitch >= 15;
  const headingDeg = toHeading360(bearing);
  const headingText = String(headingDeg).padStart(3, '0');

  const setMapBearing = (nextBearing: number) => {
    onUserInteract?.();
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({ bearing: normalizeBearing(Math.round(nextBearing)) });
  };

  const handleResetBirdsEye = () => {
    onUserInteract?.();
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({
      bearing: 0,
      pitch: 0,
    });
  };

  const handleToggleTilt = () => {
    onUserInteract?.();
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({
      pitch: isTilted ? 0 : 45,
    });
  };

  const handleZoomBy = (delta: number) => {
    onUserInteract?.();
    const map = mapRef.current;
    if (!map) return;
    const nextZoom = Math.max(2, Math.min(19, Math.round((map.getZoom() + delta) * 2) / 2));
    map.jumpTo({ zoom: nextZoom });
  };

  const handleDialPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = dialRef.current;
    const map = mapRef.current;
    if (!el || !map) return;
    e.preventDefault();
    onUserInteract?.();
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const startAngleRad = Math.atan2(e.clientY - cy, e.clientX - cx);
    const startBearing = map.getBearing();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startAngleRad,
      startBearing,
      lastBearing: normalizeBearing(Math.round(startBearing)),
    };
    el.setPointerCapture(e.pointerId);
  };

  const handleDialPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const el = dialRef.current;
    const map = mapRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !el || !map) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (Math.hypot(e.clientX - cx, e.clientY - cy) < 6) return;
    const angleNow = Math.atan2(e.clientY - cy, e.clientX - cx);
    const deltaDeg = ((angleNow - drag.startAngleRad) * 180) / Math.PI;
    // Dragging clockwise on screen (+deltaDeg) rotates map clockwise (bearing decreases)
    const nextBearing = normalizeBearing(Math.round(drag.startBearing - deltaDeg));
    if (nextBearing === drag.lastBearing) return;
    drag.lastBearing = nextBearing;
    map.jumpTo({ bearing: nextBearing }, { continuous: true });
  };

  const handleDialPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    if (dialRef.current?.hasPointerCapture(e.pointerId)) {
      dialRef.current.releasePointerCapture(e.pointerId);
    }
  };

  const handleDialKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setMapBearing(bearing + 15);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setMapBearing(bearing - 15);
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleResetBirdsEye();
    }
  };

  const handleToolbarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (supportsNativeFocusGroup || !toolbarRef.current) return;
    const buttons = Array.from(toolbarRef.current.querySelectorAll<HTMLButtonElement>('button'));
    if (buttons.length === 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') {
      nextIdx = (activeToolbarIdx + 1) % buttons.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (activeToolbarIdx - 1 + buttons.length) % buttons.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = buttons.length - 1;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      setActiveToolbarIdx(nextIdx);
      buttons[nextIdx]?.focus();
    }
  };

  return (
    <div ref={rootRef} className="bottom-right-controls">
      <div className="compass-slot">
        {expanded && (
          <div className="compass-expanded-panel" role="group" aria-label="Compass rose map rotation">
            <div className="compass-panel-header">
              <span className="compass-hdg-readout">HDG {headingText}°</span>
              <button
                type="button"
                className="compass-close-btn"
                onClick={() => setExpanded(false)}
                title="Collapse compass rose"
                aria-label="Collapse compass rose"
              >
                <PixelIcon name="close" size={16} />
              </button>
            </div>

            <div className="compass-wheel-stage">
              <button
                type="button"
                className="compass-cardinal-btn north"
                onClick={() => setMapBearing(0)}
                title="Face North (0°)"
                aria-label="N — Face North"
              >
                N
              </button>
              <button
                type="button"
                className="compass-cardinal-btn west"
                onClick={() => setMapBearing(-90)}
                title="Face West (270°)"
                aria-label="W — Face West"
              >
                W
              </button>

              <div
                ref={dialRef}
                role="slider"
                tabIndex={0}
                className="compass-dial-interactive"
                aria-label="Drag to rotate map heading"
                aria-valuemin={0}
                aria-valuemax={359}
                aria-valuenow={headingDeg}
                aria-valuetext={`${headingDeg} degrees`}
                title="Drag around the compass rose to rotate the map"
                onPointerDown={handleDialPointerDown}
                onPointerMove={handleDialPointerMove}
                onPointerUp={handleDialPointerEnd}
                onPointerCancel={handleDialPointerEnd}
                onKeyDown={handleDialKeyDown}
              >
                <span
                  className="compass-rose-dial"
                  style={{
                    transform: isAngled
                      ? `perspective(160px) rotateX(${(hiRes ? Math.min(52, pitch) : Math.round(Math.min(52, pitch))).toFixed(1)}deg) rotateZ(${(hiRes ? -bearing : Math.round(-bearing)).toFixed(1)}deg)`
                      : undefined,
                  }}
                >
                  <RoseDialSvg size={64} hiRes={hiRes} />
                </span>
              </div>

              <button
                type="button"
                className="compass-cardinal-btn east"
                onClick={() => setMapBearing(90)}
                title="Face East (90°)"
                aria-label="E — Face East"
              >
                E
              </button>
              <button
                type="button"
                className="compass-cardinal-btn south"
                onClick={() => setMapBearing(180)}
                title="Face South (180°)"
                aria-label="S — Face South"
              >
                S
              </button>
            </div>

            <div
              ref={toolbarRef}
              role="toolbar"
              {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
              aria-label="Compass rotation actions"
              className="compass-action-toolbar"
              onKeyDown={handleToolbarKeyDown}
              onFocus={(e) => {
                if (supportsNativeFocusGroup || !toolbarRef.current) return;
                if (!(e.target instanceof HTMLButtonElement)) return;
                const buttons = Array.from(toolbarRef.current.querySelectorAll<HTMLButtonElement>('button'));
                const idx = buttons.indexOf(e.target);
                if (idx >= 0) setActiveToolbarIdx(idx);
              }}
            >
              <div role="group" aria-label="Step and reset rotation" className="compass-action-group">
                <button
                  type="button"
                  className="compass-action-btn"
                  tabIndex={supportsNativeFocusGroup ? undefined : activeToolbarIdx === 0 ? 0 : -1}
                  onClick={() => setMapBearing(bearing - 15)}
                  title="Decrease heading 15°"
                  aria-label="Decrease heading 15 degrees"
                >
                  -15°
                </button>
                <button
                  type="button"
                  className="compass-action-btn"
                  tabIndex={supportsNativeFocusGroup ? undefined : activeToolbarIdx === 1 ? 0 : -1}
                  onClick={handleResetBirdsEye}
                  title="Reset to bird's-eye North-up (0° heading, 0° tilt)"
                  aria-label="NORTH — Reset bird's-eye view"
                >
                  NORTH
                </button>
                <button
                  type="button"
                  className="compass-action-btn"
                  tabIndex={supportsNativeFocusGroup ? undefined : activeToolbarIdx === 2 ? 0 : -1}
                  onClick={() => setMapBearing(bearing + 15)}
                  title="Increase heading 15°"
                  aria-label="Increase heading 15 degrees"
                >
                  +15°
                </button>
              </div>
              <span role="separator" aria-orientation="vertical" className="compass-toolbar-sep" />
              <button
                type="button"
                className="compass-action-btn"
                aria-pressed={isTilted}
                tabIndex={supportsNativeFocusGroup ? undefined : activeToolbarIdx === 3 ? 0 : -1}
                onClick={handleToggleTilt}
                title="Toggle 45° oblique tilt"
                aria-label="TILT — Toggle 45 degree map tilt"
              >
                TILT
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          className={`compass-rose-btn ${isAngled ? 'is-angled' : ''}`}
          aria-expanded={expanded}
          onClick={() => {
            onUserInteract?.();
            setExpanded((prev) => !prev);
          }}
          title={
            expanded
              ? 'Collapse compass rose controls'
              : `Expand compass rose to rotate map (Heading ${headingText}°, Pitch ${Math.round(pitch)}°)`
          }
          aria-label="Compass rose rotation controls"
        >
          <span
            className="compass-rose-dial"
            style={{
              transform: isAngled
                ? `perspective(112px) rotateX(${(hiRes ? Math.min(58, pitch) : Math.round(Math.min(58, pitch))).toFixed(1)}deg) rotateZ(${(hiRes ? -bearing : Math.round(-bearing)).toFixed(1)}deg)`
                : undefined,
            }}
          >
            <RoseDialSvg size={32} hiRes={hiRes} />
          </span>
        </button>
      </div>

      {showZoomButtons && (
        <div className="pixel-zoom-group" role="group" aria-label="Map zoom controls">
          <button
            type="button"
            className="pixel-zoom-btn"
            onClick={() => handleZoomBy(1)}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <PixelIcon name="plus" size={16} />
          </button>
          <button
            type="button"
            className="pixel-zoom-btn"
            onClick={() => handleZoomBy(-1)}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <PixelIcon name="minus" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
