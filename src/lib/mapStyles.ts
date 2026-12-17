import maplibregl, { type LayerSpecification, type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { DisplayMode, MapStylePreset, ResolutionMode } from '../types/map';
import type { ColorScheme } from './theme';

const OPENFREEMAP_VECTOR_URL = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

let protocolRegistered = false;

export function ensurePMTilesProtocol(): void {
  if (protocolRegistered) return;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  protocolRegistered = true;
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

  // Traditional Hand-Drawn #1: 17th-Century Quill Pen, Iron-Gall Ink & Antiquarian Parchment
  if (preset === 'parchment') {
    return isDark
      ? {
          bg: '#211911',
          water: '#172121',
          waterLine: '#8c7355',
          park: '#29281c',
          boundary: '#9b482c',
          rail: '#756046',
          transit: '#c84b31',
          roadMinor: '#634f3a',
          roadMinorCasing: '#16100a',
          roadMajor: '#b07d4f',
          roadMajorCasing: '#120c07',
          highway: '#c84b31',
          highwayCasing: '#120c07',
          label: '#ead7b7',
          subLabel: '#bfa682',
          labelHalo: '#1b140d',
          routeLine: '#c84b31',
          routeCasing: '#ead7b7',
        }
      : {
          bg: '#ebdcb9',
          water: '#cad0be',
          waterLine: '#4a3728',
          park: '#c8cca8',
          boundary: '#8c3b2b',
          rail: '#4a3728',
          transit: '#8c2d19',
          roadMinor: '#f5ebd1',
          roadMinorCasing: '#7a6248',
          roadMajor: '#c99b66',
          roadMajorCasing: '#3b2618',
          highway: '#9b2915',
          highwayCasing: '#3b2618',
          label: '#2c1b0e',
          subLabel: '#543b26',
          labelHalo: '#f3e7c9',
          routeLine: '#8c2d19',
          routeCasing: '#f3e7c9',
        };
  }

  // Traditional Hand-Drawn #2: Fountain-Pen Ink & Cold-Press Watercolor Field Sketchbook
  if (preset === 'watercolor') {
    return isDark
      ? {
          bg: '#191d24',
          water: '#1f3b54',
          waterLine: '#d8d2c5',
          park: '#233b2e',
          boundary: '#8d99ae',
          rail: '#a8a296',
          transit: '#72b5d8',
          roadMinor: '#333a47',
          roadMinorCasing: '#0f1217',
          roadMajor: '#e9c46a',
          roadMajorCasing: '#111317',
          highway: '#e76f51',
          highwayCasing: '#111317',
          label: '#f2efe9',
          subLabel: '#c4bfb4',
          labelHalo: '#14171d',
          routeLine: '#56ab91',
          routeCasing: '#111317',
        }
      : {
          bg: '#f7f4eb',
          water: '#90bed6',
          waterLine: '#2c2a29',
          park: '#b5d6a7',
          boundary: '#6b645c',
          rail: '#3d3a37',
          transit: '#285e7a',
          roadMinor: '#ffffff',
          roadMinorCasing: '#5c5852',
          roadMajor: '#efb960',
          roadMajorCasing: '#2c2a29',
          highway: '#e07a5f',
          highwayCasing: '#2c2a29',
          label: '#23201e',
          subLabel: '#4a4540',
          labelHalo: '#faf8f2',
          routeLine: '#2d6a4f',
          routeCasing: '#2c2a29',
        };
  }

  // Drafting #3: Architectural Cyanotype Blueprint (Prussian blue sheet + chalk-white drafting ink)
  if (preset === 'blueprint') {
    return isDark
      ? {
          bg: '#061a36',
          water: '#030f22',
          waterLine: '#8cc9ff',
          park: '#0b274d',
          boundary: '#5ca4e6',
          rail: '#8cc9ff',
          transit: '#ffffff',
          roadMinor: '#3d7ab8',
          roadMajor: '#9ed3ff',
          roadMajorCasing: '#030d1c',
          highway: '#eef7ff',
          highwayCasing: '#030d1c',
          label: '#eef7ff',
          subLabel: '#8cc9ff',
          labelHalo: '#041226',
          routeLine: '#ffdd66',
          routeCasing: '#030d1c',
        }
      : {
          bg: '#0f3d75',
          water: '#0a2b57',
          waterLine: '#c8e6ff',
          park: '#154b8c',
          boundary: '#85c1f5',
          rail: '#b3dcff',
          transit: '#ffffff',
          roadMinor: '#66aee8',
          roadMajor: '#c9e8ff',
          roadMajorCasing: '#092447',
          highway: '#ffffff',
          highwayCasing: '#08203f',
          label: '#ffffff',
          subLabel: '#b8dfff',
          labelHalo: '#0a2b57',
          routeLine: '#ffea75',
          routeCasing: '#08203f',
        };
  }

  // Drafting #4: Carved Woodblock / Copperplate Engraving (lampblack ink on laid ivory rag paper)
  if (preset === 'woodcut') {
    return isDark
      ? {
          bg: '#141311',
          water: '#24221e',
          waterLine: '#ece6d8',
          park: '#1d1b18',
          boundary: '#b8b0a0',
          rail: '#e2dbc9',
          transit: '#f5efe1',
          roadMinor: '#8f887a',
          roadMajor: '#141311',
          roadMajorCasing: '#ece6d8',
          highway: '#141311',
          highwayCasing: '#f7f2e6',
          label: '#f5efe1',
          subLabel: '#c4bcae',
          labelHalo: '#141311',
          routeLine: '#e0533c',
          routeCasing: '#141311',
        }
      : {
          bg: '#f2ede0',
          water: '#dcd4c0',
          waterLine: '#141210',
          park: '#e5decb',
          boundary: '#2a2622',
          rail: '#141210',
          transit: '#141210',
          roadMinor: '#544e46',
          roadMinorCasing: '#f2ede0',
          roadMajor: '#f2ede0',
          roadMajorCasing: '#141210',
          highway: '#f2ede0',
          highwayCasing: '#141210',
          label: '#110f0d',
          subLabel: '#36312b',
          labelHalo: '#f2ede0',
          routeLine: '#8f1d14',
          routeCasing: '#f2ede0',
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
      roadMinor: '#ffffff',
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
  resolutionMode: ResolutionMode = '640x480'
): StyleSpecification {
  const p = getEmulatorPalette(preset, displayMode, scheme);
  const targetRatio = getTargetPixelRatio(displayMode, resolutionMode, preset);
  const lodBias = getResolutionLodBias(resolutionMode);
  // MapLibre multiplies CSS line-width by pixelRatio, so scaling by (1 / targetRatio)
  // ensures 1-unit lines always render at >= 1.08 full framebuffer pixels (zero subpixel fade).
  const px = 1 / targetRatio;
  const pxW = (blocks: number) => Number((blocks * px).toFixed(2));
  const sharpLineLayout = { 'line-cap': 'square', 'line-join': 'miter' } as const;
  const usePMTiles = preset === 'pmtiles' && pmtilesUrl.trim().length > 0;

  if (usePMTiles) {
    ensurePMTilesProtocol();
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
    displayMode === 'mono' ||
    displayMode === 'amber' ||
    displayMode === 'cga' ||
    displayMode === 'cgarg' ||
    displayMode === 'xyvector';
  const isTiger = preset === 'tiger';
  // Flat 2D Mercator across all vintage cartography & hand-drawn modes (zero globe curvature)
  const projectionType = 'mercator' as const;

  const layers: LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': p.bg },
    },
  ];

  // Water: hollow wireframe polygon arcs in ARC/INFO & CGA; hard-edged solid fill (zero AA!) elsewhere
  if (isWireframePlot) {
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
      paint: { 'fill-color': p.water, 'fill-antialias': false },
    });

    // Hand-drawn concentric copperplate/quill coastal water-lining ripples for Quill & Parchment
    if (preset === 'parchment' && !isHardwareIndexed) {
      layers.push(
        {
          id: 'water-lining-outer',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          layout: sharpLineLayout,
          paint: {
            'line-color': scheme === 'dark' ? '#5c4b37' : '#857056',
            'line-width': pxW(5.2),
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
            'line-width': pxW(3.3),
          },
        }
      );
    }

    // Hand-drawn wet-on-wet watercolor pigment pooling along shorelines for Ink & Watercolor
    if (preset === 'watercolor' && !isHardwareIndexed) {
      layers.push({
        id: 'water-pigment-edge',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        layout: sharpLineLayout,
        paint: {
          'line-color': scheme === 'dark' ? '#2d597d' : '#659db8',
          'line-width': pxW(3.8),
        },
      });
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
          'line-color': scheme === 'dark' ? '#3d7ab8' : '#5aa6e6',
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

  // Parks: wireframe arcs in ARC/INFO & XY Vector, omitted in 4-color CGA/Mono/Amber/TIGER, solid fill elsewhere
  if (preset === 'arcinfo' || displayMode === 'xyvector') {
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
        'fill-antialias': false,
      },
    });
    if (
      (preset === 'parchment' ||
        preset === 'watercolor' ||
        preset === 'blueprint' ||
        preset === 'woodcut') &&
      !isHardwareIndexed
    ) {
      if (preset === 'watercolor') {
        layers.push({
          id: 'parks-pigment-edge',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'park',
          minzoom: 10,
          layout: sharpLineLayout,
          paint: {
            'line-color': scheme === 'dark' ? '#335742' : '#8cb87c',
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
            preset === 'parchment'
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
    preset === 'parchment' ||
    preset === 'watercolor' ||
    preset === 'blueprint' ||
    preset === 'woodcut';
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

  // Flat-shaded 3D polygon buildings ONLY in polygon flight sims (omitted in sprite-based 1988 Battlehawks 1942 & pure wireframe XY Vector!)
  if (
    displayMode !== 'xyvector' &&
    (preset === 'flightsim' ||
      preset === 'f15' ||
      preset === 'falcon4' ||
      preset === 'owlfly2')
  ) {
    layers.push({
      id: 'fs-buildings',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 12,
      paint: {
        'fill-extrusion-color':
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
                              : preset === 'owlfly2'
                                ? '#8b99a8'
                                : preset === 'falcon4'
                                  ? '#6d7564'
                                  : preset === 'f15'
                                    ? '#8f7d5e'
                                    : '#aaaaaa',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 22],
        'fill-extrusion-opacity': 1,
      },
    });
  }

  // Anchor layers so MapLibre decodes place/poi/aerodrome_label for 1-bit post-scale labels & major stations
  layers.push(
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
      minzoom: 12.5,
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
        attribution: '© OpenStreetMap contributors',
      },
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
 * Unified interface-wide integer CRT pixel grid (CSS pixels per virtual CRT pixel):
 * - 320x200: 4x4 CSS pixels (CGA Mode 4 low-res)
 * - 640x350: 3x3 CSS pixels (EGA Mode 10h)
 * - 720x348: 2x3 CSS pixels (Hercules HGC rectangular monochrome CRT)
 * - 640x480: 2x2 CSS pixels (VGA Mode 12h)
 * - 800x600: 1x1 CSS pixels (SVGA)
 * - 1024x768: 1x1 CSS pixels (XGA / SVGA high-res aligned 1:1 with the UI pixel grid)
 * - native: 1:1 physical device pixels (full Retina / HiDPI resolution)
 */
export function getNativePixelRatio(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(3, Math.max(1, window.devicePixelRatio || 1));
}

export function getPixelGrid(
  _displayMode: DisplayMode,
  resolutionMode: ResolutionMode,
  _preset?: MapStylePreset
): { x: number; y: number } {
  switch (resolutionMode) {
    case '256x192':
    case '320x200':
      return { x: 4, y: 4 };
    case '320x240':
    case '640x350':
      return { x: 3, y: 3 };
    case '720x348':
      return { x: 2, y: 3 };
    case '512x342':
    case '640x400':
    case '640x480':
    case '640x512':
      return { x: 2, y: 2 };
    case '800x600':
    case '1024x768':
    case 'native':
      return { x: 1, y: 1 };
  }
}

export function getResolutionLodBias(resolutionMode: ResolutionMode): number {
  switch (resolutionMode) {
    case '256x192':
      return -1.25;
    case '320x200':
      return -1.1;
    case '320x240':
      return -0.85;
    case '640x350':
      return -0.5;
    case '720x348':
      return -0.4;
    case '512x342':
      return -0.35;
    case '640x400':
      return -0.15;
    case '640x480':
      return 0;
    case '640x512':
      return 0.1;
    case '800x600':
      return 0.3;
    case '1024x768':
      return 0.7;
    case 'native':
      return 1.0;
  }
}

export function getTargetPixelRatio(
  displayMode: DisplayMode,
  resolutionMode: ResolutionMode,
  preset?: MapStylePreset
): number {
  if (resolutionMode === 'native') {
    return getNativePixelRatio();
  }
  const grid = getPixelGrid(displayMode, resolutionMode, preset);
  return 1 / grid.x;
}
