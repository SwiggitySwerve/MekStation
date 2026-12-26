import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** CRD-3R without its guns. The launcher openings in the forearms and the hips
 * are empty. The ring of the waist stays with the legs. */
export const crusader = sculptedBody(
  list,
  /^ct-(belt|frame-waist|groin|pelvis|tab|tail)$/,
);
