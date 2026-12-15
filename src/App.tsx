import { useCallback, useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { User } from 'firebase/auth';
import { FlightSimHUD } from './components/FlightSimHUD';
import { GoogleMaps2005NavWidget } from './components/GoogleMaps2005Controls';
import { MapView } from './components/MapView';
import { OwlFlyHUD } from './components/OwlFlyHUD';
import { NavigationPanel } from './components/NavigationPanel';
import { PixelIcon } from './components/PixelIcon';
import { PlaceSheet } from './components/PlaceSheet';
import { SavedDrawer } from './components/SavedDrawer';
import { SearchBar } from './components/SearchBar';
import { fetchRoute, formatDistance, haversineMeters, reverseGeocode } from './lib/api';
import {
  deleteSavedPlaceFromFirestore,
  recordRecentSearch,
  savePlaceToFirestore,
  signInAsGuest,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  subscribeRecentSearches,
  subscribeSavedPlaces,
} from './lib/firebase';
import { useColorScheme } from './lib/theme';
import type {
  DisplayMode,
  LngLat,
  MapStylePreset,
  Place,
  RecentSearch,
  ResolutionMode,
  RouteResult,
  SavedPlace,
  SavedPlaceTag,
  TravelMode,
} from './types/map';

const LOCAL_SAVED_KEY = 'bitmaps-saved-places';
const LOCAL_RECENT_KEY = 'bitmaps-recent-searches';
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
  'encarta98',
  'arcinfo',
  'gmaps2005',
  'basic',
  'flightsim',
  'battlehawks',
  'f15',
  'falcon4',
  'owlfly2',
  'pmtiles',
];

function readInitialUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const modeParam = params.get('mode') as MapStylePreset | null;
  const displayParam = params.get('display') as DisplayMode | null;
  const resParam = params.get('res') as ResolutionMode | null;
  const ansiParam = params.get('ansi');

  return {
    preset: modeParam && VALID_PRESETS.includes(modeParam) ? modeParam : ('tiger' as MapStylePreset),
    display:
      displayParam === 'cga' || displayParam === 'ega' || displayParam === 'vga'
        ? displayParam
        : ('vga' as DisplayMode),
    res: resParam === 'hd' || resParam === 'scaled' ? resParam : ('scaled' as ResolutionMode),
    ansi: ansiParam === '1' || ansiParam === 'true',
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
  const [pmtilesUrl, setPmtilesUrl] = useState<string>(DEFAULT_PMTILES_URL);

  // Sync visual params to URL query string
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('mode', stylePreset);
    params.set('display', displayMode);
    params.set('res', resolutionMode);
    if (ansiMode) params.set('ansi', '1');
    else params.delete('ansi');
    const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [stylePreset, displayMode, resolutionMode, ansiMode]);
  const [mapCenter, setMapCenter] = useState<LngLat>({ lng: -74.006, lat: 40.7128 });

  const [user, setUser] = useState<User | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>(() => loadLocal<SavedPlace>(LOCAL_SAVED_KEY));
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>(() =>
    loadLocal<RecentSearch>(LOCAL_RECENT_KEY)
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);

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

  const markInteracted = useCallback(() => {
    setHasInteracted(true);
  }, []);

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
      .finally(() => setRouteLoading(false));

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

  const handleSelectPlace = useCallback(
    async (place: Place, searchQuery?: string) => {
      setSelectedPlace(place);
      setDirectionsOpen(false);
      setIsNavigating(false);

      if (searchQuery) {
        if (user) {
          recordRecentSearch(user.uid, searchQuery, place).catch(() => {});
        } else {
          const next: RecentSearch[] = [
            { id: place.id, query: searchQuery, place, searchedAt: Date.now() },
            ...recentSearches.filter((r) => r.id !== place.id),
          ].slice(0, 20);
          setRecentSearches(next);
          saveLocal(LOCAL_RECENT_KEY, next);
        }
      }
    },
    [user, recentSearches]
  );

  const handleMapClick = useCallback(async (coords: LngLat) => {
    const place = await reverseGeocode(coords);
    setSelectedPlace(place);
  }, []);

  const handleSavePlace = useCallback(
    async (place: Place, tag: SavedPlaceTag) => {
      if (user) {
        await savePlaceToFirestore(user.uid, place, tag);
      } else {
        const id = tag === 'home' || tag === 'work' ? tag : place.id;
        const record: SavedPlace = { ...place, id, tag, createdAt: Date.now() };
        const next = [record, ...savedPlaces.filter((p) => p.id !== id)];
        setSavedPlaces(next);
        saveLocal(LOCAL_SAVED_KEY, next);
      }
    },
    [user, savedPlaces]
  );

  const handleDeleteSavedPlace = useCallback(
    async (id: string) => {
      if (user) {
        await deleteSavedPlaceFromFirestore(user.uid, id);
      } else {
        const next = savedPlaces.filter((p) => p.id !== id);
        setSavedPlaces(next);
        saveLocal(LOCAL_SAVED_KEY, next);
      }
    },
    [user, savedPlaces]
  );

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
        setLocatingGps(false);
        const map = mapRef.current;
        if (map) {
          map.flyTo({
            center: [coords.lng, coords.lat],
            zoom: Math.max(map.getZoom(), 14),
            duration: 650,
            essential: true,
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

  const isFlightSimActive =
    stylePreset === 'flightsim' ||
    stylePreset === 'battlehawks' ||
    stylePreset === 'f15' ||
    stylePreset === 'falcon4' ||
    stylePreset === 'owlfly2';

  return (
    <div
      className="app-shell"
      data-mode={stylePreset}
      data-display={displayMode}
      data-resolution={resolutionMode}
    >
      <MapView
        stylePreset={stylePreset}
        displayMode={displayMode}
        resolutionMode={resolutionMode}
        ansiMode={ansiMode}
        colorScheme={colorScheme}
        pmtilesUrl={pmtilesUrl}
        selectedPlace={selectedPlace}
        savedPlaces={savedPlaces}
        route={route}
        userLocation={userLocation}
        userHeading={userHeading}
        isNavigating={isNavigating}
        onMapClick={handleMapClick}
        onMapCenterChange={setMapCenter}
        onUserInteract={markInteracted}
        onSelectSavedPlace={(place) => {
          markInteracted();
          setSelectedPlace(place);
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
      {!isFlightSimActive && (
        <div className="top-controls">
          {!isNavigating && (
            <SearchBar
              bias={mapCenter}
              stylePreset={stylePreset}
              displayMode={displayMode}
              locatingGps={locatingGps}
              gpsError={gpsError}
              onUserInteract={markInteracted}
              onSelectPlace={(place, q) => {
                markInteracted();
                handleSelectPlace(place, q);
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
              isSaved={savedPlaces.some((p) => p.id === selectedPlace.id)}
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
              onChangeDestination={setDestination}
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
          {/* Classic 2005 Google Maps Top-Left Pan Pad & Zoom Ladder */}
          {stylePreset === 'gmaps2005' &&
            displayMode === 'vga' &&
            !directionsOpen &&
            !selectedPlace && (
              <GoogleMaps2005NavWidget
                mapRef={mapRef}
                onLocateGps={handleLocateAndRecenter}
                onUserInteract={markInteracted}
              />
            )}
        </div>
      )}

      {/* DOS Flight Simulator / Battlehawks 1942 / F-15 Strike Eagle III / Falcon 4.0 cockpit */}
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
          onExit={() => setStylePreset('tiger')}
        />
      )}

      {/* OWL FLY II (Wire City 86) cockpit */}
      {stylePreset === 'owlfly2' && (
        <OwlFlyHUD mapRef={mapRef} onExit={() => setStylePreset('tiger')} />
      )}

      {/* Saved places & settings drawer */}
      <SavedDrawer
        open={drawerOpen}
        user={user}
        savedPlaces={savedPlaces}
        recentSearches={recentSearches}
        stylePreset={stylePreset}
        displayMode={displayMode}
        resolutionMode={resolutionMode}
        ansiMode={ansiMode}
        pmtilesUrl={pmtilesUrl}
        colorScheme={colorScheme}
        onClose={() => setDrawerOpen(false)}
        onSignInGoogle={() => signInWithGoogle().catch(() => {})}
        onSignInGuest={() => signInAsGuest().catch(() => {})}
        onSignOut={() => signOutUser().catch(() => {})}
        onSelectPlace={(place) => setSelectedPlace(place)}
        onDeleteSavedPlace={handleDeleteSavedPlace}
        onChangeStylePreset={setStylePreset}
        onChangeDisplayMode={setDisplayMode}
        onChangeResolutionMode={setResolutionMode}
        onToggleAnsiMode={() => setAnsiMode((a) => !a)}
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
