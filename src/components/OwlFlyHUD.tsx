import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

interface OwlFlyHUDProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  onOpenMenu?: () => void;
  onExit: () => void;
}

export function OwlFlyHUD({ mapRef, onOpenMenu, onExit }: OwlFlyHUDProps) {
  const [cockpitVisible, setCockpitVisible] = useState(true);
  const [nightMode, setNightMode] = useState(false);
  const [rightMfd, setRightMfd] = useState<'MAP' | 'SENSOR'>('MAP');
  const [afterburner, setAfterburner] = useState(false);
  const [heading, setHeading] = useState(0);
  const [speed, setSpeed] = useState(280);
  const [altitude, setAltitude] = useState(1400);
  const [throttle, setThrottle] = useState(70);
  const [fuel, setFuel] = useState(100);
  const [missiles, setMissiles] = useState(4);
  const [locked, setLocked] = useState(false);
  const [firingCannon, setFiringCannon] = useState(false);
  const [bank, setBank] = useState(0);
  const [pitchAngle, setPitchAngle] = useState(0);
  const [radarAngle, setRadarAngle] = useState(0);
  const [coords, setCoords] = useState({ lat: 40.7128, lng: -74.006 });

  const keysRef = useRef<Set<string>>(new Set());
  const stateRef = useRef({
    heading: 0,
    speed: 280,
    altitude: 1400,
    throttle: 70,
    fuel: 100,
    bank: 0,
    pitchAngle: 0,
    afterburner: false,
  });

  stateRef.current.afterburner = afterburner;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const c = map.getCenter();
    setCoords({ lat: c.lat, lng: c.lng });
    stateRef.current.heading = ((map.getBearing() % 360) + 360) % 360;
    map.jumpTo({ pitch: 76, zoom: 14.2 });
    return () => {
      map.jumpTo({ pitch: 0, bearing: 0 });
    };
  }, [mapRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Escape') {
        onExit();
        return;
      }
      if (e.code === 'F2') {
        e.preventDefault();
        setCockpitVisible((v) => !v);
        return;
      }
      if (e.code === 'KeyN') {
        setNightMode((n) => !n);
        return;
      }
      if (e.code === 'KeyM') {
        setRightMfd((m) => (m === 'MAP' ? 'SENSOR' : 'MAP'));
        return;
      }
      if (e.code === 'KeyA') {
        setAfterburner((a) => !a);
        return;
      }
      if (e.code === 'Backspace') {
        setMissiles((m) => (m > 0 ? m - 1 : 4));
        return;
      }
      if (e.code === 'Enter') {
        if (e.isComposing || e.keyCode === 229) return;
        setLocked((l) => !l);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFiringCannon(true);
      }
      keysRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setFiringCannon(false);
      keysRef.current.delete(e.code);
    };
    const onBlur = () => {
      setFiringCannon(false);
      keysRef.current.clear();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onExit]);

  useEffect(() => {
    let rafId = 0;
    let last = performance.now();
    let uiTick = 0;
    let camTick = 0;
    let pendingDLat = 0;
    let pendingDLng = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const map = mapRef.current;
      const s = stateRef.current;
      const keys = keysRef.current;

      if (map) {
        const bankLeft = keys.has('ArrowLeft');
        const bankRight = keys.has('ArrowRight');
        const rudderLeft = keys.has('KeyZ');
        const rudderRight = keys.has('KeyC');
        const noseUp = keys.has('ArrowDown');
        const noseDown = keys.has('ArrowUp');
        const thrUp = keys.has('KeyW') || keys.has('Equal');
        const thrDown = keys.has('KeyS') || keys.has('Minus');

        if (bankLeft) s.bank = Math.max(-45, s.bank - 95 * dt);
        else if (bankRight) s.bank = Math.min(45, s.bank + 95 * dt);
        else {
          s.bank *= Math.pow(0.04, dt);
          if (Math.abs(s.bank) < 0.3) s.bank = 0;
        }

        const rudderRate = rudderLeft ? -28 : rudderRight ? 28 : 0;
        s.heading = (s.heading + (s.bank * 1.3 + rudderRate) * dt + 360) % 360;

        if (thrUp) s.throttle = Math.min(100, s.throttle + 35 * dt);
        if (thrDown) s.throttle = Math.max(15, s.throttle - 35 * dt);

        const targetSpd = s.throttle * (s.afterburner ? 6.2 : 4.0);
        s.speed += (targetSpd - s.speed) * Math.min(1, dt * 1.8);

        if (noseUp) {
          s.pitchAngle = Math.min(20, s.pitchAngle + 38 * dt);
          s.altitude = Math.min(14000, s.altitude + 950 * dt);
        } else if (noseDown) {
          s.pitchAngle = Math.max(-20, s.pitchAngle - 38 * dt);
          s.altitude = Math.max(180, s.altitude - 950 * dt);
        } else {
          s.pitchAngle *= Math.pow(0.06, dt);
        }

        if (s.afterburner) {
          s.fuel = Math.max(0, s.fuel - 1.2 * dt);
        }

        const c = map.getCenter();
        const rad = (s.heading * Math.PI) / 180;
        const degPerSec = (s.speed / 280) * 0.00135;
        pendingDLat += Math.cos(rad) * degPerSec * dt;
        pendingDLng += (Math.sin(rad) * degPerSec * dt) / Math.max(0.2, Math.cos((c.lat * Math.PI) / 180));

        // Step WebGL camera at ~24 FPS synced with the quantized framebuffer
        camTick += dt;
        if (camTick >= 0.042) {
          camTick = 0;
          const nextLng = c.lng + pendingDLng;
          const nextLat = c.lat + pendingDLat;
          pendingDLat = 0;
          pendingDLng = 0;
          const zoom = Math.max(11, Math.min(16, 15.5 - (s.altitude / 14000) * 4.5));

          map.jumpTo(
            {
              center: [nextLng, nextLat],
              bearing: s.heading,
              pitch: 76,
              zoom,
            },
            { continuous: true }
          );
        }

        uiTick += dt;
        if (uiTick > 0.08) {
          uiTick = 0;
          const curCenter = map.getCenter();
          setHeading(Math.round(s.heading));
          setSpeed(Math.round(s.speed));
          setAltitude(Math.round(s.altitude));
          setThrottle(Math.round(s.throttle));
          setFuel(Math.round(s.fuel));
          setBank(Math.round(s.bank));
          setPitchAngle(Math.round(s.pitchAngle));
          setRadarAngle((a) => (a + 18) % 360);
          setCoords({ lat: curCenter.lat, lng: curCenter.lng });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mapRef]);

  const stallWarn = speed < 110;
  const horizonOffsetPx = pitchAngle * 3.0;

  const holdKey = (code: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
      keysRef.current.add(code);
    },
    onPointerUp: () => keysRef.current.delete(code),
    onPointerCancel: () => keysRef.current.delete(code),
    onLostPointerCapture: () => keysRef.current.delete(code),
  });

  return (
    <>
      {/* OWL FLY II VGA Mode 13h Banded Sky (tilts with aircraft bank & pitch) */}
      <div className="fs-sky-viewport" aria-hidden="true">
        <div
          className={`fs-sky-plane ${nightMode ? 'owl-sky-night' : 'owl-sky-day'}`}
          style={{
            transform: `translate(-50%, ${horizonOffsetPx}px) rotate(${-bank}deg)`,
          }}
        />
      </div>

      {/* Center F-15 style HUD with Speed Tape, Altitude Tape, Aiming Ring & Horizon Bar */}
      <div className="owl-hud-overlay" aria-hidden="true">
        <svg viewBox="0 0 320 170" width="320" height="170" shapeRendering="crispEdges">
          {/* Top Heading Tape */}
          <line x1="90" y1="18" x2="230" y2="18" stroke="#55ff55" strokeWidth="1.5" />
          <text x="160" y="14" fill="#55ff55" fontSize="14" textAnchor="middle" fontFamily="inherit">
            HDG {String(heading).padStart(3, '0')}
          </text>

          {/* Left Speed Tape + Red Stall Line */}
          <line x1="50" y1="30" x2="50" y2="140" stroke="#55ff55" strokeWidth="1.5" />
          <line x1="40" y1="126" x2="50" y2="126" stroke="#ff5555" strokeWidth="2" />
          <text x="45" y="88" fill={stallWarn ? '#ff5555' : '#55ff55'} fontSize="14" textAnchor="end" fontFamily="inherit">
            {speed}
          </text>

          {/* Right Altitude Tape + Red Terrain Line */}
          <line x1="270" y1="30" x2="270" y2="140" stroke="#55ff55" strokeWidth="1.5" />
          <line x1="270" y1="132" x2="280" y2="132" stroke="#ff5555" strokeWidth="2" />
          <text x="275" y="88" fill="#55ff55" fontSize="14" textAnchor="start" fontFamily="inherit">
            {altitude}
          </text>

          {/* Center Aiming Ring + Target Lock Box (Enter) + Cannon Tracers (Space) + Horizon Bar */}
          <circle
            cx="160"
            cy="85"
            r="24"
            fill="none"
            stroke={locked ? '#ffff55' : '#55ff55'}
            strokeWidth="1.5"
          />
          {locked && (
            <rect x="148" y="73" width="24" height="24" fill="none" stroke="#ff5555" strokeWidth="1.2" />
          )}
          {firingCannon && (
            <>
              <line x1="110" y1="165" x2="157" y2="87" stroke="#ffff55" strokeWidth="1.5" strokeDasharray="6 4" />
              <line x1="210" y1="165" x2="163" y2="87" stroke="#ffff55" strokeWidth="1.5" strokeDasharray="6 4" />
            </>
          )}
          <g transform={`rotate(${-bank} 160 85)`}>
            <line x1="124" y1="85" x2="148" y2="85" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="172" y1="85" x2="196" y2="85" stroke="#55ff55" strokeWidth="1.5" />
          </g>
          <rect x="159" y="84" width="2" height="2" fill="#ffff55" />
        </svg>
      </div>

      {/* Restore strip when cockpit is hidden via F2 */}
      {!cockpitVisible && (
        <div style={{ position: 'fixed', top: 10, right: 10, zIndex: 45, display: 'flex', gap: 4 }}>
          <button type="button" className="btn btn-sm" onClick={() => setCockpitVisible(true)}>
            HUD (F2)
          </button>
          {onOpenMenu && (
            <button type="button" className="btn btn-sm" onClick={onOpenMenu}>
              MENU
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={onExit}>
            ESC
          </button>
        </div>
      )}

      {/* OWL FLY II Bottom Cockpit Panel (F2 toggles) */}
      {cockpitVisible && (
        <section className="fs-cockpit owl-cockpit" aria-label="OWL FLY II Cockpit">
          <div className="fs-cockpit-bar">
            <span>OWL FLY II // WIRE CITY 86 · OSM VECTOR</span>
            <span className="vga-status-hide-sm">
              ←/→ BANK · ↑/↓ YOKE · W/S THR · A AB · N NIGHT · F2 COCKPIT · M MFD
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              {onOpenMenu && (
                <button type="button" className="btn btn-sm" onClick={onOpenMenu}>
                  MENU
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setNightMode((n) => !n)}>
                {nightMode ? 'DAY' : 'NIGHT'}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setAfterburner((a) => !a)}>
                {afterburner ? 'AB ON' : 'AB'}
              </button>
              <button type="button" className="btn btn-sm" onClick={onExit}>
                ESC
              </button>
            </div>
          </div>

          <div className="fs-instruments">
            {/* Left MFD: Circular Radar (Vipers Green / Bandits Yellow) */}
            <div className="fs-horizon" title="OWL FLY II Radar">
              <svg viewBox="0 0 72 72" width="72" height="72" shapeRendering="crispEdges">
                <rect width="72" height="72" fill="#041008" />
                <circle cx="36" cy="36" r="30" fill="none" stroke="#2d6a4f" strokeWidth="1.5" />
                <circle cx="36" cy="36" r="15" fill="none" stroke="#1e4633" strokeWidth="1" />
                <line
                  x1="36"
                  y1="36"
                  x2={36 + Math.cos((radarAngle * Math.PI) / 180) * 30}
                  y2={36 + Math.sin((radarAngle * Math.PI) / 180) * 30}
                  stroke="#55ff55"
                  strokeWidth="1.5"
                />
                {/* Vipers (green) & Bandits (yellow) */}
                <rect x="26" y="42" width="3" height="3" fill="#55ff55" />
                <rect x="44" y="46" width="3" height="3" fill="#55ff55" />
                <rect x="30" y="18" width="3" height="3" fill="#ffff55" />
                <rect x="48" y="24" width="3" height="3" fill="#ffff55" />
                <rect x="35" y="35" width="2" height="2" fill="#ffffff" />
              </svg>
            </div>

            <div className="fs-gauge">
              <div className="fs-gauge-label">SPD / THR</div>
              <div className="fs-gauge-val">
                {speed} · {throttle}%
              </div>
            </div>

            <div className="fs-gauge">
              <div className="fs-gauge-label">ALT / HDG</div>
              <div className="fs-gauge-val">
                {altitude} · {String(heading).padStart(3, '0')}°
              </div>
            </div>

            <div className="fs-gauge">
              <div className="fs-gauge-label">FUEL / MSL</div>
              <div className="fs-gauge-val">
                {fuel}% · {missiles}
              </div>
            </div>

            {/* Right MFD: Map / Sensor toggle */}
            <div className="fs-gauge vga-status-hide-sm" style={{ minWidth: 140 }}>
              <div className="fs-gauge-label">MFD: {rightMfd} (M)</div>
              <div className="fs-gauge-val">
                {rightMfd === 'MAP'
                  ? `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`
                  : 'VIPERS 13 · BANDITS 13'}
              </div>
            </div>

            {/* Touch-friendly flight controls for mobile & tablets */}
            <div className="fs-controls owl-touch-controls" aria-label="Touch flight controls">
              <button type="button" className="btn btn-sm fs-hold-btn" aria-label="Bank left" {...holdKey('ArrowLeft')}>
                ◄
              </button>
              <button type="button" className="btn btn-sm fs-hold-btn" aria-label="Bank right" {...holdKey('ArrowRight')}>
                ►
              </button>
              <button type="button" className="btn btn-sm fs-hold-btn" aria-label="Climb" {...holdKey('ArrowDown')}>
                ▲
              </button>
              <button type="button" className="btn btn-sm fs-hold-btn" aria-label="Dive" {...holdKey('ArrowUp')}>
                ▼
              </button>
              <button type="button" className="btn btn-sm fs-hold-btn" aria-label="Throttle up" {...holdKey('KeyW')}>
                THR+
              </button>
              <button type="button" className="btn btn-sm fs-hold-btn" aria-label="Throttle down" {...holdKey('KeyS')}>
                THR-
              </button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
