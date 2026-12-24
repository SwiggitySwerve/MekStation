/**
 * JVN-10N. The posed print supplies the stride, pelvis, leg hardware and
 * dome. Rebuild the upper body square to the line of fire, without guns.
 * @spec docs/miniature-weapon-mounts.md
 */
import { partList, type IPart, type Mesh } from '../mesh';
import { head } from './head';
import { arms, hull } from './hull';
import { leg } from './legs';
import { posedParts } from './print';
export { JAVELIN_PRINT } from './print';

export function javelin(print: Mesh): IPart[] {
  const { pelvis, dome, legs } = posedParts(print);
  const { parts, part } = partList();
  part('pelvis', pelvis);
  for (const limb of legs) leg(limb, part);
  hull(part);
  arms(part);
  head(dome, part);
  return parts;
}
