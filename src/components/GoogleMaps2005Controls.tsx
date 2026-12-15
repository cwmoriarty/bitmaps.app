import { useEffect, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { PixelIcon } from './PixelIcon';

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

function PanArrowSvg({ dir }: { dir: 'up' | 'down' | 'left' | 'right' | 'center' }) {
  const path =
    dir === 'up'
      ? 'M6 4h4v2H6zM4 6h8v2H4zM2 8h12v2H2z'
      : dir === 'down'
        ? 'M2 6h12v2H2zM4 8h8v2H4zM6 10h4v2H6z'
        : dir === 'left'
          ? 'M8 2h2v12H8zM6 4h2v8H6zM4 6h2v4H4z'
          : dir === 'right'
            ? 'M6 2h2v12H6zM8 4h2v8H8zM10 6h2v4h-2z'
            : 'M6 4h4v8H6zM4 6h8v4H4z';
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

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
    mapRef.current?.panBy([dx, dy], { duration: 0 });
  };

  const setMapZoom = (z: number) => {
    onUserInteract?.();
    mapRef.current?.jumpTo({ zoom: Math.max(2, Math.min(19, Math.round(z * 2) / 2)) });
  };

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
          <PanArrowSvg dir="up" />
        </button>
        <button
          type="button"
          className="gm05-pan-btn left"
          onClick={() => pan(-140, 0)}
          title="Pan west"
          aria-label="Pan west"
        >
          <PanArrowSvg dir="left" />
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
          <PanArrowSvg dir="center" />
        </button>
        <button
          type="button"
          className="gm05-pan-btn right"
          onClick={() => pan(140, 0)}
          title="Pan east"
          aria-label="Pan east"
        >
          <PanArrowSvg dir="right" />
        </button>
        <button
          type="button"
          className="gm05-pan-btn down"
          onClick={() => pan(0, 140)}
          title="Pan south"
          aria-label="Pan south"
        >
          <PanArrowSvg dir="down" />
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
          <PixelIcon name="plus" size={16} />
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
          <PixelIcon name="minus" size={16} />
        </button>
      </div>
    </div>
  );
}
