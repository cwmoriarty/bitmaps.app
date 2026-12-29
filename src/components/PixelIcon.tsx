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
    | 'logout';
  size?: number;
  color?: string;
}

// Retro mode: every icon is constructed strictly from 2x2 pixel blocks on even coordinates (0,2,4,6,8,10,12,14)
// inside a 16x16 viewBox so every stroke aligns 100% with both the 2x2 SCALED grid and 1x1 HD grid.
const PIXEL_PATHS: Record<PixelIconProps['name'], string> = {
  logo: 'M0 0h16v2H0zM0 14h16v2H0zM0 2h2v12H0zM14 2h2v12h-2zM4 4h2v8H4zM6 4h4v2H6zM6 8h4v2H6zM10 6h2v2h-2zM10 10h2v2h-2z',
  plus: 'M6 2h4v12H6zM2 6h12v4H2z',
  minus: 'M2 6h12v4H2z',
  menu: 'M2 2h12v2H2zM2 6h12v2H2zM2 10h12v2H2z',
  search: 'M4 2h6v2H4zM2 4h2v6H2zM10 4h2v6h-2zM4 10h6v2H4zM10 10h2v2h-2zM12 12h2v2h-2z',
  close: 'M2 2h2v2H2zM12 2h2v2h-2zM4 4h2v2H4zM10 4h2v2h-2zM6 6h4v4H6zM4 10h2v2H4zM10 10h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2z',
  directions: 'M8 2h2v2H8zM10 4h2v2h-2zM4 6h10v2H4zM10 8h2v2h-2zM8 10h2v2H8zM4 8h2v6H4z',
  gpsArrow: 'M12 2h2v2h-2zM8 4h6v2H8zM4 6h10v2H4zM2 8h10v2H2zM6 10h6v2H6zM8 12h2v2H8z',
  pin: 'M6 0h4v2H6zM4 2h2v6H4zM10 2h2v6h-2zM6 4h4v2H6zM6 8h4v2H6zM6 10h4v4H6z',
  bookmark: 'M2 0h12v16h-2v-2h-2v-2H6v2H4v2H2zM4 2v8h8V2z',
  home: 'M6 2h4v2H6zM4 4h8v2H4zM2 6h12v2H2zM4 8h8v6h-2v-4H6v4H4z',
  work: 'M6 2h4v2H6zM2 4h12v10H2zM4 6v2h8V6zM6 8h4v2H6z',
  swap: 'M4 2h2v2H4zM2 4h6v2H2zM4 6h2v6H4zM10 4h2v6h-2zM8 10h6v2H8zM10 12h2v2h-2z',
  locate: 'M6 0h4v2H6zM6 14h4v2H6zM0 6h2v4H0zM14 6h2v4h-2zM4 2h8v2H4zM4 12h8v2H4zM2 4h2v8H2zM12 4h2v8h-2zM6 6h4v4H6z',
  car: 'M4 2h8v2H4zM2 4h12v4H2zM2 8h12v4H2zM4 8h2v2H4zM10 8h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2z',
  bike: 'M4 2h4v2H4zM10 2h4v2h-4zM6 4h4v4H6zM2 8h4v6H2zM10 8h4v6h-4z',
  walk: 'M6 0h4v4H6zM6 4h4v4H6zM4 6h2v2H4zM10 6h2v2h-2zM4 8h2v6H4zM10 8h2v6h-2z',
  stop: 'M2 2h12v12H2z',
  sun: 'M6 0h4v2H6zM6 14h4v2H6zM0 6h2v4H0zM14 6h2v4h-2zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2zM4 4h8v8H4z',
  moon: 'M6 2h4v2H8v2H6v4h2v2h2v2H6v-2H4v-2H2V6h2V4h2zM10 10h2v2h-2z',
  trash: 'M4 0h8v2H4zM2 2h12v2H2zM4 4h8v12H4zM6 6h2v8H6z',
  clock: 'M4 2h8v2H4zM2 4h2v8H2zM12 4h2v8h-2zM4 12h8v2H4zM6 4h2v6H6zM8 8h2v2H8z',
  user: 'M6 2h4v4H6zM4 8h8v2H4zM2 10h12v4H2z',
  login: 'M6 2h8v12H6v-2h6V4H6zM2 6h6V4h2v2h2v4h-2v2H8v-2H2z',
  logout: 'M2 2h8v2H4v8h6v2H2zM6 6h4V4h2v2h2v4h-2v2h-2v-2H6z',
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
