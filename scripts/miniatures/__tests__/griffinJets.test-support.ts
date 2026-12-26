/**
 * The five jets of the Griffin body: the middle of each outlet and how far it
 * reaches sideways and across that, in the units of a body 100 high. All blow
 * the same way. The body test compares them with the STL, so the gun test
 * needs only the painted model.
 */
import type { Vec3 } from '../bodies/mesh';

export interface IJet {
  readonly part: string;
  readonly middle: Vec3;
  readonly half: readonly [number, number];
}

export const GRIFFIN_JET_AXIS: Vec3 = [0, -0.85717, -0.51504];

export const GRIFFIN_JETS: readonly IJet[] = [
  {
    part: 'ct-frame-jet',
    middle: [0, -14.143, 64.552],
    half: [2.931, 0.902],
  },
  {
    part: 'lt-frame-jet',
    middle: [-7.351, -15.533, 69.718],
    half: [2.136, 0.902],
  },
  {
    part: 'rt-frame-jet',
    middle: [7.351, -15.533, 69.718],
    half: [2.136, 0.902],
  },
  {
    part: 'lt-frame-jet-low',
    middle: [-6.904, -13.447, 58.889],
    half: [1.391, 0.902],
  },
  {
    part: 'rt-frame-jet-low',
    middle: [6.904, -13.447, 58.889],
    half: [1.391, 0.902],
  },
];
