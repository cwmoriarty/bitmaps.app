import type { Place, SavedPlaceTag } from '../types/map';
import { PixelIcon } from './PixelIcon';

interface PlaceSheetProps {
  place: Place;
  isSaved: boolean;
  onClose: () => void;
  onDirections: (place: Place) => void;
  onSave: (place: Place, tag: SavedPlaceTag) => void;
}

export function PlaceSheet({
  place,
  isSaved,
  onClose,
  onDirections,
  onSave,
}: PlaceSheetProps) {
  return (
    <section className="floating-panel" aria-label="Place details">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{place.name}</h2>
          <p className="panel-sub">{place.subtitle}</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close place details">
          <PixelIcon name="close" size={16} />
        </button>
      </div>

      <div className="panel-body">
        <div className="muted-text">
          {place.coords.lat.toFixed(5)}, {place.coords.lng.toFixed(5)}
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onDirections(place)}
          >
            <PixelIcon name="directions" size={16} />
            Directions
          </button>

          <button
            type="button"
            className="btn"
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
      </div>
    </section>
  );
}
