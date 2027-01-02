import maplibregl, { type LayerSpecification, type StyleSpecification } from 'maplibre-gl';
import {
  CRT_RESOLUTIONS,
  isClassicGamePreset,
  isDraftingPreset,
  type DisplayMode,
  type MapStylePreset,
  type ResolutionMode,
} from '../types/map';
import type { ColorScheme } from './theme';

const OPENFREEMAP_VECTOR_URL = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const USGS_TOPO_TILES =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}';
const USGS_IMAGERY_TILES =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';
const USGS_SHADED_TILES =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}';

let protocolRegistered = false;
let protocolPromise: Promise<void> | null = null;

export function isPMTilesProtocolReady(): boolean {
  return protocolRegistered;
}

export function ensurePMTilesProtocol(): Promise<void> {
  if (protocolRegistered) return Promise.resolve();
  if (!protocolPromise) {
    protocolPromise = import('pmtiles')
      .then(({ Protocol }) => {
        if (protocolRegistered) return;
        const protocol = new Protocol();
        maplibregl.addProtocol('pmtiles', protocol.tile);
        protocolRegistered = true;
      })
      .catch((err) => {
        protocolPromise = null;
        throw err;
      });
  }
  return protocolPromise;
}

export function isValidPmtilesUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const normalized = trimmed.startsWith('pmtiles://') ? trimmed.slice('pmtiles://'.length) : trimmed;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface Palette {
  bg: string;
  water: string;
  waterLine: string;
  park: string;
  boundary: string;
  rail: string;
  transit: string;
  roadMinor: string;
  roadMinorCasing?: string;
  roadMajor: string;
  roadMajorCasing?: string;
  highway: string;
  highwayCasing?: string;
  label: string;
  subLabel: string;
  labelHalo: string;
  routeLine: string;
  routeCasing: string;
}

