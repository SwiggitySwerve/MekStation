import { partList, type AddPart, type IPart } from '../mesh';
import { yaw } from '../shapes';
import { arm } from './arms';
import { back, pelvis } from './back';
import { helmet } from './helmet';
import { leg } from './legs';
import { torso } from './torso';

/** Degrees the hips and legs turn to the left under the chest. */
export const HIP_TURN = 9;

/** Vindicator VND-1R body. All weapons are fitted later. */
export function vindicator(): IPart[] {
  const { part, parts } = partList();
  torso(part);
  back(part);
  helmet(part);
  const hips: AddPart = (name, m) => part(name, yaw(m, 0, 0, -HIP_TURN));
  pelvis(hips);
  for (const s of [1, -1] as const) {
    arm(part, s);
    leg(hips, s);
  }
  return parts;
}
