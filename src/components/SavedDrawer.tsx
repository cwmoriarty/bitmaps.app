import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { activateFirebaseSession, isFirebaseConfigured } from '../lib/firebase';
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

export interface SettingsSnapshot {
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
  hasPmtilesBackend: boolean;
  colorScheme: ColorScheme;
  onClose: () => void;
  onRestoreSnapshot: (snap: SettingsSnapshot) => void;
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
  onExportPng: () => void;
  onExportPoster: () => void;
  onToggleMeasure: () => void;
  onCopyLink: () => void;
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
  encarta98: 'World Atlas 98',
  arcinfo: 'Workstation 91 — X11',
  webmaps2005: 'Web Maps 2005',
  streetatlas: 'Atlas 95 — Properties',
  atlas86: '8-BIT ATLAS 86',
  indash99: 'IN-DASH GPS 99',
  progis: 'Pro GIS',
  desktopgis: 'Desktop GIS 9',
  opengis: 'Open GIS 3',
  cad98: 'CAD R14 — Model Space',
  webatlas98: 'Web Atlas 98',
  earth3d: 'Globe 3D 04',
  handheldgps: 'Handheld GPS',
  vfrchart: 'VFR Sectional',
  marineenc: 'Marine ENC',
  topoquad: "Topo Quad 7.5'",
  usgstopo: 'USGS US Topo',
  usgsimagery: 'USGS Imagery + Topo',
  usgsshaded: 'USGS 3DEP Relief',
  parchment: 'Tabula — Parchment',
  realmatlas: 'Realm Atlas',
  watercolor: 'Ink & Watercolor',
  blueprint: 'Sheet — Blueprint',
  woodcut: 'Plate — Woodcut',
  ukiyoe: 'Nishiki-e — Ukiyo-e',
  charcoal: 'Study — Graphite',
  risograph: 'Print — Risograph',
  marioworld: 'World Map 90',
  sonic3d: 'Iso Blast 96',
  diablo: 'Crypt ARPG 96',
  zelda: 'Overworld 91',
  pokemongba: 'Pocket GBA 02',
  starcraft: 'Star RTS 98',
  aoe2: 'Empires 99',
  civ2: 'Civ Iso 96',
  fallout: 'Wasteland 97',
  gta2: 'Metro 2D 99',
  cnc: 'Command 95',
  rct: 'Park Tycoon 99',
  mgs: 'Radar Ops 98',
  basic: 'BASIC // LPT1:',
  flightsim: 'Prop Flight 89',
  battlehawks: 'Pacific 1942',
  f15: 'Strike Jet 92',
  falcon4: 'Viper Sim 98',
  owlfly2: 'OWL FLY II',
  doom1: 'Sector FPS',
  simcity2000: 'Iso City 94',
  pmtiles: 'Display Properties — R2',
};

const FEATURED_MODE_CARDS: ReadonlyArray<{
  preset: MapStylePreset;
  label: string;
  bg: string;
  water: string;
  road: string;
  hwy: string;
  bldg: string;
  bldgStroke: string;
  accent: string;
}> = [
  { preset: 'tiger', label: 'TIGER', bg: '#060a08', water: '#091e2e', road: '#74c69d', hwy: '#ff5555', bldg: '#13261d', bldgStroke: '#2c5c46', accent: '#74c69d' },
  { preset: 'realmatlas', label: 'REALM ATLAS', bg: '#f2e3bf', water: '#d8cca8', road: '#4a311a', hwy: '#a32319', bldg: '#d8c398', bldgStroke: '#4d351d', accent: '#a32319' },
  { preset: 'marioworld', label: 'WORLD MAP 90', bg: '#58b838', water: '#2870e8', road: '#f8d880', hwy: '#e84830', bldg: '#e83828', bldgStroke: '#181820', accent: '#ffe828' },
  { preset: 'simcity2000', label: 'ISO CITY 94', bg: '#bfa26e', water: '#245ca8', road: '#4a4e54', hwy: '#c4c8ce', bldg: '#6ca4bc', bldgStroke: '#202428', accent: '#38c448' },
  { preset: 'cad98', label: 'CAD R14', bg: '#000000', water: '#001c1c', road: '#ffffff', hwy: '#ffff00', bldg: '#000000', bldgStroke: '#ff8800', accent: '#00ffff' },
  { preset: 'watercolor', label: 'WATERCOLOR', bg: '#f8f4e8', water: '#93bbd2', road: '#f4c778', hwy: '#e68468', bldg: '#d8a688', bldgStroke: '#3d3732', accent: '#7ba868' },
  { preset: 'usgsimagery', label: 'USGS HYBRID', bg: '#1e2c22', water: '#10283d', road: '#ffe380', hwy: '#ff922b', bldg: '#44503c', bldgStroke: '#ffe380', accent: '#ffe380' },
  { preset: 'webmaps2005', label: 'WEB MAPS 05', bg: '#f2efe9', water: '#99b3cc', road: '#f8d568', hwy: '#f59f3d', bldg: '#d8d8d0', bldgStroke: '#9c9c94', accent: '#3366cc' },
];

