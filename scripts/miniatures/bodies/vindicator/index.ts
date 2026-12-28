import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** VND-1R without its guns. The right arm ends in an empty housing. The hose
 * and the strut end at the right hip, so they turn with the pelvis. */
export const vindicator = sculptedBody(
  list,
  /^ct-(frame-(axle|hose|strut)|groin|hose|rear|tail)/,
  ['la-hand-side-2'],
  {
    restore: ['rl-knee-disc-out', 'ra-lug-eye'],
    splitEdges: ['ll-frame-hip'],
  },
);
