import { partList, type AddPart, type IPart } from '../mesh';
import { yaw } from '../shapes';
import { arm } from './arms';
import { back, chest } from './chest';
import { head } from './head';
import { leg } from './legs';
import { belly, pelvis } from './waist';

/** Enforcer ENF-4R body. All weapons are fitted later. */
export function enforcer(): IPart[] {
  const { part, parts } = partList();
  chest(part);
  back(part);
  belly(part);
  head(part);
  const hips: AddPart = (name, m) => part(name, yaw(m, 0, 0, 4));
  pelvis(hips);
  for (const s of [1, -1] as const) {
    arm(part, s);
    leg(part, s);
  }
  return parts;
}
