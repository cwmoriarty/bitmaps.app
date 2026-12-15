import { useEffect, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

export function Google2005Logo() {
  return (
    <span className="gm05-logo" aria-label="Google Maps 2005">
      <span className="gm05-word">
        <span style={{ color: '#1851ce' }}>G</span>
        <span style={{ color: '#c61800' }}>o</span>
        <span style={{ color: '#efba00' }}>o</span>
        <span style={{ color: '#1851ce' }}>g</span>
        <span style={{ color: '#219a31' }}>l</span>
        <span style={{ color: '#c61800' }}>e</span>
      </span>{' '}
      <span className="gm05-sub">maps</span>
      <span className="gm05-beta">beta</span>
    </span>
  );
}

interface GoogleMaps2005NavWidgetProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  onLocateGps: () => void;
  onUserInteract?: () => void;
}

const LADDER_LEVELS = [17, 15.5, 14, 12.5, 11, 9.5, 8, 6.5, 5, 3.5];

export function GoogleMaps2005NavWidget({
  mapRef,
  onLocateGps,
  onUserInteract,
}: GoogleMaps2005NavWidgetProps) {
  const [zoom, setZoom] = useState(12);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    setZoom(map.getZoom());
    const onZoom = () => setZoom(map.getZoom());
    map.on('zoom', onZoom);
    return () => {
      map.off('zoom', onZoom);
    };
  }, [mapRef]);

  const pan = (dx: number, dy: number) => {
    onUserInteract?.();
    mapRef.current?.panBy([dx, dy], { duration: 220 });
  };

  const setMapZoom = (z: number) => {
    onUserInteract?.();
    mapRef.current?.easeTo({ zoom: Math.max(2, Math.min(18, z)), duration: 200 });
  };

  // Find closest rung index for current zoom
  let activeIdx = 0;
  let bestDiff = Infinity;
  LADDER_LEVELS.forEach((lvl, idx) => {
    const d = Math.abs(zoom - lvl);
    if (d < bestDiff) {
      bestDiff = d;
      activeIdx = idx;
    }
  });

  return (
    <div className="gm05-nav-widget" aria-label="2005 Google Maps pan and zoom controls">
      <div className="gm05-pan-pad">
        <button
          type="button"
          className="gm05-pan-btn up"
          onClick={() => pan(0, -140)}
          title="Pan north"
          aria-label="Pan north"
        >
          ▲
        </button>
        <button
          type="button"
          className="gm05-pan-btn left"
          onClick={() => pan(-140, 0)}
          title="Pan west"
          aria-label="Pan west"
        >
          ◀
        </button>
        <button
          type="button"
          className="gm05-pan-btn center"
          onClick={() => {
            onUserInteract?.();
            onLocateGps();
          }}
          title="Center on GPS location"
          aria-label="Center on GPS location"
        >
          ●
        </button>
        <button
          type="button"
          className="gm05-pan-btn right"
          onClick={() => pan(140, 0)}
          title="Pan east"
          aria-label="Pan east"
        >
          ▶
        </button>
        <button
          type="button"
          className="gm05-pan-btn down"
          onClick={() => pan(0, 140)}
          title="Pan south"
          aria-label="Pan south"
        >
          ▼
        </button>
      </div>

      <div className="gm05-zoom-ladder">
        <button
          type="button"
          className="gm05-zoom-step"
          onClick={() => setMapZoom(zoom + 1)}
          title="Zoom in"
          aria-label="Zoom in"
        >
          +
        </button>
        <div className="gm05-rungs">
          {LADDER_LEVELS.map((lvl, idx) => (
            <button
              key={lvl}
              type="button"
              className={`gm05-rung ${idx === activeIdx ? 'active' : ''}`}
              onClick={() => setMapZoom(lvl)}
              title={`Zoom level ${Math.round(lvl)}`}
              aria-label={`Zoom level ${Math.round(lvl)}`}
            />
          ))}
        </div>
        <button
          type="button"
          className="gm05-zoom-step"
          onClick={() => setMapZoom(zoom - 1)}
          title="Zoom out"
          aria-label="Zoom out"
        >
          −
        </button>
      </div>
    </div>
  );
}
