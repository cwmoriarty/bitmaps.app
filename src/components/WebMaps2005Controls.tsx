import { useEffect, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { PixelIcon, useUiHiRes } from './PixelIcon';

export function WebMaps2005Logo() {
  return (
    <span className="wm05-logo" aria-label="Bitmaps 2005">
      <span className="wm05-word" style={{ color: '#2d6a4f' }}>
        Bitmaps
      </span>{' '}
      <span className="wm05-sub">2005</span>
      <span className="wm05-beta">beta</span>
    </span>
  );
}

interface WebMaps2005NavWidgetProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  onLocateGps: () => void;
  onUserInteract?: () => void;
}

const LADDER_LEVELS = [17, 15.5, 14, 12.5, 11, 9.5, 8, 6.5, 5, 3.5];

function PanArrowSvg({ dir }: { dir: 'up' | 'down' | 'left' | 'right' | 'center' }) {
  const hiRes = useUiHiRes();
  if (hiRes) {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" shapeRendering="geometricPrecision" aria-hidden="true">
        {dir === 'up' && <polygon points="8,3.5 13,10.5 3,10.5" />}
        {dir === 'down' && <polygon points="8,12.5 13,5.5 3,5.5" />}
        {dir === 'left' && <polygon points="3.5,8 10.5,3 10.5,13" />}
        {dir === 'right' && <polygon points="12.5,8 5.5,3 5.5,13" />}
        {dir === 'center' && <circle cx="8" cy="8" r="3" />}
      </svg>
    );
  }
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

export function WebMaps2005NavWidget({
  mapRef,
  onLocateGps,
  onUserInteract,
}: WebMaps2005NavWidgetProps) {
  const [zoom, setZoom] = useState(12);

  useEffect(() => {
    let attachedMap: MapLibreMap | null = null;
    let pollTimer = 0;

    const onZoom = () => {
      if (attachedMap) setZoom(attachedMap.getZoom());
    };

    const attach = () => {
      const map = mapRef.current;
      if (!map) {
        pollTimer = window.setTimeout(attach, 120);
        return;
      }
      attachedMap = map;
      setZoom(map.getZoom());
      map.on('zoom', onZoom);
    };

    attach();

    return () => {
      window.clearTimeout(pollTimer);
      if (attachedMap) {
        attachedMap.off('zoom', onZoom);
      }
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
    <div className="wm05-nav-widget" aria-label="2005 Web Maps pan and zoom controls">
      <div className="wm05-pan-pad">
        <button
          type="button"
          className="wm05-pan-btn up"
          onClick={() => pan(0, -140)}
          title="Pan north"
          aria-label="Pan north"
        >
          <PanArrowSvg dir="up" />
        </button>
        <button
          type="button"
          className="wm05-pan-btn left"
          onClick={() => pan(-140, 0)}
          title="Pan west"
          aria-label="Pan west"
        >
          <PanArrowSvg dir="left" />
        </button>
        <button
          type="button"
          className="wm05-pan-btn center"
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
          className="wm05-pan-btn right"
          onClick={() => pan(140, 0)}
          title="Pan east"
          aria-label="Pan east"
        >
          <PanArrowSvg dir="right" />
        </button>
        <button
          type="button"
          className="wm05-pan-btn down"
          onClick={() => pan(0, 140)}
          title="Pan south"
          aria-label="Pan south"
        >
          <PanArrowSvg dir="down" />
        </button>
      </div>

      <div className="wm05-zoom-ladder">
        <button
          type="button"
          className="wm05-zoom-step"
          onClick={() => setMapZoom((mapRef.current?.getZoom() ?? zoom) + 1)}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <PixelIcon name="plus" size={16} />
        </button>
        <div className="wm05-rungs">
          {LADDER_LEVELS.map((lvl, idx) => (
            <button
              key={lvl}
              type="button"
              className={`wm05-rung ${idx === activeIdx ? 'active' : ''}`}
              onClick={() => setMapZoom(lvl)}
              title={`Zoom level ${Math.round(lvl)}`}
              aria-label={`Zoom level ${Math.round(lvl)}`}
            />
          ))}
        </div>
        <button
          type="button"
          className="wm05-zoom-step"
          onClick={() => setMapZoom((mapRef.current?.getZoom() ?? zoom) - 1)}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <PixelIcon name="minus" size={16} />
        </button>
      </div>
    </div>
  );
}
