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
  onShare?: () => void;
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
  onShare,
  onUserInteract,
}: SearchBarProps) {
  const [query, setQuery] = useState(activeLabel ?? '');
  const [results, setResults] = useState<Place[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const submitAbortRef = useRef<AbortController | null>(null);
  const biasRef = useRef<LngLat | undefined>(bias);
  biasRef.current = bias;

  const prevActiveLabelRef = useRef<string | null>(activeLabel);

  useEffect(() => {
    return () => {
      submitAbortRef.current?.abort();
    };
  }, []);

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
    if (!trimmed) {
      setResults([]);
      setActiveIndex(-1);
      setError(null);
      return;
    }

    // Don't pop open autocomplete immediately when query simply matches the already-selected target label
    if (activeLabel && trimmed === activeLabel.trim()) {
      return;
    }

    // Always resolve coordinates locally at any length (zero network required)
    const coordPlace = parseCoordinateQuery(trimmed);
    if (coordPlace) {
      setResults([coordPlace]);
      setActiveIndex(0);
      setError(null);
      setLoading(false);
      setOpen(true);
      return;
    }

    // Require 3+ characters & 360ms debounce for network autocomplete to protect geocoder quota at scale
    if (trimmed.length < 3) {
      setResults([]);
      setActiveIndex(-1);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const items = await searchPlaces(trimmed, biasRef.current, controller.signal);
        setResults(items);
        setActiveIndex(items.length > 0 ? 0 : -1);
        setOpen(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const msg = (err as Error).message;
          setError(
            msg && (msg.includes('Offline') || msg.includes('rate-limited') || msg.includes('timed out'))
              ? msg
              : 'Search unavailable right now.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 360);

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
    const picked = activeIndex >= 0 && results[activeIndex] ? results[activeIndex] : results[0];
    if (picked) {
      onSelectPlace(picked, trimmed);
      setQuery(picked.name);
      setOpen(false);
      return;
    }
    submitAbortRef.current?.abort();
    const controller = new AbortController();
    submitAbortRef.current = controller;
    try {
      setLoading(true);
      const items = await searchPlaces(trimmed, bias, controller.signal);
      if (controller.signal.aborted) return;
      setResults(items);
      if (items[0]) {
        onSelectPlace(items[0], trimmed);
        setQuery(items[0].name);
        setOpen(false);
      } else {
        setError('No places found.');
        setOpen(true);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = (err as Error).message;
        setError(
          msg && (msg.includes('Offline') || msg.includes('rate-limited') || msg.includes('timed out'))
            ? msg
            : 'Search unavailable right now.'
        );
        setOpen(true);
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && open && results.length > 0) {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % results.length);
      return;
    }
    if (e.key === 'ArrowUp' && open && results.length > 0) {
      e.preventDefault();
      setActiveIndex((idx) => (idx <= 0 ? results.length - 1 : idx - 1));
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      void handleSubmitQuery();
    }
  };

  const isWebMaps2005 =
    stylePreset === 'webmaps2005' && (displayMode === 'vga' || displayMode === 'svga');
  const presetLabel = PRESET_SHORT_LABELS[stylePreset];
  const listboxVisible = open && (loading || Boolean(error) || results.length > 0);
  const activeOptionId =
    listboxVisible && activeIndex >= 0 && results[activeIndex]
      ? `search-opt-${activeIndex}`
      : undefined;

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
              {onShare && (
                <>
                  <span>·</span>
                  <button type="button" className="wm05-link" onClick={onShare}>
                    Share
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="wm05-form-row">
            <input
              id="map-search-input"
              className="wm05-input"
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={listboxVisible}
              aria-controls="search-results-listbox"
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(e) => {
                onUserInteract?.();
                const val = e.target.value;
                setQuery(val);
                if (!val.trim()) onClearTarget?.();
              }}
              onKeyDown={handleInputKeyDown}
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
                  setActiveIndex(-1);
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
                void handleSubmitQuery();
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
            aria-label={`${presetLabel} — open modes and display settings`}
            title="Modes & Display (M)"
          >
            <PixelIcon name="menu" size={16} />
            <span className="mode-badge-text">{presetLabel}</span>
          </button>

          <input
            id="map-search-input"
            name="q"
            className="search-input"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listboxVisible}
            aria-controls="search-results-listbox"
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(e) => {
              onUserInteract?.();
              const val = e.target.value;
              setQuery(val);
              if (!val.trim()) onClearTarget?.();
            }}
            onKeyDown={handleInputKeyDown}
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
                setActiveIndex(-1);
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

          {onShare && (
            <button
              type="button"
              className="icon-btn"
              onClick={onShare}
              aria-label="Share current map link"
              title="Share link"
            >
              <PixelIcon name="share" size={16} />
            </button>
          )}
        </div>
      )}

      {gpsError && (
        <div className="search-results" role="alert">
          <div className="search-result-item error-text">{gpsError}</div>
        </div>
      )}

      {listboxVisible && (
        <div id="search-results-listbox" className="search-results" role="listbox" aria-label="Search suggestions">
          {loading && (
            <div className="search-result-item muted-text" role="status">
              Searching...
            </div>
          )}
          {error && (
            <div className="search-result-item error-text" role="alert">
              {error}
            </div>
          )}
          {!loading &&
            results.map((place, idx) => (
              <button
                key={place.id}
                id={`search-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`search-result-item${idx === activeIndex ? ' active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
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
