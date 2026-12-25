import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** PXH-1 without its guns. The bands of the waist stay with the belt, and the
 * chest turns above them. */
export const phoenixHawk = sculptedBody(
  list,
  /^ct-(apron|back-(band|core)|belt|buckle|cheek|frame-(hip-joint|socket|waist)|groin|link|socket|tail|waist-(clip|high|low|mid))/,
);
