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
  | '320x200'
  | '640x350'
  | '640x480'
  | '800x600'
  | '1024x768'
  | '1280x720'
  | '1920x1080'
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

export const CRT_RESOLUTIONS: ReadonlyArray<{
  id: ResolutionMode;
  label: string;
  width: number;
  height: number;
}> = [
  { id: '320x200', label: '320×200', width: 320, height: 200 },
  { id: '640x350', label: '640×350', width: 640, height: 350 },
  { id: '640x480', label: '640×480', width: 640, height: 480 },
  { id: '800x600', label: '800×600', width: 800, height: 600 },
  { id: '1024x768', label: '1024×768', width: 1024, height: 768 },
  { id: '1280x720', label: '1280×720', width: 1280, height: 720 },
  { id: '1920x1080', label: '1920×1080', width: 1920, height: 1080 },
  { id: 'native', label: 'NATIVE', width: 0, height: 0 },
];

// Highest common resolution historically matched to each graphics adapter
export const MAX_RESOLUTION_FOR_DISPLAY: Record<DisplayMode, ResolutionMode> = {
  zxclash: '320x200',
  cga: '320x200',
  cgarg: '320x200',
  stnlcd: '320x200',
  mac1bit: '640x350',
  ega: '640x350',
  mono: '640x350',
  amber: '640x350',
  plasma: '640x350',
  vfd: '640x350',
  vga: '640x480',
  ocs12: '640x480',
  xyvector: '1024x768',
  svga: '1024x768',
  native: 'native',
};
