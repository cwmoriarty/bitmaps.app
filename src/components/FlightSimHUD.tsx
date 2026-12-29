import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

interface FlightSimHUDProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  variant: 'msfs' | 'battlehawks' | 'f15' | 'falcon4';
  onOpenMenu?: () => void;
  onExit: () => void;
}

// MSFS 4.0 (1989): Meigs Field Runway 36 threshold, Chicago (KCGX)
const MEIGS_FIELD = { lng: -87.6079, lat: 41.8525, heading: 0 };
// Battlehawks 1942 (1988): Midway Atoll
const MIDWAY_ATOLL = { lng: -177.3735, lat: 28.2072, heading: 270 };
// F-15 Strike Eagle III (1992): Nellis AFB, Nevada (KLSV)
const NELLIS_AFB = { lng: -115.0343, lat: 36.2362, heading: 30 };
// Falcon 4.0 (1998): Osan Air Base, Korea (RKSO)
const OSAN_AB = { lng: 127.0296, lat: 37.0906, heading: 355 };

interface AircraftSpec {
  cruiseKt: number;
  minKt: number;
  maxKt: number;
  startAlt: number;
  maxAlt: number;
  climbRate: number;
  defaultThr: number;
}

const SPECS: Record<FlightSimHUDProps['variant'], AircraftSpec> = {
  msfs: { cruiseKt: 115, minKt: 55, maxKt: 175, startAlt: 1200, maxAlt: 12000, climbRate: 750, defaultThr: 72 },
  battlehawks: { cruiseKt: 190, minKt: 75, maxKt: 295, startAlt: 2200, maxAlt: 15000, climbRate: 1400, defaultThr: 78 },
  f15: { cruiseKt: 480, minKt: 145, maxKt: 920, startAlt: 4500, maxAlt: 32000, climbRate: 4200, defaultThr: 84 },
  falcon4: { cruiseKt: 510, minKt: 140, maxKt: 890, startAlt: 4800, maxAlt: 35000, climbRate: 4600, defaultThr: 86 },
};

function AnalogDial({
  label,
  valueText,
  angleDeg,
  darkFace = true,
}: {
  label: string;
  valueText: string;
  angleDeg: number;
  darkFace?: boolean;
}) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const nx = 33 + Math.cos(rad) * 21;
  const ny = 33 + Math.sin(rad) * 21;
  return (
    <div className="fs-analog-dial" title={`${label}: ${valueText}`}>
      <svg viewBox="0 0 66 66" width="66" height="66" shapeRendering="crispEdges">
        <rect width="66" height="66" fill={darkFace ? '#111412' : '#7a7a7a'} />
        <circle
          cx="33"
          cy="33"
          r="28"
          fill="#0a0c0b"
          stroke={darkFace ? '#8f8465' : '#dcdcdc'}
          strokeWidth="2"
        />
        {/* Cardinal tick marks */}
        <line x1="33" y1="7" x2="33" y2="12" stroke="#ffffff" strokeWidth="1.5" />
        <line x1="59" y1="33" x2="54" y2="33" stroke="#ffffff" strokeWidth="1.5" />
        <line x1="33" y1="59" x2="33" y2="54" stroke="#ffffff" strokeWidth="1.5" />
        <line x1="7" y1="33" x2="12" y2="33" stroke="#ffffff" strokeWidth="1.5" />
        {/* Needle */}
        <line x1="33" y1="33" x2={nx} y2={ny} stroke="#ffff55" strokeWidth="2" />
        <rect x="31" y="31" width="4" height="4" fill="#ffffff" />
        <text x="33" y="24" fill="#aaaaaa" fontSize="7" textAnchor="middle" fontFamily="inherit">
          {label}
        </text>
        <text x="33" y="48" fill="#55ff55" fontSize="8" textAnchor="middle" fontFamily="inherit">
          {valueText}
        </text>
      </svg>
    </div>
  );
}

