/**
 * Vulcan VL-2T. The original fin sits in a new yoke. The rest is built
 * from the armour and joints of the illustrated adaptation.
 */
import { partList, type IPart, type Mesh } from '../mesh';
import { arms } from './arms';
import { head } from './head';
import { legs } from './legs';
import { fin } from './print';
import { torso } from './torso';
import { yoke } from './yoke';

export { VULCAN_PRINT } from './print';

export function vulcan(print: Mesh): IPart[] {
  const { parts, part } = partList();
  part('artist-fin', fin(print));
  yoke(part);
  torso(part);
  head(part);
  arms(part);
  legs(part);
  return parts;
}
