/**
 * CGR-1A1, adapted from Ellie_Valkyrie's "Dodger IIC - American Mecha"
 * (printables.com/model/779780, thingiverse.com/thing:6429690, CC BY-NC-SA 4.0).
 * All printed weapons leave with the upper hull. The gallery mounts the
 * stock guns on the same closed armor faces as custom ones.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IPinnedInput } from '../../sourceFiles';

import { partList, type IPart, type Mesh } from '../mesh';
import { arms } from './arms';
import { legs } from './legs';
import { torso } from './torso';

export const CHARGER_PRINT: IPinnedInput = {
  original: 'charger_iic.stl',
  sha256: 'd42ed0c2d799386994b72ddd75893f9bada6c454c97fc130af3ef0c5f08ec9e9',
};

export function charger(print: Mesh): IPart[] {
  const { parts, part } = partList();
  legs(print, part);
  torso(part);
  arms(part);
  return parts;
}
