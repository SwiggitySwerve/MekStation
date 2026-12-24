import { partList, type IPart } from '../mesh';
import { eachSide } from '../shapes';
import { arms } from './arms';
import { helmet } from './helmet';
import { leg } from './leg';
import { trunk } from './trunk';

/** VLK-QA. The removable arm and chest weapons fit the bare armour facets. */
export function valkyrie(): IPart[] {
  const { part, parts } = partList();
  trunk(part);
  helmet(part);
  arms(part);
  eachSide((s) => leg(part, s));
  return parts;
}
