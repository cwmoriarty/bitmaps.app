import { useEffect, useRef, useState } from 'react';
import { parseCoordinateQuery, searchPlaces } from '../lib/api';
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

const MODE_PLACEHOLDERS: Partial<Record<MapStylePreset, string>> = {
  tiger: 'Search street or place...',
  topo: 'Search peak or trail...',
  encarta98: 'Find place in atlas...',
  arcinfo: 'LOCATE <place>',
  webmaps2005: 'Search Web Maps...',
  streetatlas: 'Find city, ZIP, street...',
  atlas86: 'FIND PLACE...',
  indash99: 'Waypoint or address...',
  progis: 'Search place or coords...',
  desktopgis: 'Find feature or place...',
  opengis: 'Search place or coords...',
  cad98: 'LOCATE SITE...',
  webatlas98: 'City, address, or ZIP...',
  earth3d: 'Fly to place or coords...',
  handheldgps: 'Find waypoint...',
  vfrchart: 'Airport, town, or peak...',
  marineenc: 'Harbor, bay, or port...',
  topoquad: 'Quadrangle or peak...',
  usgstopo: 'Peak, trailhead, quad...',
  usgsimagery: 'Peak, trail, or ridge...',
  usgsshaded: 'Mountain, pass, basin...',
  parchment: 'Inquire place or port...',
  realmatlas: 'Seek realm, river, or peak...',
  watercolor: 'Town, trail, harbor...',
  blueprint: 'Locate site or grid...',
  woodcut: 'City, coast, or road...',
  ukiyoe: 'Ward, bridge, or bay...',
  charcoal: 'Sketch place or street...',
  risograph: 'Locate print area...',
  marioworld: 'Jump to world or stage...',
  sonic3d: 'Warp to zone...',
  diablo: 'Enter waypoint...',
  zelda: 'Seek temple or town...',
  pokemongba: 'Fly to town or route...',
  starcraft: 'Scan sector...',
  aoe2: 'Scout town or coast...',
  civ2: 'Locate city...',
  fallout: 'Set grid destination...',
  gta2: 'Locate district...',
  cnc: 'Target sector...',
  rct: 'Inspect park area...',
  mgs: 'Scan radar sector...',
  basic: 'INPUT PLACE...',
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

    const coordPlace = parseCoordinateQuery(trimmed);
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
          const msg = (err as Error).message;
          setError(msg && (msg.includes('Offline') || msg.includes('rate-limited')) ? msg : 'Search unavailable right now.');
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
    const coordPlace = parseCoordinateQuery(trimmed);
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
                Modes
              </button>
              <span>·</span>
              <button type="button" className="wm05-link" onClick={onOpenDirections}>
                Directions
              </button>
              <span>·</span>
              <button type="button" className="wm05-link" onClick={onLocateGps}>
                {locatingGps ? 'Locating...' : 'Locate'}
              </button>
            </div>
          </div>
          <div className="wm05-form-row">
            <input
              id="map-search-input"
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
