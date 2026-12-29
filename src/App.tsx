import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { User } from 'firebase/auth';
import { CompassRose } from './components/CompassRose';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WebMaps2005NavWidget } from './components/WebMaps2005Controls';
import { MapView } from './components/MapView';
import { NavigationPanel } from './components/NavigationPanel';
import { PixelIcon, UiHiResContext } from './components/PixelIcon';
import { PlaceSheet } from './components/PlaceSheet';
import { SavedDrawer, type SettingsSnapshot } from './components/SavedDrawer';
import { SearchBar } from './components/SearchBar';
import { copyCurrentShareUrl, exportViewportPng } from './lib/exportMap';
import { getVirtualScreenMetrics } from './lib/mapStyles';
import { getComputerFontCssFamily, resolveComputerFont } from './lib/int10hFonts';

const PosterStudioModal = lazy(() =>
  import('./components/PosterStudioModal').then((m) => ({
    default: m.PosterStudioModal,
  }))
);

const BackcountryMeasurePanel = lazy(() =>
  import('./components/BackcountryMeasurePanel').then((m) => ({
    default: m.BackcountryMeasurePanel,
  }))
);

const ViewportWorkstationHUD = lazy(() =>
  import('./components/ViewportWorkstationHUD').then((m) => ({ default: m.ViewportWorkstationHUD }))
);

const ClassicGameHUD = lazy(() =>
  import('./components/ClassicGameHUD').then((m) => ({ default: m.ClassicGameHUD }))
);

const FlightSimHUD = lazy(() =>
  import('./components/FlightSimHUD').then((m) => ({ default: m.FlightSimHUD }))
);
const OwlFlyHUD = lazy(() =>
  import('./components/OwlFlyHUD').then((m) => ({ default: m.OwlFlyHUD }))
);
const QuakeFPSMode = lazy(() =>
  import('./components/QuakeFPSMode').then((m) => ({ default: m.QuakeFPSMode }))
);
const WebQuakeMode = lazy(() =>
  import('./components/WebQuakeMode').then((m) => ({ default: m.WebQuakeMode }))
);
const DoomMode = lazy(() =>
  import('./components/DoomMode').then((m) => ({ default: m.DoomMode }))
);
const SimCity2000Mode = lazy(() =>
  import('./components/SimCity2000Mode').then((m) => ({ default: m.SimCity2000Mode }))
);
import {
  fetchIpGeolocation,
  fetchRoute,
  formatDistance,
  getCachedIpGeolocation,
  haversineMeters,
  reverseGeocode,
  searchPlaces,
} from './lib/api';
import {
  deleteSavedPlaceFromFirestore,
  recordRecentSearch,
  savePlaceToFirestore,
  signInAsGuest,
  signInWithAccount,
  signOutUser,
  subscribeAuth,
  subscribeRecentSearches,
  subscribeSavedPlaces,
} from './lib/firebase';
import { useColorScheme } from './lib/theme';
import {
  CRT_RESOLUTIONS,
  DISPLAY_MODES,
  isClassicGamePreset,
  isDraftingPreset,
  isFlightSimPreset,
  isInteractiveWorldPreset,
  isNativeDefaultPreset,
  isWorkstationHudPreset,
  MAX_RESOLUTION_FOR_DISPLAY,
  parsePresetFromSlug,
  PRESET_SHORT_LABELS,
  PRESET_URL_SLUGS,
  type DisplayMode,
  type LngLat,
  type MapStylePreset,
  type Place,
  type RecentSearch,
  type ResolutionMode,
  type RouteResult,
  type SavedPlace,
  type SavedPlaceTag,
  type TravelMode,
} from './types/map';

const LOCAL_SAVED_KEY = 'bitmaps-saved-places';
const LOCAL_RECENT_KEY = 'bitmaps-recent-searches';
const LOCAL_TRAINS_KEY = 'bitmaps-show-train-stations';
const DEFAULT_PMTILES_URL = (import.meta.env.VITE_PMTILES_URL as string | undefined) || '';

function loadLocal<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function saveLocal<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

const COORD_PAIR_RE = /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/;

function formatPlaceUrlLabel(place: Place | null): string | null {
  if (!place) return null;
  const name = place.name.trim();
  if (!name || name === 'Current Location' || name === 'Dropped Pin' || COORD_PAIR_RE.test(name)) {
    return null;
  }
  const sub = (place.subtitle ?? '').trim();
  if (!sub || sub === 'LAT / LON Coordinates' || COORD_PAIR_RE.test(sub)) {
    return name;
  }
  const subParts = sub
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !name.toLowerCase().includes(s.toLowerCase()))
    .slice(0, 2);
  return subParts.length > 0 ? `${name}, ${subParts.join(', ')}` : name;
}

function readInitialUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const modeParam = parsePresetFromSlug(params.get('mode'));
  const displayParam = params.get('display') as DisplayMode | null;
  const resParam = params.get('res') as ResolutionMode | null;
  const ansiParam = params.get('ansi');
  const scanParam = params.get('scan');
  const trainsParam = params.get('trains');
  const slopeParam = params.get('slope');
  const contoursParam = params.get('contours');
  const rawLat = Number.parseFloat(params.get('lat') ?? '');
  const rawLon = Number.parseFloat(params.get('lon') ?? params.get('lng') ?? '');
  const rawZoom = Number.parseFloat(params.get('z') ?? params.get('zoom') ?? '');
  const rawBearing = Number.parseFloat(params.get('b') ?? params.get('bearing') ?? '');
  const rawPitch = Number.parseFloat(params.get('p') ?? params.get('pitch') ?? '');
  const query = (params.get('q') ?? params.get('address') ?? '').trim();

  const hasCoords =
    Number.isFinite(rawLat) &&
    Math.abs(rawLat) <= 90 &&
    Number.isFinite(rawLon) &&
    Math.abs(rawLon) <= 180;

  const cachedIpCenter = !hasCoords && !query ? getCachedIpGeolocation() : null;
  const center: LngLat = hasCoords
    ? { lat: rawLat, lng: rawLon }
    : cachedIpCenter ?? { lat: 40.7128, lng: -74.006 };
  const zoom =
    Number.isFinite(rawZoom) && rawZoom >= 1 && rawZoom <= 22 ? rawZoom : hasCoords ? 14 : 12;
  const bearing = Number.isFinite(rawBearing) ? ((rawBearing % 360) + 360) % 360 : 0;

  let initialPlace: Place | null = null;
  if (query && hasCoords) {
    const commaIdx = query.indexOf(',');
    initialPlace = {
      id: `url-${center.lat.toFixed(5)}-${center.lng.toFixed(5)}`,
      name: commaIdx > 0 ? query.slice(0, commaIdx).trim() : query,
      subtitle:
        commaIdx > 0
          ? query.slice(commaIdx + 1).trim()
          : `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`,
      coords: center,
    };
  }

  let showTrains = true;
  if (trainsParam === '0' || trainsParam === 'false') {
    showTrains = false;
  } else if (trainsParam === '1' || trainsParam === 'true') {
    showTrains = true;
  } else {
    try {
      const stored = localStorage.getItem(LOCAL_TRAINS_KEY);
      if (stored === '0') showTrains = false;
    } catch {
      // Ignore storage errors
    }
  }

  const preset: MapStylePreset = modeParam ?? 'tiger';
  const forceNative = isDraftingPreset(preset);
  const defaultNative = isNativeDefaultPreset(preset) && !displayParam;
  const defaultClassicGame = isClassicGamePreset(preset) && !displayParam;
  const autoContours =
    preset === 'topo' ||
    preset === 'topoquad' ||
    preset === 'vfrchart' ||
    preset === 'usgsimagery' ||
    preset === 'usgsshaded';

  const display: DisplayMode = forceNative || defaultNative
    ? 'native'
    : defaultClassicGame
      ? 'svga'
      : displayParam && (DISPLAY_MODES as readonly string[]).includes(displayParam)
        ? displayParam
        : 'vga';

  let res: ResolutionMode = forceNative || defaultNative
    ? 'native'
    : defaultClassicGame
      ? '640x480'
      : MAX_RESOLUTION_FOR_DISPLAY[display];
  if (!forceNative && resParam) {
    if (CRT_RESOLUTIONS.some((r) => r.id === resParam)) {
      res = resParam as ResolutionMode;
    } else {
      const legacyMap: Record<string, ResolutionMode> = {
        '256x192': '320x200',
        '320x240': '320x200',
        '512x342': '640x350',
        '720x348': '640x350',
        '640x400': '640x350',
        '640x512': '640x480',
        scaled: '640x480',
        hd: '1024x768',
      };
      const mapped = legacyMap[resParam as string];
      if (mapped) res = mapped;
    }
  }

  return {
    preset,
    display,
    res,
    ansi: forceNative ? false : ansiParam === '1' || ansiParam === 'true',
    scanlines: scanParam === '1' || scanParam === 'true',
    showTrains,
    showSlope: slopeParam === '1' || slopeParam === 'true',
    showContours:
      contoursParam === '0' || contoursParam === 'false'
        ? false
        : contoursParam === '1' || contoursParam === 'true' || autoContours,
    center,
    zoom,
    bearing,
    pitch: Number.isFinite(rawPitch) ? Math.max(0, Math.min(75, rawPitch)) : preset === 'earth3d' ? 50 : 0,
    hasCoords,
    query,
    initialPlace,
  };
}

