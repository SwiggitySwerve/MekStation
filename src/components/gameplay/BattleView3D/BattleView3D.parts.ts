/**
 * Clean low-poly tactical markers for the 3D battle view when a unit has no
 * artist miniature sculpt. Never renders a blocky multi-box BattleMech robot.
 * Every part is a unit box scaled and offset; forward is -z.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */

import type { TokenShape3D } from './battleView3d.model';

export type PartTone = 'body' | 'dark' | 'glass';

export interface IPartSpec {
  readonly position: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly tone: PartTone;
}

/** Clean low-profile tactical BattleMech marker: plinth, center beacon, and
 * forward directional fin (-z). Used only when no artist miniature is loaded. */
const TACTICAL_MECH: readonly IPartSpec[] = [
  { position: [0, 0.05, 0], size: [0.64, 0.1, 0.64], tone: 'dark' },
  { position: [0, 0.24, 0.04], size: [0.36, 0.28, 0.36], tone: 'body' },
  { position: [0, 0.2, -0.22], size: [0.16, 0.18, 0.2], tone: 'body' },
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
  _hasShoulderPods = false,
): readonly IPartSpec[] {
  if (shape === 'vehicle') return VEHICLE;
  if (shape === 'small') return SMALL;
  if (shape === 'contact') return CONTACT;
  return TACTICAL_MECH;
}
