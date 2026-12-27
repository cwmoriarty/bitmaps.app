import { useCallback, useEffect, useRef, useState } from 'react';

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
  const pressedRef = useRef<Set<string>>(new Set());
  const onKeyStateRef = useRef(onKeyState);
  onKeyStateRef.current = onKeyState;

  const releaseAll = useCallback(() => {
    for (const code of pressedRef.current) {
      onKeyStateRef.current(code, false);
    }
    pressedRef.current.clear();
  }, []);

  useEffect(() => {
    if (!visible) releaseAll();
  }, [visible, releaseAll]);

  useEffect(() => {
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    };
  }, [releaseAll]);

  const setHeld = (code: string, pressed: boolean) => {
    if (pressed) {
      if (pressedRef.current.has(code)) return;
      pressedRef.current.add(code);
      onKeyStateRef.current(code, true);
    } else if (pressedRef.current.delete(code)) {
      onKeyStateRef.current(code, false);
    }
  };

  const bindHold = (code: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic pointers
      }
      setHeld(code, true);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setHeld(code, false);
    },
    onPointerCancel: () => setHeld(code, false),
    onLostPointerCapture: () => setHeld(code, false),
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
