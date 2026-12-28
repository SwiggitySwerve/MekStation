import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** PXH-1 without its guns. The bands of the waist stay with the belt, and the
 * chest turns above them. */
export const phoenixHawk = sculptedBody(
  list,
  /^ct-(apron|back-(band|core)|belt|buckle|cheek|frame-(hip-joint|socket|waist)|groin|link|socket|tail|waist-(clip|high|low|mid))/,
  [
    'hd-frame-tip-0-l',
    'hd-frame-tip-0-r',
    'la-frame-hand-thumb1',
    'ra-frame-hand-thumb1',
    'ct-link-0-l',
    'ct-link-0-r',
    'ct-link-1-l',
    'ct-link-1-r',
    'ct-link-2-l',
    'ct-link-2-r',
  ],
  {
    restore: [
      'rt-frame-exhaust',
      'll-thigh-back-3',
      'ct-socket-plate-r',
      'ct-frame-socket-l',
      'ct-frame-socket-r',
    ],
    splitEdges: ['hd-bulge', 'hd-mask'],
  },
);
