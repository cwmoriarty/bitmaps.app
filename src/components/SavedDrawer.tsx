import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { isFirebaseConfigured } from '../lib/firebase';
import type { ColorScheme } from '../lib/theme';
import {
  CRT_RESOLUTIONS,
  DISPLAY_MODE_LABELS,
  DISPLAY_MODES,
  isDraftingPreset,
  isFlightSimPreset,
  isInteractiveWorldPreset,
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
  crtScanlines: boolean;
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
  onToggleCrtScanlines: () => void;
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
  tiger: 'Display Properties',
  topo: 'Display Properties — TOPO',
  encarta98: 'Encarta 98 World Atlas',
  arcinfo: 'ARC/INFO — X11 Workstation',
  webmaps2005: 'Web Maps 2005',
  streetatlas: 'Atlas 95 — Properties',
  atlas86: '8-BIT ATLAS 86',
  indash99: 'IN-DASH GPS 99',
  parchment: 'Tabula — Parchment',
  watercolor: 'Ink & Watercolor',
  blueprint: 'Sheet — Blueprint',
  woodcut: 'Plate — Woodcut',
  basic: 'BASIC // LPT1:',
  flightsim: 'Flight Simulator 4.0',
  battlehawks: 'Battlehawks 1942',
  f15: 'F-15 Strike Eagle III',
  falcon4: 'Falcon 4.0',
  owlfly2: 'OWL FLY II',
  quakefps: 'Quake FPS',
  quake1: 'Quake 1 — WebQuake',
  doom1: 'DOOM 1',
  simcity2000: 'SimCity 2000',
  pmtiles: 'Display Properties — R2',
};

type DrawerTab = 'modes' | 'display' | 'places';

interface SettingsSnapshot {
  stylePreset: MapStylePreset;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  ansiMode: boolean;
  crtScanlines: boolean;
  showTrainStations: boolean;
  showSlopeShading: boolean;
  showContours: boolean;
  pmtilesUrl: string;
  colorScheme: ColorScheme;
}

