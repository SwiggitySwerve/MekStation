/**
 * Procedural low-poly token parts for the 3D battle view. Generic shapes only
 * (IP rule: no named-'Mech models, no mm-data art). Every part is a unit box
 * scaled and offset; forward is -z.
 */

import type { TokenShape3D } from './battleView3d.model';

export type PartTone = 'body' | 'dark' | 'glass';

export interface IPartSpec {
  readonly position: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly tone: PartTone;
}

/** Generic biped: legs, hips, torso, arms, cockpit glass. */
const BIPED: readonly IPartSpec[] = [
  { position: [-0.17, 0.3, 0], size: [0.18, 0.6, 0.24], tone: 'dark' },
  { position: [0.17, 0.3, 0], size: [0.18, 0.6, 0.24], tone: 'dark' },
  { position: [0, 0.64, 0], size: [0.46, 0.14, 0.3], tone: 'dark' },
  { position: [0, 0.9, 0], size: [0.62, 0.42, 0.42], tone: 'body' },
  { position: [-0.41, 0.82, 0], size: [0.15, 0.5, 0.2], tone: 'body' },
  { position: [0.41, 0.82, 0], size: [0.15, 0.5, 0.2], tone: 'body' },
  { position: [0, 1.06, -0.2], size: [0.24, 0.13, 0.08], tone: 'glass' },
];

/** Shoulder pods for heavier 'Mechs. */
const SHOULDER_PODS: readonly IPartSpec[] = [
  { position: [-0.25, 1.17, 0.04], size: [0.18, 0.14, 0.26], tone: 'dark' },
  { position: [0.25, 1.17, 0.04], size: [0.18, 0.14, 0.26], tone: 'dark' },
];

/** Generic tracked hull with a turret. */
const VEHICLE: readonly IPartSpec[] = [
  { position: [0, 0.14, 0], size: [0.7, 0.2, 1.0], tone: 'dark' },
  { position: [0, 0.32, 0.05], size: [0.6, 0.18, 0.8], tone: 'body' },
  { position: [0, 0.5, 0], size: [0.36, 0.16, 0.4], tone: 'body' },
  { position: [0, 0.52, -0.38], size: [0.07, 0.07, 0.5], tone: 'dark' },
];

/** Squad / point marker for infantry, battle armour, ProtoMechs, aero. */
const SMALL: readonly IPartSpec[] = [
  { position: [-0.18, 0.2, 0.08], size: [0.16, 0.4, 0.16], tone: 'body' },
  { position: [0.18, 0.2, 0.08], size: [0.16, 0.4, 0.16], tone: 'body' },
  { position: [0, 0.24, -0.16], size: [0.18, 0.48, 0.18], tone: 'body' },
  { position: [0, 0.04, 0], size: [0.6, 0.08, 0.6], tone: 'dark' },
];

/** Faceless, symmetric marker for a withheld contact: no type or heading. */
const CONTACT: readonly IPartSpec[] = [
  { position: [0, 0.04, 0], size: [0.6, 0.08, 0.6], tone: 'dark' },
  { position: [0, 0.32, 0], size: [0.3, 0.48, 0.3], tone: 'body' },
];

export function partsFor(
  shape: TokenShape3D,
  hasShoulderPods: boolean,
): readonly IPartSpec[] {
  if (shape === 'vehicle') return VEHICLE;
  if (shape === 'small') return SMALL;
  if (shape === 'contact') return CONTACT;
  return hasShoulderPods ? [...BIPED, ...SHOULDER_PODS] : BIPED;
}
