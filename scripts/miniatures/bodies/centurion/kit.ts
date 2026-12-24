import type { Mesh, Point2, Vec3 } from '../mesh';
import type { IPlating } from '../plates';

import { plates } from '../sculpt';
import { box, extrude, facePart, mirrorX, type Side } from '../shapes';
import { lathe } from '../solids';

/** Broad flat faces with crisp edges and narrow seams. */
export const armour = (points: readonly Vec3[], options: IPlating = {}): Mesh =>
  plates(points, {
    bevel: 0.34,
    coreBevel: 0.12,
    gap: 0.28,
    depth: 0.5,
    ...options,
  });

/** Places a mesh made for the unit's right on either side. */
export const onSide =
  (s: Side) =>
  (mesh: Mesh): Mesh =>
    s > 0 ? mesh : mirrorX(mesh);

/** A raised panel with its own outline, [across, up] seen from outside. */
export const panel = (
  at: Vec3,
  direction: Vec3,
  outline: readonly Point2[],
  height = 0.5,
  up?: Vec3,
): Mesh => facePart(at, direction, extrude(outline, -0.6, height, 0.28), up);

/** Rimmed cover plate of a joint, facing `direction`. */
export const cover = (
  at: Vec3,
  direction: Vec3,
  r: number,
  height: number,
): Mesh =>
  facePart(
    at,
    direction,
    lathe(
      [
        [0, -1],
        [r, -1],
        [r, height - 0.35],
        [r - 0.35, height],
        [r - 0.85, height],
        [r - 1.05, height - 0.3],
        [0, height - 0.3],
      ],
      28,
    ),
  );

/** The dark slot across the middle of a cover plate. */
export const slot = (
  at: Vec3,
  direction: Vec3,
  r: number,
  height: number,
): Mesh =>
  facePart(
    at,
    direction,
    box(-r, r, height - 0.8, height - 0.14, -r * 0.24, r * 0.24, 0.2),
  );

/** Round pin with a flat head. */
export const pin = (at: Vec3, direction: Vec3, r: number, h = 0.3): Mesh =>
  facePart(
    at,
    direction,
    lathe(
      [
        [0, -0.6],
        [r, -0.6],
        [r, h - 0.12],
        [r - 0.12, h],
        [0, h],
      ],
      12,
    ),
  );
