/**
 * Hunchback HBK-4G, an original MekStation design. The high right shoulder
 * carries the gun all the way back to the breech. The gallery fits the AC/20
 * to a flat mantlet so launchers can use the very same first seat.
 */
import { partList, type IPart } from '../mesh';
import { arms } from './arms';
import { cab } from './cab';
import { undercarriage } from './legs';
import { howitzer, torso } from './torso';

export function hunchback(): IPart[] {
  const { part, parts } = partList();
  undercarriage(part);
  torso(part);
  howitzer(part);
  cab(part);
  arms(part);
  return parts;
}
