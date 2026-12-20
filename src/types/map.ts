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
  | 'topo'
  | 'encarta98'
  | 'arcinfo'
  | 'webmaps2005'
  | 'streetatlas'
  | 'atlas86'
  | 'indash99'
  | 'parchment'
  | 'watercolor'
  | 'blueprint'
  | 'woodcut'
  | 'basic'
  | 'flightsim'
  | 'battlehawks'
  | 'f15'
  | 'falcon4'
  | 'owlfly2'
  | 'quakefps'
  | 'quake1'
  | 'doom1'
  | 'simcity2000'
  | 'pmtiles';

export const DRAFTING_PRESETS: readonly MapStylePreset[] = [
  'parchment',
  'watercolor',
  'blueprint',
  'woodcut',
];

export function isDraftingPreset(preset: MapStylePreset): boolean {
  return (
    preset === 'parchment' ||
    preset === 'watercolor' ||
    preset === 'blueprint' ||
    preset === 'woodcut'
  );
}

export function isFlightSimPreset(preset: MapStylePreset): boolean {
  return (
    preset === 'flightsim' ||
    preset === 'battlehawks' ||
    preset === 'f15' ||
    preset === 'falcon4' ||
    preset === 'owlfly2'
  );
}

export function isInteractiveWorldPreset(preset: MapStylePreset): boolean {
  return (
    preset === 'quakefps' ||
    preset === 'quake1' ||
    preset === 'doom1' ||
    preset === 'simcity2000'
  );
}

export type DisplayMode =
  | 'mono'
  | 'amber'
  | 'plasma'
  | 'mac1bit'
  | 'stnlcd'
  | 'cga'
  | 'cgarg'
  | 'zxclash'
  | 'ega'
  | 'ocs12'
  | 'vfd'
  | 'vga'
  | 'xyvector'
  | 'svga'
  | 'native';

export type ResolutionMode =
  | '256x192'
  | '320x200'
  | '320x240'
  | '512x342'
  | '640x350'
  | '720x348'
  | '640x400'
  | '640x480'
  | '640x512'
  | '800x600'
  | '1024x768'
  | 'native';

export const DISPLAY_MODES: readonly DisplayMode[] = [
  'mono',
  'amber',
  'plasma',
  'mac1bit',
  'stnlcd',
  'cga',
  'cgarg',
  'zxclash',
  'ega',
  'ocs12',
  'vfd',
  'vga',
  'xyvector',
  'svga',
  'native',
];

export const DISPLAY_MODE_LABELS: Record<DisplayMode, string> = {
  mono: 'MONO P39',
  amber: 'AMBER P3',
  plasma: 'PLASMA',
  mac1bit: '1-BIT DTP',
  stnlcd: 'STN LCD',
  cga: 'CGA CYAN',
  cgarg: 'CGA-RG',
  zxclash: 'ZX CLASH',
  ega: 'EGA 16',
  ocs12: '12-BIT OCS',
  vfd: 'VFD DUAL',
  vga: 'VGA 256',
  xyvector: 'XY VECTOR',
  svga: 'SVGA 24B',
  native: 'NATIVE',
};

export const CRT_RESOLUTIONS: ReadonlyArray<{ id: ResolutionMode; label: string }> = [
  { id: '256x192', label: '256×192' },
  { id: '320x200', label: '320×200' },
  { id: '320x240', label: '320×240' },
  { id: '512x342', label: '512×342' },
  { id: '640x350', label: '640×350' },
  { id: '720x348', label: '720×348' },
  { id: '640x400', label: '640×400' },
  { id: '640x480', label: '640×480' },
  { id: '640x512', label: '640×512' },
  { id: '800x600', label: '800×600' },
  { id: '1024x768', label: '1024×768' },
  { id: 'native', label: 'NATIVE' },
];

// Highest native resolution historically supported by each graphics adapter
export const MAX_RESOLUTION_FOR_DISPLAY: Record<DisplayMode, ResolutionMode> = {
  zxclash: '256x192',
  cga: '320x200',
  cgarg: '320x200',
  stnlcd: '320x240',
  mac1bit: '512x342',
  ega: '640x350',
  mono: '720x348',
  amber: '720x348',
  plasma: '640x400',
  vfd: '640x400',
  vga: '640x480',
  ocs12: '640x512',
  xyvector: '1024x768',
  svga: '1024x768',
  native: 'native',
};
