import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { sculptedBody, type ISculptedBody } from '../sculpted';
import list from './parts.json';

const named = sculptedBody(
  list,
  /^ct-(pelvis|vee|tail|hip-ring|frame-(tail|hips|waist))(-|$)/,
);

/** The parts of the body that the code here builds, painted by name. The rims
 * of the housing, the hatch and the knees are armor, not bare metal. */
export const hunchbackBody: ISculptedBody = {
  ...named,
  // Without its slats the window would lose its glass on the map.
  keeps: /^hd-(glass|slat|window)-/,
  finish(name) {
    const finish = named.finish(name);
    return finish.material === M.Weapon
      ? { ...finish, material: M.Armor }
      : finish;
  },
};
