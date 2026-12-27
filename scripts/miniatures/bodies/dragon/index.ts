import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** DRG-1N. The belt and its two tabs follow the pelvis below the waist ring. */
export const dragon = sculptedBody(
  list,
  /^ct-(pelvis|hip|groin|belt)/,
  [
    // Keep both hubs attached and the right sleeve and rear bore open.
    'la-drum-bearing',
    'ra-drum-bearing',
    'ra-socket',
    'lt-pack',
    'lt-socket-rim',
  ],
  'parts',
);
