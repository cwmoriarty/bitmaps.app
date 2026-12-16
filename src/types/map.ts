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
  | 'webmaps2005'
  | 'streetatlas'
  | 'atlas86'
  | 'indash99'
  | 'parchment'
  | 'watercolor'
  | 'basic'
  | 'flightsim'
  | 'battlehawks'
  | 'f15'
  | 'falcon4'
  | 'owlfly2'
  | 'pmtiles';
export type DisplayMode = 'mono' | 'cga' | 'ega' | 'vga' | 'svga';

export type ResolutionMode =
  | '320x200'
  | '640x350'
  | '720x348'
  | '640x480'
  | '800x600'
  | '1024x768';

export const DISPLAY_MODES: readonly DisplayMode[] = ['mono', 'cga', 'ega', 'vga', 'svga'];

export const CRT_RESOLUTIONS: ReadonlyArray<{ id: ResolutionMode; label: string }> = [
  { id: '320x200', label: '320×200' },
  { id: '640x350', label: '640×350' },
  { id: '720x348', label: '720×348' },
  { id: '640x480', label: '640×480' },
  { id: '800x600', label: '800×600' },
  { id: '1024x768', label: '1024×768' },
];

// Highest native resolution historically supported by each graphics adapter
export const MAX_RESOLUTION_FOR_DISPLAY: Record<DisplayMode, ResolutionMode> = {
  cga: '320x200',
  ega: '640x350',
  mono: '720x348',
  vga: '640x480',
  svga: '1024x768',
};
