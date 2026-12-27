import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap, GeoJSONSource } from 'maplibre-gl';
import type { LngLat } from '../types/map';
import {
  downloadGpxFile,
  formatArea,
  parseGpxXml,
  samplePathElevationProfile,
  type ElevationProfileResult,
  type ProfileSample,
} from '../lib/gpx';
import { formatDistance } from '../lib/api';

interface BackcountryMeasurePanelProps {
  open: boolean;
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  points: Array<LngLat & { elevM?: number }>;
  trackName: string;
  onChangePoints: (pts: Array<LngLat & { elevM?: number }>, name?: string) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const SOURCE_ID = 'bitmaps-measure-source';
const HOVER_SOURCE_ID = 'bitmaps-measure-hover-source';
const LAYER_POLY_ID = 'bitmaps-measure-poly';
const LAYER_LINE_ID = 'bitmaps-measure-line';
const LAYER_PTS_ID = 'bitmaps-measure-pts';
const LAYER_HOVER_ID = 'bitmaps-measure-hover';

export function BackcountryMeasurePanel({
  open,
  mapRef,
  points,
  trackName,
  onChangePoints,
  onClose,
  onNotify,
}: BackcountryMeasurePanelProps) {
  const [profile, setProfile] = useState<ElevationProfileResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [hoverSample, setHoverSample] = useState<ProfileSample | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const removeMeasureLayers = (map: MapLibreMap | null) => {
    if (!map) return;
    try {
      for (const id of [LAYER_HOVER_ID, LAYER_PTS_ID, LAYER_LINE_ID, LAYER_POLY_ID]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      if (map.getSource(HOVER_SOURCE_ID)) map.removeSource(HOVER_SOURCE_ID);
      if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
    } catch {
      // Map may already be destroyed during teardown
    }
  };

  // Ensure layers/source are always cleaned up when BackcountryMeasurePanel unmounts
  useEffect(() => {
    return () => {
      removeMeasureLayers(mapRef.current);
    };
  }, [mapRef]);

  // Dismiss Measure tool on Escape when drawer is not open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.drawer')) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Sample DEM elevation profile whenever points change
  useEffect(() => {
    if (!open || points.length === 0) {
      setProfile(null);
      setHoverSample(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void samplePathElevationProfile(points)
      .then((res) => {
        if (!cancelled) setProfile(res);
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, points]);

  // Draw live measure polyline, optional area polygon, and vertex dots (decoupled from hover scrub)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const buildTrackGeoJson = (): GeoJSON.FeatureCollection => {
      const features: GeoJSON.Feature[] = [];
      // Only show enclosed area fill for compact manually-clicked polygons (<= 60 vertices)
      if (points.length >= 3 && points.length <= 60) {
        features.push({
          type: 'Feature',
          properties: { kind: 'poly' },
          geometry: {
            type: 'Polygon',
            coordinates: [[...points.map((p) => [p.lng, p.lat]), [points[0].lng, points[0].lat]]],
          },
        });
      }
      if (points.length >= 2) {
        features.push({
          type: 'Feature',
          properties: { kind: 'line' },
          geometry: {
            type: 'LineString',
            coordinates: points.map((p) => [p.lng, p.lat]),
          },
        });
      }
      // Emit individual vertex markers only for compact paths so large GPX imports stay 60fps
      if (points.length <= 200) {
        for (let i = 0; i < points.length; i++) {
          features.push({
            type: 'Feature',
            properties: { kind: 'pt', idx: i + 1 },
            geometry: { type: 'Point', coordinates: [points[i].lng, points[i].lat] },
          });
        }
      }
      return { type: 'FeatureCollection', features };
    };

    const syncLayers = () => {
      try {
        if (!map.getStyle()?.layers?.length) return;
        const fc = buildTrackGeoJson();
        const existing = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
        if (existing) {
          existing.setData(fc);
          return;
        }
        map.addSource(SOURCE_ID, { type: 'geojson', data: fc });
        map.addLayer({
          id: LAYER_POLY_ID,
          type: 'fill',
          source: SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'poly'],
          paint: { 'fill-color': '#2d6a4f', 'fill-opacity': 0.14 },
        });
        map.addLayer({
          id: LAYER_LINE_ID,
          type: 'line',
          source: SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'line'],
          paint: {
            'line-color': '#ff4f2b',
            'line-width': 3,
            'line-dasharray': [2, 1],
          },
        });
        map.addLayer({
          id: LAYER_PTS_ID,
          type: 'circle',
          source: SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'pt'],
          paint: {
            'circle-radius': 5,
            'circle-color': '#ffffff',
            'circle-stroke-color': '#ff4f2b',
            'circle-stroke-width': 2,
          },
        });
      } catch {
        // Style still initializing; styledata / style.load listener will retry
      }
    };

    if (!open) {
      removeMeasureLayers(map);
      return;
    }

    syncLayers();
    map.on('style.load', syncLayers);
    map.on('styledata', syncLayers);
    return () => {
      map.off('style.load', syncLayers);
      map.off('styledata', syncLayers);
    };
  }, [open, mapRef, points]);

