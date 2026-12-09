import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import type { ViewportRect } from './useMapInteraction.gesturePreview';
import type { IMapLayerInteractionState } from './useMapLayerState';

import {
  clamp,
  clampPanToViewBox,
  cursorAnchoredPan,
  panForCenteredHex,
  type CameraPoint,
  type ViewBox,
} from './useMapInteraction.camera';
import {
  CENTER_EASE_MS,
  FOCUS_BUMP_ZOOM,
  FOCUS_MIN_ZOOM,
  ZOOM_MAX,
  ZOOM_MIN,
} from './useMapInteraction.constants';

export interface MapCameraActions {
  readonly clampPan: (next: CameraPoint, currentZoom: number) => CameraPoint;
  readonly panBy: (dx: number, dy: number) => void;
  readonly zoomTo: (
    nextZoom: number,
    cursorPoint?: { x: number; y: number },
  ) => void;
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
  viewportRect,
  setPan,
  setZoom,
  viewBoxRef,
  panRef,
  zoomRef,
  layerInteractionRef,
  easeRafRef,
}: {
  readonly viewportRect: () => ViewportRect | null;
  readonly setPan: Dispatch<SetStateAction<CameraPoint>>;
  readonly setZoom: Dispatch<SetStateAction<number>>;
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

  // panBy/zoomTo start from the live camera (panRef/zoomRef), which a
  // gesture in flight may have moved ahead of React state, and write it
  // straight back so calls in the same tick compose.
  const panBy = useCallback(
    (dx: number, dy: number) => {
      const next = clampPan(
        { x: panRef.current.x + dx, y: panRef.current.y + dy },
        zoomRef.current,
      );
      panRef.current = next;
      setPan(next);
    },
    [clampPan, panRef, setPan, zoomRef],
  );

  const zoomedCamera = useCallback(
    (nextZoom: number, cursorPoint?: { x: number; y: number }) => {
      const zoom = clamp(nextZoom, ZOOM_MIN, ZOOM_MAX);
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
    [panRef, viewBoxRef, viewportRect, zoomRef],
  );

  const zoomTo = useCallback(
    (nextZoom: number, cursorPoint?: { x: number; y: number }) => {
      const next = zoomedCamera(nextZoom, cursorPoint);
      panRef.current = next.pan;
      zoomRef.current = next.zoom;
      setPan(next.pan);
      setZoom(next.zoom);
    },
    [panRef, setPan, setZoom, zoomRef, zoomedCamera],
  );

  const centerOn = useCallback(
    (
      hex: IHexCoordinate,
      opts?: { animate?: boolean; bumpLowZoom?: boolean },
    ) => {
      const animate = opts?.animate ?? true;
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
      if (targetZoom !== currentZoom) setZoom(targetZoom);

      const targetPan = panForCenteredHex({
        hex,
        layers: layerInteractionRef.current,
        targetZoom,
        viewBox: viewBoxRef.current,
      });

      if (!animate) {
        setPan(targetPan);
        return;
      }

      const start = performance.now();
      const startPan = panRef.current;

      const step = (now: number): void => {
        const t = clamp((now - start) / CENTER_EASE_MS, 0, 1);
        const eased = 1 - (1 - t) * (1 - t);
        setPan({
          x: startPan.x + (targetPan.x - startPan.x) * eased,
          y: startPan.y + (targetPan.y - startPan.y) * eased,
        });
        if (t < 1) {
          easeRafRef.current = requestAnimationFrame(step);
        } else {
          easeRafRef.current = null;
        }
      };
      easeRafRef.current = requestAnimationFrame(step);
    },
    [
      easeRafRef,
      layerInteractionRef,
      panRef,
      setPan,
      setZoom,
      viewBoxRef,
      zoomRef,
    ],
  );

  return { clampPan, panBy, zoomTo, zoomedCamera, centerOn };
}
