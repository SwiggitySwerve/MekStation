import { partList, type IPart } from '../mesh';
import { arm } from './arms';
import { cockpit } from './cockpit';
import { leg } from './legs';
import { pelvis } from './pelvis';
import { torso } from './upper';

export function rifleman(): IPart[] {
  const { part, parts } = partList();
  torso(part);
  cockpit(part);
  pelvis(part);
  for (const side of [1, -1] as const) {
    arm(part, side);
    leg(part, side);
  }
  return parts;
}
