import { partList, type IPart } from '../mesh';
import { place } from '../solids';
import { gunArm, handArm } from './arms';
import { back } from './back';
import { chest } from './chest';
import { helmet } from './helmet';
import { hips } from './hips';
import { leg } from './legs';

/** Centurion CN9-A without its guns: the right sleeve, the launcher bay left
 * of the centre line and the laser panel right of it end in flat faces. */
export function centurion(): IPart[] {
  const { part, parts } = partList();
  chest(part);
  back(part);
  hips(part);
  // Narrow the helmet against the chest and keep the crest at full height.
  helmet((name, m) => part(name, place(m, { scale: [0.89, 0.9, 1] })));
  gunArm(part);
  handArm(part);
  for (const s of [1, -1] as const) leg(part, s);
  return parts;
}
