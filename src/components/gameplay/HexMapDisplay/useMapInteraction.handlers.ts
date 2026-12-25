import {
  useCallback,
  useMemo,
  type MutableRefObject,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import type {
  CameraTarget,
  MapCameraActions,
} from './useMapInteraction.actions';
import type { CameraPoint } from './useMapInteraction.camera';
import type {
  ITouchEventLike,
  IWheelEventLike,
} from './useMapInteraction.events';
import type { MapGesturePreview } from './useMapInteraction.gesturePreview';
import type { MapDragRefs } from './useMapInteraction.refs';
import type { IMapLayerInteractionState } from './useMapLayerState';

import { supportsCameraRotation } from './HexMapDisplay.projectionControls';
import {
  isometricRotationStepForTouchGesture,
  touchAngleDegrees,
  touchDistance,
} from './mapTouchGestures';
import { usePointerHandlers } from './useMapInteraction.pointer';

type ZoomedCamera = MapCameraActions['zoomedCamera'];

export interface MapInteractionHandlers {
  readonly handleWheel: (e: IWheelEventLike) => void;
  readonly handlePointerDown: (e: ReactPointerEvent) => void;
  readonly handleMouseDown: (e: ReactMouseEvent) => void;
  readonly handleMouseMove: (e: ReactMouseEvent) => void;
  readonly handleMouseUp: () => void;
  /** Ends an uncaptured drag; a captured one continues off the map. */
  readonly handleMouseLeave: () => void;
  /** pointercancel / lostpointercapture: end the mouse or pen gesture. */
  readonly handlePointerEnd: (e: ReactPointerEvent) => void;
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
  pointerInPanUnits,
  zoomedCamera,
  moveLiveCamera,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
  readonly dragRefs: MapDragRefs;
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
  readonly pointerInPanUnits: MapCameraActions['pointerInPanUnits'];
  readonly zoomedCamera: ZoomedCamera;
  readonly moveLiveCamera: (next: CameraTarget) => void;
}): MapInteractionHandlers {
  const handleWheel = useWheelHandler({
    preview,
    zoomRef,
    isPanningRef: dragRefs.isPanningRef,
    zoomedCamera,
    moveLiveCamera,
  });
  const {
    handlePointerDown,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleMouseLeave,
    handlePointerEnd,
  } = usePointerHandlers({
    preview,
    panRef,
    zoomRef,
    isPanningRef: dragRefs.isPanningRef,
    panStartRef: dragRefs.panStartRef,
    clampPan,
    pointerInPanUnits,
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
      pointerInPanUnits,
      zoomedCamera,
      moveLiveCamera,
    });

  // The parent publishes these controls to the layout. Preserve object
  // identity while all gesture handlers stay the same.
  return useMemo(
    () => ({
      handleWheel,
      handlePointerDown,
      handleMouseDown,
      handleMouseMove,
      handleMouseUp,
      handleMouseLeave,
      handlePointerEnd,
      handleKeyDown,
      handleTouchStart,
      handleTouchMove,
      handleTouchEnd,
    }),
    [
      handleWheel,
      handlePointerDown,
      handleMouseDown,
      handleMouseMove,
      handleMouseUp,
      handleMouseLeave,
      handlePointerEnd,
      handleKeyDown,
      handleTouchStart,
      handleTouchMove,
      handleTouchEnd,
    ],
  );
}

function useWheelHandler({
  preview,
  zoomRef,
  isPanningRef,
  zoomedCamera,
  moveLiveCamera,
}: {
  readonly preview: MapGesturePreview;
  readonly zoomRef: MutableRefObject<number>;
  readonly isPanningRef: MutableRefObject<boolean>;
  readonly zoomedCamera: ZoomedCamera;
  readonly moveLiveCamera: (next: CameraTarget) => void;
}): (e: IWheelEventLike) => void {
  return useCallback(
    (e: IWheelEventLike) => {
      e.preventDefault();
      const rect = preview.viewportRect();
      const cursor = rect
        ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
        : undefined;
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      moveLiveCamera(zoomedCamera(zoomRef.current * delta, cursor));
      const committed = preview.show();
      // A wheel burst has no end event: commit once the ticks stop. A
      // tick that already committed (overscan rebase) needs no second
      // commit, and a drag in progress commits when it ends.
      if (!committed && !isPanningRef.current) preview.commitSoon();
    },
    [isPanningRef, moveLiveCamera, preview, zoomRef, zoomedCamera],
  );
}

function useKeyboardHandler(
  layerInteractionRef: MutableRefObject<IMapLayerInteractionState>,
): (e: ReactKeyboardEvent) => void {
  return useCallback(
    (e: ReactKeyboardEvent) => {
      const layers = layerInteractionRef.current;
      if (!supportsCameraRotation(layers.projectionMode)) return;
      // Ctrl, Meta and Alt chords belong to the browser.
      if (e.ctrlKey || e.metaKey || e.altKey) return;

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
  pointerInPanUnits,
  zoomedCamera,
  moveLiveCamera,
}: {
  readonly preview: MapGesturePreview;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
  readonly isPanningRef: MutableRefObject<boolean>;
  readonly panStartRef: MutableRefObject<CameraPoint>;
  readonly touchStartRef: MapDragRefs['touchStartRef'];
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
  readonly pointerInPanUnits: MapCameraActions['pointerInPanUnits'];
  readonly zoomedCamera: ZoomedCamera;
  readonly moveLiveCamera: (next: CameraTarget) => void;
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
        const at = pointerInPanUnits(e.touches[0]);
        panStartRef.current = {
          x: at.x - panRef.current.x,
          y: at.y - panRef.current.y,
        };
        touchStartRef.current = null;
      }
    },
    [
      isPanningRef,
      layerInteractionRef,
      panRef,
      panStartRef,
      pointerInPanUnits,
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
        const rect = preview.viewportRect();
        // Zoom about the middle of the fingers, as the wheel does its cursor.
        const middle = rect
          ? {
              x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left,
              y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top,
            }
          : undefined;
        moveLiveCamera(zoomedCamera(touchStart.zoom * scale, middle));
        preview.show();

        const layers = layerInteractionRef.current;
        if (supportsCameraRotation(layers.projectionMode)) {
          layers.setIsometricRotationStep(
            isometricRotationStepForTouchGesture(
              touchStart.rotationStep,
              touchStart.angle,
              touchAngleDegrees(e.touches[0], e.touches[1]),
            ),
          );
        }
      } else if (e.touches.length === 1 && isPanningRef.current) {
        const at = pointerInPanUnits(e.touches[0]);
        const next = {
          x: at.x - panStartRef.current.x,
          y: at.y - panStartRef.current.y,
        };
        panRef.current = clampPan(next, zoomRef.current);
        preview.show();
      }
    },
    [
      clampPan,
      isPanningRef,
      layerInteractionRef,
      moveLiveCamera,
      panRef,
      panStartRef,
      pointerInPanUnits,
      preview,
      touchStartRef,
      zoomRef,
      zoomedCamera,
    ],
  );

  const handleTouchEnd = useCallback(() => {
    touchStartRef.current = null;
    isPanningRef.current = false;
    preview.commit();
  }, [isPanningRef, preview, touchStartRef]);

  return { handleTouchStart, handleTouchMove, handleTouchEnd };
}
