import { useEffect, useRef, type MutableRefObject } from 'react';

import type { CameraTarget } from './useMapInteraction.actions';
import type { CameraPoint, ViewBox } from './useMapInteraction.camera';
import type { ViewportFrame } from './useMapInteraction.fitInsets';
import type { IMapLayerInteractionState } from './useMapLayerState';

export interface IDefaultCameraFit {
  readonly camera: CameraTarget;
  readonly key: string | null;
  readonly insets: readonly ViewportFrame[] | undefined;
  readonly projectionMode: IMapLayerInteractionState['projectionMode'];
  readonly rotation: IMapLayerInteractionState['isometricRotationStep'];
  readonly width: number;
  readonly height: number;
}

export interface MapInteractionLatestRefs {
  readonly viewBoxRef: MutableRefObject<ViewBox>;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
}

export function useLatestMapInteractionRefs({
  viewBox,
  pan,
  zoom,
  layerInteraction,
}: {
  readonly viewBox: ViewBox;
  readonly pan: CameraPoint;
  readonly zoom: number;
  readonly layerInteraction: IMapLayerInteractionState;
}): MapInteractionLatestRefs {
  const viewBoxRef = useRef(viewBox);
  viewBoxRef.current = viewBox;

  // panRef/zoomRef hold the LIVE camera and are its source of truth:
  // gestures and camera actions write them, and `pan`/`zoom` state only
  // ever receives them through the gesture preview's commit (see
  // useMapInteraction.gesturePreview). So they are never re-read from
  // state, which may lag: a commit still queued when the next wheel
  // tick moves the refs must not snap the camera back.
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);

  const layerInteractionRef = useRef(layerInteraction);
  layerInteractionRef.current = layerInteraction;

  return { viewBoxRef, panRef, zoomRef, layerInteractionRef };
}

export interface TouchGestureStart {
  readonly dist: number;
  readonly zoom: number;
  readonly angle: number;
  readonly rotationStep: IMapLayerInteractionState['isometricRotationStep'];
}

export interface MapDragRefs {
  readonly isPanningRef: MutableRefObject<boolean>;
  readonly panStartRef: MutableRefObject<CameraPoint>;
  readonly touchStartRef: MutableRefObject<TouchGestureStart | null>;
}

export function useMapDragRefs(): MapDragRefs {
  return {
    isPanningRef: useRef(false),
    panStartRef: useRef({ x: 0, y: 0 }),
    touchStartRef: useRef<TouchGestureStart | null>(null),
  };
}

export interface CenterEaseRef {
  readonly easeRafRef: MutableRefObject<number | null>;
}

export function useCenterEaseRef(): CenterEaseRef {
  const easeRafRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (easeRafRef.current !== null) {
        cancelAnimationFrame(easeRafRef.current);
        easeRafRef.current = null;
      }
    },
    [],
  );
  return { easeRafRef };
}