type DrawerTab = 'modes' | 'display' | 'places' | 'about';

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
  hasPmtilesBackend,
  colorScheme,
  onClose,
  onRestoreSnapshot,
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
  onExportPng,
  onExportPoster,
  onToggleMeasure,
  onCopyLink,
}: SavedDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('modes');
  const snapshotRef = useRef<SettingsSnapshot | null>(null);
  const tabRefs = useRef<Partial<Record<DrawerTab, HTMLButtonElement | null>>>({});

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
    // Intentionally snapshot only when dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const drawerRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      returnFocusRef.current?.focus?.();
      returnFocusRef.current = null;
      return;
    }
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    window.requestAnimationFrame(() => {
      drawerRef.current?.focus();
    });
  }, [open]);

  // Lazy-boot Firebase Auth only when the user actually opens the Places / Account tab
  useEffect(() => {
    if (open && activeTab === 'places' && isFirebaseConfigured) {
      activateFirebaseSession();
    }
  }, [open, activeTab]);

  const handleCancel = () => {
    if (snapshotRef.current) {
      onRestoreSnapshot(snapshotRef.current);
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
        return;
      }
      if (e.key === 'Tab' && drawerRef.current) {
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === drawerRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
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
  const supportsThemeToggle =
    !isDrafting &&
    (displayMode === 'native' || displayMode === 'vga' || displayMode === 'svga') &&
    (stylePreset === 'tiger' ||
      stylePreset === 'topo' ||
      stylePreset === 'progis' ||
      stylePreset === 'opengis' ||
      stylePreset === 'marineenc' ||
      stylePreset === 'pmtiles');
  const hasPlacesTab = isFirebaseConfigured || savedPlaces.length > 0 || recentSearches.length > 0;
  const effectiveTab: DrawerTab = activeTab === 'places' && !hasPlacesTab ? 'modes' : activeTab;

  const visibleTabs: { id: DrawerTab; label: string }[] = [
    { id: 'modes', label: 'Modes' },
    { id: 'display', label: 'Display' },
    ...(hasPlacesTab ? [{ id: 'places' as const, label: 'Places' }] : []),
    { id: 'about', label: 'About' },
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
    e.stopPropagation();
    const nextTab = visibleTabs[nextIdx].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const gisCadPresets: ReadonlyArray<readonly [MapStylePreset, string]> = [
    ['progis', 'PRO GIS'],
    ['desktopgis', 'DESKTOP GIS'],
    ['opengis', 'OPEN GIS 3'],
    ['arcinfo', 'WORKSTATION'],
    ['cad98', 'CAD R14'],
    ['earth3d', 'GLOBE 3D 04'],
  ];

  const topoChartPresets: ReadonlyArray<readonly [MapStylePreset, string]> = [
    ['usgstopo', 'USGS TOPO'],
    ['usgsimagery', 'USGS HYBRID'],
    ['usgsshaded', 'USGS RELIEF'],
    ['topo', 'TOPO 3DEP'],
    ['topoquad', 'TOPO QUAD'],
    ['vfrchart', 'VFR CHART'],
    ['marineenc', 'MARINE ENC'],
    ['handheldgps', 'HANDHELD GPS'],
  ];

  const retroAtlasPresets: ReadonlyArray<readonly [MapStylePreset, string]> = [
    ['tiger', 'TIGER'],
    ['encarta98', 'WORLD ATLAS'],
    ['webatlas98', 'WEB ATLAS 98'],
    ['webmaps2005', 'WEB MAPS 05'],
    ['streetatlas', 'ATLAS 95'],
    ['atlas86', '8-BIT ATLAS'],
    ['indash99', 'GPS 99'],
    ['basic', 'BASIC PRINT'],
    ...(hasPmtilesBackend || stylePreset === 'pmtiles' ? ([['pmtiles', 'R2 PMTILES']] as const) : []),
  ];

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        ref={drawerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-dialog-title"
        className="drawer win95-props-dialog"
      >
        <div className="drawer-header">
          <div id="drawer-dialog-title" className="brand-mark">
            {isWebMaps2005 ? (
              <WebMaps2005Logo />
            ) : (
              <>
                <PixelIcon name="logo" size={16} />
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
            <PixelIcon name="close" size={16} />
          </button>
        </div>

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
                  <legend className="props-legend">Featured</legend>
                  <div className="featured-mode-grid">
                    {FEATURED_MODE_CARDS.map((card) => (
                      <button
                        key={card.preset}
                        type="button"
                        aria-pressed={stylePreset === card.preset}
                        className={`featured-mode-card ${stylePreset === card.preset ? 'active' : ''}`}
                        onClick={() => {
                          onChangeStylePreset(card.preset);
                          if (card.preset === 'simcity2000') onClose();
                        }}
                      >
                        <svg
                          className="featured-mode-thumb"
                          viewBox="0 0 64 34"
                          aria-hidden="true"
                        >
                          <rect width="64" height="34" fill={card.bg} />
                          <path d="M44 0 L64 0 L64 34 L48 34 Q42 22 46 12 Z" fill={card.water} />
                          <rect x="6" y="5" width="11" height="8" fill={card.bldg} stroke={card.bldgStroke} strokeWidth="1" />
                          <rect x="20" y="6" width="9" height="10" fill={card.bldg} stroke={card.bldgStroke} strokeWidth="1" />
                          <rect x="8" y="19" width="13" height="9" fill={card.bldg} stroke={card.bldgStroke} strokeWidth="1" />
                          <rect x="25" y="20" width="12" height="8" fill={card.bldg} stroke={card.bldgStroke} strokeWidth="1" />
                          <path d="M0 16 L45 14 M18 0 L22 34 M35 0 L38 34" stroke={card.road} strokeWidth="1.8" fill="none" />
                          <path d="M0 28 Q24 22 45 4" stroke={card.hwy} strokeWidth="2.4" fill="none" />
                          <circle cx="34" cy="14" r="2.2" fill={card.accent} />
                        </svg>
                        <span className="featured-mode-label">{card.label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">GIS &amp; CAD</legend>
                  <div className="pill-group">
                    {gisCadPresets.map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={stylePreset === preset}
                        className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                        onClick={() => onChangeStylePreset(preset)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">Topo &amp; Charts</legend>
                  <div className="pill-group">
                    {topoChartPresets.map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={stylePreset === preset}
                        className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                        onClick={() => onChangeStylePreset(preset)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">Retro Atlases</legend>
                  <div className="pill-group">
                    {retroAtlasPresets.map(([preset, label], idx) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={stylePreset === preset}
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
                        ['realmatlas', 'REALM ATLAS'],
                        ['watercolor', 'WATERCOLOR'],
                        ['blueprint', 'BLUEPRINT'],
                        ['woodcut', 'WOODCUT'],
                        ['ukiyoe', 'UKIYO-E'],
                        ['charcoal', 'GRAPHITE'],
                        ['risograph', 'RISOGRAPH'],
                      ] as const
                    ).map(([preset, label], idx) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={stylePreset === preset}
                        className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                        onClick={() => onChangeStylePreset(preset)}
                      >
                        {isBasic ? `${110 + idx * 10} ${label}` : label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">Game Views</legend>
                  <div className="pill-group">
                    {(
                      [
                        ['marioworld', 'WORLD MAP 90'],
                        ['sonic3d', 'ISO BLAST 96'],
                        ['diablo', 'CRYPT ARPG 96'],
                        ['zelda', 'OVERWORLD 91'],
                        ['pokemongba', 'POCKET GBA 02'],
                        ['starcraft', 'STAR RTS 98'],
                        ['aoe2', 'EMPIRES 99'],
                        ['civ2', 'CIV ISO 96'],
                        ['fallout', 'WASTELAND 97'],
                        ['gta2', 'METRO 2D 99'],
                        ['cnc', 'COMMAND 95'],
                        ['rct', 'PARK TYCOON 99'],
                        ['mgs', 'RADAR OPS 98'],
                      ] as const
                    ).map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={stylePreset === preset}
                        className={`mode-tab ${stylePreset === preset ? 'active' : ''}`}
                        onClick={() => onChangeStylePreset(preset)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">3D &amp; Sims</legend>
                  <div className="pill-group">
                    {(
                      [
                        ['doom1', 'SECTOR FPS'],
                        ['simcity2000', 'ISO CITY 94'],
                        ['flightsim', 'PROP FLIGHT'],
                        ['battlehawks', 'PACIFIC 42'],
                        ['f15', 'STRIKE JET'],
                        ['falcon4', 'VIPER SIM'],
                        ['owlfly2', 'OWL FLY II'],
                      ] as const
                    ).map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={stylePreset === preset}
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
                            aria-pressed={displayMode === mode}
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
                            aria-pressed={resolutionMode === res.id}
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
                    {supportsThemeToggle && (
                      <label className="vintage-check">
                        <input
                          type="checkbox"
                          checked={colorScheme === 'dark'}
                          onChange={onToggleColorScheme}
                        />
                        <span className="vintage-check-box" aria-hidden="true" />
                        <span>Dark theme</span>
                      </label>
                    )}
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">Tools</legend>
                  <div className="adapter-tabs">
                    <button
                      type="button"
                      className="mode-tab"
                      onClick={() => {
                        onClose();
                        window.requestAnimationFrame(onExportPoster);
                      }}
                    >
                      Poster
                    </button>
                    {!isSimOrGame && (
                      <button
                        type="button"
                        className="mode-tab"
                        onClick={() => {
                          onClose();
                          onToggleMeasure();
                        }}
                      >
                        Measure / GPX
                      </button>
                    )}
                    <button type="button" className="mode-tab" onClick={onCopyLink}>
                      Copy Link
                    </button>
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
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="result-title text-ellipsis">{place.name}</div>
                              <div className="result-sub text-ellipsis">{place.subtitle}</div>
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
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="result-title text-ellipsis">{item.place?.name || item.query}</div>
                              {item.place && <div className="result-sub text-ellipsis">{item.place.subtitle}</div>}
                            </div>
                          </button>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                )}
              </>
            )}

            {effectiveTab === 'about' && (
              <>
                <fieldset className="props-group">
                  <legend className="props-legend">Tools</legend>
                  <div className="adapter-tabs">
                    <button
                      type="button"
                      className="mode-tab"
                      onClick={() => {
                        onClose();
                        window.requestAnimationFrame(onExportPng);
                      }}
                    >
                      Save PNG
                    </button>
                    <button
                      type="button"
                      className="mode-tab"
                      onClick={() => {
                        onClose();
                        window.requestAnimationFrame(onExportPoster);
                      }}
                    >
                      Poster
                    </button>
                    <button
                      type="button"
                      className="mode-tab"
                      onClick={() => {
                        onClose();
                        onToggleMeasure();
                      }}
                    >
                      Measure / GPX
                    </button>
                    <button type="button" className="mode-tab" onClick={onCopyLink}>
                      Copy Link
                    </button>
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">Keys</legend>
                  <div className="about-list">
                    <div><code>/</code> Search · <code>M</code> Modes · <code>Esc</code> Close</div>
                    <div><code>Arrows</code> Pan · <code>+</code>/<code>-</code> Zoom</div>
                  </div>
                </fieldset>

                <fieldset className="props-group">
                  <legend className="props-legend">Licenses</legend>
                  <div className="about-list">
                    <div>
                      Map data:{' '}
                      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                        OpenStreetMap
                      </a>{' '}
                      (ODbL),{' '}
                      <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
                        OpenMapTiles
                      </a>{' '}
                      (CC-BY 4.0),{' '}
                      <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
                        OpenFreeMap
                      </a>
                      .
                    </div>
                    <div>
                      Elevation &amp; Topo: USGS The National Map (Public Domain) &amp;{' '}
                      <a
                        href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
                        target="_blank"
                        rel="noreferrer"
                      >
                        AWS Terrain Tiles
                      </a>{' '}
                      (USGS 3DEP/NED, SRTM, ArcticDEM, EUDEM, GMTED).
                    </div>
                    <div>
                      Fonts:{' '}
                      <a href="https://int10h.org/oldschool-pc-fonts/" target="_blank" rel="noreferrer">
                        Oldschool PC Font Pack
                      </a>{' '}
                      by VileR (
                      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
                        CC BY-SA 4.0
                      </a>
                      ; converted to WOFF/WOFF2 + CP437 bitmap); Uncial Antiqua &amp; IM Fell English (SIL OFL 1.1).
                    </div>
                  </div>
                </fieldset>
              </>
            )}
          </div>
        </div>

        <div className="props-footer">
          <button
            type="button"
            className="btn btn-sm props-export-btn"
            onClick={() => {
              onClose();
              window.requestAnimationFrame(onExportPng);
            }}
            title="Save clean PNG of current map"
          >
            PNG
          </button>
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