export function getEmulatorPalette(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme
): Palette {
  // Hercules HGC / IBM 5151 P39 Green Phosphor Monochrome CRT
  if (displayMode === 'mono') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#36d436',
      park: '#187818',
      boundary: '#7dff7d',
      rail: '#36d436',
      transit: '#7dff7d',
      roadMinor: '#187818',
      roadMajor: '#36d436',
      highway: '#7dff7d',
      label: '#7dff7d',
      subLabel: '#36d436',
      labelHalo: '#000000',
      routeLine: '#7dff7d',
      routeCasing: '#187818',
    };
  }

  // IBM 5151 / Wyse P3 Amber Phosphor Monochrome CRT
  if (displayMode === 'amber') {
    return {
      bg: '#080400',
      water: '#080400',
      waterLine: '#b86b00',
      park: '#4a2900',
      boundary: '#ffb000',
      rail: '#b86b00',
      transit: '#ffb000',
      roadMinor: '#4a2900',
      roadMajor: '#b86b00',
      highway: '#ffb000',
      label: '#ffb000',
      subLabel: '#b86b00',
      labelHalo: '#080400',
      routeLine: '#ffb000',
      routeCasing: '#4a2900',
    };
  }

  // Late-1980s Portable Neon-Orange Gas-Plasma Display (Toshiba T3100 / Compaq Portable III)
  if (displayMode === 'plasma') {
    return {
      bg: '#140401',
      water: '#5c1903',
      waterLine: '#ff5a14',
      park: '#5c1903',
      boundary: '#ff5a14',
      rail: '#b83708',
      transit: '#ff5a14',
      roadMinor: '#b83708',
      roadMajor: '#ff5a14',
      highway: '#ff5a14',
      highwayCasing: '#140401',
      label: '#ff5a14',
      subLabel: '#b83708',
      labelHalo: '#140401',
      routeLine: '#ff5a14',
      routeCasing: '#140401',
    };
  }

  // 1984 Paper-White 1-Bit CRT (grayscale tone source fed into Bill Atkinson 1-bit error-diffusion ditherer)
  if (displayMode === 'mac1bit') {
    return {
      bg: '#ffffff',
      water: '#9c9c9c',
      waterLine: '#000000',
      park: '#cfcfcf',
      boundary: '#000000',
      rail: '#000000',
      transit: '#000000',
      roadMinor: '#262626',
      roadMajor: '#000000',
      highway: '#000000',
      highwayCasing: '#ffffff',
      label: '#000000',
      subLabel: '#000000',
      labelHalo: '#ffffff',
      routeLine: '#000000',
      routeCasing: '#ffffff',
    };
  }

  // Reflective Olive "Pea-Soup" STN Dot-Matrix Pocket LCD
  if (displayMode === 'stnlcd') {
    return {
      bg: '#9bbc0f',
      water: '#8bac0f',
      waterLine: '#0f380f',
      park: '#8bac0f',
      boundary: '#306230',
      rail: '#0f380f',
      transit: '#0f380f',
      roadMinor: '#306230',
      roadMajor: '#0f380f',
      highway: '#0f380f',
      highwayCasing: '#9bbc0f',
      label: '#0f380f',
      subLabel: '#306230',
      labelHalo: '#9bbc0f',
      routeLine: '#0f380f',
      routeCasing: '#9bbc0f',
    };
  }

  // Strict 4-color IBM CGA Mode 4 Palette 1 High-Intensity (black, cyan, magenta, white)
  if (displayMode === 'cga') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#55ffff',
      park: '#000000',
      boundary: '#ff55ff',
      rail: '#ffffff',
      transit: '#55ffff',
      roadMinor: '#55ffff',
      roadMajor: '#ff55ff',
      highway: '#ffffff',
      label: '#ffffff',
      subLabel: '#55ffff',
      labelHalo: '#000000',
      routeLine: '#ffffff',
      routeCasing: '#ff55ff',
    };
  }

  // Strict 4-color IBM CGA Mode 4 Palette 0 High-Intensity (black, green, red, yellow)
  if (displayMode === 'cgarg') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#55ff55',
      park: '#000000',
      boundary: '#ff5555',
      rail: '#ffff55',
      transit: '#ffff55',
      roadMinor: '#55ff55',
      roadMajor: '#ffff55',
      highway: '#ff5555',
      label: '#ffff55',
      subLabel: '#55ff55',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#ff5555',
    };
  }

  // 1982 15-Color 8-Bit Video RAM (fed into 8x8 2-color PAPER+INK attribute-clash hardware pass)
  if (displayMode === 'zxclash') {
    const lightPaper =
      preset === 'encarta98' ||
      preset === 'webmaps2005' ||
      preset === 'streetatlas' ||
      preset === 'parchment' ||
      preset === 'realmatlas' ||
      preset === 'watercolor' ||
      preset === 'woodcut';
    return lightPaper
      ? {
          bg: '#d7d7d7',
          water: '#0000d7',
          waterLine: '#00ffff',
          park: '#00d700',
          boundary: '#d700d7',
          rail: '#000000',
          transit: '#0000ff',
          roadMinor: '#ffffff',
          roadMajor: '#ffff00',
          highway: '#ff0000',
          label: '#000000',
          subLabel: '#0000d7',
          labelHalo: '#ffffff',
          routeLine: '#ff00ff',
          routeCasing: '#000000',
        }
      : {
          bg: '#000000',
          water: '#0000d7',
          waterLine: '#00ffff',
          park: '#00d700',
          boundary: '#ff00ff',
          rail: '#d7d7d7',
          transit: '#00ffff',
          roadMinor: '#00d7d7',
          roadMajor: '#ffff00',
          highway: '#ff0000',
          label: '#ffffff',
          subLabel: '#ffff00',
          labelHalo: '#000000',
          routeLine: '#ff00ff',
          routeCasing: '#ffffff',
        };
  }

  // Dual-Phosphor Vacuum Fluorescent Display (ZnO:Zn cyan-teal + Y2O2S:Eu red-orange on dark vacuum anode)
  if (displayMode === 'vfd') {
    return {
      bg: '#040d0e',
      water: '#092622',
      waterLine: '#2effd5',
      park: '#092622',
      boundary: '#ff4f2b',
      rail: '#159982',
      transit: '#ff4f2b',
      roadMinor: '#159982',
      roadMajor: '#2effd5',
      highway: '#ff4f2b',
      highwayCasing: '#040d0e',
      label: '#2effd5',
      subLabel: '#159982',
      labelHalo: '#040d0e',
      routeLine: '#ff4f2b',
      routeCasing: '#040d0e',
    };
  }

  // Calligraphic XY Vector Storage Tube / Arcade Quadrascan Monitor (pure hollow strokes, zero fills)
  if (displayMode === 'xyvector') {
    return {
      bg: '#020706',
      water: '#020706',
      waterLine: '#28f0b8',
      park: '#199e78',
      boundary: '#7dffe8',
      rail: '#28f0b8',
      transit: '#eafffb',
      roadMinor: '#199e78',
      roadMajor: '#3effcc',
      highway: '#eafffb',
      label: '#eafffb',
      subLabel: '#3effcc',
      labelHalo: '#020706',
      routeLine: '#eafffb',
      routeCasing: '#199e78',
    };
  }

  // Strict 16-color IBM EGA TTL palette
  if (displayMode === 'ega') {
    if (
      preset === 'encarta98' ||
      preset === 'webmaps2005' ||
      preset === 'streetatlas' ||
      preset === 'parchment' ||
      preset === 'realmatlas' ||
      preset === 'watercolor' ||
      preset === 'woodcut'
    ) {
      return {
        bg: '#aaaaaa',
        water: '#0000aa',
        waterLine: '#55ffff',
        park: '#00aa00',
        boundary: '#aa0000',
        rail: '#555555',
        transit: '#0000aa',
        roadMinor: '#ffffff',
        roadMajor: '#aa5500',
        highway: '#ffff55',
        label: '#000000',
        subLabel: '#0000aa',
        labelHalo: '#ffffff',
        routeLine: '#ff55ff',
        routeCasing: '#000000',
      };
    }
    return {
      bg: '#000000',
      water: '#0000aa',
      waterLine: '#55ffff',
      park: '#00aa00',
      boundary: '#ff55ff',
      rail: '#aaaaaa',
      transit: '#55ffff',
      roadMinor: '#00aaaa',
      roadMajor: '#55ff55',
      highway: '#ffff55',
      label: '#ffffff',
      subLabel: '#55ff55',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#aa0000',
    };
  }

  // VGA / SVGA era-specific palettes
  const isDark = scheme === 'dark';

  // Microsoft Encarta 98 Virtual Globe (1997)
  if (preset === 'encarta98') {
    return isDark
      ? {
          bg: '#16261f',
          water: '#0b2c3d',
          waterLine: '#4da6b8',
          park: '#1e4030',
          boundary: '#d4b46a',
          rail: '#8f9e95',
          transit: '#e0b458',
          roadMinor: '#3c5e52',
          roadMajor: '#74c69d',
          highway: '#e07a3c',
          highwayCasing: '#5c280c',
          label: '#f2f0e4',
          subLabel: '#c9d9ce',
          labelHalo: '#0b1713',
          routeLine: '#74c69d',
          routeCasing: '#0b1713',
        }
      : {
          bg: '#ebe3c8',
          water: '#7ab3cc',
          waterLine: '#387591',
          park: '#bdd6b3',
          boundary: '#9e543b',
          rail: '#665c4e',
          transit: '#1f5c7a',
          roadMinor: '#c2b69d',
          roadMajor: '#d17b3b',
          highway: '#c93b2b',
          highwayCasing: '#ffffff',
          label: '#1c1813',
          subLabel: '#4a3d2e',
          labelHalo: '#f7f3e6',
          routeLine: '#2d6a4f',
          routeCasing: '#ffffff',
        };
  }

  // ESRI ARC/INFO Workstation ARCPLOT (8-pen hardware plotter on pure black X11/DOS canvas)
  if (preset === 'arcinfo') {
    return {
      bg: '#000000',
      water: '#000000',
      waterLine: '#00ffff', // Pen 5: Cyan hydrography arcs
      park: '#00ff00', // Pen 3: Green landuse arcs
      boundary: '#ff00ff', // Pen 6: Magenta admin arcs
      rail: '#ffffff', // Pen 1: White rail arcs
      transit: '#00ffff',
      roadMinor: '#00aa00',
      roadMajor: '#ff0000', // Pen 2: Red primary arcs
      highway: '#ffff00', // Pen 7: Yellow highway arcs
      label: '#ffffff',
      subLabel: '#00ff00',
      labelHalo: '#000000',
      routeLine: '#00ffff',
      routeCasing: '#0000ff',
    };
  }

  // 2005 Web Maps Beta — cased roads on warm off-white land
  if (preset === 'webmaps2005') {
    return {
      bg: '#f2efe9',
      water: '#99b3cc',
      waterLine: '#7a9ab8',
      park: '#b6d99f',
      boundary: '#9c9c9c',
      rail: '#8f8f8f',
      transit: '#1f5bbf',
      roadMinor: '#ffffff',
      roadMinorCasing: '#b0aba0',
      roadMajor: '#f8d568',
      roadMajorCasing: '#bfa040',
      highway: '#f59f3d',
      highwayCasing: '#b36214',
      label: '#222222',
      subLabel: '#555555',
      labelHalo: '#ffffff',
      routeLine: '#3366cc',
      routeCasing: '#1a3d80',
    };
  }

  // 1995 CD-ROM Road Atlas (cream page, powder-blue water, dual red/navy Interstates)
  if (preset === 'streetatlas') {
    return isDark
      ? {
          bg: '#151914',
          water: '#0e324a',
          waterLine: '#4ea8d1',
          park: '#1b3622',
          boundary: '#9e6b84',
          rail: '#8a8f87',
          transit: '#6bc1e3',
          roadMinor: '#3d453b',
          roadMinorCasing: '#0b0e0b',
          roadMajor: '#f4a261',
          roadMajorCasing: '#5c2f09',
          highway: '#e63946',
          highwayCasing: '#0b2545',
          label: '#f5f1dc',
          subLabel: '#c8c4ae',
          labelHalo: '#111510',
          routeLine: '#4ea8d1',
          routeCasing: '#0b2545',
        }
      : {
          bg: '#faf4d3',
          water: '#6bc1e3',
          waterLine: '#1d6fa5',
          park: '#a8db95',
          boundary: '#8e5572',
          rail: '#3d3d3d',
          transit: '#003049',
          roadMinor: '#ffffff',
          roadMinorCasing: '#8c8570',
          roadMajor: '#f4a261',
          roadMajorCasing: '#7d400c',
          highway: '#d62828',
          highwayCasing: '#003049',
          label: '#111111',
          subLabel: '#3b372c',
          labelHalo: '#faf4d3',
          routeLine: '#003049',
          routeCasing: '#ffffff',
        };
  }

  // 1986 8-Bit Home Computer Desktop Atlas (16-color MOS VIC-II palette)
  if (preset === 'atlas86') {
    return {
      bg: '#352879',
      water: '#43398f',
      waterLine: '#70a4b2',
      park: '#588d43',
      boundary: '#9a6759',
      rail: '#68372b',
      transit: '#9ad284',
      roadMinor: '#6c5eb5',
      roadMajor: '#70a4b2',
      highway: '#b8c76f',
      highwayCasing: '#68372b',
      label: '#ffffff',
      subLabel: '#b8c76f',
      labelHalo: '#352879',
      routeLine: '#9ad284',
      routeCasing: '#000000',
    };
  }

  // 1999 In-Dash Automotive Transflective TFT LCD GPS Navigator
  if (preset === 'indash99') {
    return isDark
      ? {
          bg: '#08181b',
          water: '#0e3a5c',
          waterLine: '#39a0ca',
          park: '#113325',
          boundary: '#4d737a',
          rail: '#6c878c',
          transit: '#c5e84c',
          roadMinor: '#2d5c66',
          roadMinorCasing: '#030b0d',
          roadMajor: '#f2c14e',
          roadMajorCasing: '#3b2c07',
          highway: '#ff6b35',
          highwayCasing: '#000000',
          label: '#e2f5c8',
          subLabel: '#99c7b5',
          labelHalo: '#051012',
          routeLine: '#ff2a9d',
          routeCasing: '#000000',
        }
      : {
          bg: '#d6dec2',
          water: '#356899',
          waterLine: '#1b3f63',
          park: '#8eb57b',
          boundary: '#5c6354',
          rail: '#3d4238',
          transit: '#1b3f63',
          roadMinor: '#ffffff',
          roadMinorCasing: '#6e7564',
          roadMajor: '#f2a900',
          roadMajorCasing: '#2b2d28',
          highway: '#ff5400',
          highwayCasing: '#1a1c18',
          label: '#12170e',
          subLabel: '#2f3829',
          labelHalo: '#e4ebd4',
          routeLine: '#e01a8c',
          routeCasing: '#1a1c18',
        };
  }

  // Drafting #1b: Fantasy Hand-Inked Vellum Realm Atlas (aged ochre parchment, sepia ink, rubricated red)
  if (preset === 'realmatlas') {
    return {
      bg: '#f2e3bf',
      water: '#dfd3b2',
      waterLine: '#3a2412',
      park: '#dad2ab',
      boundary: '#8f2218',
      rail: '#4a311a',
      transit: '#9e2318',
      roadMinor: '#f5e8c8',
      roadMinorCasing: '#8c6d4a',
      roadMajor: '#dbb57b',
      roadMajorCasing: '#3e2512',
      highway: '#a32319',
      highwayCasing: '#2e160a',
      label: '#2a180b',
      subLabel: '#5a3a22',
      labelHalo: '#f2e3bf',
      routeLine: '#a32319',
      routeCasing: '#f2e3bf',
    };
  }

  // Drafting #1: 17th-Century Quill Pen, Iron-Gall Ink & Antiquarian Parchment (always warm calfskin vellum)
  if (preset === 'parchment') {
    return {
      bg: '#f4e8cd',
      water: '#c8d6d2',
      waterLine: '#4a3728',
      park: '#dde0be',
      boundary: '#8f3926',
      rail: '#4a3728',
      transit: '#8c2d19',
      roadMinor: '#faf2dd',
      roadMinorCasing: '#9c8364',
      roadMajor: '#deb982',
      roadMajorCasing: '#4a311e',
      highway: '#b53f28',
      highwayCasing: '#3b2414',
      label: '#2c1b0e',
      subLabel: '#59402b',
      labelHalo: '#f5e8cb',
      routeLine: '#8c2d19',
      routeCasing: '#f5e8cb',
    };
  }

  // Drafting #2: Fountain-Pen Ink & Cold-Press Watercolor Field Sketchbook (always bright cotton paper)
  if (preset === 'watercolor') {
    return {
      bg: '#f8f4e8',
      water: '#93bbd2',
      waterLine: '#383430',
      park: '#b5cea0',
      boundary: '#756d64',
      rail: '#47433e',
      transit: '#265c78',
      roadMinor: '#ffffff',
      roadMinorCasing: '#8f887d',
      roadMajor: '#f4c778',
      roadMajorCasing: '#3d3732',
      highway: '#e68468',
      highwayCasing: '#302b27',
      label: '#23201e',
      subLabel: '#4f4840',
      labelHalo: '#f8f4e8',
      routeLine: '#2d6a4f',
      routeCasing: '#ffffff',
    };
  }

  // Drafting #3: Architectural Cyanotype Blueprint (always rich Prussian cyanotype blue + chalk-white ink)
  if (preset === 'blueprint') {
    return {
      bg: '#10407a',
      water: '#082c5c',
      waterLine: '#d8f0ff',
      park: '#164f94',
      boundary: '#8cc7fa',
      rail: '#bae0ff',
      transit: '#ffffff',
      roadMinor: '#6bb4ed',
      roadMajor: '#d1ecff',
      roadMajorCasing: '#09274d',
      highway: '#ffffff',
      highwayCasing: '#082242',
      label: '#ffffff',
      subLabel: '#cde8ff',
      labelHalo: '#0c3568',
      routeLine: '#ffea75',
      routeCasing: '#082242',
    };
  }

  // Drafting #4: Carved Woodblock / Copperplate Engraving (always lampblack ink on laid ivory rag paper)
  if (preset === 'woodcut') {
    return {
      bg: '#efe6d2',
      water: '#ded6c3',
      waterLine: '#171512',
      park: '#e7e0ce',
      boundary: '#332e28',
      rail: '#1c1916',
      transit: '#171512',
      roadMinor: '#efe6d2',
      roadMinorCasing: '#181410',
      roadMajor: '#efe6d2',
      roadMajorCasing: '#181410',
      highway: '#efe6d2',
      highwayCasing: '#141210',
      label: '#141210',
      subLabel: '#3d3730',
      labelHalo: '#efe6d2',
      routeLine: '#9e241b',
      routeCasing: '#efe6d2',
    };
  }

  // Drafting #5: Edo-Period Japanese Woodblock Print (Ukiyo-e / Nishiki-e on Mulberry Washi)
  if (preset === 'ukiyoe') {
    return {
      bg: '#f2e8cf',
      water: '#245c8a',
      waterLine: '#181512',
      park: '#7ea074',
      boundary: '#8a3224',
      rail: '#181512',
      transit: '#c73d26',
      roadMinor: '#f5ecd8',
      roadMinorCasing: '#2a241e',
      roadMajor: '#e3be6f',
      roadMajorCasing: '#181512',
      highway: '#c73d26',
      highwayCasing: '#181512',
      label: '#181512',
      subLabel: '#3b332a',
      labelHalo: '#f4ebd4',
      routeLine: '#c73d26',
      routeCasing: '#f4ebd4',
    };
  }

  // Drafting #6: Studio Graphite & White Chalk on Toned Ingres Paper
  if (preset === 'charcoal') {
    return {
      bg: '#d6d1c5',
      water: '#9ea2a0',
      waterLine: '#2b2925',
      park: '#bec0b5',
      boundary: '#4a4740',
      rail: '#2e2c28',
      transit: '#1e1c18',
      roadMinor: '#e4e0d5',
      roadMinorCasing: '#524f48',
      roadMajor: '#f2efe6',
      roadMajorCasing: '#2d2b27',
      highway: '#faf8f2',
      highwayCasing: '#1c1a18',
      label: '#1c1a18',
      subLabel: '#3d3a34',
      labelHalo: '#dbd7cc',
      routeLine: '#1c1a18',
      routeCasing: '#f8f6f0',
    };
  }

  // Drafting #7: 3-Ink Misregistered Soy-Ink Risograph Print (Fluoro Red, Cobalt Blue, Riso Green)
  if (preset === 'risograph') {
    return {
      bg: '#f5f0e2',
      water: '#86a8d8',
      waterLine: '#1b52a8',
      park: '#8cc9ad',
      boundary: '#e83850',
      rail: '#192848',
      transit: '#e83850',
      roadMinor: '#fcf9f0',
      roadMinorCasing: '#6c7c9a',
      roadMajor: '#6492d0',
      roadMajorCasing: '#1b52a8',
      highway: '#e83850',
      highwayCasing: '#192848',
      label: '#192848',
      subLabel: '#1b52a8',
      labelHalo: '#f5f0e2',
      routeLine: '#e83850',
      routeCasing: '#f5f0e2',
    };
  }

  // Classic Game #0: 1990 16-Bit SNES Overworld Island (Vibrant Emerald, Cobalt Sea, Sandy Paths & Red/Yellow Stage Dots)
  if (preset === 'marioworld') {
    return {
      bg: '#58b838',
      water: '#2870e8',
      waterLine: '#e8c068',
      park: '#309028',
      boundary: '#e83828',
      rail: '#8c5820',
      transit: '#ff3828',
      roadMinor: '#f0cc78',
      roadMinorCasing: '#603810',
      roadMajor: '#f8d880',
      roadMajorCasing: '#502c0c',
      highway: '#ffe478',
      highwayCasing: '#a82818',
      label: '#ffffff',
      subLabel: '#fff088',
      labelHalo: '#182448',
      routeLine: '#ffe838',
      routeCasing: '#201008',
    };
  }

  // Classic Game #1: Sonic 3D Isometric (Green Grove Emerald, Checkered Ochre, Sparkling Cobalt)
  if (preset === 'sonic3d') {
    return {
      bg: '#38a832',
      water: '#1874e4',
      waterLine: '#d48828',
      park: '#2ca028',
      boundary: '#ff4838',
      rail: '#ffe828',
      transit: '#ffe828',
      roadMinor: '#d89838',
      roadMinorCasing: '#783c10',
      roadMajor: '#e8b048',
      roadMajorCasing: '#6c340c',
      highway: '#f0c048',
      highwayCasing: '#582808',
      label: '#ffffff',
      subLabel: '#ffe848',
      labelHalo: '#102860',
      routeLine: '#ffe828',
      routeCasing: '#102860',
    };
  }

  // Classic Game #2: Diablo 1/2 Gothic Dungeon & Translucent Automap
  if (preset === 'diablo') {
    return {
      bg: '#161312',
      water: '#090b10',
      waterLine: '#5c4c38',
      park: '#1a2018',
      boundary: '#9e2618',
      rail: '#8a7254',
      transit: '#ff5230',
      roadMinor: '#6b5840',
      roadMajor: '#9a7e56',
      highway: '#c89e64',
      highwayCasing: '#3a140c',
      label: '#e8cfa0',
      subLabel: '#b5986a',
      labelHalo: '#0c0806',
      routeLine: '#ff3828',
      routeCasing: '#1a0604',
    };
  }

  // Classic Game #3: 16-Bit SNES Overworld (Emerald Turf, Turquoise Sea, Sandy Trails)
  if (preset === 'zelda') {
    return {
      bg: '#5eb042',
      water: '#2888e0',
      waterLine: '#e8d088',
      park: '#2c7828',
      boundary: '#987438',
      rail: '#785828',
      transit: '#ffe848',
      roadMinor: '#e0c480',
      roadMinorCasing: '#8c6a34',
      roadMajor: '#edd490',
      roadMajorCasing: '#785828',
      highway: '#f4df9e',
      highwayCasing: '#64481e',
      label: '#fff8d0',
      subLabel: '#d8f4b0',
      labelHalo: '#1a2810',
      routeLine: '#ffe848',
      routeCasing: '#201808',
    };
  }

  // Classic Game #4: 32-Bit GBA Pocket Region (Hoenn Grass, Cerulean Bay, Cream Routes)
  if (preset === 'pokemongba') {
    return {
      bg: '#70c860',
      water: '#3890f0',
      waterLine: '#f0e0a8',
      park: '#48a040',
      boundary: '#385898',
      rail: '#586878',
      transit: '#ff4840',
      roadMinor: '#f4ecd0',
      roadMinorCasing: '#a89c78',
      roadMajor: '#f8f2dc',
      roadMajorCasing: '#7c745c',
      highway: '#f8d858',
      highwayCasing: '#385898',
      label: '#ffffff',
      subLabel: '#f8f4b8',
      labelHalo: '#203858',
      routeLine: '#ff4840',
      routeCasing: '#ffffff',
    };
  }

  // Classic Game #5: 1998 Sci-Fi PC RTS (Badlands Ochre, Crystal Minerals, Tactical Lime)
  if (preset === 'starcraft') {
    return {
      bg: '#594833',
      water: '#162834',
      waterLine: '#48c8ff',
      park: '#423c2c',
      boundary: '#48ff78',
      rail: '#90a4b4',
      transit: '#6ce0ff',
      roadMinor: '#7a6850',
      roadMajor: '#9c8a6c',
      highway: '#a8b8c4',
      highwayCasing: '#18242c',
      label: '#78ff8c',
      subLabel: '#6ce0ff',
      labelHalo: '#0c1410',
      routeLine: '#48ff78',
      routeCasing: '#08180c',
    };
  }

  // Classic Game #6: 1999 Medieval PC RTS (Painterly Olive Turf, Prussian Sea, Timber Towns)
  if (preset === 'aoe2') {
    return {
      bg: '#5d7a36',
      water: '#1d4c78',
      waterLine: '#c4ab72',
      park: '#415c24',
      boundary: '#d8b448',
      rail: '#6c5838',
      transit: '#3878e8',
      roadMinor: '#a89268',
      roadMinorCasing: '#4a3c24',
      roadMajor: '#c8b080',
      roadMajorCasing: '#3c2e1a',
      highway: '#d8c494',
      highwayCasing: '#2c2010',
      label: '#fff4cc',
      subLabel: '#e0d29c',
      labelHalo: '#1c160c',
      routeLine: '#ffd848',
      routeCasing: '#261808',
    };
  }

  // Classic Game #7: 1996 Isometric 4X Strategy (Diamond Grid, Ocean Blue, Striped Rail)
  if (preset === 'civ2') {
    return {
      bg: '#5c943e',
      water: '#184488',
      waterLine: '#5c92d8',
      park: '#3b6e28',
      boundary: '#ffe848',
      rail: '#e8e8e8',
      transit: '#ff4848',
      roadMinor: '#b8a070',
      roadMajor: '#d4bc88',
      highway: '#e8e8e8',
      highwayCasing: '#202020',
      label: '#ffffff',
      subLabel: '#ffe888',
      labelHalo: '#182410',
      routeLine: '#ffe848',
      routeCasing: '#181818',
    };
  }

  // Classic Game #8: 1997 Post-Apocalyptic Phosphor-Green CRT World Map
  if (preset === 'fallout') {
    return {
      bg: '#041206',
      water: '#031c08',
      waterLine: '#3aff5c',
      park: '#07220b',
      boundary: '#28b842',
      rail: '#3aff5c',
      transit: '#b8ff98',
      roadMinor: '#1c7c2c',
      roadMajor: '#2cd448',
      highway: '#58ff78',
      label: '#68ff84',
      subLabel: '#34cc4e',
      labelHalo: '#020a03',
      routeLine: '#b8ff98',
      routeCasing: '#041806',
    };
  }

  // Classic Game #9: 1999 Top-Down 2.5D Urban Crime City (Dark Asphalt, Yellow Curbs)
  if (preset === 'gta2') {
    return {
      bg: '#383b40',
      water: '#102232',
      waterLine: '#687078',
      park: '#244828',
      boundary: '#ff9828',
      rail: '#a8b0b8',
      transit: '#ffe038',
      roadMinor: '#1c1e22',
      roadMinorCasing: '#5a5e64',
      roadMajor: '#1a1c20',
      roadMajorCasing: '#d8b848',
      highway: '#16181c',
      highwayCasing: '#f0c838',
      label: '#ffe838',
      subLabel: '#ffffff',
      labelHalo: '#0c0d10',
      routeLine: '#ff3838',
      routeCasing: '#101014',
    };
  }

  // Classic Game #10: 1995 PC Tactical Command (Olive/Sand Terrain, Neon Crystal Fields)
  if (preset === 'cnc') {
    return {
      bg: '#736c46',
      water: '#1c4266',
      waterLine: '#c4ab72',
      park: '#505c34',
      boundary: '#ff4838',
      rail: '#b0b4a8',
      transit: '#38e848',
      roadMinor: '#928c6c',
      roadMajor: '#a8a490',
      highway: '#c8c4b0',
      highwayCasing: '#1c1c18',
      label: '#ffe048',
      subLabel: '#78ff78',
      labelHalo: '#141610',
      routeLine: '#ffcc28',
      routeCasing: '#181812',
    };
  }

  // Classic Game #11: 1999 Isometric Theme Park Tycoon (Checkered Emerald Lawn, Striped Coaster Rails)
  if (preset === 'rct') {
    return {
      bg: '#4ca43e',
      water: '#2c84c8',
      waterLine: '#d8dcd8',
      park: '#3e9234',
      boundary: '#e84848',
      rail: '#3898ff',
      transit: '#ffe838',
      roadMinor: '#d8b48c',
      roadMinorCasing: '#6e5238',
      roadMajor: '#e4c49c',
      roadMajorCasing: '#5a3c28',
      highway: '#e83838',
      highwayCasing: '#202028',
      label: '#ffffff',
      subLabel: '#ffe878',
      labelHalo: '#182c18',
      routeLine: '#ffe838',
      routeCasing: '#202028',
    };
  }

  // Classic Game #12: 1998 Tactical Stealth Radar (Deep Teal Grid, Luminous Cyan Walls)
  if (preset === 'mgs') {
    return {
      bg: '#031918',
      water: '#020d0d',
      waterLine: '#1de8b8',
      park: '#062c28',
      boundary: '#ffe048',
      rail: '#38ffd0',
      transit: '#ff4848',
      roadMinor: '#0d6e60',
      roadMajor: '#18b89a',
      highway: '#38ffd0',
      label: '#68ffe0',
      subLabel: '#22c8a8',
      labelHalo: '#020e0e',
      routeLine: '#ffe048',
      routeCasing: '#021212',
    };
  }

  // Backcountry USGS 3DEP / CalTopo-style Topo Sheet
  if (preset === 'topo') {
    return isDark
      ? {
          bg: '#161b17',
          water: '#15324a',
          waterLine: '#5ea5d6',
          park: '#1b2e21',
          boundary: '#c98a5b',
          rail: '#9ba39c',
          transit: '#74c69d',
          roadMinor: '#47544a',
          roadMinorCasing: '#0f1310',
          roadMajor: '#d1a366',
          roadMajorCasing: '#0f1310',
          highway: '#d95d4c',
          highwayCasing: '#0f1310',
          label: '#edf2ee',
          subLabel: '#a8b8ac',
          labelHalo: '#111612',
          routeLine: '#74c69d',
          routeCasing: '#0c1f17',
        }
      : {
          bg: '#f4f2e8',
          water: '#b5d6eb',
          waterLine: '#2d76ab',
          park: '#d5e6cc',
          boundary: '#8c5a3c',
          rail: '#4a4742',
          transit: '#2d6a4f',
          roadMinor: '#ffffff',
          roadMinorCasing: '#b3ada0',
          roadMajor: '#f2cf83',
          roadMajorCasing: '#6e5e44',
          highway: '#d9534f',
          highwayCasing: '#5c2220',
          label: '#1d241f',
          subLabel: '#45544a',
          labelHalo: '#f7f5ec',
          routeLine: '#2d6a4f',
          routeCasing: '#ffffff',
        };
  }

  // 1. Pro GIS (Modern Desktop GIS — Crisp Topographic Dark & Light Canvas)
  if (preset === 'progis') {
    return isDark
      ? {
          bg: '#1c2026',
          water: '#152c44',
          waterLine: '#3b82b8',
          park: '#1e3026',
          boundary: '#6c7a89',
          rail: '#596573',
          transit: '#4db8ff',
          roadMinor: '#343c47',
          roadMinorCasing: '#232830',
          roadMajor: '#5e6b7c',
          roadMajorCasing: '#20262e',
          highway: '#e08b3c',
          highwayCasing: '#26190d',
          label: '#e6edf5',
          subLabel: '#9eb0c2',
          labelHalo: '#181c22',
          routeLine: '#00a8e8',
          routeCasing: '#0b2236',
        }
      : {
          bg: '#f2f3f0',
          water: '#b5d6ed',
          waterLine: '#5c9ec9',
          park: '#d8e8cf',
          boundary: '#8a94a0',
          rail: '#6d757d',
          transit: '#0079c1',
          roadMinor: '#ffffff',
          roadMinorCasing: '#cfd4d8',
          roadMajor: '#fff4c2',
          roadMajorCasing: '#c2b078',
          highway: '#f0a642',
          highwayCasing: '#b06518',
          label: '#222830',
          subLabel: '#516070',
          labelHalo: '#ffffff',
          routeLine: '#0079c1',
          routeCasing: '#ffffff',
        };
  }

  // 2. Desktop GIS 9 (Classic 2000s Silver-Toolbar GIS — Warm Ivory & Primary Cartographic Ink)
  if (preset === 'desktopgis') {
    return {
      bg: '#f4f2e8',
      water: '#9ed0f0',
      waterLine: '#387cb0',
      park: '#cce3be',
      boundary: '#707070',
      rail: '#4a4a4a',
      transit: '#004c99',
      roadMinor: '#ffffff',
      roadMinorCasing: '#bcb8ab',
      roadMajor: '#f7d87c',
      roadMajorCasing: '#8c7438',
      highway: '#d9483b',
      highwayCasing: '#6e1c14',
      label: '#181818',
      subLabel: '#444444',
      labelHalo: '#f4f2e8',
      routeLine: '#004c99',
      routeCasing: '#ffffff',
    };
  }

  // 3. Open GIS 3 (Open-Source Desktop GIS — Crisp Neutral Cartography & Forest Accents)
  if (preset === 'opengis') {
    return isDark
      ? {
          bg: '#232629',
          water: '#1a364d',
          waterLine: '#4a8ec2',
          park: '#213627',
          boundary: '#7f8c8d',
          rail: '#66707a',
          transit: '#93b023',
          roadMinor: '#3b4047',
          roadMinorCasing: '#262a2e',
          roadMajor: '#76828f',
          roadMajorCasing: '#1f2326',
          highway: '#93b023',
          highwayCasing: '#22290a',
          label: '#eff0f1',
          subLabel: '#a9b7c6',
          labelHalo: '#1e2124',
          routeLine: '#93b023',
          routeCasing: '#1b2009',
        }
      : {
          bg: '#f6f5f0',
          water: '#aad3df',
          waterLine: '#5c9bb0',
          park: '#d2e5c6',
          boundary: '#8c7ca0',
          rail: '#666666',
          transit: '#589632',
          roadMinor: '#ffffff',
          roadMinorCasing: '#d0cdc4',
          roadMajor: '#fcd6a4',
          roadMajorCasing: '#c79752',
          highway: '#e892a2',
          highwayCasing: '#b0485c',
          label: '#232629',
          subLabel: '#4f575e',
          labelHalo: '#ffffff',
          routeLine: '#589632',
          routeCasing: '#ffffff',
        };
  }

  // 4. CAD R14 (1998 Model Space — Pure Black Canvas & Standard ACI Color Layers)
  if (preset === 'cad98') {
    return {
      bg: '#000000',
      water: '#001c1c',
      waterLine: '#00ffff',
      park: '#001a00',
      boundary: '#808080',
      rail: '#ff00ff',
      transit: '#00ffff',
      roadMinor: '#5a5a5a',
      roadMajor: '#ffffff',
      highway: '#ffff00',
      label: '#00ff00',
      subLabel: '#00cccc',
      labelHalo: '#000000',
      routeLine: '#ff3333',
      routeCasing: '#000000',
    };
  }

  // 5. Web Atlas 98 (1998 Consumer Web Road Atlas — Cream Ground, Yellow/Red Highways, Bright Blue Water)
  if (preset === 'webatlas98') {
    return {
      bg: '#f5f2d6',
      water: '#99ccff',
      waterLine: '#3366cc',
      park: '#b8e0a0',
      boundary: '#999966',
      rail: '#555555',
      transit: '#003399',
      roadMinor: '#ffffff',
      roadMinorCasing: '#b5b090',
      roadMajor: '#ffcc66',
      roadMajorCasing: '#996600',
      highway: '#ffee33',
      highwayCasing: '#cc2200',
      label: '#000000',
      subLabel: '#333366',
      labelHalo: '#ffffff',
      routeLine: '#0033cc',
      routeCasing: '#ffffff',
    };
  }

  // 6. Globe 3D 04 (2004 Tilted Dark-Terrain Viewer — Deep Space Dark Earth & Glowing Vector Roads)
  if (preset === 'earth3d') {
    return {
      bg: '#0d1512',
      water: '#081829',
      waterLine: '#2c7fb8',
      park: '#132a1d',
      boundary: '#ffd24c',
      rail: '#788894',
      transit: '#52e0ff',
      roadMinor: '#5c6b64',
      roadMajor: '#e8eef2',
      highway: '#ffd83d',
      highwayCasing: '#291e00',
      label: '#ffffff',
      subLabel: '#a8d5e5',
      labelHalo: '#050a0d',
      routeLine: '#42e3ff',
      routeCasing: '#041a24',
    };
  }

  // 7. Handheld GPS (1999 Backlit Transflective LCD Pocket Receiver)
  if (preset === 'handheldgps') {
    return {
      bg: '#b7c79b',
      water: '#7a946b',
      waterLine: '#1b2914',
      park: '#9fb382',
      boundary: '#3a4d2c',
      rail: '#1b2914',
      transit: '#101a0c',
      roadMinor: '#465936',
      roadMajor: '#1b2914',
      highway: '#0d1409',
      highwayCasing: '#d4e2ba',
      label: '#0d1409',
      subLabel: '#26361c',
      labelHalo: '#c6d6aa',
      routeLine: '#0d1409',
      routeCasing: '#dce8c5',
    };
  }

  // 8. VFR Sectional (Aviation Navigation Chart — Hypsometric Cream/Green, Magenta Airports & Airspace)
  if (preset === 'vfrchart') {
    return {
      bg: '#f2ebd4',
      water: '#a8d8f0',
      waterLine: '#1d70b8',
      park: '#d5e6b8',
      boundary: '#a31c78',
      rail: '#303030',
      transit: '#a31c78',
      roadMinor: '#d2cab2',
      roadMajor: '#8f6c48',
      highway: '#b83227',
      highwayCasing: '#f2ebd4',
      label: '#102854',
      subLabel: '#99186e',
      labelHalo: '#f7f3e4',
      routeLine: '#b81482',
      routeCasing: '#ffffff',
    };
  }

  // 9. Marine ENC (IHO S-52 Nautical Chart — Buff Land, Coastal Shallows & Maritime Markers)
  if (preset === 'marineenc') {
    return isDark
      ? {
          bg: '#2b281c',
          water: '#0c2638',
          waterLine: '#52a8d4',
          park: '#26301f',
          boundary: '#d448b8',
          rail: '#666254',
          transit: '#ff52d4',
          roadMinor: '#474232',
          roadMajor: '#69624c',
          highway: '#8c8366',
          label: '#e8e4d0',
          subLabel: '#82c8eb',
          labelHalo: '#12181f',
          routeLine: '#ff4f33',
          routeCasing: '#12181f',
        }
      : {
          bg: '#e5d9a8',
          water: '#a6d6f0',
          waterLine: '#2b6e9c',
          park: '#cfe0a8',
          boundary: '#b02690',
          rail: '#5c5540',
          transit: '#b02690',
          roadMinor: '#cfc28f',
          roadMajor: '#a69868',
          highway: '#7d704a',
          label: '#142433',
          subLabel: '#9e1c7e',
          labelHalo: '#f2ebd0',
          routeLine: '#d62828',
          routeCasing: '#ffffff',
        };
  }

  // 10. Topo Quad 7.5' / USGS National Map (US Topo, Imagery Hybrid, 3DEP Shaded Relief)
  if (preset === 'topoquad' || preset === 'usgstopo' || preset === 'usgsshaded') {
    return {
      bg: '#f7f3e3',
      water: '#a6d6ee',
      waterLine: '#1d74b8',
      park: '#cde2b8',
      boundary: '#665b4a',
      rail: '#262420',
      transit: '#1d4f8a',
      roadMinor: '#6b655a',
      roadMajor: '#c94338',
      roadMajorCasing: '#5c1f1a',
      highway: '#d63329',
      highwayCasing: '#4a1410',
      label: '#1c1a16',
      subLabel: '#6b4822',
      labelHalo: '#f7f3e3',
      routeLine: '#c92a2a',
      routeCasing: '#ffffff',
    };
  }

  if (preset === 'usgsimagery') {
    return {
      bg: '#101814',
      water: '#0c2338',
      waterLine: '#52b8e8',
      park: '#1b3022',
      boundary: '#ffd24c',
      rail: '#d4dce0',
      transit: '#52e0ff',
      roadMinor: 'rgba(255, 255, 255, 0.78)',
      roadMajor: '#ffe380',
      roadMajorCasing: '#1a1406',
      highway: '#ff922b',
      highwayCasing: '#2b1200',
      label: '#ffffff',
      subLabel: '#ffe8a3',
      labelHalo: '#080e0a',
      routeLine: '#ff4f33',
      routeCasing: '#ffffff',
    };
  }

  // Harvard SYMAP / BASIC Dot-Matrix Line Printer source luminance bands
  if (preset === 'basic') {
    return {
      bg: '#d6d6d6',
      water: '#404040',
      waterLine: '#141414',
      park: '#8c8c8c',
      boundary: '#1c1c1c',
      rail: '#2b2b2b',
      transit: '#000000',
      roadMinor: '#747a76',
      roadMajor: '#101010',
      highway: '#000000',
      label: '#000000',
      subLabel: '#222222',
      labelHalo: '#ffffff',
      routeLine: '#000000',
      routeCasing: '#ffffff',
    };
  }

  if (preset === 'flightsim') {
    return {
      bg: '#1c6b31',
      water: '#0048aa',
      waterLine: '#55ffff',
      park: '#288540',
      boundary: '#ffff55',
      rail: '#444444',
      transit: '#ffff55',
      roadMinor: '#555555',
      roadMajor: '#888888',
      highway: '#d8d8d8',
      label: '#ffffff',
      subLabel: '#d8d8d8',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#000000',
    };
  }

  if (preset === 'battlehawks') {
    return {
      bg: '#2d6e3a',
      water: '#002b6b',
      waterLine: '#d4b46a',
      park: '#1f5229',
      boundary: '#aa0000',
      rail: '#4a4331',
      transit: '#e0c068',
      roadMinor: '#5a523c',
      roadMajor: '#8f8465',
      highway: '#e0c068',
      label: '#ffffaa',
      subLabel: '#d4c48a',
      labelHalo: '#000000',
      routeLine: '#ffff55',
      routeCasing: '#000000',
    };
  }

  if (preset === 'f15') {
    return {
      bg: '#b5945b',
      water: '#0c3b5e',
      waterLine: '#55ffff',
      park: '#7d8a4b',
      boundary: '#ff5555',
      rail: '#524328',
      transit: '#55ff55',
      roadMinor: '#7a633c',
      roadMajor: '#4a3d28',
      highway: '#e6d29e',
      label: '#55ff55',
      subLabel: '#aaffaa',
      labelHalo: '#000000',
      routeLine: '#55ff55',
      routeCasing: '#000000',
    };
  }

  if (preset === 'falcon4') {
    return {
      bg: '#4e5d42',
      water: '#103554',
      waterLine: '#6ea8c9',
      park: '#364a2e',
      boundary: '#ff4444',
      rail: '#2e332a',
      transit: '#ffaa00',
      roadMinor: '#3c4237',
      roadMajor: '#696e5f',
      highway: '#c9c29b',
      label: '#66ff66',
      subLabel: '#a8e6a8',
      labelHalo: '#000000',
      routeLine: '#66ff66',
      routeCasing: '#000000',
    };
  }

  if (preset === 'owlfly2') {
    return {
      bg: '#2c6e3b',
      water: '#0c3070',
      waterLine: '#55ffff',
      park: '#1e522b',
      boundary: '#ff3333',
      rail: '#333333',
      transit: '#55ffff',
      roadMinor: '#444444',
      roadMajor: '#777777',
      highway: '#ffff55',
      label: '#55ff55',
      subLabel: '#aaffaa',
      labelHalo: '#000000',
      routeLine: '#55ff55',
      routeCasing: '#000000',
    };
  }

  // 1990 US Census TIGER/Line (LandView CFCC pen convention)
  return isDark
    ? {
        bg: '#060a08',
        water: '#091e2e',
        waterLine: '#3da5d9',
        park: '#0c1c14',
        boundary: '#e09f3e',
        rail: '#9fb0a7',
        transit: '#55ffff',
        roadMinor: '#3b6e57',
        roadMajor: '#74c69d',
        highway: '#ff5555',
        label: '#e6f5ec',
        subLabel: '#95d5b2',
        labelHalo: '#060a08',
        routeLine: '#74c69d',
        routeCasing: '#060a08',
      }
    : {
        bg: '#f5f3eb',
        water: '#c8e0f0',
        waterLine: '#1d65a6',
        park: '#e2ece4',
        boundary: '#7f5539',
        rail: '#333333',
        transit: '#1d65a6',
        roadMinor: '#8c9690',
        roadMajor: '#222a25',
        highway: '#c92a2a',
        label: '#111613',
        subLabel: '#2d5a42',
        labelHalo: '#f5f3eb',
        routeLine: '#2d6a4f',
        routeCasing: '#ffffff',
      };
}

