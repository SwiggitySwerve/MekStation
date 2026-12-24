/**
 * Made-up shapes for the tests of bodies modelled in code.
 */
import type { Mesh, Vec3 } from '../bodies/mesh';

import { hull } from '../bodies/solids';

/** A sharp-edged cube of side 2 centred on the origin. */
export const cube = (): Mesh => {
  const c = [-1, 1];
  return hull(
    c.flatMap((x) => c.flatMap((y) => c.map((z): Vec3 => [x, y, z]))),
  );
};
