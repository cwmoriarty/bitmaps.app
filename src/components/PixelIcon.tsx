import { createContext, useContext, type ReactNode } from 'react';

/**
 * Provides whether the active display/resolution mode should render smooth high-resolution
 * vector UI icons & compass rose (true in NATIVE / hi-res SVGA) vs. authentic 1-bit pixel art
 * aligned to the retro CRT pixel grid (false in CGA/EGA/VGA/Mono/low-res modes).
 */
export const UiHiResContext = createContext(false);

export function useUiHiRes(): boolean {
  return useContext(UiHiResContext);
}

export interface PixelIconProps {
  name:
    | 'logo'
    | 'plus'
    | 'minus'
    | 'menu'
    | 'search'
    | 'close'
    | 'directions'
    | 'gpsArrow'
    | 'pin'
    | 'bookmark'
    | 'home'
    | 'work'
    | 'swap'
    | 'locate'
    | 'car'
    | 'bike'
    | 'walk'
    | 'stop'
    | 'sun'
    | 'moon'
    | 'trash'
    | 'clock'
    | 'user'
    | 'login'
    | 'logout'
    | 'share';
  size?: number;
  color?: string;
}

// Retro mode: authentic 1:1 virtual-pixel icons inside a 16x16 viewBox so every stroke matches
// the exact 1px hardware pixel grid of the map canvas, 1px UI bevels, and 8x14 / 8x16 BIOS fonts.
const PIXEL_PATHS: Record<PixelIconProps['name'], string> = {
  logo: 'M1 1h14v1H1zM1 14h14v1H1zM1 2h1v12H1zM14 2h1v12h-1zM4 4h2v8H4zM6 4h4v1H6zM6 7h4v2H6zM6 11h4v1H6zM10 5h1v2h-1zM10 9h1v2h-1z',
  plus: 'M7 3h2v10H7zM3 7h10v2H3z',
  minus: 'M3 7h10v2H3z',
  menu: 'M2 3h12v2H2zM2 7h12v2H2zM2 11h12v2H2z',
  search: 'M5 2h4v1H5zM3 3h2v1H3zM9 3h2v1H9zM2 4h1v5H2zM11 4h1v5h-1zM3 9h2v1H3zM9 9h2v1H9zM5 10h4v1H5zM10 10h2v1h-2zM11 11h2v1h-2zM12 12h2v2h-2z',
  close: 'M3 3h2v1H3zM11 3h2v1h-2zM4 4h2v1H4zM10 4h2v1h-2zM5 5h2v1H5zM9 5h2v1H9zM6 6h4v1H6zM7 7h2v2H7zM6 9h4v1H6zM5 10h2v1H5zM9 10h2v1H9zM4 11h2v1H4zM10 11h2v1h-2zM3 12h2v1H3zM11 12h2v1h-2z',
  directions: 'M9 3h1v1H9zM10 4h1v1h-1zM11 5h1v1h-1zM5 6h8v2H5zM11 8h1v1h-1zM10 9h1v1h-1zM9 10h1v1H9zM4 7h2v6H4z',
  gpsArrow: 'M12 2h2v2h-2zM10 3h2v2h-2zM8 4h4v2H8zM6 5h6v2H6zM4 6h7v2H4zM2 7h8v1H2zM7 8h4v2H7zM8 10h2v2H8zM9 12h1v2H9z',
  pin: 'M6 1h4v1H6zM4 2h2v1H4zM10 2h2v1h-2zM3 3h2v4H3zM11 3h2v4h-2zM6 4h4v2H6zM4 7h2v2H4zM10 7h2v2h-2zM5 9h6v1H5zM6 10h4v2H6zM7 12h2v3H7z',
  bookmark: 'M4 2h8v12h-1v-1h-1v-1H9v-1H7v1H6v1H5v1H4zM5 3v8h1v-1h1V9h2v1h1v1h1V3z',
  home: 'M7 2h2v1H7zM6 3h4v1H6zM5 4h6v1H5zM4 5h8v1H4zM3 6h10v1H3zM2 7h12v1H2zM4 8h8v6h-2v-4H6v4H4z',
  work: 'M6 3h4v1H6zM5 4h1v1H5zM10 4h1v1h-1zM2 5h12v8H2zM3 6v2h10V6zM7 8h2v2H7zM3 9v3h10V9H9v1H7V9z',
  swap: 'M5 2h1v1H5zM4 3h3v1H4zM3 4h5v1H3zM5 5h1v6H5zM10 5h1v6h-1zM8 11h5v1H8zM9 12h3v1H9zM10 13h1v1h-1z',
  locate: 'M7 1h2v2H7zM7 13h2v2H7zM1 7h2v2H1zM13 7h2v2h-2zM5 3h6v1H5zM5 12h6v1H5zM3 5h1v6H3zM12 5h1v6h-1zM4 4h1v1H4zM11 4h1v1h-1zM4 11h1v1H4zM11 11h1v1h-1zM7 7h2v2H7z',
  car: 'M5 4h6v1H5zM4 5h8v2H4zM2 7h12v4H2zM4 8h2v1H4zM10 8h2v1h-2zM3 11h2v2H3zM11 11h2v2h-2z',
  bike: 'M4 4h3v1H4zM10 4h2v1h-2zM6 5h1v3H6zM9 5h2v1H9zM7 6h3v1H7zM3 9h3v1H3zM2 10h1v2H2zM6 10h1v2H6zM3 12h3v1H3zM10 9h3v1h-3zM9 10h1v2H9zM13 10h1v2h-1zM10 12h3v1h-3z',
  walk: 'M7 2h2v2H7zM6 5h4v4H6zM5 6h1v2H5zM10 6h1v2h-1zM6 9h2v5H6zM8 9h2v5H8z',
  stop: 'M3 3h10v10H3z',
  sun: 'M7 1h2v2H7zM7 13h2v2H7zM1 7h2v2H1zM13 7h2v2h-2zM3 3h1v1H3zM12 3h1v1h-1zM3 12h1v1H3zM12 12h1v1h-1zM6 5h4v1H6zM5 6h6v4H5zM6 10h4v1H6z',
  moon: 'M7 2h3v1H7zM5 3h3v1H5zM4 4h2v2H4zM3 6h2v4H3zM4 10h2v2H4zM5 12h6v1H5zM7 13h5v1H7zM11 11h2v1h-2z',
  trash: 'M6 2h4v1H6zM3 3h10v2H3zM4 5h8v9H4zM6 6h1v6H6zM9 6h1v6H9z',
  clock: 'M5 2h6v1H5zM3 3h2v1H3zM11 3h2v1h-2zM2 5h1v6H2zM13 5h1v6h-1zM3 12h2v1H3zM11 12h2v1h-2zM5 13h6v1H5zM7 4h1v4H7zM8 8h3v1H8z',
  user: 'M6 2h4v4H6zM5 7h6v1H5zM3 8h10v5H3z',
  login: 'M7 2h6v12H7v-1h5V3H7zM2 7h6V5h1v1h1v1h1v2h-1v1H9v1H8V9H2z',
  logout: 'M3 2h6v1H4v10h5v1H3zM7 7h4V5h1v1h1v1h1v2h-1v1h-1v1h-1V9H7z',
  share: 'M7 1h2v1h1v1h1v1h1v1h-2V4H9v6H7V4H6v1H4V4h1V3h1V2h1zM3 8h2v5h6V8h2v7H3z',
};

