import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import { isFirebaseConfigured } from '../lib/firebase';
import type { ColorScheme } from '../lib/theme';
import {
  CRT_RESOLUTIONS,
  DISPLAY_MODE_LABELS,
  DISPLAY_MODES,
  isDraftingPreset,
  MAX_RESOLUTION_FOR_DISPLAY,
  type DisplayMode,
  type MapStylePreset,
  type Place,
  type RecentSearch,
  type ResolutionMode,
  type SavedPlace,
  type SavedPlaceTag,
} from '../types/map';
import { WebMaps2005Logo } from './WebMaps2005Controls';
import { PixelIcon } from './PixelIcon';

interface SavedDrawerProps {
  open: boolean;
  user: User | null;
  savedPlaces: SavedPlace[];
  recentSearches: RecentSearch[];
  stylePreset: MapStylePreset;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  ansiMode: boolean;
  showTrainStations: boolean;
  showSlopeShading: boolean;
  showContours: boolean;
  pmtilesUrl: string;
  colorScheme: ColorScheme;
  onClose: () => void;
  onSignIn: () => void;
  onSignInGuest: () => void;
  onSignOut: () => void;
  onSelectPlace: (place: Place) => void;
  onDeleteSavedPlace: (id: string) => void;
  onChangeStylePreset: (preset: MapStylePreset) => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onChangeResolutionMode: (mode: ResolutionMode) => void;
  onToggleAnsiMode: () => void;
  onToggleTrainStations: () => void;
  onToggleSlopeShading: () => void;
  onToggleContours: () => void;
  onChangePmtilesUrl: (url: string) => void;
  onToggleColorScheme: () => void;
}

function tagIcon(tag: SavedPlaceTag) {
  if (tag === 'home') return <PixelIcon name="home" size={16} color="var(--accent)" />;
  if (tag === 'work') return <PixelIcon name="work" size={16} color="var(--accent)" />;
  if (tag === 'pin') return <PixelIcon name="pin" size={16} color="var(--accent)" />;
  return <PixelIcon name="bookmark" size={16} color="var(--accent)" />;
}

const SUITE_TITLES: Record<MapStylePreset, string> = {
  tiger: 'BITMAPS // TIGER 90',
  topo: 'BITMAPS // TOPO 3DEP',
  encarta98: 'ENCARTA 98 ATLAS',
  arcinfo: 'ARC/INFO X11',
  webmaps2005: 'WEB MAPS 2005',
  streetatlas: 'CD-ROM ATLAS 95',
  atlas86: '8-BIT HOME ATLAS 86',
  indash99: 'IN-DASH GPS 99',
  parchment: 'TABULA // PARCHMENT',
  watercolor: 'INK & WATERCOLOR',
  blueprint: 'SHEET // BLUEPRINT',
  woodcut: 'PLATE // WOODCUT',
  basic: 'BASIC // LPT1:',
  flightsim: 'MS FLIGHT SIM 4.0',
  battlehawks: 'BATTLEHAWKS 1942',
  f15: 'F-15 SE III',
  falcon4: 'FALCON 4.0',
  owlfly2: 'OWL FLY II',
  quakefps: 'QUAKE FPS // LIVE',
  quake1: 'QUAKE 1 // WEBQUAKE',
  doom1: 'DOOM 1 // SECTOR',
  simcity2000: 'SIMCITY 2000 // ISO',
  pmtiles: 'BITMAPS // PMTILES',
};

