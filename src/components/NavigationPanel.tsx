import { useEffect, useRef, useState } from 'react';
import { formatDistance, formatDuration, searchPlaces } from '../lib/api';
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

    if (value.trim().length < 2) {
      setSuggestions(null);
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;
    searchTimerRef.current = window.setTimeout(async () => {
      try {
        const items = await searchPlaces(value, biasRef.current, controller.signal);
        if (!controller.signal.aborted) {
          setSuggestions({ field, items });
        }
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions(null);
        }
      }
    }, 280);
  }

  function submitFieldOnEnter(field: 'origin' | 'dest', text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const coordMatch = trimmed.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coordMatch) {
      const lat = Number.parseFloat(coordMatch[1]);
      const lng = Number.parseFloat(coordMatch[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        const place: Place = {
          id: `coord-${lat.toFixed(5)}-${lng.toFixed(5)}`,
          name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          subtitle: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          coords: { lat, lng },
        };
        if (field === 'origin') {
          onChangeOrigin(place);
          setOriginText(place.name);
        } else {
          onChangeDestination(place);
          setDestText(place.name);
        }
        setEditingField(null);
        setSuggestions(null);
        return;
      }
    }
    if (suggestions && suggestions.field === field && suggestions.items.length > 0) {
      const first = suggestions.items[0];
      if (field === 'origin') {
        onChangeOrigin(first);
        setOriginText(first.name);
      } else {
        onChangeDestination(first);
        setDestText(first.name);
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
              value={displayOrigin}
              onChange={(e) => handleSearch('origin', e.target.value)}
              onKeyDown={(e) => {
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
              style={{ width: 24, height: 24 }}
            >
              <PixelIcon name="locate" size={16} />
            </button>
          </div>

          <div className="route-input-row">
            <input
              type="text"
              value={displayDest}
              onChange={(e) => handleSearch('dest', e.target.value)}
              onKeyDown={(e) => {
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
          <div className="list-card">
            {suggestions.items.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                className="search-result-item"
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
