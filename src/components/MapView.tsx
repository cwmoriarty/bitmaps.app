import { useEffect, useRef } from 'react';
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getTargetPixelRatio, resolveMapStyle } from '../lib/mapStyles';
import type { ColorScheme } from '../lib/theme';
import type {
  DisplayMode,
  LngLat,
  MapStylePreset,
  Place,
  ResolutionMode,
  RouteResult,
  SavedPlace,
} from '../types/map';

interface MapViewProps {
  stylePreset: MapStylePreset;
  displayMode: DisplayMode;
  resolutionMode: ResolutionMode;
  colorScheme: ColorScheme;
  pmtilesUrl: string;
  selectedPlace: Place | null;
  savedPlaces: SavedPlace[];
  route: RouteResult | null;
  userLocation: LngLat | null;
  userHeading: number | null;
  isNavigating: boolean;
  onMapClick: (coords: LngLat) => void;
  onMapCenterChange?: (coords: LngLat) => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  mapRefOut: React.MutableRefObject<MapLibreMap | null>;
}

const ROUTE_SOURCE_ID = 'bitmaps-route-source';
const ROUTE_CASING_LAYER_ID = 'bitmaps-route-casing';
const ROUTE_LINE_LAYER_ID = 'bitmaps-route-line';

export function MapView({
  stylePreset,
  displayMode,
  resolutionMode,
  colorScheme,
  pmtilesUrl,
  selectedPlace,
  savedPlaces,
  route,
  userLocation,
  userHeading,
  isNavigating,
  onMapClick,
  onMapCenterChange,
  onSelectSavedPlace,
  mapRefOut,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const userMarkerRef = useRef<Marker | null>(null);
  const savedMarkersRef = useRef<Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  const onMapCenterChangeRef = useRef(onMapCenterChange);

  onMapClickRef.current = onMapClick;
  onMapCenterChangeRef.current = onMapCenterChange;

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl),
      center: [-74.006, 40.7128],
      zoom: 12,
      pitch: 0,
      pixelRatio: getTargetPixelRatio(displayMode, resolutionMode),
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
      }),
      'bottom-right'
    );

    map.on('style.load', () => {
      map.setProjection({ type: 'mercator' });
    });

    map.on('click', (e) => {
      onMapClickRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      onMapCenterChangeRef.current?.({ lng: c.lng, lat: c.lat });
    });

    mapRef.current = map;
    mapRefOut.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      mapRefOut.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update map style when preset, displayMode, scheme, or PMTiles URL changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(resolveMapStyle(stylePreset, displayMode, colorScheme, pmtilesUrl));
  }, [stylePreset, displayMode, colorScheme, pmtilesUrl]);

  // Update pixel ratio when displayMode or resolutionMode changes (Scaled vs HD Scaled)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setPixelRatio(getTargetPixelRatio(displayMode, resolutionMode));
  }, [displayMode, resolutionMode]);

  // Render route polyline (and re-apply after style reloads)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncRoute = () => {
      if (!map.isStyleLoaded()) return;

      const geojson: GeoJSON.FeatureCollection = route
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: route.geometry,
              },
            ],
          }
        : { type: 'FeatureCollection', features: [] };

      const existing = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
      } else if (route) {
        map.addSource(ROUTE_SOURCE_ID, { type: 'geojson', data: geojson });
        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-width': 9,
            'line-opacity': 0.85,
          },
        });
        map.addLayer({
          id: ROUTE_LINE_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': colorScheme === 'dark' ? '#74c69d' : '#2d6a4f',
            'line-width': 5.5,
          },
        });
      }
    };

    syncRoute();
    map.on('style.load', syncRoute);

    if (route && !isNavigating) {
      const bounds = new maplibregl.LngLatBounds();
      for (const [lng, lat] of route.geometry.coordinates) {
        bounds.extend([lng, lat]);
      }
      map.fitBounds(bounds, { padding: { top: 90, bottom: 260, left: 60, right: 60 }, maxZoom: 16 });
    }

    return () => {
      map.off('style.load', syncRoute);
    };
  }, [route, colorScheme, isNavigating]);

  // Selected place marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    selectedMarkerRef.current?.remove();
    selectedMarkerRef.current = null;

    if (selectedPlace) {
      const marker = new maplibregl.Marker({
        color: colorScheme === 'dark' ? '#74c69d' : '#2d6a4f',
      })
        .setLngLat([selectedPlace.coords.lng, selectedPlace.coords.lat])
        .addTo(map);
      selectedMarkerRef.current = marker;

      if (!route) {
        map.flyTo({
          center: [selectedPlace.coords.lng, selectedPlace.coords.lat],
          zoom: Math.max(map.getZoom(), 14),
          essential: true,
        });
      }
    }
  }, [selectedPlace, colorScheme, route]);

  // Saved place markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of savedMarkersRef.current) m.remove();
    savedMarkersRef.current = [];

    for (const place of savedPlaces) {
      const el = document.createElement('button');
      el.type = 'button';
      el.title = place.name;
      el.style.width = '14px';
      el.style.height = '14px';
      el.style.borderRadius = '50%';
      el.style.border = '2px solid #ffffff';
      el.style.background = '#2d6a4f';
      el.style.cursor = 'pointer';
      el.style.boxShadow = '0 2px 6px rgba(0,0,0,0.35)';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectSavedPlace(place);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([place.coords.lng, place.coords.lat])
        .addTo(map);
      savedMarkersRef.current.push(marker);
    }
  }, [savedPlaces, onSelectSavedPlace]);

  // Live user location marker & active navigation camera follow
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;

    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.style.width = '18px';
      el.style.height = '18px';
      el.style.borderRadius = '50%';
      el.style.background = '#2d6a4f';
      el.style.border = '3px solid #ffffff';
      el.style.boxShadow = '0 0 0 6px rgba(45, 106, 79, 0.25)';
      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([userLocation.lng, userLocation.lat])
        .addTo(map);
    } else {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
    }

    if (isNavigating) {
      map.easeTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: 17,
        pitch: 55,
        bearing: userHeading ?? map.getBearing(),
        duration: 600,
      });
    }
  }, [userLocation, userHeading, isNavigating]);

  const presetLabel =
    stylePreset === 'encarta98'
      ? 'ENCARTA 98'
      : stylePreset === 'arcinfo'
        ? 'ARC/INFO'
        : stylePreset === 'gmaps2005'
          ? 'GMAPS 05'
          : stylePreset === 'flightsim'
          ? 'MS FLIGHT SIM'
          : stylePreset === 'battlehawks'
            ? 'BATTLEHAWKS 42'
            : stylePreset === 'f15'
              ? 'F-15 SE III'
              : stylePreset === 'falcon4'
                ? 'FALCON 4.0'
                : stylePreset === 'pmtiles'
            ? 'R2 PMTILES'
            : 'TIGER';

  return (
    <div className="map-container">
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div className="vga-grid-overlay" aria-hidden="true" />
      <footer className="vga-statusbar">
        <div className="vga-status-group">
          <span className="vga-status-cell">BITMAPS.APP // {presetLabel}</span>
          <span className="vga-status-cell vga-status-hide-sm">
            {displayMode.toUpperCase()} · {resolutionMode === 'hd' ? 'HD SCALED' : 'SCALED'}
          </span>
        </div>
        <div className="vga-status-group">
          <span className="vga-status-cell">
            © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
