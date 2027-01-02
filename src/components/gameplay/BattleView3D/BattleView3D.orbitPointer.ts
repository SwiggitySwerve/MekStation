/**
 * Pointer lifecycle for the 3D orbit camera, kept free of three so it can be
 * tested on its own. A press starts a gesture; moves past a small threshold are
 * a drag; release ends it. The left button and one finger turn the board, the
 * right button and two fingers slide it, and two fingers also zoom. A cancelled
 * pointer (touch interrupted, browser took over the gesture) or lost pointer
 * capture ends it the same way, so the camera never keeps orbiting after the
 * finger or button is gone.
 */

const DRAG_THRESHOLD_PX = 3;

export interface OrbitPointerHandlers {
  /** Pointer moved by (dx, dy) px during a drag that turns the board. */
  readonly onDrag: (dx: number, dy: number) => void;
  /** The same for a drag that slides it. */
  readonly onPan?: (dx: number, dy: number) => void;
  /** Two fingers now lie this many times as far apart as before. */
  readonly onPinch?: (factor: number) => void;
  /** The gesture ended; `dragged` is false for a click and for a slide. */
  readonly onRelease: (dragged: boolean) => void;
}

export function attachOrbitPointer(
  el: HTMLElement,
  win: Window,
  { onDrag, onRelease, onPan, onPinch }: OrbitPointerHandlers,
): () => void {
  let start: { x: number; y: number } | null = null;
  let last: { x: number; y: number } | null = null;
  let dragging = false;
  let sliding = false;
  // Fingers on the board, by pointer. The first two carry it.
  const fingers = new Map<number, { x: number; y: number }>();
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  };
  const down = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 2) return;
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        // What one finger had turned settles first.
        if (fingers.size === 2) end();
        return;
      }
    }
    sliding = e.button === 2;
    start = { x: e.clientX, y: e.clientY };
    last = start;
    dragging = false;
  };
  const move = (e: PointerEvent): void => {
    if (fingers.size > 1) {
      if (!fingers.has(e.pointerId)) return;
      const before = spread();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const now = spread();
      onPinch?.(now.apart / before.apart);
      onPan?.(now.x - before.x, now.y - before.y);
      return;
    }
    if (!start || !last) return;
    if (
      !dragging &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD_PX
    ) {
      return;
    }
    dragging = true;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    if (sliding) onPan?.(dx, dy);
    else onDrag(dx, dy);
  };
  const end = (): void => {
    if (!start) return;
    const dragged = dragging && !sliding;
    start = null;
    last = null;
    dragging = false;
    onRelease(dragged);
  };
  const lift = (e: PointerEvent): void => {
    fingers.delete(e.pointerId);
    end();
  };
  el.addEventListener('pointerdown', down);
  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', lift);
  win.addEventListener('pointercancel', lift);
  el.addEventListener('lostpointercapture', lift);
  return () => {
    el.removeEventListener('pointerdown', down);
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', lift);
    win.removeEventListener('pointercancel', lift);
    el.removeEventListener('lostpointercapture', lift);
  };
}
