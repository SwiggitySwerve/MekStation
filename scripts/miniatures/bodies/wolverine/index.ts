/** Adapt the standing WVR-6R to carry the gallery's separate weapon modules.
 * All three printed guns are discarded in the cuts, leaving no stock barrel
 * to strip or fit to another variant. */
import { partList, type IPart, type Mesh } from '../mesh';
import { arms, legs } from './limbs';
import { retainPrint } from './print';
import { cockpit, torso } from './torso';

export { WOLVERINE_PRINT } from './print';

export function wolverine(print: Mesh): IPart[] {
  const { parts, part } = partList();
  retainPrint(print, part);
  legs(part);
  torso(part);
  arms(part);
  cockpit(part);
  return parts;
}
