import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { getPrefersReducedMotion } from '@/hooks/useReducedMotion';

import type { MapGesturePreview } from './useMapInteraction.gesturePreview';
import type { MapDragRefs } from './useMapInteraction.refs';
import type { IMapLayerInteractionState } from './useMapLayerState';

import {
  clamp,
  clampPanToViewBox,
  screenPointInPanUnits,
  cursorAnchoredPan,
  panForCenteredHex,
  type CameraPoint,
  type IZoomRange,
  type ViewBox,
} from './useMapInteraction.camera';
import {
  CENTER_EASE_MS,
  FOCUS_BUMP_ZOOM,
  FOCUS_MIN_ZOOM,
} from './useMapInteraction.constants';

export interface CameraTarget {
  readonly pan: CameraPoint;
  readonly zoom: number;
}

export interface MapCameraActions {
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
  /** Where a pointer is, in the units of the pan. */
  readonly pointerInPanUnits: (
    pointer: Pick<Touch, 'clientX' | 'clientY'>,
  ) => CameraPoint;
  /**
   * Move the live camera (refs only), carrying a drag in progress along
   * so its next move continues from here. Gestures then show/commit.
   */
  readonly moveLiveCamera: (next: CameraTarget) => void;
  /** Move the live camera to `next` and commit it, in one write. */
  readonly setCamera: (next: CameraTarget) => void;
  /** `setPan` that resolves an updater against the live pan and commits. */
  readonly setPan: Dispatch<SetStateAction<CameraPoint>>;
  /** `setZoom` that resolves an updater against the live zoom and commits. */
  readonly setZoom: Dispatch<SetStateAction<number>>;
  readonly panBy: (dx: number, dy: number) => void;
  readonly zoomTo: (
    nextZoom: number,
    cursorPoint?: { x: number; y: number },
  ) => void;
  /** Zoom by a factor of the live zoom (keyboard `+`/`-`). */
  readonly zoomBy: (factor: number) => void;
  /** The camera `zoomTo` would land on, from the live camera. */
  readonly zoomedCamera: (
    nextZoom: number,
    cursorPoint?: { x: number; y: number },
  ) => { readonly pan: CameraPoint; readonly zoom: number };
  readonly centerOn: (
    hex: IHexCoordinate,
    opts?: { animate?: boolean; bumpLowZoom?: boolean },
  ) => void;
}

