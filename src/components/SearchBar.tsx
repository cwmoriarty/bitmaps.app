import { useEffect, useRef, useState } from 'react';
import { MapPin, Menu, Navigation, Search, X } from 'lucide-react';
import { searchPlaces } from '../lib/api';
import type { LngLat, Place } from '../types/map';

interface SearchBarProps {
  bias?: LngLat;
  onSelectPlace: (place: Place, query: string) => void;
  onOpenDrawer: () => void;
  onOpenDirections: () => void;
}

export function SearchBar({
  bias,
  onSelectPlace,
  onOpenDrawer,
  onOpenDirections,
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

  return (
    <div className="search-wrap" ref={wrapRef}>
      <div className="search-bar">
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenDrawer}
          aria-label="Open saved places and settings"
          title="Saved places & settings"
        >
          <Menu size={19} />
        </button>

        <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />

        <input
          className="search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder="Search places or addresses"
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
            <X size={16} />
          </button>
        )}

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenDirections}
          aria-label="Directions"
          title="Directions"
        >
          <Navigation size={18} />
        </button>
      </div>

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
                <MapPin size={16} style={{ color: 'var(--accent)', marginTop: 2, flexShrink: 0 }} />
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
