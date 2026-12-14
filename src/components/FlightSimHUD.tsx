import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

interface FlightSimHUDProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  variant: 'msfs' | 'battlehawks' | 'f15' | 'falcon4';
  onExit: () => void;
}

// Classic Microsoft Flight Simulator 4.0 starting airfield: Meigs Field, Chicago (KCGX)
const MEIGS_FIELD = { lng: -87.6079, lat: 41.8589, heading: 360 };
// Battlehawks 1942 Pacific Theater: Midway Atoll
const MIDWAY_ATOLL = { lng: -177.3735, lat: 28.2072, heading: 270 };
// F-15 Strike Eagle III test range: Nellis AFB, Nevada (KLSV)
const NELLIS_AFB = { lng: -115.0343, lat: 36.2362, heading: 30 };
// Falcon 4.0 Korean Theater: Osan Air Base (RKSO)
const OSAN_AB = { lng: 127.0296, lat: 37.0906, heading: 355 };

export function FlightSimHUD({ mapRef, variant, onExit }: FlightSimHUDProps) {
  const isBattlehawks = variant === 'battlehawks';
  const isF15 = variant === 'f15';
  const isFalcon4 = variant === 'falcon4';
  const isJet = isF15 || isFalcon4;
  const cruiseSpeed = isFalcon4 ? 510 : isF15 ? 480 : isBattlehawks ? 185 : 115;
  const [paused, setPaused] = useState(false);
  const [heading, setHeading] = useState(360);
  const [airspeed, setAirspeed] = useState(cruiseSpeed); // knots
  const [altitude, setAltitude] = useState(isJet ? 4500 : isBattlehawks ? 2400 : 1500); // feet MSL
  const [vsi, setVsi] = useState(0); // ft/min
  const [throttle, setThrottle] = useState(isJet ? 85 : 72); // %
  const [bank, setBank] = useState(0); // degrees (-30..30)
  const [coords, setCoords] = useState({ lat: MEIGS_FIELD.lat, lng: MEIGS_FIELD.lng });

  const keysRef = useRef<Set<string>>(new Set());
  const stateRef = useRef({
    heading: 360,
    airspeed: 115,
    altitude: 1500,
    vsi: 0,
    throttle: 72,
    bank: 0,
    paused: false,
  });

  stateRef.current.paused = paused;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const c = map.getCenter();
    setCoords({ lat: c.lat, lng: c.lng });
    stateRef.current.heading = ((map.getBearing() % 360) + 360) % 360;
    setHeading(Math.round(stateRef.current.heading) || 360);

    map.easeTo({ pitch: 74, zoom: 13.8, duration: 500 });

    return () => {
      map.easeTo({ pitch: 0, bearing: 0, duration: 400 });
    };
  }, [mapRef]);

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
          s.vsi = 800;
          s.throttle = Math.min(100, s.throttle + 20 * dt);
          s.altitude = Math.min(12000, s.altitude + 800 * dt);
          s.airspeed = Math.max(75, s.airspeed - 10 * dt);
        } else if (descend) {
          s.vsi = -800;
          s.throttle = Math.max(30, s.throttle - 20 * dt);
          s.altitude = Math.max(250, s.altitude - 800 * dt);
          s.airspeed = Math.min(185, s.airspeed + 14 * dt);
        } else {
          s.vsi = 0;
          s.throttle += (72 - s.throttle) * dt;
          s.airspeed += (115 - s.airspeed) * dt;
        }

        const c = map.getCenter();
        const rad = (s.heading * Math.PI) / 180;
        const degPerSec = (s.airspeed / 115) * 0.00095;
        const dLat = Math.cos(rad) * degPerSec * dt;
        const dLng = (Math.sin(rad) * degPerSec * dt) / Math.max(0.2, Math.cos((c.lat * Math.PI) / 180));
        const zoom = Math.max(10.5, Math.min(15.5, 15.2 - (s.altitude / 12000) * 4.2));

        map.jumpTo({
          center: [c.lng + dLng, c.lat + dLat],
          bearing: s.heading,
          pitch: 74,
          zoom,
        });

        uiTick += dt;
        if (uiTick > 0.1) {
          uiTick = 0;
          setHeading(Math.round(s.heading) || 360);
          setAirspeed(Math.round(s.airspeed));
          setAltitude(Math.round(s.altitude));
          setVsi(Math.round(s.vsi));
          setThrottle(Math.round(s.throttle));
          setBank(Math.round(s.bank));
          setCoords({ lat: c.lat + dLat, lng: c.lng + dLng });
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [mapRef]);

  const jumpToLandmark = () => {
    const map = mapRef.current;
    if (!map) return;
    const target = isFalcon4
      ? OSAN_AB
      : isF15
        ? NELLIS_AFB
        : isBattlehawks
          ? MIDWAY_ATOLL
          : MEIGS_FIELD;
    stateRef.current.heading = target.heading;
    stateRef.current.altitude = isJet ? 4500 : isBattlehawks ? 1800 : 900;
    stateRef.current.airspeed = cruiseSpeed;
    stateRef.current.bank = 0;
    map.jumpTo({
      center: [target.lng, target.lat],
      bearing: target.heading,
      pitch: 74,
      zoom: isJet ? 12.8 : isBattlehawks ? 13.5 : 14.5,
    });
    setHeading(target.heading);
    setAltitude(stateRef.current.altitude);
    setAirspeed(cruiseSpeed);
    setBank(0);
    setCoords({ lat: target.lat, lng: target.lng });
  };

  const holdKey = (code: string) => ({
    onPointerDown: () => keysRef.current.add(code),
    onPointerUp: () => keysRef.current.delete(code),
    onPointerLeave: () => keysRef.current.delete(code),
  });

  return (
    <>
      <div className={`fs-sky-band ${isJet ? 'f15-sky' : isBattlehawks ? 'bh-sky' : ''}`} aria-hidden="true" />

      {isJet && (
        <div className="f15-hud-overlay" aria-hidden="true">
          <svg viewBox="0 0 240 160" width="240" height="160" shapeRendering="crispEdges">
            {/* Heading tape */}
            <line x1="60" y1="16" x2="180" y2="16" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="120" y1="12" x2="120" y2="20" stroke="#55ff55" strokeWidth="1.5" />
            {/* Pitch ladder */}
            <g transform={`rotate(${-bank} 120 82)`}>
              <line x1="82" y1="54" x2="106" y2="54" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="134" y1="54" x2="158" y2="54" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="70" y1="82" x2="104" y2="82" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="136" y1="82" x2="170" y2="82" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="82" y1="110" x2="106" y2="110" stroke="#55ff55" strokeWidth="1.5" strokeDasharray="4 3" />
              <line x1="134" y1="110" x2="158" y2="110" stroke="#55ff55" strokeWidth="1.5" strokeDasharray="4 3" />
            </g>
            {/* Velocity vector & target diamond */}
            <circle cx="120" cy="82" r="5" fill="none" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="110" y1="82" x2="115" y2="82" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="125" y1="82" x2="130" y2="82" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="120" y1="73" x2="120" y2="77" stroke="#55ff55" strokeWidth="1.5" />
            <polygon points="120,66 130,82 120,98 110,82" fill="none" stroke="#55ff55" strokeWidth="1" opacity="0.65" />
          </svg>
        </div>
      )}

      {isBattlehawks && (
        <div className="bh-gunsight" aria-hidden="true">
          <svg viewBox="0 0 120 120" width="120" height="120" shapeRendering="crispEdges">
            <circle cx="60" cy="60" r="36" fill="none" stroke="#ffff55" strokeWidth="1.5" opacity="0.8" />
            <circle cx="60" cy="60" r="14" fill="none" stroke="#ffff55" strokeWidth="1.5" opacity="0.8" />
            <line x1="60" y1="12" x2="60" y2="46" stroke="#ffff55" strokeWidth="1.5" />
            <line x1="60" y1="74" x2="60" y2="108" stroke="#ffff55" strokeWidth="1.5" />
            <line x1="12" y1="60" x2="46" y2="60" stroke="#ffff55" strokeWidth="1.5" />
            <line x1="74" y1="60" x2="108" y2="60" stroke="#ffff55" strokeWidth="1.5" />
            <rect x="59" y="59" width="2" height="2" fill="#ff5555" />
          </svg>
        </div>
      )}

      <section
        className={`fs-cockpit ${isJet ? 'f15-cockpit' : isBattlehawks ? 'bh-cockpit' : ''}`}
        aria-label={
          isFalcon4
            ? 'Falcon 4.0 Cockpit'
            : isF15
              ? 'F-15 Strike Eagle III Cockpit'
              : isBattlehawks
                ? 'Battlehawks 1942 Cockpit'
                : 'Microsoft Flight Simulator Cockpit'
        }
      >
        <div className="fs-cockpit-bar">
          <span>
            {isFalcon4
              ? 'FALCON 4.0 // F-16C FIGHTING FALCON'
              : isF15
                ? 'F-15 STRIKE EAGLE III // F-15E'
                : isBattlehawks
                  ? 'BATTLEHAWKS 1942 // SBD DAUNTLESS'
                  : 'MICROSOFT FLIGHT SIMULATOR // CESSNA 182'}
          </span>
          <span className="vga-status-hide-sm">
            {isFalcon4
              ? 'KOREA · FCR: RWS · AIM-120B · 1.0G'
              : isF15
                ? 'RDR: A/A · WPN: AIM-120 · M61 940'
                : isBattlehawks
                  ? 'PACIFIC THEATER · AMMO 600 · FUEL 88%'
                  : 'NAV1 113.90 · COM1 121.30 · WASD / ARROWS'}
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" className="btn btn-sm" onClick={jumpToLandmark}>
              {isFalcon4
                ? 'OSAN AB'
                : isF15
                  ? 'NELLIS AFB'
                  : isBattlehawks
                    ? 'MIDWAY ATOLL'
                    : 'MEIGS FIELD'}
            </button>
            <button type="button" className="btn btn-sm" onClick={onExit}>
              EXIT
            </button>
          </div>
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
            <div className="fs-gauge-label">AIRSPEED</div>
            <div className="fs-gauge-val">{airspeed} KT</div>
          </div>

          <div className="fs-gauge">
            <div className="fs-gauge-label">ALTITUDE</div>
            <div className="fs-gauge-val">{altitude} FT</div>
          </div>

          <div className="fs-gauge">
            <div className="fs-gauge-label">HEADING</div>
            <div className="fs-gauge-val">{String(heading).padStart(3, '0')}°</div>
          </div>

          <div className="fs-gauge vga-status-hide-sm">
            <div className="fs-gauge-label">VSI / THR</div>
            <div className="fs-gauge-val">
              {vsi >= 0 ? `+${vsi}` : vsi} · {throttle}%
            </div>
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
              ▲ CLB
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowDown')}>
              ▼ DSC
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
