import {
  useCallback,
  useRef,
  type MutableRefObject,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import type { CameraPoint } from './useMapInteraction.camera';
import type {
  ITouchEventLike,
  IWheelEventLike,
} from './useMapInteraction.events';
import type { MapGesturePreview } from './useMapInteraction.gesturePreview';
import type { MapDragRefs } from './useMapInteraction.refs';
import type { IMapLayerInteractionState } from './useMapLayerState';

import {
  isometricRotationStepForTouchGesture,
  touchAngleDegrees,
  touchDistance,
} from './mapTouchGestures';
import { clamp } from './useMapInteraction.camera';
import { ZOOM_MAX, ZOOM_MIN } from './useMapInteraction.constants';

type ZoomedCamera = (
  nextZoom: number,
  cursorPoint?: { x: number; y: number },
) => { readonly pan: CameraPoint; readonly zoom: number };

export interface MapInteractionHandlers {
  readonly handleWheel: (e: IWheelEventLike) => void;
  readonly handlePointerDown: (e: ReactPointerEvent) => void;
  readonly handleMouseDown: (e: ReactMouseEvent) => void;
  readonly handleMouseMove: (e: ReactMouseEvent) => void;
  readonly handleMouseUp: () => void;
  readonly handleKeyDown: (e: ReactKeyboardEvent) => void;
  readonly handleTouchStart: (e: ITouchEventLike) => void;
  readonly handleTouchMove: (e: ITouchEventLike) => void;
  readonly handleTouchEnd: () => void;
}

// Gestures move the live camera (panRef/zoomRef) and show it through
// the preview; React state changes once, at gesture end (commit).
export function useMapInteractionHandlers({
  preview,
  panRef,
  zoomRef,
  layerInteractionRef,
  dragRefs,
  clampPan,
  zoomedCamera,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
  readonly dragRefs: MapDragRefs;
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
  readonly zoomedCamera: ZoomedCamera;
}): MapInteractionHandlers {
  const handleWheel = useWheelHandler({
    preview,
    panRef,
    zoomRef,
    zoomedCamera,
  });
  const { handlePointerDown, handleMouseDown, handleMouseMove, handleMouseUp } =
    usePointerHandlers({
      preview,
      panRef,
      zoomRef,
      isPanningRef: dragRefs.isPanningRef,
      panStartRef: dragRefs.panStartRef,
      clampPan,
    });
  const handleKeyDown = useKeyboardHandler(layerInteractionRef);
  const { handleTouchStart, handleTouchMove, handleTouchEnd } =
    useTouchHandlers({
      preview,
      panRef,
      zoomRef,
      layerInteractionRef,
      isPanningRef: dragRefs.isPanningRef,
      panStartRef: dragRefs.panStartRef,
      touchStartRef: dragRefs.touchStartRef,
      clampPan,
    });

  return {
    handleWheel,
    handlePointerDown,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleKeyDown,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  };
}

function useWheelHandler({
  preview,
  panRef,
  zoomRef,
  zoomedCamera,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly zoomedCamera: ZoomedCamera;
}): (e: IWheelEventLike) => void {
  return useCallback(
    (e: IWheelEventLike) => {
      e.preventDefault();
      const rect = preview.viewportRect();
      const cursor = rect
        ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
        : undefined;
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      const next = zoomedCamera(zoomRef.current * delta, cursor);
      panRef.current = next.pan;
      zoomRef.current = next.zoom;
      preview.show();
      // A wheel burst has no end event: commit once the ticks stop.
      preview.commitSoon();
    },
    [panRef, preview, zoomRef, zoomedCamera],
  );
}

function usePointerHandlers({
  preview,
  panRef,
  zoomRef,
  isPanningRef,
  panStartRef,
  clampPan,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly isPanningRef: MutableRefObject<boolean>;
  readonly panStartRef: MutableRefObject<CameraPoint>;
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
}): Pick<
  MapInteractionHandlers,
  'handlePointerDown' | 'handleMouseDown' | 'handleMouseMove' | 'handleMouseUp'
> {
  const pointerIdRef = useRef<number | null>(null);
  const downPointRef = useRef<CameraPoint | null>(null);

  const handlePointerDown = useCallback((e: ReactPointerEvent) => {
    pointerIdRef.current = e.pointerType === 'touch' ? null : e.pointerId;
  }, []);

  const handleMouseDown = useCallback(
    (e: ReactMouseEvent) => {
      if (e.button === 1 || (e.button === 0 && e.altKey) || e.button === 0) {
        isPanningRef.current = true;
        downPointRef.current = { x: e.clientX, y: e.clientY };
        panStartRef.current = {
          x: e.clientX - panRef.current.x,
          y: e.clientY - panRef.current.y,
        };
      }
    },
    [isPanningRef, panRef, panStartRef],
  );

  const handleMouseMove = useCallback(
    (e: ReactMouseEvent) => {
      if (isPanningRef.current) {
        captureOnceDragging(e, downPointRef, pointerIdRef);
        const next = {
          x: e.clientX - panStartRef.current.x,
          y: e.clientY - panStartRef.current.y,
        };
        panRef.current = clampPan(next, zoomRef.current);
        preview.show();
      }
    },
    [clampPan, isPanningRef, panRef, panStartRef, preview, zoomRef],
  );

  const handleMouseUp = useCallback(() => {
    pointerIdRef.current = null;
    downPointRef.current = null;
    if (!isPanningRef.current) return;
    isPanningRef.current = false;
    preview.commit();
  }, [isPanningRef, preview]);

  return { handlePointerDown, handleMouseDown, handleMouseMove, handleMouseUp };
}

/** Pointer travel (px) before a mouse press counts as a camera drag. */
export const DRAG_CAPTURE_THRESHOLD_PX = 4;

/**
 * Once a press has moved DRAG_CAPTURE_THRESHOLD_PX, capture the pointer on
 * the board svg. Without capture every mouse move hit-tests the ~12.9k
 * board elements and each hex the cursor crosses fires mouseover/out and
 * a hover re-render plus repaint (real-mouse drag ~90 ms a frame; with
 * capture ~17 ms). Shorter presses stay uncaptured so a click still
 * reaches the hex under the cursor. The browser releases the capture on
 * pointerup.
 */
function captureOnceDragging(
  e: ReactMouseEvent,
  downPointRef: MutableRefObject<CameraPoint | null>,
  pointerIdRef: MutableRefObject<number | null>,
): void {
  const down = downPointRef.current;
  const pointerId = pointerIdRef.current;
  if (!down || pointerId === null) return;
  if (
    Math.hypot(e.clientX - down.x, e.clientY - down.y) <
    DRAG_CAPTURE_THRESHOLD_PX
  ) {
    return;
  }
  pointerIdRef.current = null;
  const target = e.currentTarget as Element;
  // jsdom has no pointer capture.
  if (typeof target.setPointerCapture === 'function') {
    target.setPointerCapture(pointerId);
  }
}

function useKeyboardHandler(
  layerInteractionRef: MutableRefObject<IMapLayerInteractionState>,
): (e: ReactKeyboardEvent) => void {
  return useCallback(
    (e: ReactKeyboardEvent) => {
      const layers = layerInteractionRef.current;
      if (layers.projectionMode !== 'isometric2d') return;

      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        e.stopPropagation();
        layers.rotateIsometricLeft();
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        e.stopPropagation();
        layers.rotateIsometricRight();
      }
    },
    [layerInteractionRef],
  );
}