export interface BuildingStyleSpec {
  mode: 'extrusion' | 'fill' | 'wireframe';
  fill: string;
  outline: string;
  opacity: number;
  outlineOpacity: number;
}

export function getBuildingStyle(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme,
  p: Palette
): BuildingStyleSpec {
  const isFlightSim =
    preset === 'flightsim' ||
    preset === 'battlehawks' ||
    preset === 'f15' ||
    preset === 'falcon4' ||
    preset === 'owlfly2';
  const is3dWorkstation = preset === 'earth3d' || preset === 'progis';
  const isDark = scheme === 'dark';

  // Wireframe XY Vector storage tube: crisp hollow outlines even in 3D/flight sim modes
  if (displayMode === 'xyvector') {
    return {
      mode: 'wireframe',
      fill: 'transparent',
      outline: isFlightSim || is3dWorkstation ? '#28f0b8' : '#199e78',
      opacity: 1,
      outlineOpacity: 0.92,
    };
  }

  // 3D polygon buildings in all 5 flight sims (incl. Battlehawks 1942) + Globe 3D & Pro GIS
  if (isFlightSim || is3dWorkstation) {
    const adapterColor =
      displayMode === 'mono'
        ? '#36d436'
        : displayMode === 'amber'
          ? '#b86b00'
          : displayMode === 'plasma'
            ? '#b83708'
            : displayMode === 'mac1bit'
              ? '#8a8a8a'
              : displayMode === 'stnlcd'
                ? '#306230'
                : displayMode === 'cga'
                  ? '#ff55ff'
                  : displayMode === 'cgarg'
                    ? '#ff5555'
                    : displayMode === 'zxclash'
                      ? '#00d7d7'
                      : displayMode === 'vfd'
                        ? '#159982'
                        : displayMode === 'ega'
                          ? '#aaaaaa'
                          : null;

    const presetColor =
      preset === 'owlfly2'
        ? '#8b99a8'
        : preset === 'falcon4'
          ? '#6d7564'
          : preset === 'f15'
            ? '#8f7d5e'
            : preset === 'battlehawks'
              ? '#7d7356'
              : preset === 'flightsim'
                ? '#aaaaaa'
                : preset === 'earth3d'
                  ? '#2a404f'
                  : isDark
                    ? '#323c4a'
                    : '#d5dbe0';

    return {
      mode: 'extrusion',
      fill: adapterColor ?? presetColor,
      outline: adapterColor ?? presetColor,
      opacity: isFlightSim ? 1 : preset === 'earth3d' ? 0.88 : 0.72,
      outlineOpacity: 1,
    };
  }

  // Hardware wireframe monochrome / 4-color CGA adapters: crisp hollow footprint outlines
  if (displayMode === 'mono') {
    return { mode: 'wireframe', fill: 'transparent', outline: '#28a828', opacity: 1, outlineOpacity: 0.9 };
  }
  if (displayMode === 'amber') {
    return { mode: 'wireframe', fill: 'transparent', outline: '#8c5000', opacity: 1, outlineOpacity: 0.9 };
  }
  if (displayMode === 'cga') {
    return { mode: 'wireframe', fill: 'transparent', outline: '#ff55ff', opacity: 1, outlineOpacity: 1 };
  }
  if (displayMode === 'cgarg') {
    return { mode: 'wireframe', fill: 'transparent', outline: '#ff5555', opacity: 1, outlineOpacity: 1 };
  }

  // Non-wireframe hardware-indexed adapters (exact adapter palettes)
  if (displayMode === 'plasma') {
    return { mode: 'fill', fill: '#380d02', outline: '#b83708', opacity: 0.9, outlineOpacity: 0.95 };
  }
  if (displayMode === 'mac1bit') {
    return { mode: 'fill', fill: '#dfdfdf', outline: '#000000', opacity: 1, outlineOpacity: 1 };
  }
  if (displayMode === 'stnlcd') {
    return { mode: 'fill', fill: '#8bac0f', outline: '#306230', opacity: 1, outlineOpacity: 1 };
  }
  if (displayMode === 'vfd') {
    return { mode: 'fill', fill: '#092622', outline: '#159982', opacity: 0.9, outlineOpacity: 0.95 };
  }
  if (displayMode === 'zxclash' || displayMode === 'ega') {
    const lightPaper =
      preset === 'encarta98' ||
      preset === 'webmaps2005' ||
      preset === 'streetatlas' ||
      preset === 'parchment' ||
      preset === 'realmatlas' ||
      preset === 'watercolor' ||
      preset === 'woodcut';
    if (displayMode === 'ega') {
      return lightPaper
        ? { mode: 'fill', fill: '#aaaaaa', outline: '#555555', opacity: 1, outlineOpacity: 1 }
        : { mode: 'fill', fill: '#555555', outline: '#aaaaaa', opacity: 1, outlineOpacity: 1 };
    }
    return lightPaper
      ? { mode: 'fill', fill: '#aaaaaa', outline: '#000000', opacity: 1, outlineOpacity: 1 }
      : { mode: 'fill', fill: '#555555', outline: '#d7d7d7', opacity: 1, outlineOpacity: 1 };
  }

  // Wireframe CAD & ARC/INFO workstation presets (ACI / ARCPLOT dedicated building pen)
  if (preset === 'cad98') {
    return { mode: 'wireframe', fill: 'transparent', outline: '#ff8800', opacity: 1, outlineOpacity: 0.92 };
  }
  if (preset === 'arcinfo') {
    return { mode: 'wireframe', fill: 'transparent', outline: '#5588ff', opacity: 1, outlineOpacity: 0.9 };
  }

  // Official USGS National Map raster overlays (translucent footprints + crisp ink borders)
  if (preset === 'usgsimagery') {
    return { mode: 'fill', fill: '#ffe380', outline: '#ffe380', opacity: 0.16, outlineOpacity: 0.72 };
  }
  if (preset === 'usgstopo' || preset === 'usgsshaded') {
    return { mode: 'fill', fill: '#8f8270', outline: '#4f463a', opacity: 0.28, outlineOpacity: 0.65 };
  }

  // Drafting & Classic Game presets (base vector layer under custom canvas pass)
  if (preset === 'parchment' || preset === 'realmatlas' || preset === 'ukiyoe') {
    return { mode: 'fill', fill: '#e4d3ae', outline: '#8f724d', opacity: 0.85, outlineOpacity: 0.9 };
  }
  if (preset === 'watercolor') {
    return { mode: 'fill', fill: '#dfd0be', outline: '#6e6257', opacity: 0.82, outlineOpacity: 0.85 };
  }
  if (preset === 'blueprint') {
    return { mode: 'fill', fill: '#19549c', outline: '#7ec0f5', opacity: 0.85, outlineOpacity: 0.95 };
  }
  if (preset === 'woodcut') {
    return { mode: 'fill', fill: '#dfd7c5', outline: p.waterLine, opacity: 0.85, outlineOpacity: 0.95 };
  }
  if (preset === 'charcoal') {
    return { mode: 'fill', fill: '#b8b4aa', outline: p.waterLine, opacity: 0.85, outlineOpacity: 0.9 };
  }
  if (preset === 'risograph') {
    return { mode: 'fill', fill: '#e6d6d2', outline: p.waterLine, opacity: 0.85, outlineOpacity: 0.9 };
  }
  if (isClassicGamePreset(preset)) {
    return { mode: 'fill', fill: p.roadMajor, outline: p.labelHalo, opacity: 0.8, outlineOpacity: 0.9 };
  }

  // BASIC dot-matrix SYMAP printer: dedicated mid-dark luminance band between parks (#8c8c8c) and roads (#101010)
  if (preset === 'basic') {
    return { mode: 'fill', fill: '#5c5c5c', outline: '#242424', opacity: 1, outlineOpacity: 1 };
  }

  // Standard 2D Cartography, Retro Atlases, Desktop GIS & Charts
  if (preset === 'webmaps2005') {
    return { mode: 'fill', fill: '#d8d8d0', outline: '#a8a8a0', opacity: 0.92, outlineOpacity: 0.9 };
  }
  if (preset === 'encarta98') {
    return isDark
      ? { mode: 'fill', fill: '#21382e', outline: '#4a7060', opacity: 0.85, outlineOpacity: 0.85 }
      : { mode: 'fill', fill: '#ded4b4', outline: '#a39573', opacity: 0.85, outlineOpacity: 0.85 };
  }
  if (preset === 'streetatlas') {
    return isDark
      ? { mode: 'fill', fill: '#222920', outline: '#4a5746', opacity: 0.85, outlineOpacity: 0.85 }
      : { mode: 'fill', fill: '#ebe2ba', outline: '#b5a87a', opacity: 0.88, outlineOpacity: 0.88 };
  }
  if (preset === 'atlas86') {
    return { mode: 'fill', fill: '#483a8c', outline: '#70a4b2', opacity: 0.92, outlineOpacity: 0.95 };
  }
  if (preset === 'indash99') {
    return isDark
      ? { mode: 'fill', fill: '#122d33', outline: '#2f636e', opacity: 0.88, outlineOpacity: 0.9 }
      : { mode: 'fill', fill: '#c2cba7', outline: '#7a8568', opacity: 0.88, outlineOpacity: 0.9 };
  }
  if (preset === 'desktopgis') {
    return { mode: 'fill', fill: '#e3dfd2', outline: '#a8a292', opacity: 0.88, outlineOpacity: 0.9 };
  }
  if (preset === 'opengis') {
    return isDark
      ? { mode: 'fill', fill: '#2e3338', outline: '#525c66', opacity: 0.88, outlineOpacity: 0.9 }
      : { mode: 'fill', fill: '#e4e1d6', outline: '#b5b1a3', opacity: 0.88, outlineOpacity: 0.9 };
  }
  if (preset === 'webatlas98') {
    return { mode: 'fill', fill: '#e8e3be', outline: '#ada67d', opacity: 0.88, outlineOpacity: 0.9 };
  }
  if (preset === 'handheldgps') {
    return { mode: 'fill', fill: '#9db080', outline: '#3a4d2c', opacity: 0.9, outlineOpacity: 0.95 };
  }
  if (preset === 'vfrchart') {
    return { mode: 'fill', fill: '#e3dac0', outline: '#9c8e6e', opacity: 0.7, outlineOpacity: 0.75 };
  }
  if (preset === 'marineenc') {
    return isDark
      ? { mode: 'fill', fill: '#3b3726', outline: '#6e674d', opacity: 0.88, outlineOpacity: 0.9 }
      : { mode: 'fill', fill: '#d6c894', outline: '#8a7c50', opacity: 0.88, outlineOpacity: 0.9 };
  }
  if (preset === 'topo' || preset === 'topoquad') {
    return isDark
      ? { mode: 'fill', fill: '#222b24', outline: '#45574a', opacity: 0.85, outlineOpacity: 0.88 }
      : { mode: 'fill', fill: '#dfdacf', outline: '#a39b8c', opacity: 0.85, outlineOpacity: 0.88 };
  }

  // Default TIGER & R2 PMTiles
  return isDark
    ? { mode: 'fill', fill: '#13261d', outline: '#2c5c46', opacity: 0.88, outlineOpacity: 0.9 }
    : { mode: 'fill', fill: '#e3dfd2', outline: '#b0a896', opacity: 0.88, outlineOpacity: 0.9 };
}

