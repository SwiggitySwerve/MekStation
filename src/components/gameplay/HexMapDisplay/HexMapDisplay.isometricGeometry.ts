import { HEX_SIZE } from '@/constants/hexMap';

import { normalizeRotationStep, rotateMapPoint } from './projection';

export const ISOMETRIC_ELEVATION_UNIT = 6;

export type IsometricExtrusionFaceId =
  | 'east'
  | 'southeast'
  | 'southwest'
  | 'west'
  | 'northwest'
  | 'northeast';

export interface IsometricExtrusionFace {
  readonly id: IsometricExtrusionFaceId;
  readonly edgeStartIndex: number;
  readonly edgeEndIndex: number;
}

const ISOMETRIC_EXTRUSION_FACES: readonly IsometricExtrusionFace[] = [
  { id: 'east', edgeStartIndex: 0, edgeEndIndex: 1 },
  { id: 'southeast', edgeStartIndex: 1, edgeEndIndex: 2 },
  { id: 'southwest', edgeStartIndex: 2, edgeEndIndex: 3 },
  { id: 'west', edgeStartIndex: 3, edgeEndIndex: 4 },
  { id: 'northwest', edgeStartIndex: 4, edgeEndIndex: 5 },
  { id: 'northeast', edgeStartIndex: 5, edgeEndIndex: 0 },
];

/**
 * The front side and the one to its left on screen, in that order; of a hex on
 * its point the lower right and lower left. The camera turns the board
 * clockwise, so the hex edge in front moves back one per step.
 */
export function getCameraFacingExtrusionFaces(
  rotationStep: number,
): readonly IsometricExtrusionFace[] {
  const start = normalizeRotationStep(Math.floor(1 - rotationStep));
  return [
    ISOMETRIC_EXTRUSION_FACES[start],
    ISOMETRIC_EXTRUSION_FACES[(start + 1) % 6],
  ];
}

function hexVertex({
  x,
  y,
  index,
}: {
  readonly x: number;
  readonly y: number;
  readonly index: number;
}): { readonly x: number; readonly y: number } {
  const angleRad = (Math.PI / 180) * 60 * index;
  return {
    x: x + HEX_SIZE * Math.cos(angleRad),
    y: y + HEX_SIZE * Math.sin(angleRad),
  };
}

function formatPoint(point: {
  readonly x: number;
  readonly y: number;
}): string {
  return `${Number(point.x.toFixed(3))},${Number(point.y.toFixed(3))}`;
}

/** One side in ground space, turned back so it hangs the same way on screen. */
export function buildIsometricExtrusionFacePoints({
  x,
  y,
  face,
  height,
  rotationStep,
}: {
  readonly x: number;
  readonly y: number;
  readonly face: IsometricExtrusionFace;
  readonly height: number;
  readonly rotationStep: number;
}): string {
  const drop = rotateMapPoint({ x: 0, y: height }, -rotationStep);
  const topStart = hexVertex({ x, y, index: face.edgeStartIndex });
  const topEnd = hexVertex({ x, y, index: face.edgeEndIndex });
  const bottomEnd = { x: topEnd.x + drop.x, y: topEnd.y + drop.y };
  const bottomStart = { x: topStart.x + drop.x, y: topStart.y + drop.y };
  return [topStart, topEnd, bottomEnd, bottomStart].map(formatPoint).join(' ');
}
