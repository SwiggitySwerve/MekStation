import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** ZEU-6S. Keep the windows, weapon seats and stance through board simplification. */
export const zeus = sculptedBody(
  list,
  /^ct-(pelvis|hip|groin|skirt)/,
  [
    'ct-seat-ct',
    'lt-seat-lt',
    'lt-seat-rear',
    'la-housing',
    'ra-housing',
    'hd-rim-aerial-lt',
    'hd-rim-aerial-rt',
    'hd-glass-lower',
    'hd-glass-upper',
    'hd-frame-upper',
    'hd-frame-lower',
    'rl-heel',
    'lt-wing',
    'hd-chin',
    'rl-toe',
    'hd-post-lt',
    'hd-post-rt',
    'ct-ear-lt',
    'ct-ear-rt',
    'ct-louvers-lt',
    'ct-louvers-rt',
    'll-link-inner',
    'll-link-outer',
    'll-bearing-high',
    'rl-link-inner',
    'rl-link-outer',
    'rl-bearing-high',
    'll-heel',
  ],
  'parts',
);
