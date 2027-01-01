import { useCallback, useRef, type MutableRefObject } from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';

import { pixelToHex } from '@/constants/hexMap';

import type { ITabletopProjection } from './tabletopProjection';
import type { CameraTarget } from './useMapInteraction.actions';
import type { MapInteractionLatestRefs } from './useMapInteraction.refs';

import { groundFromScreen, mapDirections, projectMapPoint } from './projection';
import {
  cameraHexCenter,
  clampPanToViewBox,
  fitScale,
  type CameraPoint,
  type ViewBox,
} from './useMapInteraction.camera';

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

/** What a camera's numbers refer to. */
interface IDrawnBoard {
  readonly projectionMode: MapProjectionMode;
  readonly step: MapIsometricRotationStep;
  readonly viewBox: ViewBox;
  readonly tabletop?: ITabletopProjection | null;
}

const middleOf = ({ x, y, width, height }: ViewBox): CameraPoint => ({
  x: x + width / 2,
  y: y + height / 2,
});

/**
 * The camera that keeps a moved view's subject at the screen centre, at the
 * same size, after the board turns from one heading to another, or changes to a
 * view that frames it in another box. The subject is the ground point under the
 * centre, on the drawn top of the hex there (lift does not depend on heading).
 * The pan stays within the map bounds.
 */
function rotationPivotCamera({
  camera: { pan, zoom: drawnZoom },
  from,
  to,
  hexes,
  viewport,
}: {
  readonly camera: CameraTarget;
  readonly from: IDrawnBoard;
  readonly to: IDrawnBoard;
  readonly hexes: readonly IHexCoordinate[];
  readonly viewport: { readonly width: number; readonly height: number } | null;
}): CameraTarget {
  const oldMiddle = middleOf(from.viewBox);
  const middle = middleOf(to.viewBox);
  const zoom =
    viewport && from.viewBox !== to.viewBox
      ? (drawnZoom * fitScale(from.viewBox, viewport)) /
        fitScale(to.viewBox, viewport)
      : drawnZoom;
  const centre = {
    x: oldMiddle.x - pan.x / drawnZoom,
    y: oldMiddle.y - pan.y / drawnZoom,
  };
  const lift = subjectLift(
    centre,
    from.projectionMode,
    from.step,
    from.tabletop,
    hexes,
  );
  const unproject = groundFromScreen(
    mapDirections(from.projectionMode, from.step),
  );
  const ground = unproject({ x: centre.x, y: centre.y + lift });
  const turned = projectMapPoint(ground, to.projectionMode, to.step);
  const rise =
    from.projectionMode === to.projectionMode
      ? lift
      : (to.tabletop?.lift(pixelToHex(ground.x, ground.y)) ?? 0);
  return {
    zoom,
    pan: clampPanToViewBox(
      {
        x: (middle.x - turned.x) * zoom,
        y: (middle.y - turned.y + rise) * zoom,
      },
      zoom,
      to.viewBox,
    ),
  };
}

const NO_HEXES: readonly IHexCoordinate[] = [];

/**
 * Call once per camera layout pass with the committed heading. It returns
 * the action that turns a kept camera about its subject; the action does
 * nothing unless the heading changed in the same view since the previous pass,
 * or another view came with another viewBox. It cancels an ease aimed at a hex
 * framed for the old heading.
 */
export function useHeadingPivot(
  hexes: readonly IHexCoordinate[] | undefined,
  {
    panRef,
    zoomRef,
    viewBoxRef,
    layerInteractionRef,
  }: MapInteractionLatestRefs,
  easeRafRef: MutableRefObject<number | null>,
  setCamera: (next: CameraTarget) => void,
  viewportRect: () => {
    readonly width: number;
    readonly height: number;
  } | null,
): (
  projectionMode: MapProjectionMode,
  step: MapIsometricRotationStep,
) => () => void {
  const hexesRef = useRef(hexes);
  hexesRef.current = hexes;
  const last = useRef<IDrawnBoard | null>(null);
  return useCallback(
    (projectionMode, step) => {
      const from = last.current;
      const to: IDrawnBoard = {
        projectionMode,
        step,
        viewBox: viewBoxRef.current,
        tabletop: layerInteractionRef.current.tabletop,
      };
      last.current = to;
      return () => {
        if (!from) return;
        const turned =
          from.projectionMode === projectionMode
            ? from.step !== step
            : from.viewBox !== to.viewBox;
        if (!turned) return;
        if (easeRafRef.current !== null) {
          cancelAnimationFrame(easeRafRef.current);
          easeRafRef.current = null;
        }
        setCamera(
          rotationPivotCamera({
            camera: { pan: panRef.current, zoom: zoomRef.current },
            from,
            to,
            hexes: hexesRef.current ?? NO_HEXES,
            viewport: viewportRect(),
          }),
        );
      };
    },
    [
      easeRafRef,
      layerInteractionRef,
      panRef,
      setCamera,
      viewBoxRef,
      viewportRect,
      zoomRef,
    ],
  );
}
