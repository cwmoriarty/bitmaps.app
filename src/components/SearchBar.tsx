import { useEffect, useRef, useState } from 'react';
import { searchPlaces } from '../lib/api';
import type { DisplayMode, LngLat, MapStylePreset, Place } from '../types/map';
import { Google2005Logo } from './GoogleMaps2005Controls';
import { PixelIcon } from './PixelIcon';

interface SearchBarProps {
  bias?: LngLat;
  stylePreset?: MapStylePreset;
  displayMode?: DisplayMode;
  locatingGps?: boolean;
  gpsError?: string | null;
  onSelectPlace: (place: Place, query: string) => void;
  onOpenDrawer: () => void;
  onLocateGps: () => void;
  onOpenDirections: () => void;
  onUserInteract?: () => void;
}

const MODE_PLACEHOLDERS: Partial<Record<MapStylePreset, string>> = {
  tiger: 'TIGER/90: Search street, place, station...',
  encarta98: 'Encarta 98: Find place in World Atlas...',
  arcinfo: 'Arcplot: LOCATE <place or station>',
  gmaps2005: 'Search Google Maps (e.g. Boston, MA)',
  basic: '10 INPUT "PLACE OR STATION"; Q$',
};

export function SearchBar({
  bias,
  stylePreset = 'tiger',
  displayMode = 'vga',
  locatingGps = false,
  gpsError = null,
  onSelectPlace,
  onOpenDrawer,
  onLocateGps,
  onOpenDirections,
  onUserInteract,
}: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const items = await searchPlaces(trimmed, bias, controller.signal);
        setResults(items);
        setOpen(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError('Search unavailable right now.');
        }
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, bias]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const isGMaps2005 = stylePreset === 'gmaps2005' && displayMode === 'vga';

  return (
    <div className="search-wrap" ref={wrapRef}>
      {isGMaps2005 ? (
        <div className="gm05-search-card">
          <div className="gm05-header-row">
            <Google2005Logo />
            <div className="gm05-links">
              <button type="button" className="gm05-link" onClick={onOpenDrawer}>
                Modes &amp; Saved
              </button>
              <span>·</span>
              <button type="button" className="gm05-link" onClick={onOpenDirections}>
                Get Directions
              </button>
              <span>·</span>
              <button type="button" className="gm05-link" onClick={onLocateGps}>
                {locatingGps ? 'Locating...' : 'My Location'}
              </button>
            </div>
          </div>
          <div className="gm05-form-row">
            <input
              className="gm05-input"
              type="search"
              value={query}
              onChange={(e) => {
                onUserInteract?.();
                setQuery(e.target.value);
              }}
              onFocus={() => {
                onUserInteract?.();
                if (results.length > 0) setOpen(true);
              }}
              placeholder="e.g. Hoboken, NJ or Pizza in Boston"
              aria-label="Search Google Maps"
            />
            <button
              type="button"
              className="gm05-submit"
              onClick={() => {
                if (results[0]) {
                  onSelectPlace(results[0], query);
                  setOpen(false);
                } else {
                  setOpen(true);
                }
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
            className="icon-btn"
            onClick={onOpenDrawer}
            aria-label="Open saved places and settings"
            title="Saved places & settings"
          >
            <PixelIcon name="menu" size={16} />
          </button>

          <PixelIcon name="search" size={16} color="var(--text-muted)" />

          <input
            className="search-input"
            type="search"
            value={query}
            onChange={(e) => {
              onUserInteract?.();
              setQuery(e.target.value);
            }}
            onFocus={() => {
              onUserInteract?.();
              if (results.length > 0) setOpen(true);
            }}
            placeholder={MODE_PLACEHOLDERS[stylePreset] ?? 'Search places or addresses'}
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
