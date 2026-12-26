import { useEffect, useRef, useState } from 'react';
import { searchPlaces } from '../lib/api';
import {
  PRESET_SHORT_LABELS,
  type DisplayMode,
  type LngLat,
  type MapStylePreset,
  type Place,
} from '../types/map';
import { WebMaps2005Logo } from './WebMaps2005Controls';
import { PixelIcon } from './PixelIcon';

interface SearchBarProps {
  bias?: LngLat;
  activeLabel?: string | null;
  stylePreset?: MapStylePreset;
  displayMode?: DisplayMode;
  locatingGps?: boolean;
  gpsError?: string | null;
  onSelectPlace: (place: Place, query: string) => void;
  onClearTarget?: () => void;
  onOpenDrawer: () => void;
  onLocateGps: () => void;
  onOpenDirections: () => void;
  onUserInteract?: () => void;
}

function parseLatLonInput(raw: string): Place | null {
  const m = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number.parseFloat(m[1]);
  const lng = Number.parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }
  const label = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  return {
    id: `coords-${lat.toFixed(5)}-${lng.toFixed(5)}`,
    name: label,
    subtitle: 'LAT / LON Coordinates',
    coords: { lat, lng },
  };
}

const MODE_PLACEHOLDERS: Partial<Record<MapStylePreset, string>> = {
  tiger: 'Search street, place, station...',
  topo: 'Search peak, trail, town...',
  encarta98: 'Find place in World Atlas...',
  arcinfo: 'LOCATE <place or station>',
  webmaps2005: 'Search Web Maps...',
  streetatlas: 'Find city, ZIP, or street...',
  atlas86: 'FIND PLACE...',
  indash99: 'Enter waypoint or address...',
  progis: 'Locate address, place, or coords...',
  desktopgis: 'Find feature or address...',
  opengis: 'Locate place or LAT, LON...',
  cad98: 'LOCATE SITE OR GRID...',
  webatlas98: 'City, address, or ZIP...',
  earth3d: 'Fly to place or LAT, LON...',
  handheldgps: 'Find waypoint...',
  vfrchart: 'Find airport, town, or peak...',
  marineenc: 'Find harbor, bay, or port...',
  topoquad: 'Find quadrangle or peak...',
  usgstopo: 'Find peak, trailhead, or quad...',
  usgsimagery: 'Find peak, trail, or ridge...',
  usgsshaded: 'Find mountain, basin, or pass...',
  parchment: 'Inquire place or port...',
  watercolor: 'Find town, trail, or harbor...',
  blueprint: 'Locate site or grid...',
  woodcut: 'Find city, coast, or road...',
  basic: 'INPUT PLACE OR STATION...',
};

