import { partList, type IPart } from '../mesh';
import { arm } from './arms';
import { head } from './head';
import { launcher } from './launcher';
import { leg } from './legs';
import { pelvis } from './pelvis';
import { trunk } from './torso';

/** BattleMaster BLR-1G, unarmed: the guns are fitted to its flat faces. */
export function battlemaster(): IPart[] {
  const { part, parts } = partList();
  trunk(part);
  launcher(part);
  head(part);
  pelvis(part);
  for (const s of [1, -1] as const) {
    arm(part, s);
    leg(part, s);
  }
  return parts;
}
