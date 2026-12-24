/** Fireboy - American Mecha by Ellie_Valkyrie, CC BY-NC-SA 4.0.
 * https://www.printables.com/model/779789-fireboy-american-mecha
 * https://www.thingiverse.com/thing:6210674
 * Rebuilt above the thighs. All gun positions are closed armor, including
 * the rear flamer. The interchangeable weapons are fitted at assembly.
 * @spec docs/miniature-weapon-mounts.md */
import type { IPinnedInput } from '../../sourceFiles';

import { partList, type Mesh, type IPart } from '../mesh';
import { arms } from './arms';
import { hull } from './hull';
import { legs } from './legs';

export const FIRESTARTER_PRINT: IPinnedInput = {
  original: 'fs9_firestarter_no_base.stl',
  sha256: 'ee22b385199779b5f87cf640a7afbff30ac0d1bfa9e5456baef3fea025611720',
};

export function firestarter(print: Mesh): IPart[] {
  const { parts, part } = partList();
  legs(print, part);
  hull(part);
  arms(part);
  return parts;
}
