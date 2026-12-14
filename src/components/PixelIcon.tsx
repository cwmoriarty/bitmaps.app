interface PixelIconProps {
  name:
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

const PATHS: Record<PixelIconProps['name'], string> = {
  menu: 'M2 3h12v2H2zM2 7h12v2H2zM2 11h12v2H2z',
  search: 'M5 2h5v2H5zM3 4h2v5H3zM10 4h2v5h-2zM5 9h5v2H5zM10 10h2v2h-2zM12 12h2v2h-2z',
  close: 'M3 3h2v2H3zM11 3h2v2h-2zM5 5h2v2H5zM9 5h2v2H9zM7 7h2v2H7zM5 9h2v2H5zM9 9h2v2H9zM3 11h2v2H3zM11 11h2v2h-2z',
  directions: 'M7 1h2v2H7zM5 3h6v2H5zM3 5h10v2H3zM5 7h2v5H5zM5 10h6v2H5zM9 8h2v2H9zM11 10h2v2h-2zM9 12h2v2H9z',
  gpsArrow: 'M12 2h2v2h-2zM10 3h4v3h-4zM8 5h5v3H8zM5 7h7v3H5zM2 8h9v2H2zM7 10h4v3H7zM8 13h2v2H8z',
  pin: 'M6 1h4v2H6zM4 3h2v4H4zM10 3h2v4h-2zM7 4h2v2H7zM5 7h6v2H5zM6 9h4v2H6zM7 11h2v4H7z',
  bookmark: 'M3 1h10v14h-2v-2H9v-2H7v2H5v2H3zM5 3v8h6V3z',
  home: 'M7 2h2v2H7zM5 4h6v2H5zM3 6h10v2H3zM4 8h8v6H9v-4H7v4H4z',
  work: 'M6 2h4v2H6zM2 4h12v10H2zM4 6v2h8V6zM7 8h2v2H7z',
  swap: 'M4 2h2v2H4zM2 4h6v2H2zM4 6h2v6H4zM10 4h2v6h-2zM8 10h6v2H8zM10 12h2v2h-2z',
  locate: 'M7 1h2v2H7zM7 13h2v2H7zM1 7h2v2H1zM13 7h2v2h-2zM5 3h6v2H5zM5 11h6v2H5zM3 5h2v6H3zM11 5h2v6h-2zM7 7h2v2H7z',
  car: 'M4 3h8v2H4zM3 5h10v3H3zM2 8h12v4H2zM4 9h2v2H4zM10 9h2v2h-2zM3 12h2v2H3zM11 12h2v2h-2z',
  bike: 'M5 3h2v2H5zM10 3h3v2h-3zM6 5h4v2H6zM2 8h4v2H2zM10 8h4v2h-4zM1 10h2v3H1zM5 10h2v3H5zM9 10h2v3H9zM13 10h2v3h-2zM2 13h4v1H2zM10 13h4v1h-4z',
  walk: 'M7 1h2v2H7zM6 4h4v4H6zM4 6h2v2H4zM10 6h2v2h-2zM6 8h2v3H6zM8 9h2v3H8zM5 11h2v4H5zM9 12h2v3H9z',
  stop: 'M3 3h10v10H3z',
  sun: 'M7 1h2v2H7zM7 13h2v2H7zM1 7h2v2H1zM13 7h2v2h-2zM3 3h2v2H3zM11 3h2v2h-2zM3 11h2v2H3zM11 11h2v2h-2zM5 5h6v6H5z',
  moon: 'M6 2h4v2H8v2H6v4h2v2h2v2H6v-2H4v-2H3V6h1V4h2zM10 10h2v2h-2z',
  trash: 'M5 1h6v2H5zM2 3h12v2H2zM4 5h8v10H4zM6 7h1v6H6zM9 7h1v6H9z',
  clock: 'M5 2h6v2H5zM3 4h2v8H3zM11 4h2v8h-2zM5 12h6v2H5zM7 5h2v4H7zM9 8h2v2H9z',
  user: 'M6 2h4v4H6zM4 8h8v2H4zM3 10h10v4H3z',
  login: 'M7 2h7v12H7v-2h5V4H7zM2 7h6V5h2v2h2v2h-2v2H8V9H2z',
  logout: 'M2 2h7v2H4v8h5v2H2zM7 7h4V5h2v2h2v2h-2v2h-2V9H7z',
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