function useTouchHandlers({
  preview,
  panRef,
  zoomRef,
  layerInteractionRef,
  isPanningRef,
  panStartRef,
  touchStartRef,
  clampPan,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
  readonly isPanningRef: MutableRefObject<boolean>;
  readonly panStartRef: MutableRefObject<CameraPoint>;
  readonly touchStartRef: MapDragRefs['touchStartRef'];
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
}): Pick<
  MapInteractionHandlers,
  'handleTouchStart' | 'handleTouchMove' | 'handleTouchEnd'
> {
  const handleTouchStart = useCallback(
    (e: ITouchEventLike) => {
      if (e.touches.length === 2) {
        const dist = touchDistance(e.touches[0], e.touches[1]);
        const angle = touchAngleDegrees(e.touches[0], e.touches[1]);
        touchStartRef.current = {
          dist,
          zoom: zoomRef.current,
          angle,
          rotationStep: layerInteractionRef.current.isometricRotationStep,
        };
        isPanningRef.current = false;
      } else if (e.touches.length === 1) {
        isPanningRef.current = true;
        panStartRef.current = {
          x: e.touches[0].clientX - panRef.current.x,
          y: e.touches[0].clientY - panRef.current.y,
        };
        touchStartRef.current = null;
      }
    },
    [
      isPanningRef,
      layerInteractionRef,
      panRef,
      panStartRef,
      touchStartRef,
      zoomRef,
    ],
  );

  const handleTouchMove = useCallback(
    (e: ITouchEventLike) => {
      e.preventDefault();

      const touchStart = touchStartRef.current;
      if (e.touches.length === 2 && touchStart) {
        const dist = touchDistance(e.touches[0], e.touches[1]);
        const scale = dist / touchStart.dist;
        zoomRef.current = clamp(touchStart.zoom * scale, ZOOM_MIN, ZOOM_MAX);
        preview.show();

        const layers = layerInteractionRef.current;
        if (layers.projectionMode === 'isometric2d') {
          layers.setIsometricRotationStep(
            isometricRotationStepForTouchGesture(
              touchStart.rotationStep,
              touchStart.angle,
              touchAngleDegrees(e.touches[0], e.touches[1]),
            ),
          );
        }
      } else if (e.touches.length === 1 && isPanningRef.current) {
        const next = {
          x: e.touches[0].clientX - panStartRef.current.x,
          y: e.touches[0].clientY - panStartRef.current.y,
        };
        panRef.current = clampPan(next, zoomRef.current);
        preview.show();
      }
    },
    [
      clampPan,
      isPanningRef,
      layerInteractionRef,
      panRef,
      panStartRef,
      preview,
      touchStartRef,
      zoomRef,
    ],
  );

  const handleTouchEnd = useCallback(() => {
    touchStartRef.current = null;
    isPanningRef.current = false;
    preview.commit();
  }, [isPanningRef, preview, touchStartRef]);

  return { handleTouchStart, handleTouchMove, handleTouchEnd };
}
