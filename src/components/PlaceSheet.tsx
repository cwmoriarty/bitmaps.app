import { useEffect } from 'react';
import type { Place, SavedPlaceTag } from '../types/map';
import { PixelIcon } from './PixelIcon';

interface PlaceSheetProps {
  place: Place;
  isSaved: boolean;
  onClose: () => void;
  onDirections: (place: Place) => void;
  onSave: (place: Place, tag: SavedPlaceTag) => void;
  onCopyLink?: () => void;
}

export function PlaceSheet({
  place,
  isSaved,
  onClose,
  onDirections,
  onSave,
  onCopyLink,
}: PlaceSheetProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.drawer')) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const { lat, lng } = place.coords;
  const appleMapsUrl = `https://maps.apple.com/?ll=${lat.toFixed(6)},${lng.toFixed(6)}&q=${encodeURIComponent(place.name)}`;
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`)}`;

  const coordText = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const showSeparateCoords = place.subtitle.trim() !== coordText;

  return (
    <section className="floating-panel" aria-label="Place details">
      <div className="panel-header">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="panel-title">{place.name}</h2>
          <p className="panel-sub">{place.subtitle}</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close place details">
          <PixelIcon name="close" size={16} />
        </button>
      </div>

      <div className="panel-body">
        {showSeparateCoords && <div className="muted-text">{coordText}</div>}

        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onDirections(place)}
          >
            <PixelIcon name="directions" size={16} />
            Directions
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSave(place, 'favorite')}
          >
            <PixelIcon name="bookmark" size={16} />
            {isSaved ? 'Saved' : 'Save'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSave(place, 'home')}
            title="Save as Home"
          >
            <PixelIcon name="home" size={16} />
            Home
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSave(place, 'work')}
            title="Save as Work"
          >
            <PixelIcon name="work" size={16} />
            Work
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSave(place, 'pin')}
            title="Save as Pin"
          >
            <PixelIcon name="pin" size={16} />
            Pin
          </button>
        </div>

        <div className="action-row external-maps-row">
          <a
            className="btn btn-sm"
            href={appleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Apple Maps ↗
          </a>
          <a
            className="btn btn-sm"
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Maps ↗
          </a>
          {onCopyLink && (
            <button type="button" className="btn btn-sm" onClick={onCopyLink}>
              Copy Link
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