export function SavedDrawer({
  open,
  user,
  savedPlaces,
  recentSearches,
  stylePreset,
  displayMode,
  resolutionMode,
  ansiMode,
  showTrainStations,
  showSlopeShading,
  showContours,
  pmtilesUrl,
  colorScheme,
  onClose,
  onSignIn,
  onSignInGuest,
  onSignOut,
  onSelectPlace,
  onDeleteSavedPlace,
  onChangeStylePreset,
  onChangeDisplayMode,
  onChangeResolutionMode,
  onToggleAnsiMode,
  onToggleTrainStations,
  onToggleSlopeShading,
  onToggleContours,
  onChangePmtilesUrl,
  onToggleColorScheme,
}: SavedDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isWebMaps2005 =
    stylePreset === 'webmaps2005' && (displayMode === 'vga' || displayMode === 'svga');
  const isBasic = stylePreset === 'basic' && (displayMode === 'vga' || displayMode === 'svga');
  const isDrafting = isDraftingPreset(stylePreset);

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" aria-label="Saved places and settings">
        <div className="drawer-header">
          <div className="brand-mark">
            {isWebMaps2005 ? (
              <WebMaps2005Logo />
            ) : (
              <>
                <PixelIcon name="logo" size={16} />
                <span>{SUITE_TITLES[stylePreset]}</span>
              </>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close drawer">
            <PixelIcon name="close" size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {/* Account (only when Firebase auth is configured) */}
          {isFirebaseConfigured && (
            <div>
              <p className="section-label">Account</p>
              {user ? (
                <div className="list-card">
                  <div className="list-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PixelIcon name="user" size={16} color="var(--accent)" />
                      <div style={{ minWidth: 0 }}>
                        <div className="result-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {user.isAnonymous ? 'Guest' : user.displayName || user.email || 'Signed in'}
                        </div>
                      </div>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={onSignOut}>
                      <PixelIcon name="logout" size={16} />
                      Sign out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="action-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={onSignIn}>
                    <PixelIcon name="login" size={16} />
                    Sign in
                  </button>
                  <button type="button" className="btn btn-sm" onClick={onSignInGuest}>
                    Guest
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Emulator Mode & Display Hardware */}
          <div>
            <p className="section-label">Cartography</p>
            <div className="pill-group">
              {(
                [
                  ['tiger', 'TIGER'],
                  ['topo', 'TOPO 3DEP'],
                  ['encarta98', 'ENCARTA 98'],
                  ['arcinfo', 'ARC/INFO'],
                  ['webmaps2005', 'WEB MAPS 05'],
                  ['streetatlas', 'STREET ATLAS 95'],
                  ['atlas86', '8-BIT ATLAS 86'],
                  ['indash99', 'IN-DASH GPS 99'],
                  ['basic', 'BASIC PRINT'],
                  ['pmtiles', 'R2 PMTILES'],
                ] as const
              ).map(([preset, label], idx) => (
                <button
                  key={preset}
                  type="button"
                  className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                  onClick={() => onChangeStylePreset(preset)}
                >
                  {isBasic ? `${(idx + 1) * 10} ${label}` : label}
                </button>
              ))}
            </div>

            <p className="section-label" style={{ marginTop: 12 }}>
              Drafting
            </p>
            <div className="pill-group">
              {(
                [
                  ['parchment', 'QUILL & PARCHMENT'],
                  ['watercolor', 'INK & WATERCOLOR'],
                  ['blueprint', 'BLUEPRINT'],
                  ['woodcut', 'WOODCUT'],
                ] as const
              ).map(([preset, label], idx) => (
                <button
                  key={preset}
                  type="button"
                  className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                  onClick={() => onChangeStylePreset(preset)}
                >
                  {isBasic ? `${110 + idx * 10} ${label}` : label}
                </button>
              ))}
            </div>

            <p className="section-label" style={{ marginTop: 12 }}>
              Games
            </p>
            <div className="pill-group">
              {(
                [
                  ['quakefps', 'QUAKE FPS'],
                  ['quake1', 'QUAKE 1'],
                  ['doom1', 'DOOM 1'],
                  ['simcity2000', 'SIMCITY 2000'],
                  ['flightsim', 'MS FLIGHT SIM'],
                  ['battlehawks', 'BATTLEHAWKS 42'],
                  ['f15', 'F-15 SE III'],
                  ['falcon4', 'FALCON 4.0'],
                  ['owlfly2', 'OWL FLY II'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                  onClick={() => {
                    onChangeStylePreset(preset);
                    onClose();
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {stylePreset === 'pmtiles' && (
              <div style={{ marginTop: 8 }}>
                <input
                  className="text-input"
                  type="url"
                  value={pmtilesUrl}
                  onChange={(e) => onChangePmtilesUrl(e.target.value)}
                  placeholder="https://tiles.bitmaps.app/planet.pmtiles"
                  aria-label="PMTiles URL"
                />
              </div>
            )}

            {!isDrafting && (
              <>
                <p className="section-label" style={{ marginTop: 12 }}>
                  Adapter
                </p>
                <div className="adapter-tabs">
                  {DISPLAY_MODES.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`mode-tab ${displayMode === mode ? 'active' : ''}`}
                      onClick={() => onChangeDisplayMode(mode)}
                      title={`${DISPLAY_MODE_LABELS[mode]} (defaults to ${MAX_RESOLUTION_FOR_DISPLAY[mode]})`}
                    >
                      {DISPLAY_MODE_LABELS[mode]}
                    </button>
                  ))}
                </div>

                <p className="section-label" style={{ marginTop: 12 }}>
                  Resolution
                </p>
                <div className="pill-group">
                  {CRT_RESOLUTIONS.map((res) => {
                    const nativeTitle =
                      res.id === 'native' && typeof window !== 'undefined'
                        ? `Native 1:1 display pixels (${Math.round(window.innerWidth * (window.devicePixelRatio || 1))}×${Math.round(window.innerHeight * (window.devicePixelRatio || 1))} @ ${Number((window.devicePixelRatio || 1).toFixed(2))}x)`
                        : undefined;
                    return (
                      <button
                        key={res.id}
                        type="button"
                        className={`mode-tab ${resolutionMode === res.id ? 'active' : ''}`}
                        onClick={() => onChangeResolutionMode(res.id)}
                        title={nativeTitle}
                      >
                        {res.label}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <p className="section-label" style={{ marginTop: 12 }}>
              Render
            </p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${showTrainStations ? 'btn-primary' : ''}`}
                onClick={onToggleTrainStations}
                title="Show or hide major intercity and commuter rail stations"
              >
                STATIONS: {showTrainStations ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${showSlopeShading ? 'btn-primary' : ''}`}
                onClick={onToggleSlopeShading}
                title="CalTopo-style 27–51°+ slope angle shading from Terrarium 3DEP DEM"
              >
                SLOPE: {showSlopeShading ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${showContours ? 'btn-primary' : ''}`}
                onClick={onToggleContours}
                title="Elevation contour lines from Terrarium 3DEP DEM"
              >
                CONTOURS: {showContours ? 'ON' : 'OFF'}
              </button>
              {!isDrafting && (
                <button
                  type="button"
                  className={`btn btn-sm ${ansiMode ? 'btn-primary' : ''}`}
                  onClick={onToggleAnsiMode}
                >
                  ANSI ART: {ansiMode ? 'ON' : 'OFF'}
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={onToggleColorScheme}>
                <PixelIcon name={colorScheme === 'dark' ? 'sun' : 'moon'} size={16} />
                {colorScheme === 'dark' ? 'Light' : 'Dark'}
              </button>
            </div>
          </div>

          {/* Saved places (only when items exist) */}
          {savedPlaces.length > 0 && (
            <div>
              <p className="section-label">Saved ({savedPlaces.length})</p>
              <div className="list-card">
                {savedPlaces.map((place) => (
                  <div key={place.id} className="list-row">
                    <button
                      type="button"
                      className="list-row-btn"
                      onClick={() => {
                        onSelectPlace(place);
                        onClose();
                      }}
                    >
                      {tagIcon(place.tag)}
                      <div style={{ minWidth: 0 }}>
                        <div className="result-title">{place.name}</div>
                        <div className="result-sub">{place.subtitle}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onDeleteSavedPlace(place.id)}
                      aria-label={`Remove ${place.name}`}
                      style={{ width: 32, height: 32 }}
                    >
                      <PixelIcon name="trash" size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent searches (only when items exist) */}
          {recentSearches.length > 0 && (
            <div>
              <p className="section-label">Recent</p>
              <div className="list-card">
                {recentSearches.map((item) => (
                  <div key={item.id} className="list-row">
                    <button
                      type="button"
                      className="list-row-btn"
                      onClick={() => {
                        if (item.place) {
                          onSelectPlace(item.place);
                          onClose();
                        }
                      }}
                    >
                      <PixelIcon name="clock" size={16} color="var(--text-muted)" />
                      <div style={{ minWidth: 0 }}>
                        <div className="result-title">{item.place?.name || item.query}</div>
                        {item.place && <div className="result-sub">{item.place.subtitle}</div>}
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
