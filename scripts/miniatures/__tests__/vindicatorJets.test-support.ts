/**
 * The jet of the Vindicator body: the middle of its outlet and how far it
 * reaches sideways and across that, in the units of a body 100 high. The body
 * test compares it with the STL, so the gun test needs only the painted model.
 */
import type { Vec3 } from '../bodies/mesh';

export const VINDICATOR_JET: {
  readonly part: string;
  readonly middle: Vec3;
  readonly axis: Vec3;
  readonly half: readonly [number, number];
} = {
  part: 'ct-frame-jet',
  middle: [0, -22.024, 66.923],
  axis: [0, -0.69466, -0.71934],
  half: [3.235, 0.935],
};
