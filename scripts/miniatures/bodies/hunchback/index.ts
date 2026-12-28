import { partList, type AddPart, type IPart } from '../mesh';
import { yaw } from '../shapes';
import { place } from '../solids';
import { arm } from './arms';
import { head } from './head';
import { housing } from './housing';
import { leg } from './legs';
import { pelvis } from './pelvis';
import { exchanger, torso } from './torso';

/** Hunchback HBK-4G body. All weapons are fitted later. */
export function hunchback(): IPart[] {
  const { part, parts } = partList();
  torso(part);
  exchanger(part);
  housing(part);
  head(part);
  const hips: AddPart = (name, m) =>
    part(name, place(yaw(m, 0, 0, -6), { at: [0, 0, -2] }));
  pelvis(hips);
  for (const s of [1, -1] as const) {
    arm(part, s);
    leg(part, s);
  }
  return parts;
}