export function useMapCameraActions({
  preview,
  dragRefs,
  viewBoxRef,
  panRef,
  zoomRef,
  layerInteractionRef,
  easeRafRef,
  zoomEnds,
}: {
  readonly zoomEnds: () => IZoomRange;
  readonly preview: Pick<MapGesturePreview, 'commit' | 'viewportRect'>;
  readonly dragRefs: Pick<MapDragRefs, 'isPanningRef' | 'panStartRef'>;
  readonly viewBoxRef: MutableRefObject<ViewBox>;
  readonly panRef: MutableRefObject<CameraPoint>;
  readonly zoomRef: MutableRefObject<number>;
  readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
  readonly easeRafRef: MutableRefObject<number | null>;
}): MapCameraActions {
  const clampPan = useCallback(
    (next: CameraPoint, currentZoom: number): CameraPoint =>
      clampPanToViewBox(next, currentZoom, viewBoxRef.current),
    [viewBoxRef],
  );

  const { commit, viewportRect } = preview;
  const { isPanningRef, panStartRef } = dragRefs;

  const pointerInPanUnits = useCallback(
    ({ clientX, clientY }: Pick<Touch, 'clientX' | 'clientY'>) =>
      screenPointInPanUnits(
        { x: clientX, y: clientY },
        viewBoxRef.current,
        viewportRect(),
      ),
    [viewBoxRef, viewportRect],
  );

  const moveLiveCamera = useCallback(
    (next: CameraTarget) => {
      if (isPanningRef.current) {
        // A drag pans to `pointer - panStart`, in pan units; shift the anchor by the
        // same amount so the drag doesn't snap back to its old camera.
        panStartRef.current = {
          x: panStartRef.current.x + panRef.current.x - next.pan.x,
          y: panStartRef.current.y + panRef.current.y - next.pan.y,
        };
      }
      panRef.current = next.pan;
      zoomRef.current = next.zoom;
    },
    [isPanningRef, panRef, panStartRef, zoomRef],
  );

  // Every camera action goes through here: it starts from the live
  // camera (a gesture in flight may be ahead of React state), cancels a
  // pending wheel commit, and commits at once, so calls in the same tick
  // compose and nothing pending can undo them.
  const setCamera = useCallback(
    (next: CameraTarget) => {
      moveLiveCamera(next);
      commit();
    },
    [commit, moveLiveCamera],
  );

  const setPan = useCallback(
    (action: SetStateAction<CameraPoint>) =>
      setCamera({
        pan: typeof action === 'function' ? action(panRef.current) : action,
        zoom: zoomRef.current,
      }),
    [panRef, setCamera, zoomRef],
  );

  const setZoom = useCallback(
    (action: SetStateAction<number>) =>
      setCamera({
        pan: panRef.current,
        zoom: typeof action === 'function' ? action(zoomRef.current) : action,
      }),
    [panRef, setCamera, zoomRef],
  );

  const panBy = useCallback(
    (dx: number, dy: number) =>
      setCamera({
        pan: clampPan(
          { x: panRef.current.x + dx, y: panRef.current.y + dy },
          zoomRef.current,
        ),
        zoom: zoomRef.current,
      }),
    [clampPan, panRef, setCamera, zoomRef],
  );

  const zoomedCamera = useCallback(
    (nextZoom: number, cursorPoint?: { x: number; y: number }) => {
      // A screen that turned can leave the camera beyond an end. It stays
      // there rather than zoom against what was asked.
      const { min, max } = zoomEnds();
      const drawn = zoomRef.current;
      const zoom = clamp(nextZoom, Math.min(min, drawn), Math.max(max, drawn));
      const rect = cursorPoint ? viewportRect() : null;
      if (!cursorPoint || !rect || rect.width === 0 || rect.height === 0) {
        return { pan: panRef.current, zoom };
      }
      const pan = cursorAnchoredPan({
        clampedZoom: zoom,
        cursorPoint,
        currentPan: panRef.current,
        currentZoom: zoomRef.current,
        svgBounds: rect,
        viewBox: viewBoxRef.current,
      });
      return { pan, zoom };
    },
    [panRef, viewBoxRef, viewportRect, zoomRef, zoomEnds],
  );

  const zoomTo = useCallback(
    (nextZoom: number, cursorPoint?: { x: number; y: number }) =>
      setCamera(zoomedCamera(nextZoom, cursorPoint)),
    [setCamera, zoomedCamera],
  );

  const zoomBy = useCallback(
    (factor: number) => zoomTo(zoomRef.current * factor),
    [zoomRef, zoomTo],
  );

  const centerOn = useCallback(
    (
      hex: IHexCoordinate,
      opts?: { animate?: boolean; bumpLowZoom?: boolean },
    ) => {
      const animate = (opts?.animate ?? true) && !getPrefersReducedMotion();
      const bumpLowZoom = opts?.bumpLowZoom ?? true;

      if (easeRafRef.current !== null) {
        cancelAnimationFrame(easeRafRef.current);
        easeRafRef.current = null;
      }

      const currentZoom = zoomRef.current;
      const targetZoom =
        bumpLowZoom && currentZoom < FOCUS_MIN_ZOOM
          ? FOCUS_BUMP_ZOOM
          : currentZoom;

      const targetPan = panForCenteredHex({
        hex,
        layers: layerInteractionRef.current,
        targetZoom,
        viewBox: viewBoxRef.current,
      });

      if (!animate) {
        setCamera({ pan: targetPan, zoom: targetZoom });
        return;
      }

      const start = performance.now();
      const startPan = panRef.current;
      setCamera({ pan: startPan, zoom: targetZoom });

      const step = (now: number): void => {
        const t = clamp((now - start) / CENTER_EASE_MS, 0, 1);
        const eased = 1 - (1 - t) * (1 - t);
        // The last frame commits at rest, so the names settle with it.
        if (t === 1) easeRafRef.current = null;
        setCamera({
          pan: {
            x: startPan.x + (targetPan.x - startPan.x) * eased,
            y: startPan.y + (targetPan.y - startPan.y) * eased,
          },
          zoom: zoomRef.current,
        });
        if (t < 1) easeRafRef.current = requestAnimationFrame(step);
      };
      easeRafRef.current = requestAnimationFrame(step);
    },
    [easeRafRef, layerInteractionRef, panRef, setCamera, viewBoxRef, zoomRef],
  );

  return {
    clampPan,
    pointerInPanUnits,
    moveLiveCamera,
    setCamera,
    setPan,
    setZoom,
    panBy,
    zoomTo,
    zoomBy,
    zoomedCamera,
    centerOn,
  };
}
