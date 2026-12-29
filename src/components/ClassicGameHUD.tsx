import type { LngLat, MapStylePreset } from '../types/map';

interface ClassicGameHUDProps {
  preset: MapStylePreset;
  center: LngLat;
  zoom: number;
  bearing: number;
  activeLabel?: string | null;
}

function formatCoord(v: number, pos: string, neg: string): string {
  return `${Math.abs(v).toFixed(2)}${v >= 0 ? pos : neg}`;
}

export function ClassicGameHUD({
  preset,
  center,
  zoom,
  bearing,
  activeLabel,
}: ClassicGameHUDProps) {
  const hdg = ((Math.round(bearing) % 360) + 360) % 360;
  const zoneTag = (activeLabel?.split(',')[0] || `${formatCoord(center.lat, 'N', 'S')} ${formatCoord(center.lng, 'E', 'W')}`)
    .toUpperCase()
    .slice(0, 22);
  const score = Math.round(Math.abs(center.lat * 1000) + Math.abs(center.lng * 1000)) % 999900;
  const zLevel = Math.max(1, Math.round(zoom));

  if (preset === 'marioworld') {
    return (
      <div className="cg-hud cg-marioworld" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-smw-bar">
          <span className="cg-smw-world">WORLD {Math.max(1, (zLevel % 7) + 1)}</span>
          <span>×05</span>
          <span className="cg-gold">◎{String((zLevel * 7) % 100).padStart(2, '0')}</span>
          <span className="cg-smw-star">★{String((zLevel * 3) % 96).padStart(2, '0')}</span>
          <span>{String(score).padStart(6, '0')}</span>
        </div>
      </div>
    );
  }

  if (preset === 'sonic3d') {
    return (
      <div className="cg-hud cg-sonic3d" aria-hidden="true">
        <div className="cg-panel cg-top-right">
          <span className="cg-gold">SCORE</span> <span>{String(score).padStart(6, '0')}</span>
          <span className="cg-gold">RINGS</span> <span>{String((zLevel * 7) % 100).padStart(2, '0')}</span>
          <span className="cg-gold">ZONE</span> <span>ACT {Math.max(1, (zLevel % 3) + 1)}</span>
        </div>
      </div>
    );
  }

  if (preset === 'diablo') {
    return (
      <div className="cg-hud cg-diablo" aria-hidden="true">
        <div className="cg-diablo-bar">
          <div className="cg-orb cg-orb-life" title="Life">
            <span>LIFE</span>
          </div>
          <div className="cg-diablo-center">
            <div className="cg-diablo-slots">
              <span>[1]</span>
              <span>[2]</span>
              <span>[3]</span>
              <span>[4]</span>
            </div>
            <div className="cg-diablo-area">{zoneTag} · LVL {zLevel}</div>
          </div>
          <div className="cg-orb cg-orb-mana" title="Mana">
            <span>MANA</span>
          </div>
        </div>
      </div>
    );
  }

  if (preset === 'zelda') {
    return (
      <div className="cg-hud cg-zelda" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-zelda-bar">
          <span className="cg-zelda-magic" title="Magic" />
          <span className="cg-zelda-hearts">♥♥♥♥♥♥♥</span>
          <span className="cg-gold">♦ {String(zLevel * 25).padStart(3, '0')}</span>
          <span>HDG {String(hdg).padStart(3, '0')}°</span>
        </div>
      </div>
    );
  }

  if (preset === 'pokemongba') {
    return (
      <div className="cg-hud cg-pokemongba" aria-hidden="true">
        <div className="cg-gba-plate cg-top-right">
          <span className="cg-gba-badge">TOWN MAP</span>
          <span>{zoneTag}</span>
        </div>
      </div>
    );
  }

  if (preset === 'starcraft') {
    return (
      <div className="cg-hud cg-starcraft" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-sc-res">
          <span className="cg-cyan">◆ {1250 + zLevel * 50}</span>
          <span className="cg-green">▲ {420 + hdg}</span>
          <span>{zLevel * 6}/200</span>
        </div>
      </div>
    );
  }

  if (preset === 'aoe2') {
    return (
      <div className="cg-hud cg-aoe2" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-aoe-bar">
          <span>W:640</span>
          <span>F:820</span>
          <span className="cg-gold">G:510</span>
          <span>S:290</span>
          <span className="cg-aoe-age">IMPERIAL AGE</span>
        </div>
      </div>
    );
  }

  if (preset === 'civ2') {
    return (
      <div className="cg-hud cg-civ2" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-civ-bar">
          <span>1996 AD</span>
          <span className="cg-gold">{1480 + zLevel * 40} GOLD</span>
          <span>Z{zLevel}</span>
        </div>
      </div>
    );
  }

  if (preset === 'fallout') {
    return (
      <div className="cg-hud cg-fallout" aria-hidden="true">
        <div className="cg-pip-bar">
          <span>HP 098/100</span>
          <span>AP 09/09</span>
          <span>SECTOR {zoneTag}</span>
          {activeLabel && (
            <span>{formatCoord(center.lat, 'N', 'S')} {formatCoord(center.lng, 'E', 'W')}</span>
          )}
        </div>
      </div>
    );
  }

  if (preset === 'gta2') {
    return (
      <div className="cg-hud cg-gta2" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-gta-bar">
          <span className="cg-gold">${String(score * 10).padStart(7, '0')}</span>
          <span className="cg-gta-mult">×{Math.max(1, zLevel % 6)}</span>
        </div>
      </div>
    );
  }

  if (preset === 'cnc') {
    return (
      <div className="cg-hud cg-cnc" aria-hidden="true">
        <div className="cg-panel cg-top-right cg-cnc-bar">
          <span className="cg-gold">CREDITS {5000 + zLevel * 250}</span>
          <span className="cg-green">PWR OK</span>
          <span>RADAR ON</span>
        </div>
      </div>
    );
  }

  if (preset === 'rct') {
    return (
      <div className="cg-hud cg-rct" aria-hidden="true">
        <div className="cg-rct-bar">
          <span className="cg-gold">$14,280</span>
          <span>GUESTS {420 + zLevel * 38}</span>
          <span className="cg-green">RATING 842</span>
          <span>{zoneTag}</span>
        </div>
      </div>
    );
  }

  // mgs — Soliton-style tactical radar status
  return (
    <div className="cg-hud cg-mgs" aria-hidden="true">
      <div className="cg-panel cg-top-right cg-mgs-bar">
        <span className="cg-mgs-status">NORMAL</span>
        <span>HDG {String(hdg).padStart(3, '0')}°</span>
        <span>{formatCoord(center.lat, 'N', 'S')} {formatCoord(center.lng, 'E', 'W')}</span>
      </div>
    </div>
  );
}
