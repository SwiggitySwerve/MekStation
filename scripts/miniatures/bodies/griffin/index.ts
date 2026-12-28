import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** GRF-1N without its guns. The groin and the dark hip block stay with the
 * legs, and the belly turns above them. */
export const griffin = sculptedBody(
  list,
  /^ct-(frame-(hip|recess)|groin|rear-(block|flap|lug))/,
  ['la-frame-hand-thumb-tip'],
  { splitEdges: ['ra-upper-cap'] },
);
