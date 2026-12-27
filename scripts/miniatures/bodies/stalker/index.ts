import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** STK-3F with open pods. Keep the socket walls, canopy and nose intact
 * when simplifying the individual solids for the board. */
export const stalker = sculptedBody(
  list,
  /^ct-(pelvis|hip)/,
  [
    'ra-rack',
    'la-rack',
    'ra-cradle',
    'la-cradle',
    'rt-rib',
    'lt-rib',
    'hd-hood',
    'hd-glass',
    'rt-collar',
    'lt-collar',
    'rt-mantle',
    'lt-mantle',
    'hd-temples-r',
    'hd-temples-l',
    'la-cowl',
    'ra-cowl',
    'ct-well-cover',
    'ra-lid',
    'la-lid',
    'hd-mask',
  ],
  'parts',
);
