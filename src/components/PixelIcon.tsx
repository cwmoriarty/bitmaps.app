interface PixelIconProps {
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

// Every icon is constructed strictly from 2x2 pixel blocks on even coordinates (0,2,4,6,8,10,12,14)
// inside a 16x16 viewBox so every stroke aligns 100% with both the 2x2 SCALED grid and 1x1 HD grid.
const PATHS: Record<PixelIconProps['name'], string> = {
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

export function PixelIcon({ name, size = 16, color = 'currentColor' }: PixelIconProps) {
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
      <path d={PATHS[name]} />
    </svg>
  );
}
