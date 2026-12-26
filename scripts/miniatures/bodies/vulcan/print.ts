import type { IPinnedInput } from '../../sourceFiles';

import { bounds } from '../measure';
import { type Mesh } from '../mesh';
import { crossings, keepBehind, type Cut } from '../printCut';
import { place } from '../solids';

/** Printed_Snail, "Vulcan - Battletech", thingiverse.com/thing:6109730,
 * CC BY 4.0. Download the original by hand. */
export const VULCAN_PRINT: IPinnedInput = {
  original: 'VL_-_v1.STL',
  sha256: 'a994656313ba01b60507cae6cd8965fc9d962dc4f0c16868953dde2570ef9345',
};

// The lettered base is fused to the feet. Measure the portion above its
// deck including the edges passing through it. Centring on the whole file
// would move the fin away from the bracket behind the cockpit.
function figure(print: Mesh): Mesh {
  const outline = print
    .filter((t) => t.some((p) => p[2] > 1e-6))
    .map((t) => [...t.filter((p) => p[2] >= 0), ...crossings(t, [0, 0, 1], 0)]);
  const { lo, hi, size } = bounds(outline);
  if (!(size[2] > 0)) throw Error('Vulcan print has no figure above the base');
  const scale = 100 / size[2];
  return place(print, {
    at: [((lo[0] + hi[0]) * scale) / 2, ((lo[1] + hi[1]) * scale) / 2, 0],
    rot: [0, 0, 180],
    scale,
  });
}

// The new yoke sets the pocket. Cut down to the shoulder line first
// so that none of the lateral planes pass through the legs or base.
const pocket: Cut[] = [
  [
    [0, 0, 88],
    [0, 0, -1],
  ],
  [
    [0, -0.6, 0],
    [0, 1, 0],
  ],
  [
    [6, 0, 0],
    [1, 0, 0],
  ],
  [
    [-6, 0, 0],
    [-1, 0, 0],
  ],
];

export function fin(print: Mesh): Mesh {
  const body = figure(print);
  // Only the crown of the fin reaches this high. Snap its centre to
  // the whole-unit grid of the spine before the four cuts.
  const crown = body.filter((t) => t.every((p) => p[2] > 97));
  if (!crown.length) throw Error('Vulcan print has no fin above the shoulders');
  const { lo, hi } = bounds(crown);
  let mesh = place(body, { at: [-Math.round((lo[0] + hi[0]) / 2), 0, 0] });
  for (const [point, normal] of pocket)
    mesh = keepBehind(mesh, point, normal, 1e-6);
  return mesh;
}
