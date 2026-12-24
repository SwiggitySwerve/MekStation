/** TBT-5N. Keep the kit's helmet, neck, rear hull and standing stance.
 * The replacement chest and arms carry the five removable stock weapons. */
import { partList, type IPart, type Mesh } from '../mesh';
import { chest, arms, legArmour } from './armor';
import { printParts } from './print';

export { TREBUCHET_INPUTS } from './print';

export function trebuchet(torso: Mesh, legs: Mesh): IPart[] {
  const print = printParts(torso, legs);
  const { parts, part } = partList();
  for (const [name, mesh] of Object.entries(print)) part(name, mesh);
  chest(part);
  arms(part);
  legArmour(part);
  return parts;
}
