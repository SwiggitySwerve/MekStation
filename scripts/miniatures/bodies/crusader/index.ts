import { partList, type AddPart, type IPart } from '../mesh';
import { eachSide } from '../shapes';
import { arm } from './arm';
import { chest } from './chest';
import { tilt } from './form';
import { helmet } from './helmet';
import { leg } from './leg';
import { pack } from './pack';
import { pelvis } from './pelvis';

/** The Crusader, 100 tall, facing +Y with its right side toward +X. */
export function crusader(): IPart[] {
  const { part, parts } = partList();
  const upper: AddPart = (name, m) => part(name, tilt(m));
  // The standing part comes first, then everything that turns on the waist.
  pelvis(part);
  eachSide((s) => leg(part, s));
  chest(upper);
  pack(upper, part);
  helmet(upper);
  eachSide((s) => arm(part, s));
  return parts;
}
