/** Dridge, Goliath, https://www.thingiverse.com/thing:4557336 (CC BY 4.0).
 * The working file includes an assembled Goliath and loose alternate turrets.
 * Centre the assembly on its hull, ignoring the footprint of the spares.
 */
import type { IPinnedInput } from '../../sourceFiles';

import { bounds } from '../measure';
import { lerp, mapVertices, mul, storedPoint, type Mesh } from '../mesh';
import { closeGaps, keepBehind, pickShells, type Cut } from '../printCut';
import { place } from '../solids';

export const GOLIATH_PRINT: IPinnedInput = {
  original: 'Goliath_Working_File.stl',
  sha256: 'bf0c72e099697958ff8b52bef771fccd105bf019af257f46709f24dcb180f69f',
};

export function assembly(print: Mesh) {
  const { lo, size } = bounds(print);
  const { take, takeRow } = pickShells('Goliath', print);
  const hull = take(
    'hull',
    (s) => s.size[0] > size[2] * 0.5 && s.size[1] > size[2] * 0.6,
  );
  const body = bounds(hull);
  const [x, y] = lerp(body.lo, body.hi, 0.5);
  const turret = take(
    'mounted turret',
    (s) => s.lo[0] < x && s.hi[0] > x && s.hi[2] > body.hi[2],
  );
  const scale = 100 / (bounds(turret).hi[2] - lo[2]);
  // The assembled hull faces -Y. Rotate it half a turn around its own centre.
  const normalize = (mesh: Mesh) =>
    mapVertices(mesh, ([a, b, c]) =>
      storedPoint(mul([x - a, y - b, c - lo[2]], scale)),
    );
  const crop = (mesh: Mesh, cut: Cut) =>
    closeGaps(keepBehind(normalize(mesh), ...cut, 1e-6));

  // Rebuild both feet and the rear shins above folds in the print. Use
  // the right leg of each pair for both sides to square the stance.
  function leg(front: boolean, floor: number) {
    const end = front ? 'front' : 'rear';
    const [right] = takeRow(
      ['right ' + end + ' leg', 'left ' + end + ' leg'],
      (s) => s.size[2] * scale > 50 && (front ? s.hi[1] < y : s.lo[1] > y),
      (s) => s.lo[0],
    );
    const thigh = crop(right, [
      [0, 0, floor],
      [0, 0, -1],
    ]);
    // Splay the rear pair so guns on the shins can fire past the front knees.
    return front ? thigh : place(thigh, { at: [10, 0, 0] });
  }
  return {
    hull: crop(hull, [
      [0, 14.5, 0],
      [0, 1, 0],
    ]),
    turret: crop(turret, [
      [0, 10.5, 0],
      [0, 1, 0],
    ]),
    front: leg(true, 12.5),
    rear: leg(false, 35.5),
  };
}
