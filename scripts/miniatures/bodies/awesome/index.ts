import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** AWS-8Q. The upper body turns on the toothed ring. Both arm assemblies
 * are new, down to the left hand and the open sleeve on the right. */
export const awesome = sculptedBody(
  list,
  /^ct-(groin-|hip-|pelvis)/,
  [
    'hd-sight-rim',
    'la-shoulder-socket',
    'ra-shoulder-socket',
    'la-pivot',
    'ra-pivot',
  ],
  'parts',
);
