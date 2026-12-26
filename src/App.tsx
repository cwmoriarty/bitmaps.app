import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { User } from 'firebase/auth';
import { CompassRose } from './components/CompassRose';
import { WebMaps2005NavWidget } from './components/WebMaps2005Controls';
import { MapView } from './components/MapView';
import { NavigationPanel } from './components/NavigationPanel';
import { PixelIcon } from './components/PixelIcon';
import { PlaceSheet } from './components/PlaceSheet';
import { SavedDrawer } from './components/SavedDrawer';
import { SearchBar } from './components/SearchBar';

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
  isDraftingPreset,
  isFlightSimPreset,
  isInteractiveWorldPreset,
  MAX_RESOLUTION_FOR_DISPLAY,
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

const VALID_PRESETS: MapStylePreset[] = [
  'tiger',
  'topo',
  'encarta98',
  'arcinfo',
  'webmaps2005',
  'streetatlas',
  'atlas86',
  'indash99',
  'parchment',
  'watercolor',
  'blueprint',
  'woodcut',
  'basic',
  'flightsim',
  'battlehawks',
  'f15',
  'falcon4',
  'owlfly2',
  'quakefps',
  'quake1',
  'doom1',
  'simcity2000',
  'pmtiles',
];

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
  const rawModeParam = params.get('mode');
  const modeParam = (rawModeParam === 'gmaps2005' ? 'webmaps2005' : rawModeParam) as MapStylePreset | null;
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

  const center: LngLat = hasCoords
    ? { lat: rawLat, lng: rawLon }
    : { lat: 40.7128, lng: -74.006 };
  const zoom =
    Number.isFinite(rawZoom) && rawZoom >= 1 && rawZoom <= 22 ? rawZoom : hasCoords ? 14 : 12;
  const bearing = Number.isFinite(rawBearing) ? ((rawBearing % 360) + 360) % 360 : 0;
  const pitch = Number.isFinite(rawPitch) ? Math.max(0, Math.min(75, rawPitch)) : 0;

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

  const preset: MapStylePreset =
    modeParam && VALID_PRESETS.includes(modeParam) ? modeParam : 'tiger';
  const forceNative = isDraftingPreset(preset);
  const defaultTopoNative = preset === 'topo' && !displayParam;

  const display: DisplayMode = forceNative || defaultTopoNative
    ? 'native'
    : displayParam && (DISPLAY_MODES as readonly string[]).includes(displayParam)
      ? displayParam
      : 'vga';

  let res: ResolutionMode = forceNative || defaultTopoNative ? 'native' : MAX_RESOLUTION_FOR_DISPLAY[display];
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
        : contoursParam === '1' || contoursParam === 'true' || preset === 'topo',
    center,
    zoom,
    bearing,
    pitch,
    hasCoords,
    query,
    initialPlace,
  };
}

