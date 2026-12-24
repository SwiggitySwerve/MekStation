/** MiniHulkMechs, BattleTech Wolverine Collection, thingiverse.com/thing:6793888,
 * CC BY-NC-SA 4.0. The standing print is a single fused solid. */
import type { IPinnedInput } from '../../sourceFiles';

import {
  mapVertices,
  storedPoint,
  sub,
  type AddPart,
  type Mesh,
  type Vec3,
} from '../mesh';
import { crossings, keepBehind, pickShells, upright } from '../printCut';
import { pairs } from '../shapes';

export const WOLVERINE_PRINT: IPinnedInput = {
  original: 'Wolverine_6R_Static_repaired.stl',
  sha256: 'c6d212246332def35dbbd31e0bc217fa464f97845690488b6a93ac369755a945',
};

export const HIP = 44.8;
export const WAIST = 60.65;
export const KEEL = 64.8;
export const DECK = 75.6;
export const CORE = 11.1;

/** The gun shifts the print's bounding box in both directions. Recover the
 * bearing from a horizontal section through the two straight thighs. */
function center(print: Mesh): Mesh {
  const body = upright(print, '-y');
  const thighs = body.flatMap((t) => crossings(t, [0, 0, 1], 40));
  if (!thighs.length) throw Error('Wolverine print has no thigh section');
  const mid = (i: number) => {
    const line = thighs.map((p) => p[i]);
    return (Math.min(...line) + Math.max(...line)) / 2;
  };
  const pivot: Vec3 = [mid(0), mid(1), 0];
  return mapVertices(body, (p) => storedPoint(sub(p, pivot)));
}

/** Cut and cap before separating the shells. The magazine below the belt
 * and the wrist above it come away with the other outboard fragments. */
export function retainPrint(print: Mesh, part: AddPart): void {
  const body = center(print);
  const cut = (mesh: Mesh, point: Vec3, normal: Vec3) =>
    keepBehind(mesh, point, normal, 0.00001);
  const middle = (mesh: Mesh, name: string) =>
    pickShells('Wolverine', mesh).take(
      name,
      ({ lo, hi }) => lo[0] < 0 && hi[0] > 0,
    );
  const base = middle(cut(body, [0, 0, WAIST], [0, 0, 1]), 'lower body');
  const legs = pickShells('Wolverine', cut(base, [0, 0, HIP], [0, 0, 1]));
  part(
    'leg-right',
    legs.take('right leg', (s) => s.lo[0] > 0 && s.lo[2] === 0),
  );
  part(
    'leg-left',
    legs.take('left leg', (s) => s.hi[0] < 0 && s.lo[2] === 0),
  );
  part('pelvis', cut(base, [0, 0, HIP + 0.15], [0, 0, -1]));

  // Keep the ribbed hull between the new turntable and the cockpit deck.
  // Everything above the deck, including the laser and the SRM box, goes.
  let hull = middle(cut(body, [0, 0, KEEL], [0, 0, -1]), 'upper body');
  hull = cut(hull, [0, 0, DECK], [0, 0, 1]);
  for (const sign of [1, -1])
    hull = middle(cut(hull, [sign * CORE, 0, 0], [sign, 0, 0]), 'chest');
  part('hull', hull);

  // Match the sleeves to the raised right arm. Take only its upper armor,
  // clear of the gun, and mirror it for the new left arm.
  const sleeve = cut(body, [23.6, 0, 0], [-1, 0, 0]);
  pairs(part)('print-shoulder', cut(sleeve, [0, 0, 69.1], [0, 0, -1]));
}
