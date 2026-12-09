/**
 * Pointer lifecycle for the 3D orbit camera, kept free of three so it can be
 * tested on its own. A press with the left or right button starts a gesture;
 * moves past a small threshold are a drag; release ends it. A cancelled
 * pointer (touch interrupted, browser took over the gesture) or lost pointer
 * capture ends it the same way, so the camera never keeps orbiting after the
 * finger or button is gone.
 */

const DRAG_THRESHOLD_PX = 3;

export interface OrbitPointerHandlers {
  /** Pointer moved by (dx, dy) px during a drag. */
  readonly onDrag: (dx: number, dy: number) => void;
  /** The gesture ended; `dragged` is false for a plain click. */
  readonly onRelease: (dragged: boolean) => void;
}

export function attachOrbitPointer(
  el: HTMLElement,
  win: Window,
  { onDrag, onRelease }: OrbitPointerHandlers,
): () => void {
  let start: { x: number; y: number } | null = null;
  let last: { x: number; y: number } | null = null;
  let dragging = false;
  const down = (e: MouseEvent): void => {
    if (e.button !== 0 && e.button !== 2) return;
    start = { x: e.clientX, y: e.clientY };
    last = start;
    dragging = false;
  };
  const move = (e: MouseEvent): void => {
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
    onDrag(dx, dy);
  };
  const end = (): void => {
    if (!start) return;
    const dragged = dragging;
    start = null;
    last = null;
    dragging = false;
    onRelease(dragged);
  };
  el.addEventListener('pointerdown', down);
  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', end);
  win.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  return () => {
    el.removeEventListener('pointerdown', down);
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', end);
    win.removeEventListener('pointercancel', end);
    el.removeEventListener('lostpointercapture', end);
  };
}
