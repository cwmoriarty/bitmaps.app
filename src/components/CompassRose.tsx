import { useEffect, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

interface CompassRoseProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  onUserInteract?: () => void;
}

function normalizeBearing(deg: number): number {
  const mod = ((deg + 180) % 360 + 360) % 360 - 180;
  return Math.abs(mod) < 0.2 ? 0 : mod;
}

export function CompassRose({ mapRef, onUserInteract }: CompassRoseProps) {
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
      duration: 320,
      essential: true,
    });
  };

  return (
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
          transform: `perspective(110px) rotateX(${Math.min(58, pitch)}deg) rotateZ(${-bearing}deg)`,
        }}
      >
        <svg
          width="34"
          height="34"
          viewBox="0 0 33 33"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {/* Stepped 1-bit pixel compass ring */}
          <path
            d="M12 1h9v1h3v1h2v2h2v2h1v3h1v9h-1v3h-1v2h-2v2h-2v1h-3v1h-9v-1H9v-1H7v-2H5v-2H4v-3H3v-9h1V9h1V7h2V5h2V4h3zM12 2v1H9v1H7v2H5v2H4v3H3"
            fill="none"
          />
          <path
            d="M12 2h9v1h3v1h2v2h2v2h1v3h1v9h-1v3h-1v2h-2v2h-2v1h-3v1h-9v-1H9v-1H7v-2H5v-2H4v-3H3v-9h1V9h1V7h2V5h2V4h3V2zm0 1v1H9v1H7v2H6v2H5v3H4v9h1v3h1v2h1v2h2v1h3v1h9v-1h3v-1h2v-2h1v-2h1v-3h1v-9h-1V9h-1V7h-1V5h-2V4h-3V3h-9z"
            fill="currentColor"
            opacity="0.45"
          />

          {/* Intercardinal NE / SE / SW / NW pixel ticks */}
          <rect x="9" y="9" width="2" height="2" fill="currentColor" opacity="0.55" />
          <rect x="22" y="9" width="2" height="2" fill="currentColor" opacity="0.55" />
          <rect x="9" y="22" width="2" height="2" fill="currentColor" opacity="0.55" />
          <rect x="22" y="22" width="2" height="2" fill="currentColor" opacity="0.55" />

          {/* East, West, South cardinal needles */}
          <path d="M20 15h6v1h2v1h-2v1h-6z" fill="currentColor" opacity="0.8" />
          <path d="M7 15h6v3H7v-1H5v-1h2z" fill="currentColor" opacity="0.8" />
          <path d="M15 20h3v6h-1v2h-1v-2h-1z" fill="currentColor" opacity="0.8" />

          {/* North pixel- glyph 'N' (5x5 at top) */}
          <path
            d="M14 4h1v5h-1zM18 4h1v5h-1zM15 5h1v1h-1zM16 6h1v1h-1zM17 7h1v1h-1z"
            className="compass-north-fill"
          />

          {/* Highlighted North pointer needle */}
          <path
            d="M16 10h1v2h1v3h-3v-3h1z"
            className="compass-north-fill"
          />

          {/* Center pivot */}
          <rect x="15" y="15" width="3" height="3" fill="currentColor" />
          <rect x="16" y="16" width="1" height="1" className="compass-north-fill" />
        </svg>
      </span>
    </button>
  );
}
