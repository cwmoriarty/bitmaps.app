import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

interface FlightSimHUDProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  onExit: () => void;
}

export function FlightSimHUD({ mapRef, onExit }: FlightSimHUDProps) {
  const [paused, setPaused] = useState(false);
  const [heading, setHeading] = useState(0);
  const [airspeed, setAirspeed] = useState(140); // knots
  const [altitude, setAltitude] = useState(1800); // feet
  const [bank, setBank] = useState(0); // degrees (-30..30)
  const [coords, setCoords] = useState({ lat: 40.7128, lng: -74.006 });

  const keysRef = useRef<Set<string>>(new Set());
  const stateRef = useRef({
    heading: 0,
    airspeed: 140,
    altitude: 1800,
    bank: 0,
    paused: false,
  });

  stateRef.current.paused = paused;

  // Enter cockpit camera on mount, restore flat top-down on unmount
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const c = map.getCenter();
    setCoords({ lat: c.lat, lng: c.lng });
    stateRef.current.heading = ((map.getBearing() % 360) + 360) % 360;
    setHeading(Math.round(stateRef.current.heading));

    map.easeTo({ pitch: 72, zoom: 13.8, duration: 500 });

    return () => {
      map.easeTo({ pitch: 0, bearing: 0, duration: 400 });
    };
  }, [mapRef]);

  // Keyboard flight controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
        return;
      }
      keysRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main flight loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let uiTick = 0;

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const map = mapRef.current;
      const s = stateRef.current;
      const keys = keysRef.current;

      if (map && !s.paused) {
        const turnLeft = keys.has('ArrowLeft') || keys.has('KeyA');
        const turnRight = keys.has('ArrowRight') || keys.has('KeyD');
        const climb = keys.has('ArrowUp') || keys.has('KeyW');
        const descend = keys.has('ArrowDown') || keys.has('KeyS');

        if (turnLeft) {
          s.bank = Math.max(-28, s.bank - 75 * dt);
        } else if (turnRight) {
          s.bank = Math.min(28, s.bank + 75 * dt);
        } else {
          s.bank *= Math.pow(0.05, dt);
          if (Math.abs(s.bank) < 0.3) s.bank = 0;
        }

        s.heading = (s.heading + s.bank * 1.4 * dt + 360) % 360;

        if (climb) {
          s.altitude = Math.min(12000, s.altitude + 900 * dt);
          s.airspeed = Math.max(90, s.airspeed - 12 * dt);
        } else if (descend) {
          s.altitude = Math.max(300, s.altitude - 900 * dt);
          s.airspeed = Math.min(260, s.airspeed + 16 * dt);
        } else {
          s.airspeed += (140 - s.airspeed) * dt;
        }

        // Advance lat/lng along heading
        const c = map.getCenter();
        const rad = (s.heading * Math.PI) / 180;
        const degPerSec = (s.airspeed / 140) * 0.0011;
        const dLat = Math.cos(rad) * degPerSec * dt;
        const dLng = (Math.sin(rad) * degPerSec * dt) / Math.max(0.2, Math.cos((c.lat * Math.PI) / 180));

        const zoom = Math.max(10.5, Math.min(15.5, 15.2 - (s.altitude / 12000) * 4.2));

        map.jumpTo({
          center: [c.lng + dLng, c.lat + dLat],
          bearing: s.heading,
          pitch: 72,
          zoom,
        });

        uiTick += dt;
        if (uiTick > 0.1) {
          uiTick = 0;
          setHeading(Math.round(s.heading));
          setAirspeed(Math.round(s.airspeed));
          setAltitude(Math.round(s.altitude));
          setBank(Math.round(s.bank));
          setCoords({ lat: c.lat + dLat, lng: c.lng + dLng });
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [mapRef]);

  const holdKey = (code: string) => ({
    onPointerDown: () => keysRef.current.add(code),
    onPointerUp: () => keysRef.current.delete(code),
    onPointerLeave: () => keysRef.current.delete(code),
  });

  return (
    <>
      {/* Classic DOS sky horizon band */}
      <div className="fs-sky-band" aria-hidden="true" />

      {/* DOS Flight Simulator Cockpit Panel */}
      <section className="fs-cockpit" aria-label="DOS Flight Simulator Cockpit">
        <div className="fs-cockpit-bar">
          <span>FS4.0 // BITMAPS VECTOR FLIGHT SIMULATOR</span>
          <span className="vga-status-hide-sm">KEYS: WASD / ARROWS · SPACE PAUSE</span>
          <button type="button" className="btn btn-sm" onClick={onExit}>
            EXIT SIM
          </button>
        </div>

        <div className="fs-instruments">
          {/* Artificial Horizon */}
          <div className="fs-horizon" title="Attitude Indicator">
            <svg viewBox="0 0 80 80" width="66" height="66" shapeRendering="crispEdges">
              <g transform={`rotate(${-bank} 40 40)`}>
                <rect x="-20" y="-20" width="120" height="60" fill="#0066cc" />
                <rect x="-20" y="40" width="120" height="60" fill="#7a4e24" />
                <line x1="-20" y1="40" x2="100" y2="40" stroke="#ffffff" strokeWidth="2" />
              </g>
              <line x1="18" y1="40" x2="34" y2="40" stroke="#ffff55" strokeWidth="2" />
              <line x1="46" y1="40" x2="62" y2="40" stroke="#ffff55" strokeWidth="2" />
              <rect x="38" y="38" width="4" height="4" fill="#ffff55" />
            </svg>
          </div>

          <div className="fs-gauge">
            <div className="fs-gauge-label">IAS</div>
            <div className="fs-gauge-val">{airspeed} KT</div>
          </div>

          <div className="fs-gauge">
            <div className="fs-gauge-label">ALT</div>
            <div className="fs-gauge-val">{altitude} FT</div>
          </div>

          <div className="fs-gauge">
            <div className="fs-gauge-label">HDG</div>
            <div className="fs-gauge-val">{String(heading).padStart(3, '0')}°</div>
          </div>

          <div className="fs-gauge vga-status-hide-sm">
            <div className="fs-gauge-label">POS</div>
            <div className="fs-gauge-val" style={{ fontSize: 11 }}>
              {coords.lat.toFixed(3)}, {coords.lng.toFixed(3)}
            </div>
          </div>

          <div className="fs-controls">
            <button type="button" className="btn btn-sm" {...holdKey('ArrowLeft')}>
              ◀ L
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowRight')}>
              R ▶
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowUp')}>
              ▲ ALT
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowDown')}>
              ▼ ALT
            </button>
            <button
              type="button"
              className={`btn btn-sm ${paused ? 'btn-primary' : ''}`}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? 'FLY' : 'PAUSE'}
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