export function SavedDrawer({
  open,
  user,
  savedPlaces,
  recentSearches,
  stylePreset,
  displayMode,
  resolutionMode,
  ansiMode,
  crtScanlines,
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
  onToggleCrtScanlines,
  onToggleTrainStations,
  onToggleSlopeShading,
  onToggleContours,
  onChangePmtilesUrl,
  onToggleColorScheme,
}: SavedDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('modes');
  const snapshotRef = useRef<SettingsSnapshot | null>(null);
  const tabRefs = useRef<Partial<Record<DrawerTab, HTMLButtonElement | null>>>({});

  // Capture initial settings when the dialog opens so Cancel genuinely reverts edits.
  useEffect(() => {
    if (open) {
      snapshotRef.current = {
        stylePreset,
        displayMode,
        resolutionMode,
        ansiMode,
        crtScanlines,
        showTrainStations,
        showSlopeShading,
        showContours,
        pmtilesUrl,
        colorScheme,
      };
    }
    // Intentionally snapshot only when `open` transitions to true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleCancel = () => {
    const snap = snapshotRef.current;
    if (snap) {
      if (snap.stylePreset !== stylePreset) onChangeStylePreset(snap.stylePreset);
      if (snap.displayMode !== displayMode) onChangeDisplayMode(snap.displayMode);
      if (snap.resolutionMode !== resolutionMode) onChangeResolutionMode(snap.resolutionMode);
      if (snap.ansiMode !== ansiMode) onToggleAnsiMode();
      if (snap.crtScanlines !== crtScanlines) onToggleCrtScanlines();
      if (snap.showTrainStations !== showTrainStations) onToggleTrainStations();
      if (snap.showSlopeShading !== showSlopeShading) onToggleSlopeShading();
      if (snap.showContours !== showContours) onToggleContours();
      if (snap.pmtilesUrl !== pmtilesUrl) onChangePmtilesUrl(snap.pmtilesUrl);
      if (snap.colorScheme !== colorScheme) onToggleColorScheme();
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const isWebMaps2005 =
    stylePreset === 'webmaps2005' && (displayMode === 'vga' || displayMode === 'svga');
  const isBasic = stylePreset === 'basic' && (displayMode === 'vga' || displayMode === 'svga');
  const isDrafting = isDraftingPreset(stylePreset);
  const isSimOrGame = isFlightSimPreset(stylePreset) || isInteractiveWorldPreset(stylePreset);
  const hasPlacesTab = isFirebaseConfigured || savedPlaces.length > 0 || recentSearches.length > 0;
  const effectiveTab: DrawerTab = activeTab === 'places' && !hasPlacesTab ? 'modes' : activeTab;
  const visibleTabs: { id: DrawerTab; label: string }[] = [
    { id: 'modes', label: 'Modes' },
    { id: 'display', label: 'Display' },
    ...(hasPlacesTab ? [{ id: 'places' as const, label: 'Places' }] : []),
  ];

  const handleTabListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = visibleTabs.findIndex((t) => t.id === effectiveTab);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % visibleTabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + visibleTabs.length) % visibleTabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = visibleTabs.length - 1;
    else return;
    e.preventDefault();
    const nextTab = visibleTabs[nextIdx].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="drawer win95-props-dialog" aria-label="Display Properties">
        <div className="drawer-header">
          <div className="brand-mark">
            {isWebMaps2005 ? (
              <WebMaps2005Logo />
            ) : (
              <>
                <PixelIcon name="logo" size={14} />
                <span>{SUITE_TITLES[stylePreset]}</span>
              </>
            )}
          </div>
          <button
            type="button"
            className="icon-btn win95-caption-btn"
            onClick={onClose}
            aria-label="Close"
            title="Close"
          >
            <PixelIcon name="close" size={12} />
          </button>
        </div>

        {/* Classic Windows 95 Display Properties property-sheet tabs */}
        <div
          className="props-tab-strip"
          role="tablist"
          aria-label="Settings"
          onKeyDown={handleTabListKeyDown}
        >
          {visibleTabs.map((tab) => {
            const selected = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`props-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className={`props-tab ${selected ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="props-sheet-frame">
          <div
            role="tabpanel"
            aria-labelledby={`props-tab-${effectiveTab}`}
            className="drawer-body props-sheet-body"
          >
          {effectiveTab === 'modes' && (
            <>
              <fieldset className="props-group">
                <legend className="props-legend">Cartography</legend>
                <div className="pill-group">
                  {(
                    [
                      ['tiger', 'TIGER'],
                      ['topo', 'TOPO 3DEP'],
                      ['encarta98', 'ENCARTA 98'],
                      ['arcinfo', 'ARC/INFO'],
                      ['webmaps2005', 'WEB MAPS 05'],
                      ['streetatlas', 'ATLAS 95'],
                      ['atlas86', '8-BIT ATLAS'],
                      ['indash99', 'GPS 99'],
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
              </fieldset>

              <fieldset className="props-group">
                <legend className="props-legend">Drafting</legend>
                <div className="pill-group">
                  {(
                    [
                      ['parchment', 'PARCHMENT'],
                      ['watercolor', 'WATERCOLOR'],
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
              </fieldset>

              <fieldset className="props-group">
                <legend className="props-legend">Games</legend>
                <div className="pill-group">
                  {(
                    [
                      ['quake1', 'QUAKE 1'],
                      ['quakefps', 'QUAKE FPS'],
                      ['doom1', 'DOOM 1'],
                      ['simcity2000', 'SIMCITY 2000'],
                      ['flightsim', 'FLIGHT SIM'],
                      ['battlehawks', 'BATTLEHAWKS'],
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
              </fieldset>
            </>
          )}

          {effectiveTab === 'display' && (
            <>
              {!isDrafting && (
                <>
                  <fieldset className="props-group">
                    <legend className="props-legend">Adapter</legend>
                    <div className="adapter-tabs">
                      {DISPLAY_MODES.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          className={`mode-tab ${displayMode === mode ? 'active' : ''}`}
                          onClick={() => onChangeDisplayMode(mode)}
                          title={`${DISPLAY_MODE_LABELS[mode]} (${MAX_RESOLUTION_FOR_DISPLAY[mode]})`}
                        >
                          {DISPLAY_MODE_LABELS[mode]}
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="props-group">
                    <legend className="props-legend">Resolution</legend>
                    <div className="pill-group">
                      {CRT_RESOLUTIONS.map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          className={`mode-tab ${resolutionMode === res.id ? 'active' : ''}`}
                          onClick={() => onChangeResolutionMode(res.id)}
                        >
                          {res.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}

              <fieldset className="props-group">
                <legend className="props-legend">Render</legend>
                <div className="props-checks">
                  <label className="vintage-check">
                    <input
                      type="checkbox"
                      checked={crtScanlines}
                      onChange={onToggleCrtScanlines}
                    />
                    <span className="vintage-check-box" aria-hidden="true" />
                    <span>CRT scanlines</span>
                  </label>
                  {!isSimOrGame && (
                    <>
                      <label className="vintage-check">
                        <input
                          type="checkbox"
                          checked={showTrainStations}
                          onChange={onToggleTrainStations}
                        />
                        <span className="vintage-check-box" aria-hidden="true" />
                        <span>Major stations</span>
                      </label>
                      <label className="vintage-check">
                        <input
                          type="checkbox"
                          checked={showSlopeShading}
                          onChange={onToggleSlopeShading}
                        />
                        <span className="vintage-check-box" aria-hidden="true" />
                        <span>Slope shading</span>
                      </label>
                      <label className="vintage-check">
                        <input
                          type="checkbox"
                          checked={showContours}
                          onChange={onToggleContours}
                        />
                        <span className="vintage-check-box" aria-hidden="true" />
                        <span>Contours</span>
                      </label>
                      {!isDrafting && (
                        <label className="vintage-check">
                          <input
                            type="checkbox"
                            checked={ansiMode}
                            onChange={onToggleAnsiMode}
                          />
                          <span className="vintage-check-box" aria-hidden="true" />
                          <span>ANSI art</span>
                        </label>
                      )}
                    </>
                  )}
                  <label className="vintage-check">
                    <input
                      type="checkbox"
                      checked={colorScheme === 'dark'}
                      onChange={onToggleColorScheme}
                    />
                    <span className="vintage-check-box" aria-hidden="true" />
                    <span>Dark theme</span>
                  </label>
                </div>
              </fieldset>
            </>
          )}

          {effectiveTab === 'places' && hasPlacesTab && (
            <>
              {isFirebaseConfigured && (
                <fieldset className="props-group">
                  <legend className="props-legend">Account</legend>
                  {user ? (
                    <div className="list-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <PixelIcon name="user" size={16} color="var(--accent)" />
                        <div className="result-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {user.isAnonymous ? 'Guest' : user.displayName || user.email || 'Signed in'}
                        </div>
                      </div>
                      <button type="button" className="btn btn-sm" onClick={onSignOut}>
                        <PixelIcon name="logout" size={16} />
                        Sign out
                      </button>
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
                </fieldset>
              )}

              {savedPlaces.length > 0 && (
                <fieldset className="props-group">
                  <legend className="props-legend">Saved ({savedPlaces.length})</legend>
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
                </fieldset>
              )}

              {recentSearches.length > 0 && (
                <fieldset className="props-group">
                  <legend className="props-legend">Recent</legend>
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
                </fieldset>
              )}
            </>
          )}
          </div>
        </div>

        <div className="props-footer">
          <button type="button" className="btn btn-primary btn-sm props-ok-btn" onClick={onClose}>
            OK
          </button>
          <button type="button" className="btn btn-sm props-cancel-btn" onClick={handleCancel}>
            Cancel
          </button>
        </div>
      </aside>
    </>
  );
}
