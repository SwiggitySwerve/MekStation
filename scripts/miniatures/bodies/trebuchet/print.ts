import type { IPinnedInput } from '../../sourceFiles';

import { bounds } from '../measure';
import { lerp, mapVertices, type Mesh } from '../mesh';
import { pickShells, closeGaps, keepBehind } from '../printCut';

/** Cato_Zilks, Battletech Trebuchet, thingiverse.com/thing:5093903,
 * CC BY-NC 4.0. Both plates share the kit's standing frame, facing -Y. */
export const TREBUCHET_INPUTS: readonly [IPinnedInput, IPinnedInput] = [
  {
    original: 'Trenchie_5N_torso.stl',
    sha256: '4db9cc6a3bee155a66961e08f8cf59b68a3a4e6127c8a3aa42fc86089b6cd738',
  },
  {
    original: 'Trenchie_LEGS_jj_stand.stl',
    sha256: '779ef1f120fecfb05c2abdc06a2a6911b019ac5faba3b3d78791decd8cb2ce89',
  },
];

/** Scale both plates together, over the centre of the neck bearing. The
 * cut across the chest takes out the sculpted launcher, including its wells.
 * The new breastplate closes over it. Leave the small face stud off too. */
export function printParts(torso: Mesh, legs: Mesh) {
  const kit = pickShells('Trebuchet', torso);
  const hull = kit.take('hull', (s) => s.lo[2] < 30);
  const head = kit.take('helmet', (s) => s.hi[2] > 42);
  const neck = kit.take('neck', (s) => s.lo[2] > 38 && s.hi[2] < 42);
  const { lo, hi } = bounds(neck);
  const [x, y] = lerp(lo, hi, 0.5);
  const floor = bounds(legs).lo[2];
  const scale = 100 / (bounds(head).hi[2] - floor);
  const stand = (m: Mesh) =>
    mapVertices(m, ([a, b, c]) => [
      (x - a) * scale,
      (y - b) * scale,
      (c - floor) * scale,
    ]);
  return {
    back: closeGaps(keepBehind(stand(hull), [0, 2.5, 0], [0, 1, 0])),
    head: stand(head),
    neck: stand(neck),
    legs: closeGaps(stand(legs)),
  };
}
