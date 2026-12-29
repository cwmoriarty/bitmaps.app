import { useEffect, useRef, useState } from 'react';
import { formatDistance, formatDuration, parseCoordinateQuery, searchPlaces } from '../lib/api';
import type { LngLat, Place, RouteResult, TravelMode } from '../types/map';
import { PixelIcon } from './PixelIcon';

interface NavigationPanelProps {
  origin: Place | null;
  destination: Place | null;
  mode: TravelMode;
  route: RouteResult | null;
  loading: boolean;
  error: string | null;
  isNavigating: boolean;
  activeStepIndex: number;
  bias?: LngLat;
  onChangeOrigin: (place: Place | null) => void;
  onChangeDestination: (place: Place | null) => void;
  onUseCurrentLocationAsOrigin: () => void;
  onSwap: () => void;
  onChangeMode: (mode: TravelMode) => void;
  onToggleNavigation: () => void;
  onClose: () => void;
}

export function NavigationPanel({
  origin,
  destination,
  mode,
  route,
  loading,
  error,
  isNavigating,
  activeStepIndex,
  bias,
  onChangeOrigin,
  onChangeDestination,
  onUseCurrentLocationAsOrigin,
  onSwap,
  onChangeMode,
  onToggleNavigation,
  onClose,
}: NavigationPanelProps) {
  const [originText, setOriginText] = useState(origin?.name ?? '');
  const [destText, setDestText] = useState(destination?.name ?? '');
  const [editingField, setEditingField] = useState<'origin' | 'dest' | null>(null);
  const [suggestions, setSuggestions] = useState<{ field: 'origin' | 'dest'; items: Place[] } | null>(
    null
  );
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
  const searchTimerRef = useRef<number>(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const biasRef = useRef<LngLat | undefined>(bias);
  biasRef.current = bias;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.drawer')) {
        e.preventDefault();
        if (suggestions) {
          setSuggestions(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [suggestions, onClose]);

  useEffect(() => {
    return () => {
      window.clearTimeout(searchTimerRef.current);
      searchAbortRef.current?.abort();
    };
  }, []);

  // Keep input labels synced with parent selections except for the field currently being typed into
  const displayOrigin = editingField === 'origin' ? originText : origin?.name ?? originText;
  const displayDest = editingField === 'dest' ? destText : destination?.name ?? destText;

  function handleSearch(field: 'origin' | 'dest', value: string) {
    setEditingField(field);
    if (field === 'origin') {
      setOriginText(value);
      if (!value.trim()) onChangeOrigin(null);
    } else {
      setDestText(value);
      if (!value.trim()) onChangeDestination(null);
    }

    window.clearTimeout(searchTimerRef.current);
    searchAbortRef.current?.abort();

    const trimmed = value.trim();
    if (!trimmed) {
      setSuggestions(null);
      return;
    }

    const coordPlace = parseCoordinateQuery(trimmed);
    if (coordPlace) {
      setSuggestions({ field, items: [coordPlace] });
      setActiveSuggestionIdx(0);
      return;
    }

    if (trimmed.length < 3) {
      setSuggestions(null);
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;
    searchTimerRef.current = window.setTimeout(async () => {
      try {
        const items = await searchPlaces(trimmed, biasRef.current, controller.signal);
        if (!controller.signal.aborted) {
          setSuggestions({ field, items });
          setActiveSuggestionIdx(0);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions(null);
        }
      }
    }, 360);
  }

  function submitFieldOnEnter(field: 'origin' | 'dest', text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const coordPlace = parseCoordinateQuery(trimmed);
    if (coordPlace) {
      if (field === 'origin') {
        onChangeOrigin(coordPlace);
        setOriginText(coordPlace.name);
      } else {
        onChangeDestination(coordPlace);
        setDestText(coordPlace.name);
      }
      setEditingField(null);
      setSuggestions(null);
      return;
    }
    if (suggestions && suggestions.field === field && suggestions.items.length > 0) {
      const picked = suggestions.items[activeSuggestionIdx] ?? suggestions.items[0];
      if (field === 'origin') {
        onChangeOrigin(picked);
        setOriginText(picked.name);
      } else {
        onChangeDestination(picked);
        setDestText(picked.name);
      }
      setEditingField(null);
      setSuggestions(null);
    }
  }

  return (
    <section
      className="floating-panel"
      aria-label="Route planner"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          if (suggestions) {
            setSuggestions(null);
          } else {
            onClose();
          }
        }
      }}
    >
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Directions</h2>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setEditingField(null);
              setSuggestions(null);
              setOriginText(destination?.name ?? '');
              setDestText(origin?.name ?? '');
              onSwap();
            }}
            title="Swap origin and destination"
            aria-label="Swap origin and destination"
          >
            <PixelIcon name="swap" size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close directions">
            <PixelIcon name="close" size={16} />
          </button>
        </div>
      </div>

      <div className="panel-body">
        <div className="route-inputs">
          <div className="route-input-row">
            <input
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(suggestions && suggestions.field === 'origin' && suggestions.items.length > 0)}
              aria-controls="route-suggestions-listbox"
              value={displayOrigin}
              onChange={(e) => handleSearch('origin', e.target.value)}
              onKeyDown={(e) => {
                if (suggestions && suggestions.field === 'origin' && suggestions.items.length > 0) {
                  const len = Math.min(4, suggestions.items.length);
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveSuggestionIdx((i) => (i + 1) % len);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveSuggestionIdx((i) => (i <= 0 ? len - 1 : i - 1));
                    return;
                  }
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  submitFieldOnEnter('origin', displayOrigin);
                }
              }}
              placeholder="Origin (Current location)"
              aria-label="Origin"
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setEditingField(null);
                setSuggestions(null);
                onUseCurrentLocationAsOrigin();
              }}
              title="Use current GPS location"
              aria-label="Use current GPS location"
            >
              <PixelIcon name="locate" size={16} />
            </button>
          </div>

          <div className="route-input-row">
            <input
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(suggestions && suggestions.field === 'dest' && suggestions.items.length > 0)}
              aria-controls="route-suggestions-listbox"
              value={displayDest}
              onChange={(e) => handleSearch('dest', e.target.value)}
              onKeyDown={(e) => {
                if (suggestions && suggestions.field === 'dest' && suggestions.items.length > 0) {
                  const len = Math.min(4, suggestions.items.length);
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveSuggestionIdx((i) => (i + 1) % len);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveSuggestionIdx((i) => (i <= 0 ? len - 1 : i - 1));
                    return;
                  }
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  submitFieldOnEnter('dest', displayDest);
                }
              }}
              placeholder="Destination"
              aria-label="Destination"
            />
          </div>
        </div>

        {suggestions && suggestions.items.length > 0 && (
          <div id="route-suggestions-listbox" className="list-card" role="listbox" aria-label="Location suggestions">
            {suggestions.items.slice(0, 4).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeSuggestionIdx}
                className={`search-result-item${idx === activeSuggestionIdx ? ' active' : ''}`}
                onMouseEnter={() => setActiveSuggestionIdx(idx)}
                onClick={() => {
                  if (suggestions.field === 'origin') {
                    onChangeOrigin(item);
                    setOriginText(item.name);
                  } else {
                    onChangeDestination(item);
                    setDestText(item.name);
                  }
                  setEditingField(null);
                  setSuggestions(null);
                }}
              >
                <div>
                  <div className="result-title">{item.name}</div>
                  <div className="result-sub">{item.subtitle}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        <div className="mode-tabs" role="tablist" aria-label="Travel mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'driving'}
            className={`mode-tab ${mode === 'driving' ? 'active' : ''}`}
            onClick={() => onChangeMode('driving')}
          >
            <PixelIcon name="car" size={16} />
            Drive
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cycling'}
            className={`mode-tab ${mode === 'cycling' ? 'active' : ''}`}
            onClick={() => onChangeMode('cycling')}
          >
            <PixelIcon name="bike" size={16} />
            Cycle
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'walking'}
            className={`mode-tab ${mode === 'walking' ? 'active' : ''}`}
            onClick={() => onChangeMode('walking')}
          >
            <PixelIcon name="walk" size={16} />
            Walk
          </button>
        </div>

        {loading && <div className="muted-text">Calculating route...</div>}
        {error && <div className="error-text">{error}</div>}

        {route && (
          <>
            <div className="route-summary">
              <div>
                <div className="route-eta">{formatDuration(route.duration)}</div>
                <div className="route-dist">{formatDistance(route.distance)}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const coords = route.geometry.coordinates.map(([lng, lat]) => ({ lng, lat }));
                    void import('../lib/gpx').then(({ downloadGpxFile }) =>
                      downloadGpxFile(`${route.origin.name} to ${route.destination.name}`, coords)
                    );
                  }}
                  title="Export route as GPX"
                >
                  GPX
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${isNavigating ? 'btn-danger' : 'btn-primary'}`}
                  onClick={onToggleNavigation}
                >
                  <PixelIcon name={isNavigating ? 'stop' : 'directions'} size={16} />
                  {isNavigating ? 'Stop' : 'Start'}
                </button>
              </div>
            </div>

            <div className="maneuver-list" aria-label="Turn-by-turn steps">
              {route.maneuvers.map((step, idx) => (
                <div
                  key={`${step.instruction}-${idx}`}
                  className={`maneuver-item ${idx === activeStepIndex ? 'current' : ''}`}
                >
                  <span>{step.instruction}</span>
                  <span className="muted-text" style={{ flexShrink: 0 }}>
                    {formatDistance(step.distance)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
