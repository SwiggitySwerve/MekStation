import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** HCT-3F with its hatchet in the right fist. The two forearm laser seats and
 * the right torso's autocannon housing are empty. The belt turns with the legs. */
export const hatchetman = sculptedBody(
  list,
  /^ct-(frame-waist|belt|skirt|buckle|frame-buckle|crotch|lamp|glass-lamp)/,
  ['ct-nozzle-box', 'll-lamp-bars', 'rl-lamp-bars'],
  { restore: ['ll-hip'] },
);
