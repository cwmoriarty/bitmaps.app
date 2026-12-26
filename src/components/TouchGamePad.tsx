import { useState } from 'react';

interface TouchAction {
  label: string;
  code: string;
}

interface TouchGamePadProps {
  onKeyState: (code: string, pressed: boolean) => void;
  actions?: ReadonlyArray<TouchAction>;
}

/**
 * Compact touch D-pad + action buttons for 3D / isometric game modes on phones & tablets.
 * Auto-shows on coarse-pointer touch screens and can be toggled on desktop via the PAD pill.
 */
export function TouchGamePad({
  onKeyState,
  actions = [
    { label: 'FIRE', code: 'KeyE' },
    { label: 'JUMP', code: 'Space' },
  ],
}: TouchGamePadProps) {
  const [visible, setVisible] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)').matches : false
  );

  const bindHold = (code: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      onKeyState(code, true);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onKeyState(code, false);
    },
    onPointerCancel: () => onKeyState(code, false),
  });

  return (
    <>
      <button
        type="button"
        className={`touch-pad-toggle${visible ? ' active' : ''}`}
        onClick={() => setVisible((v) => !v)}
        aria-label="Toggle touch gamepad"
      >
        PAD
      </button>

      {visible && (
        <div className="touch-gamepad" aria-label="Touch controls">
          <div className="touch-dpad">
            <button type="button" className="touch-key tk-up" aria-label="Forward" {...bindHold('KeyW')}>
              ▲
            </button>
            <button type="button" className="touch-key tk-left" aria-label="Left" {...bindHold('KeyA')}>
              ◀
            </button>
            <button type="button" className="touch-key tk-down" aria-label="Backward" {...bindHold('KeyS')}>
              ▼
            </button>
            <button type="button" className="touch-key tk-right" aria-label="Right" {...bindHold('KeyD')}>
              ▶
            </button>
          </div>

          <div className="touch-actions">
            {actions.map((act) => (
              <button
                key={act.code}
                type="button"
                className="touch-act-btn"
                {...bindHold(act.code)}
              >
                {act.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
