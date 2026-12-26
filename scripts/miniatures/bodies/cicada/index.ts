import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** Walking CDA-2A adapted from the credited CDA-3M. The short shield arms
 * turn with the hull. The hip socket and groin stay with the legs. */
export const cicada = sculptedBody(list, /^ct-(hip-|pelvis|groin-)/, [
  // The thin teeth fold inward if their front edges collapse.
  'ct-hip-rim-teeth',
]);
