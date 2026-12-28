import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** ENF-4R without its guns. Both forearms end in an empty sleeve. The belt
 * and its dark core stay with the legs, and the belly turns above them. */
export const enforcer = sculptedBody(
  list,
  /^ct-(belt|crotch|frame-(axle|belt|disc|tab|waist-front)|hip|rear|tab)/,
  [],
  {
    restore: [
      'll-instep',
      'll-strap-edge-in',
      'll-strap-edge-out',
      'rl-strap-edge-in',
      'rl-strap-edge-out',
    ],
  },
);
