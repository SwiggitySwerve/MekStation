import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** QKD-4G without weapons. The belt turns above the hips. Keep the mask
 * intact so the inner corners of the windows stay open on the board. */
export const quickdraw = sculptedBody(list, /^ct-(pelvis|hip|groin|skirt)/, [
  'hd-mask',
]);
