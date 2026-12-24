import { partList, type IPart } from '../mesh';
import { place } from '../solids';
import { arm } from './arms';
import { helmet } from './helmet';
import { leg } from './legs';
import { pack } from './pack';
import { receiver } from './receiver';
import { torso } from './torso';

/** Phoenix Hawk PXH-1 in a left-foot lead. */
export function phoenixHawk(): IPart[] {
  const { parts, part } = partList();
  torso(part);
  helmet((name, mesh) => part(name, place(mesh, { at: [0, 1.05, 0.38] })));
  for (const side of [1, -1] as const) {
    pack(part, side);
    arm(part, side);
    leg(part, side);
  }
  receiver(part);
  return parts;
}