export function App() {
  const { resolved: colorScheme, toggle: toggleColorScheme } = useColorScheme();
  const mapRef = useRef<MapLibreMap | null>(null);
  const initialUrl = useRef(readInitialUrlParams()).current;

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
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(initialUrl.initialPlace);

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
    } else if (nextPreset === 'topo') {
      setDisplayMode('native');
      setResolutionMode('native');
      setAnsiMode(false);
      setShowContours(true);
    } else if (isDraftingPreset(prevPreset) || prevPreset === 'topo') {
      setDisplayMode(lastRetroDisplayRef.current);
      setResolutionMode(lastRetroResRef.current);
    }
  }, []);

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

  // Hide cwmoriarty.com (.libleft) immediately once ANYTHING on the interface (including WebQuake iframe) is used
  useEffect(() => {
    if (hasInteracted) return;
    const dismissOnAnyUse = (e: Event) => {
      const target = e.target as Element | null;
      if (target?.closest?.('.libleft')) {
        window.setTimeout(() => setHasInteracted(true), 0);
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
    window.addEventListener('wheel', dismissOnAnyUse, { capture: true, passive: true });
    window.addEventListener('keydown', dismissOnAnyUse, { capture: true });
    window.addEventListener('blur', dismissOnIframeFocus);
    window.addEventListener('message', dismissOnIframeMsg);
    return () => {
      window.removeEventListener('pointerdown', dismissOnAnyUse, { capture: true });
      window.removeEventListener('mousedown', dismissOnAnyUse, { capture: true });
      window.removeEventListener('touchstart', dismissOnAnyUse, { capture: true });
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
  // - If browser geolocation permission is already 'granted', silently use exact GPS without prompting.
  // - Otherwise (permission is 'prompt', 'denied', or unsupported), center via first-party IP geolocation.
  useEffect(() => {
    const isFlightSim =
      initialUrl.preset === 'flightsim' ||
      initialUrl.preset === 'battlehawks' ||
      initialUrl.preset === 'f15' ||
      initialUrl.preset === 'falcon4' ||
      initialUrl.preset === 'owlfly2';

    if (initialUrl.hasCoords || initialUrl.query || isFlightSim) return;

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
          return;
        }
      }

      if (cancelled) return;

      const ipCoords = await fetchIpGeolocation(controller.signal);
      if (ipCoords) {
        applyStartingCenter(ipCoords, 12, false);
      }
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

  const handleMapViewChange = useCallback(
    ({ lng, lat, zoom, bearing, pitch }: { lng: number; lat: number; zoom: number; bearing: number; pitch: number }) => {
      setMapCenter({ lng, lat });
      setMapZoom(zoom);
      setMapBearing(bearing);
      setMapPitch(pitch);
    },
    []
  );

  // Sync visual params + target address (q) + LAT/LON/zoom/bearing/pitch to URL query string
  // Debounces rapid camera updates (250ms) so browser history.replaceState never hits Safari's 100/30s limit
  useEffect(() => {
    const modeSig = `${stylePreset}|${displayMode}|${resolutionMode}|${ansiMode}|${crtScanlines}|${showTrainStations}|${showSlopeShading}|${showContours}|${activeTargetLabel ?? ''}`;
    const isModeChange = modeSig !== lastUrlModeSigRef.current;
    lastUrlModeSigRef.current = modeSig;

    const commitUrl = () => {
      const params = new URLSearchParams(window.location.search);
      params.delete('lng');
      params.delete('zoom');
      params.delete('bearing');
      params.delete('pitch');
      params.delete('address');
      params.set('mode', stylePreset);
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
      if (showContours) params.set('contours', '1');
      else if (stylePreset === 'topo') params.set('contours', '0');
      else params.delete('contours');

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
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // Ignore SecurityError if browser history rate limit is ever hit
      }
    };

    if (isModeChange) {
      commitUrl();
      return;
    }
    const timer = window.setTimeout(commitUrl, 250);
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
  ]);

  // Firebase Auth subscription
  useEffect(() => {
    return subscribeAuth(setUser);
  }, []);

  // Firestore sync when signed in; fallback to localStorage when signed out
  useEffect(() => {
    if (!user) {
      setSavedPlaces(loadLocal<SavedPlace>(LOCAL_SAVED_KEY));
      setRecentSearches(loadLocal<RecentSearch>(LOCAL_RECENT_KEY));
      return;
    }

    const unsubSaved = subscribeSavedPlaces(user.uid, setSavedPlaces);
    const unsubRecent = subscribeRecentSearches(user.uid, setRecentSearches);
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
        await savePlaceToFirestore(user.uid, place, tag);
      } else {
        const id = tag === 'home' || tag === 'work' ? tag : place.id;
        const record: SavedPlace = { ...place, id, tag, createdAt: Date.now() };
        setSavedPlaces((prev) => {
          const next = [record, ...prev.filter((p) => p.id !== id)];
          saveLocal(LOCAL_SAVED_KEY, next);
          return next;
        });
      }
    },
    [user]
  );

  const handleDeleteSavedPlace = useCallback(
    async (id: string) => {
      if (user) {
        await deleteSavedPlaceFromFirestore(user.uid, id);
      } else {
        setSavedPlaces((prev) => {
          const next = prev.filter((p) => p.id !== id);
          saveLocal(LOCAL_SAVED_KEY, next);
          return next;
        });
      }
    },
    [user]
  );

  // Stable callbacks for 3D/game/flight-sim modes so their render loops & listeners never tear down on App re-renders
  const handleExitFlightSim = useCallback(() => {
    handleSelectStylePreset(lastMapPresetRef.current);
  }, [handleSelectStylePreset]);
  const handleExitWorldSim = useCallback(() => {
    handleSelectStylePreset(lastMapPresetRef.current);
  }, [handleSelectStylePreset]);
  const handleSyncGameCoords = useCallback((coords: LngLat) => setMapCenter(coords), []);
  const handleMoveGameCenter = useCallback((lng: number, lat: number) => setMapCenter({ lng, lat }), []);
  const handleOpenGameMenu = useCallback(() => {
    setHasInteracted(true);
    setDrawerOpen(true);
  }, []);

  const handleOpenDirectionsTo = useCallback(
    async (dest?: Place) => {
      setDirectionsOpen(true);
      setSelectedPlace(null);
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
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by this browser.');
      window.setTimeout(() => setGpsError(null), 4000);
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
        setGpsError('Unable to get GPS position. Check browser location permissions.');
        window.setTimeout(() => setGpsError(null), 4000);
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

  return (
    <div
      className="app-shell"
      data-mode={stylePreset}
      data-display={effectiveDisplayMode}
      data-resolution={effectiveResolutionMode}
      data-scanlines={crtScanlines ? '1' : '0'}
    >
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
        userLocation={userLocation}
        userHeading={userHeading}
        isNavigating={isNavigating}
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
            <PixelIcon name="stop" size={14} />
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

      {/* Pixel-vector cartographic compass rose + zoom buttons: resets tilt & rotation to bird's-eye north-up */}
      {!isFlightSimActive && !isWorldSimActive && (
        <CompassRose
          mapRef={mapRef}
          showZoomButtons={
            !(
              stylePreset === 'webmaps2005' &&
              (effectiveDisplayMode === 'vga' || effectiveDisplayMode === 'svga') &&
              !directionsOpen &&
              !selectedPlace
            )
          }
          onUserInteract={markInteracted}
        />
      )}

      {/* DOS Flight Simulator / Battlehawks 1942 / F-15 Strike Eagle III / Falcon 4.0 / OWL FLY II cockpits */}
      {isFlightSimActive && (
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
      )}

      {/* Interactive 3D & Isometric OSM + 3DEP Game Modes */}
      {isWorldSimActive && (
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
      )}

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
        colorScheme={colorScheme}
        onClose={() => setDrawerOpen(false)}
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
  );
}
