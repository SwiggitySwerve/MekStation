import type { AddPart, Mesh, Vec3 } from '../mesh';
import type { IPlane } from '../plates';

import { loft, plates, type Level } from '../sculpt';
import { facePart } from '../shapes';
import { lathe } from '../solids';

/** Flat armour with narrow joints between the large planes. */
export function armour(
  levels: Level[],
  cuts: IPlane[] = [],
  keep: IPlane[] = [],
  bevel = 0.42,
): Mesh {
  return plates(loft(levels), {
    bevel,
    coreBevel: 0.13,
    gap: 0.23,
    depth: 0.54,
    cuts,
    keep,
  });
}

/** A flared lip with a recessed dark throat. The axis points out of the bell. */
export function exhaust(
  part: AddPart,
  tag: string,
  at: Vec3,
  axis: Vec3,
  r: number,
  end: number,
): void {
  part(
    'rim' + tag,
    facePart(
      at,
      axis,
      lathe(
        [
          [0, -1],
          [r * 0.94, -1],
          [r * 0.92, end - 0.95],
          [r, end - 0.35],
          [r, end - 0.12],
          [r * 0.95, end],
          [r * 0.78, end],
          [r * 0.75, end - 0.15],
          [r * 0.7, end - 1.16],
          [0, end - 1.16],
        ],
        16,
      ),
    ),
  );
  part(
    'frame-throat' + tag,
    facePart(
      at,
      axis,
      lathe(
        [
          [0, end - 1.5],
          [r * 0.76, end - 1.5],
          [r * 0.73, end - 0.74],
          [0, end - 0.74],
        ],
        16,
      ),
    ),
  );
}
