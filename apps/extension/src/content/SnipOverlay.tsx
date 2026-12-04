import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { rectFromPoints, type Rect } from './geometry';

/** Drags smaller than this are treated as a click (cancel), not a snip. */
const MIN_SIZE = 8;

interface SnipOverlayProps {
  onComplete: (rect: Rect) => void;
  onCancel: () => void;
}

/** Full-viewport crosshair overlay: drag to select an area, Esc or right-click to cancel. */
export function SnipOverlay({ onComplete, onCancel }: SnipOverlayProps) {
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    overlayRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = { x: e.clientX, y: e.clientY };
    setStart(point);
    setRect({ ...point, width: 0, height: 0 });
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!start) return;
    setRect(rectFromPoints(start, { x: e.clientX, y: e.clientY }, viewport()));
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!start) return;
    const final = rectFromPoints(start, { x: e.clientX, y: e.clientY }, viewport());
    setStart(null);
    if (final.width < MIN_SIZE || final.height < MIN_SIZE) {
      onCancel();
      return;
    }
    onComplete(final);
  };

  return (
    <div
      ref={overlayRef}
      className={rect ? 'snip-overlay dragging' : 'snip-overlay'}
      tabIndex={-1}
      role="application"
      aria-label="Drag to select an area to Glimpse. Press Escape to cancel."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      {!rect && (
        <div className="snip-hint">
          Drag to select an area <kbd>Esc</kbd> to cancel
        </div>
      )}
      {rect && (
        <div
          className="snip-rect"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        >
          {rect.width >= 40 && (
            <span className="snip-size">
              {Math.round(rect.width)} × {Math.round(rect.height)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
