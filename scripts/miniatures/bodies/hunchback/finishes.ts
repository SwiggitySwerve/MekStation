import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { enumerateShells } from '../../sourceShells';
import { readStl } from '../../stl';
import { sculptedBody, type ISculptedBody } from '../sculpted';
import { encodeStl } from '../stlFile';
import { hunchback } from './index';
import list from './parts.json';

const named = sculptedBody(
  list,
  /^ct-(pelvis|vee|tail|hip-ring|frame-(tail|hips|waist))(-|$)/,
  // The knuckle plates lift off simplified fists. Preserve the three panes too.
  [
    'la-frame-hand-knuckle-plate',
    'ra-frame-hand-knuckle-plate',
    'hd-glass-front',
    'hd-glass-left',
    'hd-glass-right',
  ],
);

/** The builder writes consecutive solids. A single paint name can include
 * several of them, such as the blocks of a foot. Give each its own budget. */
function solidCounts(): number[] {
  const { bytes } = encodeStl(hunchback().flatMap((part) => part.mesh));
  const { positions, indices } = readStl(bytes);
  return enumerateShells(positions, indices).map(
    ({ triangles }) => triangles.length,
  );
}

let counts: readonly number[] | undefined;

/** The parts of the body that the code here builds, painted by name. The rims
 * of the housing, the hatch and the knees are armor, not bare metal. */
export const hunchbackBody: ISculptedBody = {
  ...named,
  get boardParts() {
    return (counts ??= solidCounts());
  },
  finish(name) {
    const finish = named.finish(name);
    return finish.material === M.Weapon
      ? { ...finish, material: M.Armor }
      : finish;
  },
};
