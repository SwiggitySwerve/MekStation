import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** BNC-3E. The turntable sits above the single cast pelvis. */
export const banshee = sculptedBody(
  list,
  /^ct-pelvis$/,
  [
    // The vanes and ear discs collapse into flat shells at board size.
    'ct-vane-l0',
    'ct-vane-l1',
    'ct-vane-r0',
    'ct-vane-r1',
    'hd-ear-bearing-l',
    'hd-ear-bearing-r',
    // Keep the three mounting faces at their source depths.
    'lt-cap',
    'rt-cap',
    'hd-sensor-rim',
  ],
  'parts',
);
