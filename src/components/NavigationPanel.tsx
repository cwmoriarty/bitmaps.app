import { useState } from 'react';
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
  const [suggestions, setSuggestions] = useState<{ field: 'origin' | 'dest'; items: Place[] } | null>(
    null
  );

  // Keep input labels synced when parent updates origin/destination
  const displayOrigin = suggestions?.field === 'origin' ? originText : origin?.name ?? originText;
  const displayDest = suggestions?.field === 'dest' ? destText : destination?.name ?? destText;

  async function handleSearch(field: 'origin' | 'dest', value: string) {
    if (field === 'origin') setOriginText(value);
    else setDestText(value);

    if (value.trim().length < 2) {
      setSuggestions(null);
      return;
    }

    try {
      const items = await searchPlaces(value, bias);
      setSuggestions({ field, items });
    } catch {
      setSuggestions(null);
    }
  }

  return (
    <section className="floating-panel" aria-label="Route planner">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Directions</h2>
          <p className="panel-sub">Turn-by-turn routing</p>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={onSwap}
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
              placeholder="Origin (Current location)"
              aria-label="Origin"
            />
            <button
              type="button"
              className="icon-btn"
              onClick={onUseCurrentLocationAsOrigin}
              title="Use current GPS location"
              aria-label="Use current GPS location"
              style={{ width: 28, height: 28 }}
            >
              <PixelIcon name="locate" size={16} />
            </button>
          </div>

          <div className="route-input-row">
            <input
              type="text"
              value={displayDest}
              onChange={(e) => handleSearch('dest', e.target.value)}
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
            className={`mode-tab ${mode === 'driving' ? 'active' : ''}`}
            onClick={() => onChangeMode('driving')}
          >
            <PixelIcon name="car" size={16} />
            Drive
          </button>
          <button
            type="button"
            className={`mode-tab ${mode === 'cycling' ? 'active' : ''}`}
            onClick={() => onChangeMode('cycling')}
          >
            <PixelIcon name="bike" size={16} />
            Cycle
          </button>
          <button
            type="button"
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
              <button
                type="button"
                className={`btn ${isNavigating ? 'btn-danger' : 'btn-primary'}`}
                onClick={onToggleNavigation}
              >
                <PixelIcon name={isNavigating ? 'stop' : 'directions'} size={16} />
                {isNavigating ? 'Stop' : 'Start'}
              </button>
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
