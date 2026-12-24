import { useEffect, type RefObject } from 'react';

import type { IStarmapView } from './StarmapDisplay.model';

import { panBy, zoomAt } from './StarmapDisplay.model';

interface IPoint {
  readonly x: number;
  readonly y: number;
}

interface IStarmapPointerHandlers {
  readonly getView: () => IStarmapView;
  /** The player moved the map. */
  readonly setView: (view: IStarmapView) => void;
  /** A press that was not a drag. `reach` is how far off it may be, in pixels. */
  readonly onPress: (point: IPoint, reach: number) => void;
  /** The mouse is over the map without a button down, or left it (null). */
  readonly onPoint: (point: IPoint | null) => void;
}

/** A hand is never quite still: a press may move this far and still be a press. */
const MOUSE_SLACK = 4;
const TOUCH_SLACK = 10;
export const MOUSE_REACH = 12;
const TOUCH_REACH = 24;

/**
 * Drag, press, pinch and wheel on the map's canvas. Listens on the element
 * itself, because React's wheel listener cannot keep the page from scrolling.
 */
export function useStarmapPointer(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  handlers: RefObject<IStarmapPointerHandlers>,
  isMounted: boolean,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const down = new Map<number, IPoint>();
    let start: IPoint | null = null;
    let isDrag = false;

    const pointOf = (event: MouseEvent): IPoint => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };

    const onDown = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const point = pointOf(event);
      down.set(event.pointerId, point);
      canvas.setPointerCapture?.(event.pointerId);
      if (down.size === 1) {
        start = point;
        isDrag = false;
      } else {
        isDrag = true;
      }
    };

    const onMove = (event: PointerEvent): void => {
      const point = pointOf(event);
      const before = down.get(event.pointerId);
      if (!before || !start) {
        if (event.pointerType === 'mouse') handlers.current.onPoint(point);
        return;
      }
      const slack = event.pointerType === 'mouse' ? MOUSE_SLACK : TOUCH_SLACK;
      if (
        !isDrag &&
        Math.hypot(point.x - start.x, point.y - start.y) <= slack
      ) {
        return;
      }
      isDrag = true;
      const { getView, setView } = handlers.current;
      const other = [...down].find(([id]) => id !== event.pointerId)?.[1];
      down.set(event.pointerId, point);
      if (!other) {
        setView(panBy(getView(), point.x - before.x, point.y - before.y));
        return;
      }
      const middle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 };
      const moved = panBy(
        getView(),
        (point.x - before.x) / 2,
        (point.y - before.y) / 2,
      );
      const spread = Math.hypot(before.x - other.x, before.y - other.y);
      const nextSpread = Math.hypot(point.x - other.x, point.y - other.y);
      setView(
        zoomAt(moved, (moved.zoom * nextSpread) / Math.max(spread, 1), middle),
      );
    };

    const onEnd = (event: PointerEvent): void => {
      if (!down.delete(event.pointerId)) return;
      if (down.size > 0) return;
      if (event.type === 'pointerup' && !isDrag) {
        handlers.current.onPress(
          pointOf(event),
          event.pointerType === 'mouse' ? MOUSE_REACH : TOUCH_REACH,
        );
      }
      start = null;
    };

    const onLeave = (): void => handlers.current.onPoint(null);

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const pixels =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 33
          : event.deltaY;
      // Browsers report a pinch on a touchpad as a small wheel turn with Ctrl.
      const speed = event.ctrlKey ? 0.01 : 0.002;
      const { getView, setView } = handlers.current;
      const view = getView();
      setView(
        zoomAt(view, view.zoom * Math.exp(-pixels * speed), pointOf(event)),
      );
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onEnd);
    canvas.addEventListener('pointercancel', onEnd);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onEnd);
      canvas.removeEventListener('pointercancel', onEnd);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [canvasRef, handlers, isMounted]);
}
