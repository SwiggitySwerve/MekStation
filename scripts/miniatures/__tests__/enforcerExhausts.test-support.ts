/**
 * The two exhausts in the pack of the Enforcer body: the middle of each outlet
 * and how far it reaches sideways and across that, in the units of a body 100
 * high. The body test compares them with the STL, so the gun test needs only
 * the painted model.
 */
import type { Vec3 } from '../bodies/mesh';

export const ENFORCER_EXHAUSTS: {
  readonly outlets: readonly {
    readonly part: string;
    readonly middle: Vec3;
  }[];
  readonly axis: Vec3;
  readonly half: readonly [number, number];
} = {
  outlets: [
    { part: 'ct-frame-vent-floor-l', middle: [-3.238, -13.573, 67.036] },
    { part: 'ct-frame-vent-floor-r', middle: [3.238, -13.573, 67.036] },
  ],
  axis: [0, -0.88836, -0.45915],
  half: [2.115, 2.337],
};