export function FlightSimHUD({ mapRef, variant, onOpenMenu, onExit }: FlightSimHUDProps) {
  const spec = SPECS[variant];
  const isMsfs = variant === 'msfs';
  const isBattlehawks = variant === 'battlehawks';
  const isF15 = variant === 'f15';
  const isFalcon4 = variant === 'falcon4';
  const isJet = isF15 || isFalcon4;

  const [paused, setPaused] = useState(false);
  const [heading, setHeading] = useState(360);
  const [airspeed, setAirspeed] = useState(spec.cruiseKt);
  const [altitude, setAltitude] = useState(spec.startAlt);
  const [vsi, setVsi] = useState(0);
  const [throttle, setThrottle] = useState(spec.defaultThr);
  const [bank, setBank] = useState(0);
  const [pitchAngle, setPitchAngle] = useState(0); // nose pitch (-20..20 deg)
  const [gLoad, setGLoad] = useState(1.0);
  const [coords, setCoords] = useState({ lat: MEIGS_FIELD.lat, lng: MEIGS_FIELD.lng });

  const keysRef = useRef<Set<string>>(new Set());
  const stateRef = useRef({
    heading: 360,
    airspeed: spec.cruiseKt,
    altitude: spec.startAlt,
    vsi: 0,
    throttle: spec.defaultThr,
    bank: 0,
    pitchAngle: 0,
    paused: false,
  });

  stateRef.current.paused = paused;

  // Reset aircraft performance parameters cleanly when switching between MSFS / Battlehawks / F-15 / Falcon 4.0
  useEffect(() => {
    const next = SPECS[variant];
    stateRef.current.airspeed = next.cruiseKt;
    stateRef.current.altitude = next.startAlt;
    stateRef.current.throttle = next.defaultThr;
    stateRef.current.bank = 0;
    stateRef.current.pitchAngle = 0;
    setAirspeed(next.cruiseKt);
    setAltitude(next.startAlt);
    setThrottle(next.defaultThr);
    setBank(0);
    setPitchAngle(0);
  }, [variant]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const c = map.getCenter();
    setCoords({ lat: c.lat, lng: c.lng });
    stateRef.current.heading = ((map.getBearing() % 360) + 360) % 360;
    setHeading(Math.round(stateRef.current.heading) || 360);

    map.jumpTo({ pitch: 75, zoom: 13.8 });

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
    const onBlur = () => {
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
    let lastTime = performance.now();
    let uiTick = 0;
    let camTick = 0;
    let pendingDLat = 0;
    let pendingDLng = 0;

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const map = mapRef.current;
      const s = stateRef.current;
      const keys = keysRef.current;
      const curSpec = SPECS[variant];

      if (map && !s.paused) {
        const turnLeft = keys.has('ArrowLeft') || keys.has('KeyA');
        const turnRight = keys.has('ArrowRight') || keys.has('KeyD');
        // Authentic flight-yoke pitch: Down Arrow / S pulls back (climb); Up Arrow / W pushes forward (dive)
        const pullUp = keys.has('ArrowDown') || keys.has('KeyS');
        const pushDown = keys.has('ArrowUp') || keys.has('KeyW');
        const thrUp = keys.has('Equal') || keys.has('KeyE');
        const thrDown = keys.has('Minus') || keys.has('KeyQ');

        const maxBank = isJet ? 42 : 30;
        if (turnLeft) {
          s.bank = Math.max(-maxBank, s.bank - 85 * dt);
        } else if (turnRight) {
          s.bank = Math.min(maxBank, s.bank + 85 * dt);
        } else {
          s.bank *= Math.pow(0.05, dt);
          if (Math.abs(s.bank) < 0.3) s.bank = 0;
        }

        s.heading = (s.heading + s.bank * 1.45 * dt + 360) % 360;

        if (thrUp) s.throttle = Math.min(100, s.throttle + 25 * dt);
        if (thrDown) s.throttle = Math.max(25, s.throttle - 25 * dt);

        if (pullUp) {
          s.pitchAngle = Math.min(18, s.pitchAngle + 36 * dt);
          s.vsi = curSpec.climbRate;
          s.altitude = Math.min(curSpec.maxAlt, s.altitude + curSpec.climbRate * dt);
          s.airspeed = Math.max(curSpec.minKt, s.airspeed - (isJet ? 28 : 12) * dt);
        } else if (pushDown) {
          s.pitchAngle = Math.max(-18, s.pitchAngle - 36 * dt);
          s.vsi = -curSpec.climbRate;
          s.altitude = Math.max(200, s.altitude - curSpec.climbRate * dt);
          s.airspeed = Math.min(curSpec.maxKt, s.airspeed + (isJet ? 42 : 16) * dt);
        } else {
          s.pitchAngle *= Math.pow(0.06, dt);
          if (Math.abs(s.pitchAngle) < 0.2) s.pitchAngle = 0;
          s.vsi = 0;
          const targetKt = (s.throttle / curSpec.defaultThr) * curSpec.cruiseKt;
          s.airspeed += (Math.min(curSpec.maxKt, Math.max(curSpec.minKt, targetKt)) - s.airspeed) * dt;
        }

        const c = map.getCenter();
        const rad = (s.heading * Math.PI) / 180;
        const degPerSec = (s.airspeed / 150) * 0.00105;
        pendingDLat += Math.cos(rad) * degPerSec * dt;
        pendingDLng += (Math.sin(rad) * degPerSec * dt) / Math.max(0.2, Math.cos((c.lat * Math.PI) / 180));

        // Step WebGL camera at ~24 FPS synced with the quantized framebuffer (avoids 60fps wasted GPU frames)
        camTick += dt;
        if (camTick >= 0.042) {
          camTick = 0;
          const nextLng = c.lng + pendingDLng;
          const nextLat = c.lat + pendingDLat;
          pendingDLat = 0;
          pendingDLng = 0;
          const zoom = Math.max(10.2, Math.min(15.6, 15.3 - (s.altitude / curSpec.maxAlt) * 4.4));
          const camPitch = Math.max(58, Math.min(82, 74 + s.pitchAngle * 0.45));

          map.jumpTo(
            {
              center: [nextLng, nextLat],
              bearing: s.heading,
              pitch: camPitch,
              zoom,
            },
            { continuous: true }
          );
        }

        uiTick += dt;
        if (uiTick > 0.08) {
          uiTick = 0;
          const curCenter = map.getCenter();
          const g = 1 / Math.max(0.35, Math.cos((s.bank * Math.PI) / 180)) + (pullUp ? 1.2 : 0);
          setHeading(Math.round(s.heading) || 360);
          setAirspeed(Math.round(s.airspeed));
          setAltitude(Math.round(s.altitude));
          setVsi(Math.round(s.vsi));
          setThrottle(Math.round(s.throttle));
          setBank(Math.round(s.bank));
          setPitchAngle(Math.round(s.pitchAngle));
          setGLoad(Number(g.toFixed(1)));
          setCoords({ lat: curCenter.lat, lng: curCenter.lng });
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [mapRef, variant, isJet]);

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
    stateRef.current.altitude = isJet ? 4500 : isBattlehawks ? 1800 : 750;
    stateRef.current.airspeed = spec.cruiseKt;
    stateRef.current.bank = 0;
    stateRef.current.pitchAngle = 0;
    map.jumpTo({
      center: [target.lng, target.lat],
      bearing: target.heading,
      pitch: 75,
      zoom: isJet ? 12.8 : isBattlehawks ? 13.5 : 14.8,
    });
    setHeading(target.heading || 360);
    setAltitude(stateRef.current.altitude);
    setAirspeed(spec.cruiseKt);
    setBank(0);
    setPitchAngle(0);
    setCoords({ lat: target.lat, lng: target.lng });
  };

  const holdKey = (code: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors
      }
      keysRef.current.add(code);
    },
    onPointerUp: () => keysRef.current.delete(code),
    onPointerCancel: () => keysRef.current.delete(code),
    onLostPointerCapture: () => keysRef.current.delete(code),
  });

  // Horizon sky plane tilts with -bank and shifts vertically with pitchAngle
  const horizonOffsetPx = pitchAngle * 3.2;
  const mach = (airspeed / 661).toFixed(2);

  return (
    <>
      {/* Period-authentic solid/banded horizon sky plane synced to aircraft roll & pitch */}
      <div className="fs-sky-viewport" aria-hidden="true">
        <div
          className={`fs-sky-plane ${isJet ? 'f15-sky' : isBattlehawks ? 'bh-sky' : 'msfs-sky'}`}
          style={{
            transform: `translate(-50%, ${horizonOffsetPx}px) rotate(${-bank}deg)`,
          }}
        />
      </div>

      {/* Battlehawks 1942 WWII riveted canopy frame & reflex gunsight */}
      {isBattlehawks && (
        <>
          <div className="bh-canopy-frame" aria-hidden="true">
            <svg viewBox="0 0 320 200" preserveAspectRatio="none" width="100%" height="100%" shapeRendering="crispEdges">
              <path d="M0 0h320v12H0z M0 0h12v200H0z M308 0h12v200h-12z" fill="#2b2e22" />
              <path d="M56 12L20 200h10L66 12z M264 12l36 188h-10L254 12z" fill="#363a2b" />
              <rect x="156" y="0" width="8" height="26" fill="#2b2e22" />
            </svg>
          </div>
          <div className="bh-gunsight" aria-hidden="true">
            <svg viewBox="0 0 120 120" width="120" height="120" shapeRendering="crispEdges">
              <circle cx="60" cy="60" r="34" fill="none" stroke="#ffff55" strokeWidth="1.5" />
              <circle cx="60" cy="60" r="12" fill="none" stroke="#ffff55" strokeWidth="1.5" />
              <line x1="60" y1="14" x2="60" y2="46" stroke="#ffff55" strokeWidth="1.5" />
              <line x1="60" y1="74" x2="60" y2="106" stroke="#ffff55" strokeWidth="1.5" />
              <line x1="14" y1="60" x2="46" y2="60" stroke="#ffff55" strokeWidth="1.5" />
              <line x1="74" y1="60" x2="106" y2="60" stroke="#ffff55" strokeWidth="1.5" />
              <rect x="59" y="59" width="2" height="2" fill="#ff5555" />
            </svg>
          </div>
        </>
      )}

      {/* F-15 Strike Eagle III (1992) green HUD (no Gaussian blur) */}
      {isF15 && (
        <div className="f15-hud-overlay" aria-hidden="true">
          <svg viewBox="0 0 260 170" width="260" height="170" shapeRendering="crispEdges">
            <line x1="65" y1="16" x2="195" y2="16" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="130" y1="12" x2="130" y2="20" stroke="#55ff55" strokeWidth="1.5" />
            <g transform={`translate(0 ${pitchAngle * 1.6}) rotate(${-bank} 130 85)`}>
              <line x1="88" y1="56" x2="114" y2="56" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="146" y1="56" x2="172" y2="56" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="74" y1="85" x2="112" y2="85" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="148" y1="85" x2="186" y2="85" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="88" y1="114" x2="114" y2="114" stroke="#55ff55" strokeWidth="1.5" strokeDasharray="4 3" />
              <line x1="146" y1="114" x2="172" y2="114" stroke="#55ff55" strokeWidth="1.5" strokeDasharray="4 3" />
            </g>
            {/* W-shaped F-15 waterline & target designator box */}
            <path d="M116 85h8l3 4 3-4 3 4 3-4h8" fill="none" stroke="#55ff55" strokeWidth="1.5" />
            <rect x="122" y="42" width="16" height="16" fill="none" stroke="#55ff55" strokeWidth="1" />
          </svg>
        </div>
      )}

      {/* Falcon 4.0 (1998) F-16C Block 50 HUD: boxed IAS/ALT caret scales, FPM, Mach & G-load */}
      {isFalcon4 && (
        <div className="f15-hud-overlay" aria-hidden="true">
          <svg viewBox="0 0 340 190" width="340" height="190" shapeRendering="crispEdges">
            {/* Heading tape at bottom-center (F-16 style) */}
            <line x1="115" y1="158" x2="225" y2="158" stroke="#55ff55" strokeWidth="1.5" />
            <rect x="150" y="161" width="40" height="18" fill="none" stroke="#55ff55" strokeWidth="1" />
            <text x="170" y="175" fill="#55ff55" fontSize="14" textAnchor="middle" fontFamily="inherit">
              {String(heading).padStart(3, '0')}
            </text>

            {/* Left boxed IAS scale */}
            <line x1="58" y1="38" x2="58" y2="138" stroke="#55ff55" strokeWidth="1.5" />
            <rect x="6" y="78" width="48" height="19" fill="#041208" stroke="#55ff55" strokeWidth="1.2" />
            <text x="50" y="92" fill="#55ff55" fontSize="14" textAnchor="end" fontFamily="inherit">
              {airspeed}
            </text>

            {/* Right boxed ALT scale */}
            <line x1="282" y1="38" x2="282" y2="138" stroke="#55ff55" strokeWidth="1.5" />
            <rect x="286" y="78" width="50" height="19" fill="#041208" stroke="#55ff55" strokeWidth="1.2" />
            <text x="332" y="92" fill="#55ff55" fontSize="14" textAnchor="end" fontFamily="inherit">
              {altitude}
            </text>

            {/* G-load & Mach readouts */}
            <text x="10" y="30" fill="#55ff55" fontSize="14" fontFamily="inherit">
              {gLoad.toFixed(1)}G
            </text>
            <text x="10" y="156" fill="#55ff55" fontSize="14" fontFamily="inherit">
              M {mach}
            </text>

            {/* Banking pitch ladder */}
            <g transform={`translate(0 ${pitchAngle * 1.6}) rotate(${-bank} 170 88)`}>
              <line x1="128" y1="58" x2="154" y2="58" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="186" y1="58" x2="212" y2="58" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="112" y1="88" x2="152" y2="88" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="188" y1="88" x2="228" y2="88" stroke="#55ff55" strokeWidth="1.5" />
              <line x1="128" y1="118" x2="154" y2="118" stroke="#55ff55" strokeWidth="1.5" strokeDasharray="3 3" />
              <line x1="186" y1="118" x2="212" y2="118" stroke="#55ff55" strokeWidth="1.5" strokeDasharray="3 3" />
            </g>

            {/* F-16 Flight Path Marker (circle with wings & tail) */}
            <circle cx="170" cy="88" r="5" fill="none" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="157" y1="88" x2="165" y2="88" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="175" y1="88" x2="183" y2="88" stroke="#55ff55" strokeWidth="1.5" />
            <line x1="170" y1="78" x2="170" y2="83" stroke="#55ff55" strokeWidth="1.5" />
          </svg>
        </div>
      )}

      <section
        className={`fs-cockpit ${
          isMsfs ? 'msfs-cockpit' : isJet ? 'f15-cockpit' : 'bh-cockpit'
        }`}
        aria-label={
          isFalcon4
            ? 'Viper Sim 98 Cockpit'
            : isF15
              ? 'Strike Jet 92 Cockpit'
              : isBattlehawks
                ? 'Pacific 1942 Cockpit'
                : 'Prop Flight 89 Cockpit'
        }
      >
        <div className="fs-cockpit-bar">
          <span>
            {isFalcon4
              ? 'VIPER SIM 98 // F-16C BLOCK 50'
              : isF15
                ? 'STRIKE JET 92 // F-15E'
                : isBattlehawks
                  ? 'PACIFIC 1942 // DIVE BOMBER'
                  : 'PROP FLIGHT 89 // SINGLE PROP'}
          </span>
          <span className="vga-status-hide-sm">
            {isFalcon4
              ? `KOREA · FCR: RWS · AIM-120B · ${gLoad.toFixed(1)}G`
              : isF15
                ? 'DESERT STORM · AIM-7M / AIM-9M / GBU-10'
                : isBattlehawks
                  ? 'MIDWAY 1942 · .50 CAL 360 · DIVE BRAKE'
                  : 'NAV1 113.90 · COM1 121.30 · ↑/↓ YOKE · E/Q THR'}
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            {onOpenMenu && (
              <button type="button" className="btn btn-sm" onClick={onOpenMenu}>
                MENU
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={jumpToLandmark}>
              {isFalcon4
                ? 'OSAN AB'
                : isF15
                  ? 'NELLIS AFB'
                  : isBattlehawks
                    ? 'MIDWAY ATOLL'
                    : 'MEIGS RWY 36'}
            </button>
            <button type="button" className="btn btn-sm" onClick={onExit}>
              EXIT
            </button>
          </div>
        </div>

        <div className="fs-instruments">
          {/* MSFS 4.0 & Battlehawks 1942: Round Analog Steam Gauges */}
          {(isMsfs || isBattlehawks) && (
            <>
              <AnalogDial
                label="IAS"
                valueText={`${airspeed}`}
                angleDeg={(airspeed / spec.maxKt) * 270 - 135}
                darkFace={isBattlehawks}
              />

              {/* Artificial Horizon */}
              <div className="fs-horizon" title="Attitude Indicator">
                <svg viewBox="0 0 80 80" width="80" height="80" shapeRendering="crispEdges">
                  <g transform={`translate(0 ${pitchAngle * 1.1}) rotate(${-bank} 40 40)`}>
                    <rect x="-30" y="-40" width="140" height="80" fill="#0055aa" />
                    <rect x="-30" y="40" width="140" height="80" fill="#7a4e24" />
                    <line x1="-30" y1="40" x2="110" y2="40" stroke="#ffffff" strokeWidth="2" />
                  </g>
                  <line x1="18" y1="40" x2="34" y2="40" stroke="#ffff55" strokeWidth="2" />
                  <line x1="46" y1="40" x2="62" y2="40" stroke="#ffff55" strokeWidth="2" />
                  <rect x="38" y="38" width="4" height="4" fill="#ffff55" />
                </svg>
              </div>

              <AnalogDial
                label="ALT"
                valueText={`${altitude}`}
                angleDeg={((altitude % 1000) / 1000) * 360}
                darkFace={isBattlehawks}
              />

              <AnalogDial
                label="HDG"
                valueText={`${String(heading).padStart(3, '0')}°`}
                angleDeg={heading}
                darkFace={isBattlehawks}
              />

              <AnalogDial
                label="VSI"
                valueText={vsi >= 0 ? `+${vsi}` : `${vsi}`}
                angleDeg={(vsi / spec.climbRate) * 80}
                darkFace={isBattlehawks}
              />
            </>
          )}

          {/* F-15 SE III & Falcon 4.0: CRT MFDs + Up-Front / DED Avionics */}
          {isJet && (
            <>
              <div className="fs-horizon" title={isFalcon4 ? 'FCR Radar MFD' : 'TEWS Threat MFD'}>
                <svg viewBox="0 0 72 72" width="72" height="72" shapeRendering="crispEdges">
                  <rect width="72" height="72" fill="#041208" />
                  <circle cx="36" cy="36" r="28" fill="none" stroke="#00aa00" strokeWidth="1" />
                  <line x1="36" y1="8" x2="36" y2="64" stroke="#005500" strokeWidth="1" />
                  <line x1="8" y1="36" x2="64" y2="36" stroke="#005500" strokeWidth="1" />
                  <rect x="24" y="18" width="4" height="4" fill="#55ff55" />
                  <rect x="46" y="26" width="4" height="4" fill="#ffff55" />
                  <text x="6" y="11" fill="#55ff55" fontSize="7" fontFamily="inherit">
                    {isFalcon4 ? 'FCR' : 'TEWS'}
                  </text>
                </svg>
              </div>

              {isFalcon4 && (
                <div className="fs-gauge falcon-ded" title="F-16 Data Entry Display">
                  <div className="fs-gauge-label" style={{ color: '#cc8800' }}>
                    DED // CNI
                  </div>
                  <div className="fs-gauge-val" style={{ color: '#ffaa00' }}>
                    UHF 305.00 · STPT 1
                  </div>
                </div>
              )}

              <div className="fs-gauge">
                <div className="fs-gauge-label">IAS / MACH</div>
                <div className="fs-gauge-val">
                  {airspeed} KT · M{mach}
                </div>
              </div>

              <div className="fs-gauge">
                <div className="fs-gauge-label">ALT / HDG</div>
                <div className="fs-gauge-val">
                  {altitude} · {String(heading).padStart(3, '0')}°
                </div>
              </div>

              <div className="fs-gauge vga-status-hide-sm">
                <div className="fs-gauge-label">THR / VSI</div>
                <div className="fs-gauge-val">
                  {throttle}% · {vsi >= 0 ? `+${vsi}` : vsi}
                </div>
              </div>
            </>
          )}

          <div className="fs-gauge vga-status-hide-sm">
            <div className="fs-gauge-label">POS</div>
            <div className="fs-gauge-val">
              {coords.lat.toFixed(3)}, {coords.lng.toFixed(3)}
            </div>
          </div>

          <div className="fs-controls">
            <button type="button" className="btn btn-sm" {...holdKey('ArrowLeft')}>
              ◀ BANK
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowRight')}>
              BANK ▶
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowDown')} title="Pull back on yoke (Climb)">
              ▼ PULL UP
            </button>
            <button type="button" className="btn btn-sm" {...holdKey('ArrowUp')} title="Push forward on yoke (Dive)">
              ▲ PUSH DN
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
