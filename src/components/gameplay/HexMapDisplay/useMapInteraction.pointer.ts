import {
  useCallback,
  useEffect,
  useRef,
  type MutableRefObject,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import type { MapCameraActions } from './useMapInteraction.actions';
import type { CameraPoint } from './useMapInteraction.camera';
import type { MapGesturePreview } from './useMapInteraction.gesturePreview';
import type { MapInteractionHandlers } from './useMapInteraction.handlers';

export function usePointerHandlers({
  preview,
  panRef,
  zoomRef,
  isPanningRef,
  panStartRef,
  clampPan,
  pointerInPanUnits,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly isPanningRef: MutableRefObject<boolean>;
  readonly panStartRef: MutableRefObject<CameraPoint>;
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
  readonly pointerInPanUnits: MapCameraActions['pointerInPanUnits'];
}): Pick<
  MapInteractionHandlers,
  | 'handlePointerDown'
  | 'handleMouseDown'
  | 'handleMouseMove'
  | 'handleMouseUp'
  | 'handleMouseLeave'
  | 'handlePointerEnd'
> {
  const pointerIdRef = useRef<number | null>(null);
  const downPointRef = useRef<CameraPoint | null>(null);
  const capturedRef = useRef<CapturedPointer | null>(null);

  // Only the primary pointer pressing a pan button (left or middle)
  // starts a drag; a press while one is in progress changes nothing.
  const handlePointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (e.isPrimary === false || !isPanButton(e.button)) return;
      if (isPanningRef.current) return;
      pointerIdRef.current = e.pointerType === 'touch' ? null : e.pointerId;
    },
    [isPanningRef],
  );

  const handleMouseDown = useCallback(
    (e: ReactMouseEvent) => {
      if (!isPanButton(e.button) || isPanningRef.current) return;
      // A wheel commit still pending would repaint the board mid-drag;
      // the drag's own commit takes the wheel zoom along.
      preview.cancelPendingCommit();
      isPanningRef.current = true;
      downPointRef.current = { x: e.clientX, y: e.clientY };
      const at = pointerInPanUnits(e);
      panStartRef.current = {
        x: at.x - panRef.current.x,
        y: at.y - panRef.current.y,
      };
    },
    [isPanningRef, panRef, panStartRef, pointerInPanUnits, preview],
  );

  // Every end path (mouseup, leave, pointercancel, lostpointercapture,
  // window blur, a move with no button held) releases the capture and
  // commits once; later calls are no-ops.
  const handleMouseUp = useCallback(() => {
    pointerIdRef.current = null;
    downPointRef.current = null;
    releaseCapture(capturedRef);
    if (!isPanningRef.current) return;
    isPanningRef.current = false;
    preview.commit();
  }, [isPanningRef, preview]);

  const handleMouseMove = useCallback(
    (e: ReactMouseEvent) => {
      if (!isPanningRef.current) return;
      // The release happened where we got no mouseup (outside the
      // window, or the capture was lost without an event).
      if (e.buttons === 0) {
        handleMouseUp();
        return;
      }
      capturedRef.current ??= captureOnceDragging(
        e,
        downPointRef,
        pointerIdRef,
      );
      const at = pointerInPanUnits(e);
      const next = {
        x: at.x - panStartRef.current.x,
        y: at.y - panStartRef.current.y,
      };
      panRef.current = clampPan(next, zoomRef.current);
      preview.show();
    },
    [
      clampPan,
      handleMouseUp,
      isPanningRef,
      panRef,
      panStartRef,
      pointerInPanUnits,
      preview,
      zoomRef,
    ],
  );

  // Switching windows mid-drag can swallow the release entirely.
  useEffect(() => {
    window.addEventListener('blur', handleMouseUp);
    return () => window.removeEventListener('blur', handleMouseUp);
  }, [handleMouseUp]);

  const handleMouseLeave = useCallback(() => {
    if (capturedRef.current) return;
    handleMouseUp();
  }, [handleMouseUp]);

  // Touch gestures end through touchend/touchcancel (useTouchHandlers).
  const handlePointerEnd = useCallback(
    (e: ReactPointerEvent) => {
      if (e.pointerType === 'touch') return;
      handleMouseUp();
    },
    [handleMouseUp],
  );

  return {
    handlePointerDown,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleMouseLeave,
    handlePointerEnd,
  };
}

const isPanButton = (button: number): boolean => button === 0 || button === 1;

interface CapturedPointer {
  readonly element: Element;
  readonly pointerId: number;
}

function releaseCapture(
  capturedRef: MutableRefObject<CapturedPointer | null>,
): void {
  const captured = capturedRef.current;
  capturedRef.current = null;
  if (captured?.element.hasPointerCapture(captured.pointerId)) {
    captured.element.releasePointerCapture(captured.pointerId);
  }
}

/** Pointer travel (px) before a mouse press counts as a camera drag. */
export const DRAG_CAPTURE_THRESHOLD_PX = 4;

/**
 * Once a press has moved DRAG_CAPTURE_THRESHOLD_PX, capture the pointer on
 * the board svg. Without capture every mouse move hit-tests the ~12.9k
 * board elements and each hex the cursor crosses fires mouseover/out and
 * a hover re-render plus repaint (real-mouse drag ~90 ms a frame; with
 * capture ~17 ms). Shorter presses stay uncaptured so a click still
 * reaches the hex under the cursor. While captured, the drag continues
 * off the map until the pointer is released. Returns the capture, or
 * null when nothing was captured.
 */
function captureOnceDragging(
  e: ReactMouseEvent,
  downPointRef: MutableRefObject<CameraPoint | null>,
  pointerIdRef: MutableRefObject<number | null>,
): CapturedPointer | null {
  const down = downPointRef.current;
  const pointerId = pointerIdRef.current;
  if (!down || pointerId === null) return null;
  if (
    Math.hypot(e.clientX - down.x, e.clientY - down.y) <
    DRAG_CAPTURE_THRESHOLD_PX
  ) {
    return null;
  }
  pointerIdRef.current = null;
  const element = e.currentTarget as Element;
  // jsdom has no pointer capture.
  if (typeof element.setPointerCapture !== 'function') return null;
  try {
    element.setPointerCapture(pointerId);
  } catch (error) {
    // NotFoundError / InvalidStateError: the pointer is no longer active
    // (released between events). Drag on uncaptured, as before capture.
    if (error instanceof DOMException) return null;
    throw error;
  }
  return { element, pointerId };
}