export function getLabelColors(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme
): { label: string; subLabel: string; transit: string; halo: string } {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  return { label: p.label, subLabel: p.subLabel, transit: p.transit, halo: p.labelHalo };
}

// Historical Meigs Field (KCGX, demolished 2003) Runway 36/18 GeoJSON for MSFS 4.0 mode
const MEIGS_FIELD_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { kind: 'apron' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-87.6094, 41.8555],
            [-87.6068, 41.8555],
            [-87.6068, 41.8632],
            [-87.6094, 41.8632],
            [-87.6094, 41.8555],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { kind: 'runway' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-87.6079, 41.854],
          [-87.6079, 41.8642],
        ],
      },
    },
  ],
};

export function resolveMapStyle(
  preset: MapStylePreset,
  displayMode: DisplayMode,
  scheme: ColorScheme,
  pmtilesUrl: string,
  resolutionMode: ResolutionMode = '640x480',
  explicitPixelRatio?: number
): StyleSpecification {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  const isNativeSmooth = displayMode === 'native' && resolutionMode === 'native';
  const targetRatio = explicitPixelRatio ?? getTargetPixelRatio(displayMode, resolutionMode, preset);
  const lodBias = getResolutionLodBias(resolutionMode);
  // In pixelated modes, ensure 1-unit strokes span >= 1.15 framebuffer pixels so diagonal roads stay solid
  // without ever collapsing below 1 CSS pixel on high-DPI displays.
  const px = isNativeSmooth ? 1 : Math.max(1, 1.15 / Math.max(0.15, targetRatio));
  const pxW = (blocks: number) => Number((blocks * px).toFixed(2));
  const sharpLineLayout = isNativeSmooth
    ? ({ 'line-cap': 'round', 'line-join': 'round' } as const)
    : ({ 'line-cap': 'square', 'line-join': 'miter' } as const);
  const fillAntialias = isNativeSmooth;
  const usePMTiles = preset === 'pmtiles' && isValidPmtilesUrl(pmtilesUrl);

  if (usePMTiles) {
    void ensurePMTilesProtocol();
  }

  const sourceUrl = usePMTiles
    ? pmtilesUrl.trim().startsWith('pmtiles://')
      ? pmtilesUrl.trim()
      : `pmtiles://${pmtilesUrl.trim()}`
    : OPENFREEMAP_VECTOR_URL;

  const isHardwareIndexed =
    displayMode === 'mono' ||
    displayMode === 'amber' ||
    displayMode === 'plasma' ||
    displayMode === 'stnlcd' ||
    displayMode === 'cga' ||
    displayMode === 'cgarg' ||
    displayMode === 'zxclash' ||
    displayMode === 'ega' ||
    displayMode === 'vfd' ||
    displayMode === 'xyvector';
  const isWireframePlot =
    preset === 'arcinfo' ||
    preset === 'cad98' ||
    displayMode === 'mono' ||
    displayMode === 'amber' ||
    displayMode === 'cga' ||
    displayMode === 'cgarg' ||
    displayMode === 'xyvector';
  const isTiger = preset === 'tiger';
  // Flat 2D Mercator across all vintage cartography & hand-drawn modes (zero globe curvature)
  const projectionType = 'mercator' as const;

  const isUsgsRaster =
    preset === 'usgstopo' || preset === 'usgsimagery' || preset === 'usgsshaded';
  const layers: LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': p.bg },
    },
  ];

  // Official public-domain USGS National Map raster basemaps (US Topo, Aerial Imagery, 3DEP Shaded Relief)
  if (isUsgsRaster) {
    layers.push({
      id: 'usgs-basemap-raster',
      type: 'raster',
      source: 'usgs-basemap',
      paint: {
        'raster-opacity': 1,
        'raster-fade-duration': 0,
      },
    });
  }

  // Water: hollow wireframe polygon arcs in ARC/INFO & CGA; skip opaque vector fills over USGS raster basemaps
  if (preset === 'usgstopo' || preset === 'usgsimagery') {
    // Keep USGS raster water/land untouched; vector roads/trails overlay cleanly on Hybrid
  } else if (isWireframePlot) {
    layers.push({
      id: 'water-wireframe',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'water',
      layout: sharpLineLayout,
      paint: {
        'line-color': p.waterLine,
        'line-width': pxW(1.08),
      },
    });
  } else {
    layers.push({
      id: 'water-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: { 'fill-color': p.water, 'fill-antialias': fillAntialias },
    });

    // Coastal shallow-water bathymetry contour bands for Marine ENC
    if (preset === 'marineenc' && !isHardwareIndexed) {
      layers.push(
        {
          id: 'enc-shallows-outer',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': scheme === 'dark' ? '#174868' : '#d2ecfa',
            'line-width': 12,
            'line-opacity': 0.72,
          },
        },
        {
          id: 'enc-shallows-inner',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': p.waterLine,
            'line-width': 1.3,
          },
        }
      );
    }

    // Hand-drawn concentric copperplate/quill coastal water-lining ripples for Quill & Parchment
    if ((preset === 'parchment' || preset === 'realmatlas') && !isHardwareIndexed) {
      layers.push(
        {
          id: 'water-lining-outer-2',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': scheme === 'dark' ? '#4a3d2d' : '#9c8a70',
            'line-width': pxW(8.5),
            'line-opacity': isNativeSmooth ? 0.45 : 1,
          },
        },
        {
          id: 'water-lining-gap-2',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': p.water,
            'line-width': pxW(6.5),
          },
        },
        {
          id: 'water-lining-outer',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': '#7d674d',
            'line-width': pxW(4.5),
            'line-opacity': isNativeSmooth ? 0.65 : 1,
          },
        },
        {
          id: 'water-lining-gap',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': p.water,
            'line-width': pxW(2.8),
          },
        }
      );
    }

    // Hand-drawn wet-on-wet watercolor pigment pooling along shorelines for Ink & Watercolor
    if (preset === 'watercolor' && !isHardwareIndexed) {
      layers.push(
        {
          id: 'water-pigment-wash',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': '#558eb0',
            'line-width': pxW(7.0),
            'line-opacity': isNativeSmooth ? 0.35 : 0.7,
            ...(isNativeSmooth ? { 'line-blur': 2.5 } : {}),
          },
        },
        {
          id: 'water-pigment-edge',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': '#3e7496',
            'line-width': pxW(3.0),
            'line-opacity': isNativeSmooth ? 0.6 : 1,
          },
        }
      );
    }

    // Architectural blueprint double-offset dashed shoreline contour
    if (preset === 'blueprint' && !isHardwareIndexed) {
      layers.push({
        id: 'water-blueprint-contour',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        layout: sharpLineLayout,
        paint: {
          'line-color': '#5aa6e6',
          'line-width': pxW(3.4),
          'line-dasharray': [3, 2],
        },
      });
    }

    // Woodcut / copperplate double engraved shoreline relief cut
    if (preset === 'woodcut' && !isHardwareIndexed) {
      layers.push(
        {
          id: 'water-woodcut-outer',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': p.waterLine,
            'line-width': pxW(4.4),
          },
        },
        {
          id: 'water-woodcut-cut',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': p.bg,
            'line-width': pxW(2.4),
          },
        }
      );
    }

    layers.push({
      id: 'water-outline',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'water',
      layout: sharpLineLayout,
      paint: { 'line-color': p.waterLine, 'line-width': pxW(1.08) },
    });
  }

  if (!isUsgsRaster) {
    layers.push({
      id: 'waterway-lines',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'waterway',
      minzoom: 9,
      layout: sharpLineLayout,
      paint: {
        'line-color': p.waterLine,
        'line-width': pxW(1.08),
      },
    });
  }

  const bldgStyle = getBuildingStyle(preset, displayMode, scheme, p);
  const isFlightSim =
    preset === 'flightsim' ||
    preset === 'battlehawks' ||
    preset === 'f15' ||
    preset === 'falcon4' ||
    preset === 'owlfly2';
  const is3dWorkstation = preset === 'earth3d' || preset === 'progis';

  // Parks: wireframe arcs in ARC/INFO & XY Vector, omitted in 4-color CGA/Mono/Amber/TIGER/USGS raster
  if (isUsgsRaster) {
    // Preserve official USGS raster terrain, woodland, and aerial imagery unobstructed
  } else if (preset === 'arcinfo' || displayMode === 'xyvector') {
    layers.push({
      id: 'parks-wireframe',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'park',
      minzoom: 10,
      layout: sharpLineLayout,
      paint: {
        'line-color': p.park,
        'line-width': pxW(1.08),
        'line-dasharray': [2, 2],
      },
    });
  } else if (
    !isTiger &&
    displayMode !== 'cga' &&
    displayMode !== 'cgarg' &&
    displayMode !== 'mono' &&
    displayMode !== 'amber'
  ) {
    layers.push({
      id: 'parks-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      minzoom: 9,
      paint: {
        'fill-color': p.park,
        'fill-opacity': 1,
        'fill-antialias': fillAntialias,
      },
    });
    if (isDraftingPreset(preset) && !isHardwareIndexed) {
      if (preset === 'watercolor') {
        layers.push({
          id: 'parks-pigment-edge',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'park',
          minzoom: 10,
          layout: sharpLineLayout,
          paint: {
            'line-color': '#7ba868',
            'line-width': pxW(2.8),
          },
        });
      }
      layers.push({
        id: 'parks-hand-outline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'park',
        minzoom: 10,
        layout: sharpLineLayout,
        paint: {
          'line-color':
            preset === 'parchment' || preset === 'realmatlas'
              ? scheme === 'dark'
                ? '#6e6547'
                : '#5e563b'
              : preset === 'blueprint'
                ? scheme === 'dark'
                  ? '#5ca4e6'
                  : '#85c1f5'
                : preset === 'woodcut'
                  ? p.waterLine
                  : scheme === 'dark'
                    ? '#98b8a4'
                    : '#3b4f37',
          'line-width': pxW(1.08),
          'line-dasharray': preset === 'woodcut' ? [2, 2] : [4, 2],
        },
      });
    }
  }

  // Universal 2D building footprints across ALL non-extruded views & ALL adapters (starting at OpenFreeMap z13)
  if (bldgStyle.mode === 'fill') {
    layers.push(
      {
        id: 'buildings-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-color': bldgStyle.fill,
          'fill-opacity': bldgStyle.opacity,
          'fill-antialias': fillAntialias,
        },
      },
      {
        id: 'buildings-outline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 13,
        layout: sharpLineLayout,
        paint: {
          'line-color': bldgStyle.outline,
          'line-width': isNativeSmooth ? 0.85 : pxW(1.0),
          'line-opacity': bldgStyle.outlineOpacity,
        },
      }
    );
  } else if (bldgStyle.mode === 'wireframe') {
    layers.push({
      id: 'buildings-outline',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: isFlightSim ? 12 : 13,
      layout: sharpLineLayout,
      paint: {
        'line-color': bldgStyle.outline,
        'line-width': isNativeSmooth ? 0.9 : pxW(1.0),
        'line-opacity': bldgStyle.outlineOpacity,
      },
    });
  }

  // Political, rail & road vector layers (skipped on USGSTopo since official USGS Topo bakes roads/trails/contours)
  if (preset !== 'usgstopo') {
  // Political & Census boundaries
  layers.push({
    id: 'boundaries',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'boundary',
    filter: ['<=', ['get', 'admin_level'], isTiger ? 8 : 6],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.boundary,
      'line-width': pxW(1.08),
      'line-dasharray': [4, 2],
    },
  });

  // Rail & Subway/Light-Rail lines across cartography modes as you zoom in
  layers.push({
    id: 'railroads',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 10,
    filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.rail,
      'line-width': pxW(1.08),
      'line-dasharray': [3, 2],
    },
  });

  // Optional 2005 Web Maps / Encarta 98 road casings (exact 1-block border on each side)
  if (p.roadMinorCasing && !isHardwareIndexed) {
    layers.push({
      id: 'roads-minor-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary']]],
      layout: sharpLineLayout,
      paint: {
        'line-color': p.roadMinorCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, pxW(3.05), 16, pxW(4.1)],
      },
    });
  }

  // Local streets: scale minzoom with CRT resolution lodBias so 320x200 stays sparse and 1024x768 resolves fine detail
  const isCasedAtlas =
    preset === 'webmaps2005' ||
    preset === 'streetatlas' ||
    preset === 'indash99' ||
    preset === 'topo' ||
    isDraftingPreset(preset) ||
    isClassicGamePreset(preset);
  const baseMinorMinzoom = isTiger ? 11 : isCasedAtlas ? 12 : 13;
  layers.push({
    id: 'roads-minor',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: Math.max(10, Number((baseMinorMinzoom - lodBias).toFixed(2))),
    filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.roadMinor,
      'line-width': isHardwareIndexed
        ? pxW(1.08)
        : ['interpolate', ['linear'], ['zoom'], 11, pxW(1.08), 16, pxW(isCasedAtlas ? 2.1 : 1.18)],
    },
  });

  if (p.roadMajorCasing && !isHardwareIndexed) {
    layers.push({
      id: 'roads-major-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: ['in', ['get', 'class'], ['literal', ['secondary', 'primary']]],
      layout: sharpLineLayout,
      paint: {
        'line-color': p.roadMajorCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, pxW(3.08), 15, pxW(4.2)],
      },
    });
  }

  layers.push({
    id: 'roads-major',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 9,
    filter: ['in', ['get', 'class'], ['literal', ['secondary', 'primary']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.roadMajor,
      'line-width': isHardwareIndexed
        ? pxW(1.08)
        : ['interpolate', ['linear'], ['zoom'], 9, pxW(1.08), 15, pxW(isCasedAtlas ? 2.2 : 1.65)],
    },
  });

  if (p.highwayCasing && !isHardwareIndexed) {
    layers.push({
      id: 'roads-highway-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 5,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
      layout: sharpLineLayout,
      paint: {
        'line-color': p.highwayCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, pxW(3.15), 14, pxW(5.1)],
      },
    });
  }

  layers.push({
    id: 'roads-highway',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 5,
    filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
    layout: sharpLineLayout,
    paint: {
      'line-color': p.highway,
      'line-width': isHardwareIndexed
        ? pxW(2.05)
        : ['interpolate', ['linear'], ['zoom'], 5, pxW(1.15), 12, pxW(2.05), 15, pxW(isCasedAtlas ? 3.1 : 2.15)],
    },
  });

  // Historical Meigs Field Runway 36/18 in MSFS 4.0 mode
  if (preset === 'flightsim') {
    layers.push(
      {
        id: 'meigs-apron',
        type: 'fill',
        source: 'meigs-field',
        filter: ['==', ['get', 'kind'], 'apron'],
        paint: { 'fill-color': '#256e36', 'fill-antialias': false },
      },
      {
        id: 'meigs-runway',
        type: 'line',
        source: 'meigs-field',
        filter: ['==', ['get', 'kind'], 'runway'],
        layout: sharpLineLayout,
        paint: {
          'line-color': '#cccccc',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, pxW(2.5), 15, pxW(10)],
        },
      },
      {
        id: 'meigs-centerline',
        type: 'line',
        source: 'meigs-field',
        filter: ['==', ['get', 'kind'], 'runway'],
        layout: sharpLineLayout,
        paint: {
          'line-color': '#ffffff',
          'line-width': pxW(1.08),
          'line-dasharray': [3, 3],
        },
      }
    );
  }

  } // end if (preset !== 'usgstopo')

  // 3D polygon buildings in all 5 flight sims (incl. Pacific 1942) + Pro GIS & Globe 3D 04
  if (bldgStyle.mode === 'extrusion' && isFlightSim) {
    layers.push({
      id: 'fs-buildings',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 12,
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: {
        'fill-extrusion-color': bldgStyle.fill,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 22],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': bldgStyle.opacity,
      },
    });
  } else if (bldgStyle.mode === 'extrusion' && is3dWorkstation) {
    layers.push({
      id: 'workstation-3d-buildings',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 13,
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: {
        'fill-extrusion-color': bldgStyle.fill,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 14],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': bldgStyle.opacity,
      },
    });
  }

  // VFR Sectional magenta airport rings
  if (preset === 'vfrchart') {
    layers.push({
      id: 'vfr-airspace-rings',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'aerodrome_label',
      minzoom: 8,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 8, 13, 24],
        'circle-color': 'rgba(163, 28, 120, 0.08)',
        'circle-stroke-color': '#a31c78',
        'circle-stroke-width': 2,
      },
    });
  }

  // Anchor layers so MapLibre decodes place/poi/aerodrome_label/building for labels & 3D game modes
  layers.push(
    {
      id: 'decode-buildings-anchor',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 12,
      paint: { 'fill-opacity': 0 },
    },
    {
      id: 'decode-places-anchor',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'place',
      paint: { 'circle-radius': 0, 'circle-opacity': 0 },
    },
    {
      id: 'decode-pois-anchor',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'poi',
      minzoom: 11,
      paint: { 'circle-radius': 0, 'circle-opacity': 0 },
    },
    {
      id: 'decode-airports-anchor',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'aerodrome_label',
      minzoom: 10,
      paint: { 'circle-radius': 0, 'circle-opacity': 0 },
    },
    {
      id: 'decode-streets-anchor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 11.5,
      paint: { 'line-width': 0, 'line-opacity': 0 },
    }
  );

  return {
    version: 8,
    name: `bitmaps-${preset}-${displayMode}`,
    projection: { type: projectionType },
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: sourceUrl,
        attribution: '© OpenStreetMap contributors · © OpenMapTiles',
      },
      ...(isUsgsRaster
        ? {
            'usgs-basemap': {
              type: 'raster' as const,
              tiles: [
                preset === 'usgsimagery'
                  ? USGS_IMAGERY_TILES
                  : preset === 'usgsshaded'
                    ? USGS_SHADED_TILES
                    : USGS_TOPO_TILES,
              ],
              tileSize: 256,
              maxzoom: 16,
              attribution: 'USGS The National Map',
            },
          }
        : {}),
      ...(preset === 'flightsim'
        ? {
            'meigs-field': {
              type: 'geojson',
              data: MEIGS_FIELD_GEOJSON,
            },
          }
        : {}),
    },
    layers,
  };
}

