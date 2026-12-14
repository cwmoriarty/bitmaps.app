export interface LngLat {
  lng: number;
  lat: number;
}

export interface Place {
  id: string;
  name: string;
  subtitle: string;
  coords: LngLat;
  category?: string;
}

export type SavedPlaceTag = 'home' | 'work' | 'favorite' | 'pin';

export interface SavedPlace extends Place {
  tag: SavedPlaceTag;
  createdAt: number;
}

export interface RecentSearch {
  id: string;
  query: string;
  place?: Place;
  searchedAt: number;
}

export type TravelMode = 'driving' | 'cycling' | 'walking';

export interface RouteManeuver {
  instruction: string;
  type: string;
  modifier?: string;
  distance: number; // meters
  duration: number; // seconds
  location: LngLat;
  streetName: string;
}

export interface RouteResult {
  mode: TravelMode;
  distance: number; // meters
  duration: number; // seconds
  geometry: GeoJSON.LineString;
  maneuvers: RouteManeuver[];
  origin: Place;
  destination: Place;
}

export type MapStylePreset =
  | 'tiger'
  | 'encarta98'
  | 'arcinfo'
  | 'gmaps2005'
  | 'basic'
  | 'flightsim'
  | 'battlehawks'
  | 'f15'
  | 'falcon4'
  | 'owlfly2'
  | 'pmtiles';
export type DisplayMode = 'vga' | 'ega' | 'cga';
export type ResolutionMode = 'scaled' | 'hd';
