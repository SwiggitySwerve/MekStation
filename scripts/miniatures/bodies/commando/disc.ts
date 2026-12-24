import type { Mesh } from '../mesh';

import { lathe } from '../solids';

/** An armoured disc along +Y with a stepped rim, for knees and shoulders. */
export const disc = (r: number, len: number, segs = 22): Mesh =>
  lathe(
    [
      [0, 0],
      [r, 0],
      [r, len * 0.5],
      [r - 0.45, len * 0.75],
      [r - 1.1, len * 0.75],
      [r - 1.2, len * 0.6],
      [r - 1.6, len * 0.6],
      [r - 1.75, len],
      [0, len],
    ],
    segs,
  );
