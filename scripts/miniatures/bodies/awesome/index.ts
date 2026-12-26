import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** AWS-8Q. The upper body turns on the toothed ring. Both arm assemblies
 * are new, down to the left hand and the open sleeve on the right. */
export const awesome = sculptedBody(
  list,
  /^ct-(groin-|hip-|pelvis)/,
  [
    // The two shoulder rings carry teeth. Keep the crown hatch under its lug.
    'lt-drum-end',
    'rt-drum-end',
    'hd-port-hatch',
    // Each PPC needs its seat, raised lip and the bore in the surrounding plate.
    'lt-frame-mount',
    'rt-frame-mount',
    'ra-frame-mount',
    'lt-mount-rim',
    'rt-mount-rim',
    'ra-mount-rim',
    'lt-mantle',
    'rt-mantle',
    'ra-sleeve',
    'hd-sight-rim',
    'la-shoulder-socket',
    'ra-shoulder-socket',
    'la-pivot',
    'ra-pivot',
  ],
  'parts',
);
