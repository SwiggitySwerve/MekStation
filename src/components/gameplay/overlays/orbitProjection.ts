/**
 * The 3D camera as a projection for the marks of the Tabletop, so the same
 * layers draw over both pictures and one rule decides what each player sees.
 * It knows no three.js: the camera hands over its matrix.
 */
import type { MapIsometricRotationStep } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type {
  IOverlayPoint,
  ITabletopOverlayProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';

import {
  hexToWorld,
  renderedTop,
  type IBoard3D,
} from '../BattleView3D/boardGeometry';

export interface IOrbitView {
  /** Projection times view, column by column as WebGL has it. */
  readonly matrix: readonly number[];
  readonly width: number;
  readonly height: number;
  /** Screen pixels of one map unit where the camera looks. */
  readonly scale: number;
  /** The heading, in turns of 60 degrees. */
  readonly step: MapIsometricRotationStep;
}

/** Nearer than this, and behind the camera, all lies equally far outside. */
const NEAREST = 0.05;

/**
 * A point of the world on the picture, in pixels. Ground behind the camera
 * comes out far below the picture, so an edge that runs there leaves downward.
 */
export function orbitPoint(
  { matrix: m, width, height }: IOrbitView,
  x: number,
  y: number,
  z: number,
): IOverlayPoint {
  const w = Math.max(NEAREST, m[3] * x + m[7] * y + m[11] * z + m[15]);
  const across = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  const up = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  return { x: ((1 + across) / 2) * width, y: ((1 - up) / 2) * height };
}

/** All points are in map units at `view.scale`, which the overlay applies. */
export function orbitProjection(
  board: IBoard3D,
  view: IOrbitView,
): ITabletopOverlayProjection {
  const ground = (
    hex: Parameters<ITabletopOverlayProjection['center']>[0],
    offset: IOverlayPoint,
  ): IOverlayPoint => {
    const { x, z } = hexToWorld(hex);
    const cell = board.byKey.get(coordToKey(hex));
    const at = orbitPoint(
      view,
      x + offset.x / HEX_SIZE,
      cell ? renderedTop(cell) : 0,
      z + offset.y / HEX_SIZE,
    );
    return { x: at.x / view.scale, y: at.y / view.scale };
  };
  const center = (hex: Parameters<typeof ground>[0]) =>
    ground(hex, { x: 0, y: 0 });
  return {
    ground,
    center,
    screen: center,
    upright: '',
    rotationStep: view.step,
  };
}