  // Separate lightweight GeoJSON source for elevation chart hover dot (zero full-track re-uploads!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !open) return;

    const syncHover = () => {
      try {
        if (!map.getStyle()?.layers?.length) return;
        const fc: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: hoverSample
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'Point', coordinates: [hoverSample.lng, hoverSample.lat] },
                },
              ]
            : [],
        };
        const existing = map.getSource(HOVER_SOURCE_ID) as GeoJSONSource | undefined;
        if (existing) {
          existing.setData(fc);
          return;
        }
        map.addSource(HOVER_SOURCE_ID, { type: 'geojson', data: fc });
        map.addLayer({
          id: LAYER_HOVER_ID,
          type: 'circle',
          source: HOVER_SOURCE_ID,
          paint: {
            'circle-radius': 6,
            'circle-color': '#ffd43b',
            'circle-stroke-color': '#000000',
            'circle-stroke-width': 2,
          },
        });
      } catch {
        // Ignore while style is transitioning
      }
    };

    syncHover();
    map.on('style.load', syncHover);
    return () => {
      map.off('style.load', syncHover);
    };
  }, [open, mapRef, hoverSample]);

  if (!open) return null;

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseGpxXml(text);
      onChangePoints(parsed.points, parsed.name);
      const map = mapRef.current;
      if (map && parsed.points.length > 0) {
        let minLng = Infinity,
          maxLng = -Infinity,
          minLat = Infinity,
          maxLat = -Infinity;
        for (const p of parsed.points) {
          if (p.lng < minLng) minLng = p.lng;
          if (p.lng > maxLng) maxLng = p.lng;
          if (p.lat < minLat) minLat = p.lat;
          if (p.lat > maxLat) maxLat = p.lat;
        }
        map.fitBounds(
          [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
          { padding: 64, duration: 300, maxZoom: 15 }
        );
      }
      onNotify(`Loaded GPX (${parsed.points.length} pts)`);
    } catch (err) {
      onNotify((err as Error)?.message || 'Invalid GPX');
    }
  };

  const handleExportGpx = () => {
    if (points.length === 0) return;
    // Preserve full vertex fidelity (annotate elevations only if all original vertices lack elevM and count is small)
    const hasOriginalElev = points.some((p) => typeof p.elevM === 'number' && Number.isFinite(p.elevM));
    const exportPts =
      !hasOriginalElev && points.length <= 20 && profile && profile.samples.length >= 2
        ? profile.samples.map((s) => ({ lng: s.lng, lat: s.lat, elevM: s.elevM }))
        : points;
    downloadGpxFile(trackName || 'Measure Track', exportPts);
    onNotify('Exported GPX');
  };

  // Build SVG elevation path
  const svgW = 360;
  const svgH = 74;
  const padX = 4;
  const padY = 6;
  const samples = profile?.samples ?? [];
  const minE = profile?.minElevM ?? 0;
  const maxE = profile?.maxElevM ?? 100;
  const eSpan = Math.max(10, maxE - minE);
  const dSpan = Math.max(1, profile?.totalDistM ?? 1);

  const lineCoords = samples.map((s) => {
    const x = padX + (s.distM / dSpan) * (svgW - padX * 2);
    const y = svgH - padY - ((s.elevM - minE) / eSpan) * (svgH - padY * 2);
    return { x, y, s };
  });
  const polylinePoints = lineCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const fillPoints =
    lineCoords.length >= 2
      ? `${padX},${svgH - padY} ${polylinePoints} ${lineCoords[lineCoords.length - 1].x.toFixed(1)},${svgH - padY}`
      : '';

  const activeHover =
    hoverSample && samples.length >= 2
      ? lineCoords.reduce((best, cur) =>
          Math.abs(cur.s.distM - hoverSample.distM) < Math.abs(best.s.distM - hoverSample.distM)
            ? cur
            : best
        )
      : null;

  return (
    <section className="measure-panel" aria-label="Measure and Elevation Profile">
      <div className="measure-head">
        <strong>{trackName || 'Measure & Profile'}</strong>
        <div className="measure-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={points.length === 0}
            onClick={() => onChangePoints(points.slice(0, -1))}
          >
            Undo
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={points.length === 0}
            onClick={() => onChangePoints([], 'Measure Track')}
          >
            Clear
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => fileInputRef.current?.click()}
          >
            GPX In
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={points.length < 2}
            onClick={handleExportGpx}
          >
            GPX Out
          </button>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close measure tool">
            ×
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".gpx,application/gpx+xml,application/xml,text/xml"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImportFile(f);
            e.target.value = '';
          }}
        />
      </div>

      <div className="measure-stats">
        {points.length === 0 ? (
          <span>Tap map to add points, or drop .gpx.</span>
        ) : (
          <>
            <span>Dist: {formatDistance(profile?.totalDistM ?? 0)}</span>
            {points.length >= 2 && (
              <span>
                +{Math.round(profile?.gainM ?? 0)}m / -{Math.round(profile?.lossM ?? 0)}m
              </span>
            )}
            <span>
              Elev:{' '}
              {points.length === 1 || Math.round(minE) === Math.round(maxE)
                ? `${Math.round(minE)}m`
                : `${Math.round(minE)}–${Math.round(maxE)}m`}
            </span>
            {points.length >= 2 && <span>Max: {Math.round(profile?.maxSlopeDeg ?? 0)}°</span>}
            {profile && profile.areaSqM > 0 && <span>Area: {formatArea(profile.areaSqM)}</span>}
            {loading && <span>Sampling...</span>}
          </>
        )}
      </div>

      {samples.length >= 2 && (
        <div className="measure-chart-wrap">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="measure-chart-svg"
            style={{ touchAction: 'none' }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              const idx = Math.min(samples.length - 1, Math.round(frac * (samples.length - 1)));
              setHoverSample(samples[idx]);
            }}
            onPointerLeave={() => setHoverSample(null)}
            onPointerCancel={() => setHoverSample(null)}
          >
            <polygon points={fillPoints} fill="var(--accent-tint)" />
            <polyline
              points={polylinePoints}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            {activeHover && (
              <>
                <line
                  x1={activeHover.x}
                  y1={padY}
                  x2={activeHover.x}
                  y2={svgH - padY}
                  stroke="#ff4f2b"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                <circle cx={activeHover.x} cy={activeHover.y} r="3.5" fill="#ffd43b" stroke="#000" />
              </>
            )}
          </svg>
          {hoverSample && (
            <div className="measure-hover-readout">
              {formatDistance(hoverSample.distM)} · {Math.round(hoverSample.elevM)}m (
              {Math.round(hoverSample.elevM * 3.28084)}ft) · {hoverSample.gradePct >= 0 ? '+' : ''}
              {hoverSample.gradePct.toFixed(1)}%
            </div>
          )}
        </div>
      )}
    </section>
  );
}
