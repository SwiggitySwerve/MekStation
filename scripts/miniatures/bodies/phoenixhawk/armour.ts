import type { Mesh, Vec3 } from '../mesh';
import type { IPlating } from '../plates';

import { plates } from '../sculpt';

/** Narrow reveals between the broad faces, with a recessed liner beneath. */
export function armour(points: readonly Vec3[], options: IPlating = {}): Mesh {
  return plates(points, {
    bevel: 0.37,
    coreBevel: 0.12,
    gap: 0.27,
    depth: 0.5,
    ...options,
  });
}