/**
 * Area-preserving, viewport-aspect-matched virtual framebuffer metrics for all 8 resolutions:
 * 320x200, 640x350, 640x480, 800x600, 1024x768, 1280x720, 1920x1080, and native.
 */
export interface FramebufferMetrics {
  cols: number;
  rows: number;
  pixelRatio: number;
  cellPx: number;
  isNative: boolean;
}

export interface VirtualScreenMetrics {
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  isVirtual: boolean;
}

export function getNativePixelRatio(): number {
  if (typeof window === 'undefined') return 1;
  const raw = Math.max(1, window.devicePixelRatio || 1);
  // Cap mobile/touch Retina devices at 2x to prevent 9x DPR=3 framebuffer GPU memory spikes on iOS Safari
  const isCompactTouch =
    window.innerWidth <= 900 ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  return Math.min(isCompactTouch ? 2 : 3, raw);
}

/**
 * Computes the unified virtual screen dimensions and scale factor for the ENTIRE app
 * (map canvases + HTML HUD + drawer + modals + controls) so every UI border, glyph, icon,
 * and map pixel shares the exact same selected resolution pixel grid.
 */
export function getVirtualScreenMetrics(
  resolutionMode: ResolutionMode,
  windowW?: number,
  windowH?: number
): VirtualScreenMetrics {
  const w = Math.max(
    160,
    Math.round(windowW ?? (typeof window !== 'undefined' ? window.innerWidth : 1280))
  );
  const h = Math.max(
    120,
    Math.round(windowH ?? (typeof window !== 'undefined' ? window.innerHeight : 800))
  );

  if (resolutionMode === 'native') {
    return { width: w, height: h, scaleX: 1, scaleY: 1, isVirtual: false };
  }

  const spec = CRT_RESOLUTIONS.find((r) => r.id === resolutionMode);
  const targetArea = spec && spec.width > 0 && spec.height > 0 ? spec.width * spec.height : 640 * 480;
  const rawScale = Math.sqrt(targetArea / (w * h));
  // Never shrink the HTML UI below 1:1 CSS pixels (e.g. 1920x1080 on a 1280x800 laptop);
  // high-resolution framebuffers render crisply via getFramebufferMetrics pixelRatio instead.
  const minScale = Math.max(320 / w, 200 / h);
  const clampedScale = Math.max(minScale, Math.min(1, rawScale));
  const width = Math.max(320, Math.round(w * clampedScale));
  const height = Math.max(200, Math.round(h * clampedScale));

  return {
    width,
    height,
    scaleX: w / width,
    scaleY: h / height,
    isVirtual: true,
  };
}

