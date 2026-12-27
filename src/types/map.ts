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
  // Classic & Retro Cartography
  | 'tiger'
  | 'topo'
  | 'encarta98'
  | 'arcinfo'
  | 'webmaps2005'
  | 'streetatlas'
  | 'atlas86'
  | 'indash99'
  | 'basic'
  | 'pmtiles'
  // Modern & Classic Desktop GIS, CAD & Charts (10 new viewports)
  | 'progis'
  | 'desktopgis'
  | 'opengis'
  | 'cad98'
  | 'webatlas98'
  | 'earth3d'
  | 'handheldgps'
  | 'vfrchart'
  | 'marineenc'
  | 'topoquad'
  | 'usgstopo'
  | 'usgsimagery'
  | 'usgsshaded'
  // Hand-Drawn Drafting
  | 'parchment'
  | 'realmatlas'
  | 'watercolor'
  | 'blueprint'
  | 'woodcut'
  // Flight Simulators & 3D Interactive Worlds
  | 'flightsim'
  | 'battlehawks'
  | 'f15'
  | 'falcon4'
  | 'owlfly2'
  | 'quakefps'
  | 'quake1'
  | 'doom1'
  | 'simcity2000';

export const DRAFTING_PRESETS: readonly MapStylePreset[] = [
  'parchment',
  'realmatlas',
  'watercolor',
  'blueprint',
  'woodcut',
];

export function isDraftingPreset(preset: MapStylePreset): boolean {
  return (
    preset === 'parchment' ||
    preset === 'realmatlas' ||
    preset === 'watercolor' ||
    preset === 'blueprint' ||
    preset === 'woodcut'
  );
}

/** Presets that default to crisp NATIVE adapter/resolution when chosen (user can still override on Display tab). */
export function isNativeDefaultPreset(preset: MapStylePreset): boolean {
  return (
    preset === 'topo' ||
    preset === 'progis' ||
    preset === 'desktopgis' ||
    preset === 'opengis' ||
    preset === 'earth3d' ||
    preset === 'vfrchart' ||
    preset === 'marineenc' ||
    preset === 'topoquad' ||
    preset === 'usgstopo' ||
    preset === 'usgsimagery' ||
    preset === 'usgsshaded'
  );
}

/** Presets that mount the dedicated lazy-loaded Workstation/Chart HUD overlay. */
export function isWorkstationHudPreset(preset: MapStylePreset): boolean {
  return (
    preset === 'progis' ||
    preset === 'desktopgis' ||
    preset === 'opengis' ||
    preset === 'cad98' ||
    preset === 'webatlas98' ||
    preset === 'earth3d' ||
    preset === 'handheldgps' ||
    preset === 'vfrchart' ||
    preset === 'marineenc' ||
    preset === 'topoquad' ||
    preset === 'usgstopo' ||
    preset === 'usgsimagery' ||
    preset === 'usgsshaded'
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

/** Canonical trademark-clean URL slug for each preset (old slugs remain accepted on read). */
export const PRESET_URL_SLUGS: Record<MapStylePreset, string> = {
  tiger: 'tiger',
  topo: 'topo',
  encarta98: 'atlas98',
  arcinfo: 'workstation',
  webmaps2005: 'webmaps05',
  streetatlas: 'streetatlas',
  atlas86: 'atlas86',
  indash99: 'indash99',
  basic: 'basic',
  pmtiles: 'pmtiles',
  progis: 'progis',
  desktopgis: 'desktopgis',
  opengis: 'opengis',
  cad98: 'cad98',
  webatlas98: 'webatlas98',
  earth3d: 'earth3d',
  handheldgps: 'handheldgps',
  vfrchart: 'vfrchart',
  marineenc: 'marineenc',
  topoquad: 'topoquad',
  usgstopo: 'usgstopo',
  usgsimagery: 'usgsimagery',
  usgsshaded: 'usgsshaded',
  parchment: 'parchment',
  realmatlas: 'realmatlas',
  watercolor: 'watercolor',
  blueprint: 'blueprint',
  woodcut: 'woodcut',
  flightsim: 'propflight89',
  battlehawks: 'pacific42',
  f15: 'strikejet92',
  falcon4: 'viper98',
  owlfly2: 'owlfly2',
  quakefps: 'retrofps',
  quake1: 'bsp3d',
  doom1: 'sectorfps',
  simcity2000: 'isocity94',
};

/** Short human-readable mode badge label (trademark-clean). */
export const PRESET_SHORT_LABELS: Record<MapStylePreset, string> = {
  tiger: 'TIGER',
  topo: 'TOPO 3DEP',
  encarta98: 'WORLD ATLAS 98',
  arcinfo: 'WORKSTATION 91',
  webmaps2005: 'WEB MAPS 05',
  streetatlas: 'ATLAS 95',
  atlas86: '8-BIT ATLAS',
  indash99: 'GPS 99',
  basic: 'BASIC PRINT',
  pmtiles: 'R2 PMTILES',
  progis: 'PRO GIS',
  desktopgis: 'DESKTOP GIS 9',
  opengis: 'OPEN GIS 3',
  cad98: 'CAD R14',
  webatlas98: 'WEB ATLAS 98',
  earth3d: 'GLOBE 3D 04',
  handheldgps: 'HANDHELD GPS',
  vfrchart: 'VFR SECTIONAL',
  marineenc: 'MARINE ENC',
  topoquad: 'TOPO QUAD 7.5',
  usgstopo: 'USGS TOPO',
  usgsimagery: 'USGS HYBRID',
  usgsshaded: 'USGS RELIEF',
  parchment: 'PARCHMENT',
  realmatlas: 'REALM ATLAS',
  watercolor: 'WATERCOLOR',
  blueprint: 'BLUEPRINT',
  woodcut: 'WOODCUT',
  flightsim: 'PROP FLIGHT 89',
  battlehawks: 'PACIFIC 1942',
  f15: 'STRIKE JET 92',
  falcon4: 'VIPER SIM 98',
  owlfly2: 'OWL FLY II',
  quakefps: '90S 3D FPS',
  quake1: 'BSP 3D ENGINE',
  doom1: 'SECTOR FPS',
  simcity2000: 'ISO CITY 94',
};

/** Parse either canonical slug or legacy bookmark slug to internal MapStylePreset. */
export function parsePresetFromSlug(raw: string | null): MapStylePreset | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  const aliasMap: Record<string, MapStylePreset> = {
    gmaps2005: 'webmaps2005',
    webmaps05: 'webmaps2005',
    atlas98: 'encarta98',
    workstation: 'arcinfo',
    propflight89: 'flightsim',
    pacific42: 'battlehawks',
    strikejet92: 'f15',
    viper98: 'falcon4',
    retrofps: 'quakefps',
    bsp3d: 'quake1',
    sectorfps: 'doom1',
    isocity94: 'simcity2000',
    caltopo: 'usgstopo',
    ustopo: 'usgstopo',
    middleearth: 'realmatlas',
    'middle-earth': 'realmatlas',
    tolkien: 'realmatlas',
    fantasy: 'realmatlas',
  };
  if (key in aliasMap) return aliasMap[key];
  if (key in PRESET_URL_SLUGS) return key as MapStylePreset;
  return null;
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
