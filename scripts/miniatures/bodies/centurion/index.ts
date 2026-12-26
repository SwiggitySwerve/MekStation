import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** CN9-A with an empty left launcher bay and an open sleeve on the right arm.
 * The chest hatch turns with the torso. The pelvic hatch stays below the belt. */
export const centurion = sculptedBody(
  list,
  /^ct-(frame-(waist|belt|pelvis|bumper|axle)|belt|bearing-clip|pelvis|vent-|hatch$|rear-(disc|louvre)|lamp|bumper)/,
  [
    'la-elbow-lug-1',
    'la-frame-hand',
    'la-finger-c2',
    'hd-nape-side-b-l',
    'hd-nape-side-b-r',
    'hd-crest-hook-l',
    'hd-crest-hook-r',
    'hd-nape-side-a-l',
    'hd-nape-side-a-r',
    'ct-bearing-clip-l',
  ],
);
