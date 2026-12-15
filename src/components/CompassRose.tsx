import { useEffect, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { PixelIcon } from './PixelIcon';

interface CompassRoseProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  showZoomButtons?: boolean;
  onUserInteract?: () => void;
}

function normalizeBearing(deg: number): number {
  const mod = (((deg + 180) % 360) + 360) % 360 - 180;
  return Math.abs(mod) < 0.2 ? 0 : mod;
}

export function CompassRose({
  mapRef,
  showZoomButtons = true,
  onUserInteract,
}: CompassRoseProps) {
  const [bearing, setBearing] = useState(0);
  const [pitch, setPitch] = useState(0);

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

  const isAngled = Math.abs(bearing) >= 0.5 || pitch >= 0.5;

  const handleResetBirdsEye = () => {
    onUserInteract?.();
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      bearing: 0,
      pitch: 0,
      duration: 300,
      essential: true,
    });
  };

  const handleZoomBy = (delta: number) => {
    onUserInteract?.();
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      zoom: Math.max(1, Math.min(20, map.getZoom() + delta)),
      duration: 180,
      essential: true,
    });
  };

  return (
    <div className="bottom-right-controls">
      <button
        type="button"
        className={`compass-rose-btn ${isAngled ? 'is-angled' : ''}`}
        onClick={handleResetBirdsEye}
        title={
          isAngled
            ? `Reset to bird's-eye view (Pitch ${Math.round(pitch)}°, Heading ${Math.round((bearing + 360) % 360)}°)`
            : "Bird's-eye view (North-up, 0° tilt)"
        }
        aria-label="Reset map angle to bird's-eye north-up view"
      >
        <span
          className="compass-rose-dial"
          style={{
            transform: isAngled
              ? `perspective(112px) rotateX(${Math.round(Math.min(58, pitch))}deg) rotateZ(${Math.round(-bearing)}deg)`
              : undefined,
          }}
        >
          {/* Exact 1:1 32x32 viewBox constructed strictly from 2x2 even-coordinate pixel blocks */}
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            {/* Outer stepped 2x2 pixel ring */}
            <path
              d="M10 2h12v2H10zM6 4h4v2H6zM22 4h4v2h-4zM4 6h2v4H4zM26 6h2v4h-2zM2 10h2v12H2zM28 10h2v12h-2zM4 22h2v4H4zM26 22h2v4h-2zM6 26h4v2H6zM22 26h4v2h-4zM10 28h12v2H10z"
              fill="currentColor"
              opacity="0.5"
            />

            {/* Intercardinal 2x2 ticks */}
            <rect x="8" y="8" width="2" height="2" fill="currentColor" opacity="0.6" />
            <rect x="22" y="8" width="2" height="2" fill="currentColor" opacity="0.6" />
            <rect x="8" y="22" width="2" height="2" fill="currentColor" opacity="0.6" />
            <rect x="22" y="22" width="2" height="2" fill="currentColor" opacity="0.6" />

            {/* East, West, South cardinal 2x2 needles */}
            <rect x="20" y="14" width="6" height="4" fill="currentColor" opacity="0.85" />
            <rect x="6" y="14" width="6" height="4" fill="currentColor" opacity="0.85" />
            <rect x="14" y="20" width="4" height="6" fill="currentColor" opacity="0.85" />

            {/* North 'N' glyph + North pointer on 2x2 grid */}
            <path
              d="M12 4h2v6h-2zM18 4h2v6h-2zM14 6h2v2h-2zM16 8h2v2h-2zM14 10h4v4h-4z"
              className="compass-north-fill"
            />

            {/* Center 4x4 pivot */}
            <rect x="14" y="14" width="4" height="4" fill="currentColor" />
            <rect x="14" y="14" width="2" height="2" className="compass-north-fill" />
          </svg>
        </span>
      </button>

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
