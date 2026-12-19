import { useCallback, useRef, type MutableRefObject } from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';

import type { ITabletopProjection } from './tabletopProjection';
import type { CameraTarget } from './useMapInteraction.actions';
import type { IMapLayerInteractionState } from './useMapLayerState';

import { projectMapPoint } from './projection';
import {
  cameraHexCenter,
  clampPanToViewBox,
  type CameraPoint,
  type ViewBox,
} from './useMapInteraction.camera';

/** Invert the linear ground projection at a heading, from the projection owner. */
function unprojectMapPoint(
  point: CameraPoint,
  mode: MapProjectionMode,
  step: MapIsometricRotationStep,
): CameraPoint {
  const a = projectMapPoint({ x: 1, y: 0 }, mode, step);
  const b = projectMapPoint({ x: 0, y: 1 }, mode, step);
  const det = a.x * b.y - b.x * a.y;
  return {
    x: (point.x * b.y - b.x * point.y) / det,
    y: (a.x * point.y - point.x * a.y) / det,
  };
}

/** The hex whose drawn top is nearest the screen centre, for its lift. */
function subjectLift(
  centre: CameraPoint,
  mode: MapProjectionMode,
  step: MapIsometricRotationStep,
  tabletop: ITabletopProjection | null | undefined,
  hexes: readonly IHexCoordinate[],
): number {
  if (!tabletop) return 0;
  let best: IHexCoordinate | null = null;
  let bestDistance = Infinity;
  for (const hex of hexes) {
    const p = cameraHexCenter(hex, {
      projectionMode: mode,
      isometricRotationStep: step,
      tabletop,
    });
    const distance = (p.x - centre.x) ** 2 + (p.y - centre.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = hex;
    }
  }
  return best ? tabletop.lift(best) : 0;
}

/**
 * The camera that keeps a moved view's subject at the screen centre, at the
 * same zoom, after the board turns from one heading to another. The subject
 * is the ground point under the centre, on the drawn top of the hex there
 * (lift does not depend on heading). The pan stays within the map bounds.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
export function rotationPivotCamera({
  camera,
  viewBox,
  projectionMode,
  from,
  to,
  tabletop,
  hexes,
}: {
  readonly camera: CameraTarget;
  readonly viewBox: ViewBox;
  readonly projectionMode: MapProjectionMode;
  readonly from: MapIsometricRotationStep;
  readonly to: MapIsometricRotationStep;
  readonly tabletop?: ITabletopProjection | null;
  readonly hexes: readonly IHexCoordinate[];
}): CameraTarget {
  const { pan, zoom } = camera;
  const midX = viewBox.x + viewBox.width / 2;
  const midY = viewBox.y + viewBox.height / 2;
  const centre = { x: midX - pan.x / zoom, y: midY - pan.y / zoom };
  const lift = subjectLift(centre, projectionMode, from, tabletop, hexes);
  const ground = unprojectMapPoint(
    { x: centre.x, y: centre.y + lift },
    projectionMode,
    from,
  );
  const turned = projectMapPoint(ground, projectionMode, to);
  return {
    zoom,
    pan: clampPanToViewBox(
      { x: (midX - turned.x) * zoom, y: (midY - turned.y + lift) * zoom },
      zoom,
      viewBox,
    ),
  };
}

const NO_HEXES: readonly IHexCoordinate[] = [];

/**
 * Call once per camera layout pass with the committed heading. It returns
 * the action that turns a kept camera about its subject; the action does
 * nothing unless only the heading changed since the previous pass. It
 * cancels an ease aimed at a hex framed for the old heading.
 */
export function useHeadingPivot(
  hexes: readonly IHexCoordinate[] | undefined,
  {
    panRef,
    zoomRef,
    viewBoxRef,
    layerInteractionRef,
  }: {
    readonly panRef: MutableRefObject<CameraPoint>;
    readonly zoomRef: MutableRefObject<number>;
    readonly viewBoxRef: MutableRefObject<ViewBox>;
    readonly layerInteractionRef: MutableRefObject<IMapLayerInteractionState>;
  },
  easeRafRef: MutableRefObject<number | null>,
  setCamera: (next: CameraTarget) => void,
): (
  projectionMode: MapProjectionMode,
  step: MapIsometricRotationStep,
) => () => void {
  const hexesRef = useRef(hexes);
  hexesRef.current = hexes;
  const last = useRef<{
    readonly projectionMode: MapProjectionMode;
    readonly step: MapIsometricRotationStep;
  } | null>(null);
  return useCallback(
    (projectionMode, step) => {
      const previous = last.current;
      last.current = { projectionMode, step };
      return () => {
        if (
          !previous ||
          previous.projectionMode !== projectionMode ||
          previous.step === step
        )
          return;
        if (easeRafRef.current !== null) {
          cancelAnimationFrame(easeRafRef.current);
          easeRafRef.current = null;
        }
        setCamera(
          rotationPivotCamera({
            camera: { pan: panRef.current, zoom: zoomRef.current },
            viewBox: viewBoxRef.current,
            projectionMode,
            from: previous.step,
            to: step,
            tabletop: layerInteractionRef.current.tabletop,
            hexes: hexesRef.current ?? NO_HEXES,
          }),
        );
      };
    },
    [easeRafRef, layerInteractionRef, panRef, setCamera, viewBoxRef, zoomRef],
  );
}
