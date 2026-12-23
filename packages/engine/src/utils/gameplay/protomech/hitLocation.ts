/**
 * ProtoMech Hit Location Module
 *
 * Owns the ProtoMech 2d6 hit-location table. Pinned MegaMek
 * (`goalPins.megamek` 48fcb2f64a1b3f2d575707ce5653dad64927b587) uses one
 * table for every attack direction:
 *   `megamek/src/megamek/common/units/ProtoMek.java:661-737`
 *   (`rollHitLocation`, normal table):
 *     2 = Main Gun, 3 = Near Miss, 4 = Right Arm, 5 = Legs,
 *     6-8 = Torso, 9 = Legs, 10 = Left Arm, 11 = Near Miss, 12 = Head.
 *   Quads have no arms, so arm results hit the Legs (`ProtoMek.java:698-731`).
 *   The ProtoMech table carries no through-armor-critical effect.
 *
 * A ProtoMech without a main gun has no main-gun structure, so damage that
 * lands there transfers whole to the torso (`ProtoMek.java:745-749`,
 * `TWDamageManager.java:594,646`); this module resolves that slot to the
 * torso directly.
 */

import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

/** Hit-table result. `near_miss` hits the unit without dealing damage. */
export type ProtoHitSlot =
  | 'main_gun'
  | 'near_miss'
  | 'right_arm'
  | 'left_arm'
  | 'legs'
  | 'torso'
  | 'head';

/** Pinned `ProtoMek.rollHitLocation` normal table (`ProtoMek.java:685-736`). */
export const PROTO_HIT_TABLE: Readonly<Record<number, ProtoHitSlot>> = {
  2: 'main_gun',
  3: 'near_miss',
  4: 'right_arm',
  5: 'legs',
  6: 'torso',
  7: 'torso',
  8: 'torso',
  9: 'legs',
  10: 'left_arm',
  11: 'near_miss',
  12: 'head',
};

export interface IProtoHitLocationOptions {
  readonly chassisType: ProtoChassis;
  readonly hasMainGun: boolean;
}

/**
 * Translate a hit slot to the ProtoMech location that takes the damage, or
 * `null` for a near miss.
 */
export function mapSlotToLocation(
  slot: ProtoHitSlot,
  chassisType: ProtoChassis,
  hasMainGun: boolean,
): ProtoLocation | null {
  const isQuad = chassisType === ProtoChassis.QUAD;
  switch (slot) {
    case 'near_miss':
      return null;
    case 'head':
      return ProtoLocation.HEAD;
    case 'torso':
      return ProtoLocation.TORSO;
    case 'main_gun':
      return hasMainGun ? ProtoLocation.MAIN_GUN : ProtoLocation.TORSO;
    case 'legs':
      return ProtoLocation.LEGS;
    case 'left_arm':
      return isQuad ? ProtoLocation.LEGS : ProtoLocation.LEFT_ARM;
    case 'right_arm':
      return isQuad ? ProtoLocation.LEGS : ProtoLocation.RIGHT_ARM;
  }
}

/** Outcome of a ProtoMech hit-location roll. */
export interface IProtoHitLocationResult {
  readonly dice: readonly [number, number];
  readonly roll: number;
  readonly slot: ProtoHitSlot;
  /** Location that takes the damage; `null` on a near miss. */
  readonly location: ProtoLocation | null;
}

/** Resolve a ProtoMech hit location from an already-rolled 2d6 result. */
export function determineProtoHitLocationFromRoll(
  dice: readonly [number, number],
  options: IProtoHitLocationOptions,
): IProtoHitLocationResult {
  const [d1, d2] = dice;
  const roll = d1 + d2;
  const slot = PROTO_HIT_TABLE[roll];
  if (slot === undefined) {
    throw new Error(`ProtoMech hit-location roll out of range: ${roll}`);
  }
  return {
    dice: [d1, d2],
    roll,
    slot,
    location: mapSlotToLocation(slot, options.chassisType, options.hasMainGun),
  };
}