export function SearchBar({
  bias,
  activeLabel = null,
  stylePreset = 'tiger',
  displayMode = 'vga',
  locatingGps = false,
  gpsError = null,
  onSelectPlace,
  onClearTarget,
  onOpenDrawer,
  onLocateGps,
  onOpenDirections,
  onUserInteract,
}: SearchBarProps) {
  const [query, setQuery] = useState(activeLabel ?? '');
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const biasRef = useRef<LngLat | undefined>(bias);
  biasRef.current = bias;

  const prevActiveLabelRef = useRef<string | null>(activeLabel);

  // Reflect externally selected target address (map click, saved place, or initial URL ?q=...)
  useEffect(() => {
    if (activeLabel) {
      setQuery(activeLabel);
    } else if (prevActiveLabelRef.current && !activeLabel) {
      setQuery('');
    }
    prevActiveLabelRef.current = activeLabel ?? null;
  }, [activeLabel]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setError(null);
      return;
    }

    // Don't pop open autocomplete immediately when query simply matches the already-selected target label
    if (activeLabel && trimmed === activeLabel.trim()) {
      return;
    }

    const coordPlace = parseLatLonInput(trimmed);
    if (coordPlace) {
      setResults([coordPlace]);
      setError(null);
      setLoading(false);
      setOpen(true);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const items = await searchPlaces(trimmed, biasRef.current, controller.signal);
        setResults(items);
        setOpen(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError('Search unavailable right now.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, activeLabel]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const handleSubmitQuery = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const coordPlace = parseLatLonInput(trimmed);
    if (coordPlace) {
      onSelectPlace(coordPlace, trimmed);
      setOpen(false);
      return;
    }
    if (results[0]) {
      onSelectPlace(results[0], trimmed);
      setOpen(false);
      return;
    }
    try {
      setLoading(true);
      const items = await searchPlaces(trimmed, bias);
      setResults(items);
      if (items[0]) {
        onSelectPlace(items[0], trimmed);
        setOpen(false);
      } else {
        setError('No places found.');
        setOpen(true);
      }
    } catch {
      setError('Search unavailable right now.');
      setOpen(true);
    } finally {
      setLoading(false);
    }
  };

  const isWebMaps2005 =
    stylePreset === 'webmaps2005' && (displayMode === 'vga' || displayMode === 'svga');

  return (
    <div className="search-wrap" ref={wrapRef}>
      {isWebMaps2005 ? (
        <div className="wm05-search-card">
          <div className="wm05-header-row">
            <WebMaps2005Logo />
            <div className="wm05-links">
              <button type="button" className="wm05-link" onClick={onOpenDrawer}>
                Modes &amp; Saved
              </button>
              <span>·</span>
              <button type="button" className="wm05-link" onClick={onOpenDirections}>
                Get Directions
              </button>
              <span>·</span>
              <button type="button" className="wm05-link" onClick={onLocateGps}>
                {locatingGps ? 'Locating...' : 'My Location'}
              </button>
            </div>
          </div>
          <div className="wm05-form-row">
            <input
              className="wm05-input"
              type="search"
              value={query}
              onChange={(e) => {
                onUserInteract?.();
                const val = e.target.value;
                setQuery(val);
                if (!val.trim()) onClearTarget?.();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  handleSubmitQuery();
                }
              }}
              onFocus={() => {
                onUserInteract?.();
                if (results.length > 0) setOpen(true);
              }}
              placeholder="e.g. Hoboken, NJ or 40.7440, -74.0324"
              aria-label="Search Web Maps"
            />
            {query && (
              <button
                type="button"
                className="wm05-clear-btn"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setOpen(false);
                  onClearTarget?.();
                }}
                aria-label="Clear search"
                title="Clear search"
              >
                <PixelIcon name="close" size={14} />
              </button>
            )}
            <button
              type="button"
              className="wm05-submit"
              onClick={() => {
                onUserInteract?.();
                handleSubmitQuery();
              }}
            >
              Search Maps
            </button>
          </div>
        </div>
      ) : (
        <div className="search-bar">
          <button
            type="button"
            className="btn btn-sm mode-badge-btn"
            onClick={onOpenDrawer}
            aria-label="Open modes and display settings"
            title="Modes & Display (M)"
          >
            <PixelIcon name="menu" size={16} />
            <span className="mode-badge-text">{PRESET_SHORT_LABELS[stylePreset]}</span>
          </button>

          <input
            id="map-search-input"
            name="q"
            className="search-input"
            type="search"
            value={query}
            onChange={(e) => {
              onUserInteract?.();
              const val = e.target.value;
              setQuery(val);
              if (!val.trim()) onClearTarget?.();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                handleSubmitQuery();
              }
            }}
            onFocus={() => {
              onUserInteract?.();
              if (results.length > 0) setOpen(true);
            }}
            placeholder={MODE_PLACEHOLDERS[stylePreset] ?? 'Search places or LAT, LON'}
            aria-label="Search places"
          />

          {query && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setQuery('');
                setResults([]);
                setOpen(false);
                onClearTarget?.();
              }}
              aria-label="Clear search"
            >
              <PixelIcon name="close" size={16} />
            </button>
          )}

          <button
            type="button"
            className={`icon-btn ${locatingGps ? 'active' : ''}`}
            onClick={onLocateGps}
            aria-label="Center map on current GPS location"
            title="GPS location & recenter map"
          >
            <PixelIcon name="gpsArrow" size={16} />
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onOpenDirections}
            aria-label="Directions"
            title="Directions"
          >
            <PixelIcon name="directions" size={16} />
          </button>
        </div>
      )}

      {gpsError && (
        <div className="search-results">
          <div className="search-result-item error-text">{gpsError}</div>
        </div>
      )}

      {open && (loading || error || results.length > 0) && (
        <div className="search-results" role="listbox">
          {loading && <div className="search-result-item muted-text">Searching...</div>}
          {error && <div className="search-result-item error-text">{error}</div>}
          {!loading &&
            results.map((place) => (
              <button
                key={place.id}
                type="button"
                className="search-result-item"
                onClick={() => {
                  onSelectPlace(place, query);
                  setQuery(place.name);
                  setOpen(false);
                }}
              >
                <PixelIcon name="pin" size={16} color="var(--accent)" />
                <div>
                  <div className="result-title">{place.name}</div>
                  <div className="result-sub">{place.subtitle}</div>
                </div>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
