/**
 * Where a hit strikes an aircraft in the air. Fighters: MegaMek 48fcb2f64
 * Aero.java:1337-1469. Small craft share the chart of a grounded DropShip
 * (SmallCraft.java:487-633). The tables for hits from above or below are not
 * here, since no shot here comes that way.
 */

import { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';
import { type D6Roller, defaultD6Roller, roll2d6 } from '../diceTypes';
import { resolveSmallCraftHitLocationArc } from './groundedDropshipHit';
import { AerospaceAttackDirection } from './state';

export interface IAerospaceHitLocation {
  /** Arc the damage lands against. */
  readonly arc: AerospaceArc;
  /** The table read: a spheroid's roll may turn another side to the shot. */
  readonly direction: AerospaceAttackDirection;
  readonly roll: {
    readonly dice: readonly number[];
    readonly total: number;
  };
}

const { NOSE, LEFT_WING, RIGHT_WING, AFT } = AerospaceArc;

/** The table of a side whose wing is `near`, for the rolls 2 to 12. */
const side = (near: AerospaceArc): readonly AerospaceArc[] => [
  NOSE,
  near,
  NOSE,
  NOSE,
  near,
  near,
  near,
  AFT,
  AFT,
  near,
  AFT,
];

/** The arcs for the location rolls 2 to 12, in order. */
const FIGHTER_TABLE: Readonly<
  Record<AerospaceAttackDirection, readonly AerospaceArc[]>
> = {
  [AerospaceAttackDirection.FRONT]: [
    NOSE,
    NOSE,
    RIGHT_WING,
    RIGHT_WING,
    NOSE,
    NOSE,
    NOSE,
    LEFT_WING,
    LEFT_WING,
    NOSE,
    NOSE,
  ],
  [AerospaceAttackDirection.SIDE_LEFT]: side(LEFT_WING),
  [AerospaceAttackDirection.SIDE_RIGHT]: side(RIGHT_WING),
  [AerospaceAttackDirection.REAR]: [
    AFT,
    AFT,
    RIGHT_WING,
    RIGHT_WING,
    AFT,
    AFT,
    AFT,
    LEFT_WING,
    LEFT_WING,
    AFT,
    AFT,
  ],
};

/** The arc that a location roll strikes from this direction. */
export function aerospaceArcForRoll(
  direction: AerospaceAttackDirection,
  total: number,
  isSmallCraft = false,
): AerospaceArc {
  if (isSmallCraft) return resolveSmallCraftHitLocationArc(direction, total);
  const arc = FIGHTER_TABLE[direction][total - 2];
  if (!arc) throw new RangeError(`Not a 2d6 location roll: ${total}`);
  return arc;
}

export interface IDetermineAerospaceHitLocationOptions {
  readonly isSmallCraft?: boolean;
  /**
   * A spheroid in the air then rolls 1d6: 1 turns its front to the shot, 6 its
   * rear (SmallCraft.java:427-440).
   */
  readonly isSpheroid?: boolean;
  /** Inject d6 roller for deterministic testing. */
  readonly diceRoller?: D6Roller;
}

/** Roll 2d6 for the arc a hit from `from` strikes. */
export function determineAerospaceHitLocation(
  from: AerospaceAttackDirection,
  options: IDetermineAerospaceHitLocationOptions = {},
): IAerospaceHitLocation {
  const roller = options.diceRoller ?? defaultD6Roller;
  const { dice, total } = roll2d6(roller);
  const turned = options.isSpheroid ? roller() : 0;
  const direction =
    turned === 1
      ? AerospaceAttackDirection.FRONT
      : turned === 6
        ? AerospaceAttackDirection.REAR
        : from;
  return {
    arc: aerospaceArcForRoll(direction, total, options.isSmallCraft),
    direction,
    roll: { dice, total },
  };
}