// High-resolution crisp vector glyphs (24x24 viewBox, anti-aliased geometricPrecision)
function renderHiResGlyph(name: PixelIconProps['name']): ReactNode {
  switch (name) {
    case 'logo':
      return (
        <>
          <rect x="3" y="3" width="18" height="18" rx="2.5" />
          <path d="M9 7.5v9M9 7.5h3.5a2.25 2.25 0 0 1 0 4.5H9m0 0h4a2.25 2.25 0 0 1 0 4.5H9" />
        </>
      );
    case 'plus':
      return <path d="M12 5v14M5 12h14" />;
    case 'minus':
      return <path d="M5 12h14" />;
    case 'menu':
      return <path d="M4 6.5h16M4 12h16M4 17.5h16" />;
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-4.2-4.2" />
        </>
      );
    case 'close':
      return <path d="M6 6l12 12M18 6 6 18" />;
    case 'directions':
      return (
        <>
          <path d="M8.5 19v-6.5a2.5 2.5 0 0 1 2.5-2.5h7.5" />
          <path d="m14.5 6 4 4-4 4" />
        </>
      );
    case 'gpsArrow':
      return <polygon points="3.5 11.2 20.5 3.5 12.8 20.5 10.6 13.4 3.5 11.2" />;
    case 'pin':
      return (
        <>
          <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11z" />
          <circle cx="12" cy="10" r="2.2" />
        </>
      );
    case 'bookmark':
      return <path d="M6.5 4h11a1 1 0 0 1 1 1v15.5l-6.5-4.2-6.5 4.2V5a1 1 0 0 1 1-1z" />;
    case 'home':
      return (
        <>
          <path d="m3.5 10.5 8.5-7 8.5 7" />
          <path d="M5.5 9.5V19.5h13V9.5" />
          <path d="M9.5 19.5v-5.5h5v5.5" />
        </>
      );
    case 'work':
      return (
        <>
          <rect x="3.5" y="7.5" width="17" height="12" rx="1.8" />
          <path d="M8.5 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v2" />
          <path d="M3.5 12.5h17" />
        </>
      );
    case 'swap':
      return (
        <>
          <path d="M7.5 4.5v15M4 8l3.5-3.5L11 8" />
          <path d="M16.5 19.5v-15M13 16l3.5 3.5L20 16" />
        </>
      );
    case 'locate':
      return (
        <>
          <circle cx="12" cy="12" r="5.5" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
        </>
      );
    case 'car':
      return (
        <>
          <path d="M5 11.5 6.8 6.5a1.5 1.5 0 0 1 1.4-1h7.6a1.5 1.5 0 0 1 1.4 1l1.8 5" />
          <rect x="3.5" y="11.5" width="17" height="5.5" rx="1.5" />
          <circle cx="7.2" cy="14.2" r="1" fill="currentColor" stroke="none" />
          <circle cx="16.8" cy="14.2" r="1" fill="currentColor" stroke="none" />
          <path d="M5.5 17v2M18.5 17v2" />
        </>
      );
    case 'bike':
      return (
        <>
          <circle cx="6.2" cy="16.2" r="3.3" />
          <circle cx="17.8" cy="16.2" r="3.3" />
          <path d="M6.2 16.2 10 10h4.5l3.3 6.2M10 10 8.5 7H6.5M14.5 10l-2.8 6.2h-5.5M13.5 7h2.5" />
        </>
      );
    case 'walk':
      return (
        <>
          <circle cx="12.5" cy="4.8" r="1.8" />
          <path d="M11.8 8.5 9.8 14l-2.3 5.5M11.8 8.5l2.2 4.2 3 1.8M11.5 13.5l3 2.3 1 4M9.5 10l-2.5 2.2" />
        </>
      );
    case 'stop':
      return <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none" />;
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8" />
        </>
      );
    case 'moon':
      return <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" />;
    case 'trash':
      return (
        <>
          <path d="M4.5 6.5h15M9.5 6.5V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
          <path d="M6.5 6.5 7.3 19a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12.5" />
          <path d="M10 10.5v6M14 10.5v6" />
        </>
      );
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3.2 2" />
        </>
      );
    case 'user':
      return (
        <>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 19.5c.8-3.4 3.5-5.5 7-5.5s6.2 2.1 7 5.5" />
        </>
      );
    case 'login':
      return (
        <>
          <path d="M14 4.5h4.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H14" />
          <path d="M4 12h11M11 8l4 4-4 4" />
        </>
      );
    case 'logout':
      return (
        <>
          <path d="M10 4.5H5.5A1.5 1.5 0 0 0 4 6v12a1.5 1.5 0 0 0 1.5 1.5H10" />
          <path d="M9 12h11M16 8l4 4-4 4" />
        </>
      );
    case 'share':
      return (
        <>
          <path d="M12 3v12M8 7l4-4 4 4" />
          <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
        </>
      );
  }
}

export function PixelIcon({ name, size = 16, color = 'currentColor' }: PixelIconProps) {
  const isHiRes = useUiHiRes();

  if (isHiRes) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        style={{ flexShrink: 0, display: 'block' }}
      >
        {renderHiResGlyph(name)}
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill={color}
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path d={PIXEL_PATHS[name]} />
    </svg>
  );
}