export function App() {
  const { resolved: colorScheme, stored: storedColorScheme, toggle: toggleColorScheme, setScheme: setColorScheme } = useColorScheme();
  const mapRef = useRef<MapLibreMap | null>(null);
  const initialUrl = useRef(readInitialUrlParams()).current;
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const gpsErrorTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMsg(null);
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (gpsErrorTimerRef.current !== null) window.clearTimeout(gpsErrorTimerRef.current);
    };
  }, []);
  // Defer writing initial fallback NYC URL until IP geo resolves (when landing on clean `/`)
  const [urlSyncReady, setUrlSyncReady] = useState<boolean>(
    () => initialUrl.hasCoords || Boolean(initialUrl.query) || window.location.search.length > 1
  );

  const [stylePreset, setStylePreset] = useState<MapStylePreset>(initialUrl.preset);
  const [displayMode, setDisplayMode] = useState<DisplayMode>(initialUrl.display);
  const [resolutionMode, setResolutionMode] = useState<ResolutionMode>(initialUrl.res);
  const [ansiMode, setAnsiMode] = useState<boolean>(initialUrl.ansi);
  const [crtScanlines, setCrtScanlines] = useState<boolean>(initialUrl.scanlines);
  const [showTrainStations, setShowTrainStations] = useState<boolean>(initialUrl.showTrains);
  const [showSlopeShading, setShowSlopeShading] = useState<boolean>(initialUrl.showSlope);
  const [showContours, setShowContours] = useState<boolean>(initialUrl.showContours);
  const [pmtilesUrl, setPmtilesUrl] = useState<string>(DEFAULT_PMTILES_URL);
  const [mapCenter, setMapCenter] = useState<LngLat>(initialUrl.center);
  const [mapZoom, setMapZoom] = useState<number>(initialUrl.zoom);
  const [mapBearing, setMapBearing] = useState<number>(initialUrl.bearing);
  const [mapPitch, setMapPitch] = useState<number>(initialUrl.pitch);

  const [user, setUser] = useState<User | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>(() => loadLocal<SavedPlace>(LOCAL_SAVED_KEY));
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>(() =>
    loadLocal<RecentSearch>(LOCAL_RECENT_KEY)
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [windowSize, setWindowSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    const onResize = () => setWindowSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(initialUrl.initialPlace);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<Array<LngLat & { elevM?: number }>>([]);
  const [measureTrackName, setMeasureTrackName] = useState('Measure Track');
  const measureOpenRef = useRef(false);
  measureOpenRef.current = measureOpen;

  // Navigation & routing state
  const [directionsOpen, setDirectionsOpen] = useState(false);
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [isNavigating, setIsNavigating] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [userLocation, setUserLocation] = useState<LngLat | null>(null);
  const [userHeading, setUserHeading] = useState<number | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [hasInteracted, setHasInteracted] = useState(false);
  const hasInteractedRef = useRef(false);
  const selectedPlaceRef = useRef<Place | null>(initialUrl.initialPlace);
  hasInteractedRef.current = hasInteracted;
  selectedPlaceRef.current = selectedPlace;

  const markInteracted = useCallback(() => {
    setHasInteracted(true);
  }, []);

  // Remember the user's last retro adapter/resolution and last 2D map preset so leaving
  // Drafting/TOPO or Games/Flight Sims restores their exact prior setup instead of sticking on NATIVE
  const lastRetroDisplayRef = useRef<DisplayMode>(
    initialUrl.display === 'native' ? 'vga' : initialUrl.display
  );
  const lastRetroResRef = useRef<ResolutionMode>(
    initialUrl.display === 'native' ? '640x480' : initialUrl.res
  );
  const lastMapPresetRef = useRef<MapStylePreset>(
    !isFlightSimPreset(initialUrl.preset) && !isInteractiveWorldPreset(initialUrl.preset)
      ? initialUrl.preset
      : 'tiger'
  );
  const prevPresetRef = useRef<MapStylePreset>(initialUrl.preset);

  // Selecting a Drafting preset overrides Adapter & Resolution to NATIVE (smooth full-DPI rendering)
  // Selecting TOPO 3DEP also switches to NATIVE for clean hillshade + contours; switching back to
  // a retro preset restores the user's previous retro adapter & resolution!
  const handleSelectStylePreset = useCallback((nextPreset: MapStylePreset) => {
    const prevPreset = prevPresetRef.current;
    prevPresetRef.current = nextPreset;
    if (!isFlightSimPreset(nextPreset) && !isInteractiveWorldPreset(nextPreset)) {
      lastMapPresetRef.current = nextPreset;
    }
    setStylePreset(nextPreset);
    if (isDraftingPreset(nextPreset)) {
      setDisplayMode('native');
      setResolutionMode('native');
      setAnsiMode(false);
    } else if (isClassicGamePreset(nextPreset)) {
      setDisplayMode('svga');
      setResolutionMode('640x480');
      setAnsiMode(false);
    } else if (isNativeDefaultPreset(nextPreset)) {
      setDisplayMode('native');
      setResolutionMode('native');
      setAnsiMode(false);
      if (
        nextPreset === 'topo' ||
        nextPreset === 'topoquad' ||
        nextPreset === 'vfrchart' ||
        nextPreset === 'usgsimagery' ||
        nextPreset === 'usgsshaded'
      ) {
        setShowContours(true);
      } else if (nextPreset === 'usgstopo') {
        // USGSTopo already bakes USGS contours; keep extra DEM contour overlay off unless user toggles it
        setShowContours(false);
      }
    } else if (isDraftingPreset(prevPreset) || isNativeDefaultPreset(prevPreset)) {
      setDisplayMode(lastRetroDisplayRef.current);
      setResolutionMode(lastRetroResRef.current);
    }
  }, []);

  const handleRestoreSnapshot = useCallback(
    (snap: SettingsSnapshot) => {
      prevPresetRef.current = snap.stylePreset;
      setStylePreset(snap.stylePreset);
      setDisplayMode(snap.displayMode);
      setResolutionMode(snap.resolutionMode);
      setAnsiMode(snap.ansiMode);
      setCrtScanlines(snap.crtScanlines);
      setShowTrainStations(snap.showTrainStations);
      setShowSlopeShading(snap.showSlopeShading);
      setShowContours(snap.showContours);
      setPmtilesUrl(snap.pmtilesUrl);
      if (snap.colorScheme !== colorScheme) {
        setColorScheme(snap.colorScheme);
      }
    },
    [colorScheme, setColorScheme]
  );

  const handleExportPng = useCallback(() => {
    const ok = exportViewportPng(stylePreset, mapCenter.lat, mapCenter.lng);
    showToast(ok ? 'Saved PNG' : 'Export unavailable');
  }, [stylePreset, mapCenter.lat, mapCenter.lng, showToast]);

  const handleExportPoster = useCallback(() => {
    setHasInteracted(true);
    setDrawerOpen(false);
    setPosterOpen(true);
  }, []);

  // Global drag-and-drop .gpx file import anywhere on the map window
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = async (e: DragEvent) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file || !file.name.toLowerCase().endsWith('.gpx')) return;
      if (isFlightSimPreset(prevPresetRef.current) || isInteractiveWorldPreset(prevPresetRef.current)) {
        return;
      }
      e.preventDefault();
      try {
        const [{ parseGpxXml }, text] = await Promise.all([import('./lib/gpx'), file.text()]);
        const parsed = parseGpxXml(text);
        setHasInteracted(true);
        setSelectedPlace(null);
        setDirectionsOpen(false);
        setIsNavigating(false);
        setMeasurePoints(parsed.points);
        setMeasureTrackName(parsed.name);
        setMeasureOpen(true);
        const map = mapRef.current;
        if (map && parsed.points.length > 0) {
          let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
          for (const p of parsed.points) {
            if (p.lng < minLng) minLng = p.lng;
            if (p.lng > maxLng) maxLng = p.lng;
            if (p.lat < minLat) minLat = p.lat;
            if (p.lat > maxLat) maxLat = p.lat;
          }
          map.fitBounds([[minLng, minLat], [maxLng, maxLat]], { padding: 64, duration: 300, maxZoom: 15 });
        }
        showToast(`Loaded GPX (${parsed.points.length} pts)`);
      } catch {
        showToast('Invalid GPX file');
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [showToast]);

  const handleCopyLink = useCallback(() => {
    void copyCurrentShareUrl().then((ok) => {
      showToast(ok ? 'Link copied' : 'Copy failed');
    });
  }, [showToast]);

  const handleShareLink = useCallback(() => {
    const shareTitle = `${PRESET_SHORT_LABELS[stylePreset]} — bitmaps.app`;
    const isCoarse =
      typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (isCoarse && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      void navigator
        .share({ title: shareTitle, url: window.location.href })
        .catch((err: unknown) => {
          if ((err as { name?: string })?.name !== 'AbortError') {
            handleCopyLink();
          }
        });
      return;
    }
    handleCopyLink();
  }, [stylePreset, handleCopyLink]);

  // Global keyboard shortcuts: '/' or Cmd/Ctrl+K focuses search, 'M' toggles Modes dialog
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (posterOpen) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setHasInteracted(true);
        const el = document.getElementById('map-search-input') as HTMLInputElement | null;
        el?.focus();
        el?.select();
        return;
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      if (e.key === '/') {
        if (drawerOpen) return;
        e.preventDefault();
        setHasInteracted(true);
        const el = document.getElementById('map-search-input') as HTMLInputElement | null;
        el?.focus();
      } else if (e.key === 'm' || e.key === 'M') {
        if (isInteractiveWorldPreset(stylePreset) || isFlightSimPreset(stylePreset)) return;
        e.preventDefault();
        setHasInteracted(true);
        setDrawerOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [stylePreset, drawerOpen, posterOpen]);

  // Selecting a graphics adapter (*GA / Mono / Native) defaults resolution to the highest resolution that mode supports
  const handleSelectDisplayMode = useCallback((nextDisplay: DisplayMode) => {
    const nextRes = MAX_RESOLUTION_FOR_DISPLAY[nextDisplay];
    if (nextDisplay !== 'native') {
      lastRetroDisplayRef.current = nextDisplay;
      lastRetroResRef.current = nextRes;
    }
    setDisplayMode(nextDisplay);
    setResolutionMode(nextRes);
  }, []);

  const handleSelectResolutionMode = useCallback((nextRes: ResolutionMode) => {
    setResolutionMode(nextRes);
    if (displayMode !== 'native') {
      lastRetroResRef.current = nextRes;
    }
  }, [displayMode]);

  // Hide cwmoriarty.com (.libleft) immediately once ANYTHING on the interface is used
  // For clicks inside `.libleft` itself, wait for `click` (not `pointerdown`) so the links remain clickable.
  useEffect(() => {
    if (hasInteracted) return;
    const dismissOnAnyUse = (e: Event) => {
      const target = e.target as Element | null;
      if (target?.closest?.('.libleft')) {
        if (e.type === 'click') {
          window.setTimeout(() => setHasInteracted(true), 50);
        }
        return;
      }
      setHasInteracted(true);
    };
    const dismissOnIframeFocus = () => {
      if (document.activeElement?.tagName === 'IFRAME') {
        setHasInteracted(true);
      }
    };
    const dismissOnIframeMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === 'webquake:interacted') {
        setHasInteracted(true);
      }
    };
    window.addEventListener('pointerdown', dismissOnAnyUse, { capture: true });
    window.addEventListener('mousedown', dismissOnAnyUse, { capture: true });
    window.addEventListener('touchstart', dismissOnAnyUse, { capture: true, passive: true });
    window.addEventListener('click', dismissOnAnyUse, { capture: true });
    window.addEventListener('wheel', dismissOnAnyUse, { capture: true, passive: true });
    window.addEventListener('keydown', dismissOnAnyUse, { capture: true });
    window.addEventListener('blur', dismissOnIframeFocus);
    window.addEventListener('message', dismissOnIframeMsg);
    return () => {
      window.removeEventListener('pointerdown', dismissOnAnyUse, { capture: true });
      window.removeEventListener('mousedown', dismissOnAnyUse, { capture: true });
      window.removeEventListener('touchstart', dismissOnAnyUse, { capture: true });
      window.removeEventListener('click', dismissOnAnyUse, { capture: true });
      window.removeEventListener('wheel', dismissOnAnyUse, { capture: true });
      window.removeEventListener('keydown', dismissOnAnyUse, { capture: true });
      window.removeEventListener('blur', dismissOnIframeFocus);
      window.removeEventListener('message', dismissOnIframeMsg);
    };
  }, [hasInteracted]);

  // Resolve initial URL target address (?q=... or ?address=...) when opened without explicit lat/lon
  useEffect(() => {
    if (!initialUrl.query || initialUrl.hasCoords) return;
    const controller = new AbortController();
    searchPlaces(initialUrl.query, undefined, controller.signal)
      .then((items) => {
        if (items[0]) {
          setSelectedPlace(items[0]);
          setMapCenter(items[0].coords);
          setMapZoom(14);
          mapRef.current?.jumpTo({
            center: [items[0].coords.lng, items[0].coords.lat],
            zoom: 14,
          });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [initialUrl]);

  // Starting point when no coordinates/query are in URL:
  // - Skip for Flight Sims & Interactive 3D World deep links so we never overwrite their starting area mid-compile.
  useEffect(() => {
    const isSimOrGame =
      isFlightSimPreset(initialUrl.preset) || isInteractiveWorldPreset(initialUrl.preset);

    if (initialUrl.hasCoords || initialUrl.query || isSimOrGame) {
      setUrlSyncReady(true);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const applyStartingCenter = (coords: LngLat, zoomLevel: number, isExactGps: boolean) => {
      if (cancelled || hasInteractedRef.current || selectedPlaceRef.current) return;
      if (isExactGps) {
        setUserLocation(coords);
      }
      setMapCenter(coords);
      setMapZoom(zoomLevel);
      const jump = () => {
        if (cancelled || hasInteractedRef.current || selectedPlaceRef.current) return;
        if (mapRef.current) {
          mapRef.current.jumpTo({
            center: [coords.lng, coords.lat],
            zoom: zoomLevel,
          });
        } else {
          window.requestAnimationFrame(jump);
        }
      };
      jump();
    };

    const resolveStartingLocation = async () => {
      let permissionGranted = false;
      if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
        try {
          const status = await navigator.permissions.query({ name: 'geolocation' });
          permissionGranted = status.state === 'granted';
        } catch {
          permissionGranted = false;
        }
      }

      if (cancelled) return;

      if (permissionGranted && 'geolocation' in navigator) {
        const gpsCoords = await new Promise<LngLat | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
            () => resolve(null),
            { enableHighAccuracy: false, timeout: 4500, maximumAge: 120000 }
          );
        });
        if (gpsCoords) {
          applyStartingCenter(gpsCoords, 14, true);
          if (!cancelled) setUrlSyncReady(true);
          return;
        }
      }

      if (cancelled) return;

      const ipCoords = await fetchIpGeolocation(controller.signal);
      if (ipCoords) {
        applyStartingCenter(ipCoords, 12, false);
      }
      if (!cancelled) setUrlSyncReady(true);
    };

    void resolveStartingLocation();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialUrl]);

  const activeTargetPlace = directionsOpen && destination ? destination : selectedPlace;
  const activeTargetLabel = formatPlaceUrlLabel(activeTargetPlace);
  const lastUrlRef = useRef('');
  const lastUrlModeSigRef = useRef('');
  const isPoppingHistoryRef = useRef(false);

  // Keep browser tab title & assistive-tech page title synchronized with active mode and target place
  useEffect(() => {
    const modeTitle = PRESET_SHORT_LABELS[stylePreset];
    document.title = activeTargetLabel
      ? `${modeTitle} — ${activeTargetLabel} | bitmaps.app`
      : `${modeTitle} | bitmaps.app`;
  }, [stylePreset, activeTargetLabel]);

  // Browser Back / Forward navigation restores explored modes, adapters, and places
  useEffect(() => {
    const onPopState = () => {
      isPoppingHistoryRef.current = true;
      const parsed = readInitialUrlParams();
      prevPresetRef.current = parsed.preset;
      setStylePreset(parsed.preset);
      setDisplayMode(parsed.display);
      setResolutionMode(parsed.res);
      setAnsiMode(parsed.ansi);
      setCrtScanlines(parsed.scanlines);
      setShowTrainStations(parsed.showTrains);
      setShowSlopeShading(parsed.showSlope);
      setShowContours(parsed.showContours);
      setSelectedPlace(parsed.initialPlace);
      setMapCenter(parsed.center);
      setMapZoom(parsed.zoom);
      setMapBearing(parsed.bearing);
      setMapPitch(parsed.pitch);
      mapRef.current?.jumpTo({
        center: [parsed.center.lng, parsed.center.lat],
        zoom: parsed.zoom,
        bearing: parsed.bearing,
        pitch: parsed.pitch,
      });
      lastUrlRef.current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      window.setTimeout(() => {
        isPoppingHistoryRef.current = false;
      }, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleMapViewChange = useCallback(
    ({ lng, lat, zoom, bearing, pitch }: { lng: number; lat: number; zoom: number; bearing: number; pitch: number }) => {
      setMapCenter({ lng, lat });
      setMapZoom(zoom);
      setMapBearing(bearing);
      setMapPitch(pitch);
    },
    []
  );

  // Sync visual params + target address (q) + LAT/LON/zoom/bearing/pitch/theme to URL query string.
  // Push browser history entries on discrete mode/place transitions (supporting Back/Forward);
  // debounce & replaceState rapid camera pan/zoom settles to stay well under Safari's 100/30s limit.
  useEffect(() => {
    if (!urlSyncReady && !hasInteracted) return;
    if (isPoppingHistoryRef.current) return;
    const modeSig = `${stylePreset}|${displayMode}|${resolutionMode}|${ansiMode}|${crtScanlines}|${showTrainStations}|${showSlopeShading}|${showContours}|${storedColorScheme ?? ''}|${activeTargetLabel ?? ''}`;
    const hadPreviousMode = lastUrlModeSigRef.current.length > 0;
    const isModeChange = modeSig !== lastUrlModeSigRef.current;
    lastUrlModeSigRef.current = modeSig;

    const commitUrl = (shouldPush: boolean) => {
      const params = new URLSearchParams(window.location.search);
      params.delete('lng');
      params.delete('zoom');
      params.delete('bearing');
      params.delete('pitch');
      params.delete('address');
      params.set('mode', PRESET_URL_SLUGS[stylePreset]);
      params.set('display', isDraftingPreset(stylePreset) ? 'native' : displayMode);
      params.set('res', isDraftingPreset(stylePreset) ? 'native' : resolutionMode);
      if (ansiMode && !isDraftingPreset(stylePreset)) params.set('ansi', '1');
      else params.delete('ansi');
      if (crtScanlines) params.set('scan', '1');
      else params.delete('scan');
      if (!showTrainStations) params.set('trains', '0');
      else params.delete('trains');
      if (showSlopeShading) params.set('slope', '1');
      else params.delete('slope');
      const autoContours =
        stylePreset === 'topo' ||
        stylePreset === 'topoquad' ||
        stylePreset === 'vfrchart' ||
        stylePreset === 'usgsimagery' ||
        stylePreset === 'usgsshaded';
      if (showContours) params.set('contours', '1');
      else if (autoContours) params.set('contours', '0');
      else params.delete('contours');
      if (storedColorScheme) params.set('theme', storedColorScheme);
      else params.delete('theme');

      if (activeTargetLabel) {
        params.set('q', activeTargetLabel);
      } else {
        params.delete('q');
      }

      params.set('lat', mapCenter.lat.toFixed(5));
      params.set('lon', mapCenter.lng.toFixed(5));
      params.set('z', String(Number(mapZoom.toFixed(2))));
      const normB = Math.round(((mapBearing % 360) + 360) % 360);
      if (normB !== 0 && normB !== 360) params.set('b', String(normB));
      else params.delete('b');
      const normP = Math.round(mapPitch);
      if (normP > 0) params.set('p', String(normP));
      else params.delete('p');

      const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
      if (nextUrl === lastUrlRef.current) return;
      lastUrlRef.current = nextUrl;
      try {
        if (shouldPush) {
          window.history.pushState(null, '', nextUrl);
        } else {
          window.history.replaceState(null, '', nextUrl);
        }
      } catch {
        // Ignore SecurityError if browser history rate limit is ever hit
      }
    };

    if (isModeChange) {
      commitUrl(hadPreviousMode && hasInteracted);
      return;
    }
    const timer = window.setTimeout(() => commitUrl(false), 250);
    return () => window.clearTimeout(timer);
  }, [
    stylePreset,
    displayMode,
    resolutionMode,
    ansiMode,
    crtScanlines,
    showTrainStations,
    showSlopeShading,
    showContours,
    activeTargetLabel,
    mapCenter,
    mapZoom,
    mapBearing,
    mapPitch,
    storedColorScheme,
    urlSyncReady,
    hasInteracted,
  ]);

  // Firebase Auth subscription
  useEffect(() => {
    return subscribeAuth(setUser);
  }, []);

  // Firestore sync when signed in (with local cache mirror so offline reloads never lose saved places);
  // fallback to localStorage when signed out.
  useEffect(() => {
    if (!user) {
      setSavedPlaces(loadLocal<SavedPlace>(LOCAL_SAVED_KEY));
      setRecentSearches(loadLocal<RecentSearch>(LOCAL_RECENT_KEY));
      return;
    }

    const unsubSaved = subscribeSavedPlaces(user.uid, (items) => {
      setSavedPlaces(items);
      saveLocal(LOCAL_SAVED_KEY, items);
    });
    const unsubRecent = subscribeRecentSearches(user.uid, (items) => {
      setRecentSearches(items);
      saveLocal(LOCAL_RECENT_KEY, items);
    });
    return () => {
      unsubSaved();
      unsubRecent();
    };
  }, [user]);

  const requestCurrentLocation = useCallback((): Promise<LngLat | null> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = { lng: pos.coords.longitude, lat: pos.coords.latitude };
          setUserLocation(coords);
          resolve(coords);
        },
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
  }, []);

  // Fetch route whenever origin, destination, and travelMode are ready
  useEffect(() => {
    if (!directionsOpen || !origin || !destination) {
      setRoute(null);
      setRouteError(null);
      return;
    }

    const controller = new AbortController();
    setRouteLoading(true);
    setRouteError(null);

    fetchRoute(origin, destination, travelMode, controller.signal)
      .then((result) => {
        setRoute(result);
        setActiveStepIndex(0);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setRouteError((err as Error).message || 'Could not calculate route.');
          setRoute(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRouteLoading(false);
        }
      });

    return () => controller.abort();
  }, [directionsOpen, origin, destination, travelMode]);

  // Active Navigation Mode: watchPosition + maneuver advancement
  useEffect(() => {
    if (!isNavigating || !route || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const coords: LngLat = { lng: pos.coords.longitude, lat: pos.coords.latitude };
        setUserLocation(coords);
        if (typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)) {
          setUserHeading(pos.coords.heading);
        }

        // Advance to next maneuver when within 35 meters of the current step's location
        setActiveStepIndex((current) => {
          const nextIdx = Math.min(current + 1, route.maneuvers.length - 1);
          const nextStep = route.maneuvers[nextIdx];
          if (nextStep && haversineMeters(coords, nextStep.location) < 35) {
            return nextIdx;
          }
          return current;
        });
      },
      () => {
        setRouteError('GPS signal unavailable.');
      },
      { enableHighAccuracy: true, maximumAge: 1000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [isNavigating, route]);

  const reverseAbortRef = useRef<AbortController | null>(null);

  const handleSelectPlace = useCallback(
    async (place: Place, searchQuery?: string) => {
      let resolved = place;
      if (place.subtitle === 'LAT / LON Coordinates') {
        resolved = await reverseGeocode(place.coords);
      }
      setSelectedPlace(resolved);
      setMapCenter(resolved.coords);
      setMapZoom((z) => Math.max(z, 14));
      setDirectionsOpen(false);
      setMeasureOpen(false);
      setIsNavigating(false);

      if (searchQuery) {
        if (user) {
          recordRecentSearch(user.uid, searchQuery, resolved).catch(() => {});
        } else {
          setRecentSearches((prev) => {
            const next: RecentSearch[] = [
              { id: resolved.id, query: searchQuery, place: resolved, searchedAt: Date.now() },
              ...prev.filter((r) => r.id !== resolved.id),
            ].slice(0, 20);
            saveLocal(LOCAL_RECENT_KEY, next);
            return next;
          });
        }
      }
    },
    [user]
  );

  const handleMapClick = useCallback(async (coords: LngLat) => {
    if (measureOpenRef.current) {
      setMeasurePoints((prev) => [...prev, coords]);
      return;
    }
    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    setMapCenter(coords);
    const place = await reverseGeocode(coords, controller.signal);
    if (!controller.signal.aborted) {
      setSelectedPlace(place);
    }
  }, []);

  const handleSavePlace = useCallback(
    async (place: Place, tag: SavedPlaceTag) => {
      if (user) {
        try {
          await savePlaceToFirestore(user.uid, place, tag);
          showToast('Saved');
        } catch {
          showToast('Save failed');
        }
      } else {
        const id = tag === 'home' || tag === 'work' ? tag : place.id;
        const record: SavedPlace = { ...place, id, tag, createdAt: Date.now() };
        setSavedPlaces((prev) => {
          const next = [record, ...prev.filter((p) => p.id !== id)];
          saveLocal(LOCAL_SAVED_KEY, next);
          return next;
        });
        showToast('Saved');
      }
    },
    [user, showToast]
  );

  const handleDeleteSavedPlace = useCallback(
    async (id: string) => {
      if (user) {
        try {
          await deleteSavedPlaceFromFirestore(user.uid, id);
        } catch {
          showToast('Delete failed');
        }
      } else {
        setSavedPlaces((prev) => {
          const next = prev.filter((p) => p.id !== id);
          saveLocal(LOCAL_SAVED_KEY, next);
          return next;
        });
      }
    },
    [user, showToast]
  );

  // Stable callbacks for 3D/game/flight-sim modes so their render loops & listeners never tear down on App re-renders
  const handleExitFlightSim = useCallback(() => {
    handleSelectStylePreset(lastMapPresetRef.current);
  }, [handleSelectStylePreset]);
  const handleExitWorldSim = useCallback(() => {
    handleSelectStylePreset(lastMapPresetRef.current);
  }, [handleSelectStylePreset]);
  const handleSyncGameCoords = useCallback((coords: LngLat) => setMapCenter(coords), []);
  const handleMoveGameCenter = useCallback((lng: number, lat: number, bearing?: number) => {
    setMapCenter({ lng, lat });
    if (typeof bearing === 'number' && Number.isFinite(bearing)) {
      setMapBearing(bearing);
    }
  }, []);
  const handleOpenGameMenu = useCallback(() => {
    setHasInteracted(true);
    setDrawerOpen(true);
  }, []);

  const handleOpenDirectionsTo = useCallback(
    async (dest?: Place) => {
      setDirectionsOpen(true);
      setSelectedPlace(null);
      setMeasureOpen(false);
      if (dest) setDestination(dest);

      if (!origin) {
        const gps = userLocation ?? (await requestCurrentLocation());
        if (gps) {
          setOrigin({
            id: 'current-location',
            name: 'Current Location',
            subtitle: `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}`,
            coords: gps,
          });
        }
      }
    },
    [origin, userLocation, requestCurrentLocation]
  );

  const handleLocateAndRecenter = useCallback(() => {
    const showGpsErr = (msg: string) => {
      setGpsError(msg);
      if (gpsErrorTimerRef.current !== null) window.clearTimeout(gpsErrorTimerRef.current);
      gpsErrorTimerRef.current = window.setTimeout(() => {
        gpsErrorTimerRef.current = null;
        setGpsError(null);
      }, 4000);
    };
    if (!navigator.geolocation) {
      showGpsErr('GPS unavailable.');
      return;
    }

    setLocatingGps(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: LngLat = { lng: pos.coords.longitude, lat: pos.coords.latitude };
        setUserLocation(coords);
        setMapCenter(coords);
        setMapZoom((z) => Math.max(z, 14));
        setLocatingGps(false);
        const map = mapRef.current;
        if (map) {
          map.jumpTo({
            center: [coords.lng, coords.lat],
            zoom: Math.max(map.getZoom(), 14),
          });
        }
      },
      () => {
        setLocatingGps(false);
        showGpsErr('GPS blocked. Check location permission.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, []);

  const handleUseCurrentLocationAsOrigin = useCallback(async () => {
    const gps = await requestCurrentLocation();
    if (gps) {
      setOrigin({
        id: 'current-location',
        name: 'Current Location',
        subtitle: `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}`,
        coords: gps,
      });
    }
  }, [requestCurrentLocation]);

  const activeManeuver = route?.maneuvers[activeStepIndex];

  const isFlightSimActive = isFlightSimPreset(stylePreset);
  const isWorldSimActive = isInteractiveWorldPreset(stylePreset);
  const effectiveDisplayMode: DisplayMode = isDraftingPreset(stylePreset) ? 'native' : displayMode;
  const effectiveResolutionMode: ResolutionMode = isDraftingPreset(stylePreset)
    ? 'native'
    : resolutionMode;
  const effectiveAnsiMode = isDraftingPreset(stylePreset) ? false : ansiMode;
  const computerFont = resolveComputerFont(effectiveDisplayMode, effectiveResolutionMode);

  const virtualScreen = isWorldSimActive
    ? { width: windowSize.w, height: windowSize.h, scaleX: 1, scaleY: 1, isVirtual: false }
    : getVirtualScreenMetrics(effectiveResolutionMode, windowSize.w, windowSize.h);
  const vpTier =
    virtualScreen.isVirtual && (virtualScreen.height <= 260 || virtualScreen.scaleX >= 3)
      ? 'tiny'
      : virtualScreen.isVirtual && (virtualScreen.width <= 760 || virtualScreen.height <= 480)
        ? 'compact'
        : 'full';
  const fontVars: React.CSSProperties = computerFont
    ? ({
        '--ui-font': getComputerFontCssFamily(computerFont),
        '--ui-font-size': `${computerFont.fontSizePx}px`,
        '--ui-line-height': `${computerFont.lineHeightPx}px`,
      } as React.CSSProperties)
    : {};
  const appShellStyle: React.CSSProperties = virtualScreen.isVirtual
    ? ({
        width: `${virtualScreen.width}px`,
        height: `${virtualScreen.height}px`,
        transform: `scale(${virtualScreen.scaleX}, ${virtualScreen.scaleY})`,
        transformOrigin: '0 0',
        '--vp-w': `${virtualScreen.width}px`,
        '--vp-h': `${virtualScreen.height}px`,
        ...fontVars,
      } as React.CSSProperties)
    : ({
        '--vp-w': '100vw',
        '--vp-h': '100dvh',
        ...fontVars,
      } as React.CSSProperties);

  const isHighResolution =
    effectiveResolutionMode === 'native' ||
    effectiveResolutionMode === '1024x768' ||
    effectiveResolutionMode === '1280x720' ||
    effectiveResolutionMode === '1920x1080';

  const isHiResUi =
    isHighResolution &&
    (effectiveDisplayMode === 'native' || effectiveDisplayMode === 'svga');

  return (
    <UiHiResContext.Provider value={isHiResUi}>
    <div
      className="app-shell"
      data-mode={stylePreset}
      data-display={effectiveDisplayMode}
      data-resolution={effectiveResolutionMode}
      data-font-cell={computerFont ? `${computerFont.cellW}x${computerFont.cellH}` : 'native'}
      data-font-family={computerFont ? computerFont.family : 'native'}
      data-virtual-res={virtualScreen.isVirtual ? '1' : '0'}
      data-hires-ui={isHiResUi ? '1' : '0'}
      data-vp-tier={vpTier}
      data-drawer-open={drawerOpen ? '1' : '0'}
      data-panel-open={selectedPlace || directionsOpen ? '1' : '0'}
      data-scanlines={crtScanlines ? '1' : '0'}
      style={appShellStyle}
    >
      <main className="app-main" aria-label="Interactive map workspace">
      <MapView
        stylePreset={stylePreset}
        displayMode={effectiveDisplayMode}
        resolutionMode={effectiveResolutionMode}
        ansiMode={effectiveAnsiMode}
        crtScanlines={crtScanlines}
        suspended={isWorldSimActive}
        showTrainStations={showTrainStations}
        showSlopeShading={showSlopeShading}
        showContours={showContours}
        colorScheme={colorScheme}
        pmtilesUrl={pmtilesUrl}
        initialCenter={initialUrl.center}
        initialZoom={initialUrl.zoom}
        initialBearing={initialUrl.bearing}
        initialPitch={initialUrl.pitch}
        selectedPlace={selectedPlace}
        savedPlaces={savedPlaces}
        route={route}
        measurePoints={measureOpen ? measurePoints : undefined}
        userLocation={userLocation}
        userHeading={userHeading}
        isNavigating={isNavigating}
        measureOpen={measureOpen}
        onMapClick={handleMapClick}
        onMapViewChange={handleMapViewChange}
        onUserInteract={markInteracted}
        onSelectSavedPlace={(place) => {
          markInteracted();
          setSelectedPlace(place);
          setMapCenter(place.coords);
        }}
        mapRefOut={mapRef}
      />

      {/* Active Navigation HUD */}
      {isNavigating && activeManeuver ? (
        <div className="nav-hud" role="status" aria-live="polite">
          <div>
            <div className="nav-hud-title">{activeManeuver.instruction}</div>
            <div className="nav-hud-sub">
              In {formatDistance(activeManeuver.distance)}
              {route && activeStepIndex + 1 < route.maneuvers.length
                ? ` · Next: ${route.maneuvers[activeStepIndex + 1].instruction}`
                : ''}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setIsNavigating(false)}
          >
            <PixelIcon name="stop" size={16} />
            End
          </button>
        </div>
      ) : null}

      {/* Top-left aligned stack: Search bar + Directions / Place panel directly underneath */}
      {!isFlightSimActive && !isWorldSimActive && (
        <div className={`top-controls ${isNavigating ? 'navigating' : ''}`}>
          {!isNavigating && (
            <SearchBar
              bias={mapCenter}
              activeLabel={activeTargetLabel}
              stylePreset={stylePreset}
              displayMode={effectiveDisplayMode}
              locatingGps={locatingGps}
              gpsError={gpsError}
              onUserInteract={markInteracted}
              onSelectPlace={(place, q) => {
                markInteracted();
                handleSelectPlace(place, q);
              }}
              onClearTarget={() => {
                setSelectedPlace(null);
              }}
              onOpenDrawer={() => {
                markInteracted();
                setDrawerOpen(true);
              }}
              onLocateGps={() => {
                markInteracted();
                handleLocateAndRecenter();
              }}
              onOpenDirections={() => {
                markInteracted();
                handleOpenDirectionsTo();
              }}
              onShare={() => {
                markInteracted();
                handleShareLink();
              }}
            />
          )}

          {/* Place info sheet aligned under top-left */}
          {selectedPlace && !directionsOpen && (
            <PlaceSheet
              place={selectedPlace}
              isSaved={savedPlaces.some(
                (p) =>
                  p.id === selectedPlace.id ||
                  (Math.abs(p.coords.lat - selectedPlace.coords.lat) < 1e-4 &&
                    Math.abs(p.coords.lng - selectedPlace.coords.lng) < 1e-4)
              )}
              onClose={() => setSelectedPlace(null)}
              onDirections={(place) => handleOpenDirectionsTo(place)}
              onSave={handleSavePlace}
              onCopyLink={handleCopyLink}
            />
          )}

          {/* Turn-by-turn Directions menu aligned under top-left */}
          {directionsOpen && (
            <NavigationPanel
              origin={origin}
              destination={destination}
              mode={travelMode}
              route={route}
              loading={routeLoading}
              error={routeError}
              isNavigating={isNavigating}
              activeStepIndex={activeStepIndex}
              bias={mapCenter}
              onChangeOrigin={setOrigin}
              onChangeDestination={(dest) => {
                setDestination(dest);
                if (dest) setMapCenter(dest.coords);
              }}
              onUseCurrentLocationAsOrigin={handleUseCurrentLocationAsOrigin}
              onSwap={() => {
                setOrigin(destination);
                setDestination(origin);
              }}
              onChangeMode={setTravelMode}
              onToggleNavigation={() => setIsNavigating((v) => !v)}
              onClose={() => {
                setIsNavigating(false);
                setDirectionsOpen(false);
                setRoute(null);
              }}
            />
          )}
          {/* Classic 2005 Web Maps Top-Left Pan Pad & Zoom Ladder */}
          {stylePreset === 'webmaps2005' &&
            (effectiveDisplayMode === 'vga' || effectiveDisplayMode === 'svga') &&
            !directionsOpen &&
            !selectedPlace && (
              <WebMaps2005NavWidget
                mapRef={mapRef}
                onLocateGps={handleLocateAndRecenter}
                onUserInteract={markInteracted}
              />
            )}
        </div>
      )}

      {/* Pro GIS / Desktop GIS / Open GIS / CAD / Web Atlas / Globe 3D / GPS / Charts Workstation HUD */}
      {isWorkstationHudPreset(stylePreset) && !isFlightSimActive && !isWorldSimActive && (
        <ErrorBoundary
          key={stylePreset}
          fallbackTitle="Workstation HUD Error"
          onReset={() => handleSelectStylePreset('tiger')}
        >
          <Suspense fallback={null}>
            <ViewportWorkstationHUD
              preset={stylePreset}
              mapRef={mapRef}
              center={mapCenter}
              zoom={mapZoom}
              bearing={mapBearing}
              pitch={mapPitch}
              colorScheme={colorScheme}
              showContours={showContours}
              showSlopeShading={showSlopeShading}
              showTrainStations={showTrainStations}
              onToggleContours={() => setShowContours((c) => !c)}
              onToggleSlopeShading={() => setShowSlopeShading((s) => !s)}
              onToggleTrainStations={() => setShowTrainStations((t) => !t)}
              onToggleColorScheme={toggleColorScheme}
              onExportPng={handleExportPng}
              onExportPoster={handleExportPoster}
              onToggleMeasure={() =>
                setMeasureOpen((v) => {
                  const next = !v;
                  if (next) {
                    setSelectedPlace(null);
                    setDirectionsOpen(false);
                    setIsNavigating(false);
                  }
                  return next;
                })
              }
              measureOpen={measureOpen}
              onCopyLink={handleCopyLink}
              onSelectPlace={(place, q) => {
                markInteracted();
                void handleSelectPlace(place, q);
              }}
              onChangeStylePreset={handleSelectStylePreset}
              onOpenDrawer={() => {
                markInteracted();
                setDrawerOpen(true);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Classic Video Game Views HUD (12 iconic console & PC game styles) */}
      {isClassicGamePreset(stylePreset) && !isFlightSimActive && !isWorldSimActive && (
        <Suspense fallback={null}>
          <ClassicGameHUD
            preset={stylePreset}
            center={mapCenter}
            zoom={mapZoom}
            bearing={mapBearing}
            activeLabel={activeTargetLabel}
          />
        </Suspense>
      )}

      {measureOpen && !isFlightSimActive && !isWorldSimActive && (
        <ErrorBoundary fallbackTitle="Measure Tool Error" onReset={() => setMeasureOpen(false)}>
          <Suspense fallback={null}>
            <BackcountryMeasurePanel
              open={measureOpen}
              mapRef={mapRef}
              points={measurePoints}
              trackName={measureTrackName}
              onChangePoints={(pts, name) => {
                setMeasurePoints(pts);
                if (name !== undefined) setMeasureTrackName(name);
              }}
              onClose={() => setMeasureOpen(false)}
              onNotify={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Pixel-vector cartographic compass rose + zoom buttons: resets tilt & rotation to bird's-eye north-up */}
      {!isFlightSimActive && !isWorldSimActive && stylePreset !== 'earth3d' && (
        <CompassRose
          mapRef={mapRef}
          showZoomButtons={
            !(
              (stylePreset === 'webmaps2005' &&
                (effectiveDisplayMode === 'vga' || effectiveDisplayMode === 'svga') &&
                !directionsOpen &&
                !selectedPlace) ||
              stylePreset === 'webatlas98'
            )
          }
          onUserInteract={markInteracted}
        />
      )}

      {/* Flight Simulator cockpits */}
      {isFlightSimActive && (
        <ErrorBoundary fallbackTitle="Flight Sim Error" onReset={handleExitFlightSim}>
          <Suspense fallback={null}>
          {(stylePreset === 'flightsim' ||
            stylePreset === 'battlehawks' ||
            stylePreset === 'f15' ||
            stylePreset === 'falcon4') && (
            <FlightSimHUD
              mapRef={mapRef}
              variant={
                stylePreset === 'falcon4'
                  ? 'falcon4'
                  : stylePreset === 'f15'
                    ? 'f15'
                    : stylePreset === 'battlehawks'
                      ? 'battlehawks'
                      : 'msfs'
              }
              onOpenMenu={handleOpenGameMenu}
              onExit={handleExitFlightSim}
            />
          )}
          {stylePreset === 'owlfly2' && (
            <OwlFlyHUD
              mapRef={mapRef}
              onOpenMenu={handleOpenGameMenu}
              onExit={handleExitFlightSim}
            />
          )}
        </Suspense>
        </ErrorBoundary>
      )}

      {/* Interactive 3D & Isometric OSM + DEM Game Modes */}
      {isWorldSimActive && (
        <ErrorBoundary fallbackTitle="3D Mode Error" onReset={handleExitWorldSim}>
          <Suspense
            fallback={
              <div className="game-mode-root">
                <div className="game-overlay-status">LOADING ENGINE...</div>
              </div>
            }
          >
          {stylePreset === 'quakefps' && (
            <QuakeFPSMode
              mapRef={mapRef}
              initialCenter={mapCenter}
              displayMode={effectiveDisplayMode}
              resolutionMode={effectiveResolutionMode}
              onSyncCenter={handleSyncGameCoords}
              onOpenDrawer={handleOpenGameMenu}
              onExit={handleExitWorldSim}
            />
          )}
          {stylePreset === 'quake1' && (
            <WebQuakeMode
              mapRef={mapRef}
              initialCenter={mapCenter}
              displayMode={effectiveDisplayMode}
              resolutionMode={effectiveResolutionMode}
              onMoveCenter={handleMoveGameCenter}
              onOpenMenu={handleOpenGameMenu}
              onExit={handleExitWorldSim}
              onInteract={markInteracted}
            />
          )}
          {stylePreset === 'doom1' && (
            <DoomMode
              mapRef={mapRef}
              initialCenter={mapCenter}
              displayMode={effectiveDisplayMode}
              resolutionMode={effectiveResolutionMode}
              onMoveCenter={handleMoveGameCenter}
              onOpenMenu={handleOpenGameMenu}
              onExit={handleExitWorldSim}
            />
          )}
          {stylePreset === 'simcity2000' && (
            <SimCity2000Mode
              mapRef={mapRef}
              initialCenter={mapCenter}
              displayMode={effectiveDisplayMode}
              resolutionMode={effectiveResolutionMode}
              onMoveCenter={handleMoveGameCenter}
              onOpenMenu={handleOpenGameMenu}
              onExit={handleExitWorldSim}
            />
          )}
          </Suspense>
        </ErrorBoundary>
      )}
      </main>

      {/* Saved places & settings drawer */}
      <SavedDrawer
        open={drawerOpen}
        user={user}
        savedPlaces={savedPlaces}
        recentSearches={recentSearches}
        stylePreset={stylePreset}
        displayMode={effectiveDisplayMode}
        resolutionMode={effectiveResolutionMode}
        ansiMode={effectiveAnsiMode}
        crtScanlines={crtScanlines}
        showTrainStations={showTrainStations}
        showSlopeShading={showSlopeShading}
        showContours={showContours}
        pmtilesUrl={pmtilesUrl}
        hasPmtilesBackend={Boolean(DEFAULT_PMTILES_URL)}
        colorScheme={colorScheme}
        onClose={() => setDrawerOpen(false)}
        onRestoreSnapshot={handleRestoreSnapshot}
        onExportPng={handleExportPng}
        onExportPoster={handleExportPoster}
        onToggleMeasure={() =>
          setMeasureOpen((v) => {
            const next = !v;
            if (next) {
              setSelectedPlace(null);
              setDirectionsOpen(false);
              setIsNavigating(false);
            }
            return next;
          })
        }
        onCopyLink={handleCopyLink}
        onSignIn={() => signInWithAccount().catch(() => {})}
        onSignInGuest={() => signInAsGuest().catch(() => {})}
        onSignOut={() => signOutUser().catch(() => {})}
        onSelectPlace={(place) => {
          setSelectedPlace(place);
          setMapCenter(place.coords);
          setMapZoom((z) => Math.max(z, 14));
        }}
        onDeleteSavedPlace={handleDeleteSavedPlace}
        onChangeStylePreset={handleSelectStylePreset}
        onChangeDisplayMode={handleSelectDisplayMode}
        onChangeResolutionMode={handleSelectResolutionMode}
        onToggleAnsiMode={() => setAnsiMode((a) => !a)}
        onToggleCrtScanlines={() => setCrtScanlines((s) => !s)}
        onToggleTrainStations={() =>
          setShowTrainStations((prev) => {
            const next = !prev;
            try {
              localStorage.setItem(LOCAL_TRAINS_KEY, next ? '1' : '0');
            } catch {
              // Ignore storage errors
            }
            return next;
          })
        }
        onToggleSlopeShading={() => setShowSlopeShading((s) => !s)}
        onToggleContours={() => setShowContours((c) => !c)}
        onChangePmtilesUrl={setPmtilesUrl}
        onToggleColorScheme={toggleColorScheme}
      />

      {posterOpen && (
        <Suspense fallback={null}>
          <PosterStudioModal
            open={posterOpen}
            preset={stylePreset}
            defaultTitle={selectedPlace?.name ?? null}
            lat={mapCenter.lat}
            lng={mapCenter.lng}
            zoom={mapZoom}
            bearing={mapBearing}
            onClose={() => setPosterOpen(false)}
            onExported={showToast}
          />
        </Suspense>
      )}

      {toastMsg && (
        <div className="app-toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}

      {/* cwmoriarty ecosystem fixed bottom-left signature (hides once user starts interacting) */}
      {!hasInteracted && (
        <div className="libleft">
          <div className="libleft-brand">
            👨‍💻 <a href="https://cwmoriarty.com">cwmoriarty.com</a>
          </div>
          <a
            className="libleft-updated"
            href={`https://github.com/cwmoriarty/bitmaps.app/commit/${__BUILD_SHA__}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Updated</span>
            <span className="tabular">{__BUILD_UPDATED__}</span>
          </a>
        </div>
      )}
    </div>
    </UiHiResContext.Provider>
  );
}