export function getFramebufferMetrics(
  resolutionMode: ResolutionMode,
  viewportW?: number,
  viewportH?: number
): FramebufferMetrics {
  const w = Math.max(
    160,
    Math.round(viewportW ?? (typeof window !== 'undefined' ? window.innerWidth : 1280))
  );
  const h = Math.max(
    120,
    Math.round(viewportH ?? (typeof window !== 'undefined' ? window.innerHeight : 800))
  );
  const dpr = getNativePixelRatio();

  if (resolutionMode === 'native') {
    const maxCols = Math.max(64, Math.round(w * dpr));
    const maxRows = Math.max(64, Math.round(h * dpr));
    return {
      cols: maxCols,
      rows: maxRows,
      pixelRatio: dpr,
      cellPx: 1 / dpr,
      isNative: true,
    };
  }

  // When a high-res mode (e.g. 1920x1080) exceeds the CSS viewport area on a HiDPI display,
  // raise pixelRatio up to native DPR so the map matches crisp Retina UI without shrinking the UI.
  const spec = CRT_RESOLUTIONS.find((r) => r.id === resolutionMode);
  const targetArea = spec && spec.width > 0 && spec.height > 0 ? spec.width * spec.height : 640 * 480;
  const areaRatio = Math.sqrt(targetArea / Math.max(1, w * h));
  if (areaRatio > 1.05 && dpr > 1) {
    const ratio = Math.min(dpr, areaRatio);
    return {
      cols: Math.max(64, Math.round(w * ratio)),
      rows: Math.max(64, Math.round(h * ratio)),
      pixelRatio: ratio,
      cellPx: 1 / ratio,
      isNative: false,
    };
  }

  // Non-native virtual screens size .app-shell to exact virtual (width x height) CSS pixels,
  // so 1 canvas pixel === 1 virtual DOM pixel === 1 map pixel (pixelRatio = 1, cellPx = 1).
  return {
    cols: w,
    rows: h,
    pixelRatio: 1,
    cellPx: 1,
    isNative: false,
  };
}

export function getPixelGrid(
  _displayMode: DisplayMode,
  resolutionMode: ResolutionMode,
  _preset?: MapStylePreset,
  viewportW?: number,
  viewportH?: number
): { x: number; y: number } {
  const m = getFramebufferMetrics(resolutionMode, viewportW, viewportH);
  const snap = m.isNative ? 1 : Math.max(1, Math.round(m.cellPx));
  return { x: snap, y: snap };
}

export function getResolutionLodBias(resolutionMode: ResolutionMode): number {
  switch (resolutionMode) {
    case '320x200':
      return -1.1;
    case '640x350':
      return -0.5;
    case '640x480':
      return -0.15;
    case '800x600':
      return 0.15;
    case '1024x768':
      return 0.45;
    case '1280x720':
      return 0.65;
    case '1920x1080':
      return 0.85;
    case 'native':
      return 1.0;
  }
}

export function getTargetPixelRatio(
  _displayMode: DisplayMode,
  resolutionMode: ResolutionMode,
  _preset?: MapStylePreset,
  viewportW?: number,
  viewportH?: number
): number {
  return getFramebufferMetrics(resolutionMode, viewportW, viewportH).pixelRatio;
}
