/**
 * Where a hit on a vehicle lands: Total Warfare's Combat Vehicle Hit Location
 * Table, as MegaMek 48fcb2f64 rolls it (`Tank.java:1314-1468`).
 *
 * On a front roll of 5 this MegaMek reads the left side
 * (`Tank.java:1387-1389`), as it does on a 9. The printed table, and its
 * own VTOL table (`VTOL.java:248-263`), give the right side, which is used here.
 */

import type {
  IVehicleHitLocationResult,
  VehicleAttackDirection,
  VehicleHitLocation,
  VehicleSixSide,
  VehicleSixSideClass,
} from '@/types/gameplay';

import { type D6Roller, defaultD6Roller, dicePair, roll2d6 } from './diceTypes';
import { aimHolds } from './hitLocation';
import { vehicleSixSideHit } from './vehicleSixSides';

/** The side facing the attacker. */
const STRUCK_SIDE: Readonly<
  Record<VehicleAttackDirection, VehicleHitLocation>
> = {
  front: 'front',
  left: 'left_side',
  right: 'right_side',
  rear: 'rear',
};

/** The side facing away, which no roll from this direction hits. */
export function sideFacingAway(
  direction: VehicleAttackDirection | VehicleSixSide,
): VehicleHitLocation {
  const opposite: Record<typeof direction, VehicleHitLocation> = {
    front: 'rear',
    left: 'right_side',
    right: 'left_side',
    rear: 'front',
    front_left: 'rear_right',
    front_right: 'rear_left',
    rear_left: 'front_right',
    rear_right: 'front_left',
  };
  return opposite[direction];
}

/** The side a roll of 5 hits instead of the struck one. */
const ON_FIVE: typeof STRUCK_SIDE = {
  front: 'right_side',
  left: 'front',
  right: 'front',
  rear: 'left_side',
};

/** The side a roll of 9 hits instead of the struck one. */
const ON_NINE: typeof STRUCK_SIDE = {
  front: 'left_side',
  left: 'rear',
  right: 'rear',
  rear: 'right_side',
};

export interface IVehicleHitLocationOptions {
  /** A VTOL has a table of its own. */
  readonly isVTOL?: boolean;
  /** Without a turret, its rolls hit the struck side. */
  readonly hasTurret?: boolean;
  /**
   * A battle armor squad's swarm: a critical roll wherever it lands, except on
   * a side hull-down cover fixes (Tank.java:1322-1361, 1463-1466).
   */
  readonly critical?: boolean;
  /** Two turrets: another die picks the one that is hit. */
  readonly hasSecondTurret?: boolean;
  /** Six armor sides, and whose table they use (`vehicleSixSides.ts`). */
  readonly sixSides?: VehicleSixSideClass;
  /**
   * An aimed shot: the dice given decide whether the aim holds. `roll` makes
   * the ordinary location roll when it does not.
   */
  readonly aimed?: {
    readonly location: VehicleHitLocation;
    readonly roll: () => readonly [number, number];
  };
  /** Fixed-location rules for hull-down vehicles and vehicle-mode QuadVees. */
  readonly hullDown?: {
    /** True when the target is currently hull-down. */
    readonly active?: boolean;
    /** True when the target entered hull-down through a backward movement step. */
    readonly backedIntoHullDown?: boolean;
  };
}

/** Which of two turrets is hit (`Tank.java:1427-1440`); one die, if there are two. */
function rollTurret(
  direction: VehicleAttackDirection | VehicleSixSide,
  { hasSecondTurret }: IVehicleHitLocationOptions,
  d6: D6Roller,
): VehicleHitLocation {
  if (!hasSecondTurret) return 'turret';
  const modifier = direction === 'front' ? -2 : direction === 'rear' ? 2 : 0;
  return d6() + modifier <= 3 ? 'turret_2' : 'turret';
}

/** The VTOL column (`VTOL.java:208-277`); a rear shot strays as a front one. */
function vtolLocation(
  roll: number,
  direction: VehicleAttackDirection,
  { hasTurret }: IVehicleHitLocationOptions,
): VehicleHitLocation {
  const fromSide = direction === 'left' || direction === 'right';
  switch (roll) {
    case 3:
    case 10:
    case 11:
    case 12:
      return 'rotor';
    case 4:
      return hasTurret ? 'turret' : 'rotor';
    case 5:
      return fromSide ? 'front' : 'right_side';
    case 9:
      return fromSide ? 'rear' : 'left_side';
    default:
      return STRUCK_SIDE[direction];
  }
}

/** A four-sided vehicle is struck on one of four sides. */
function fourSided(
  direction: VehicleAttackDirection | VehicleSixSide,
): VehicleAttackDirection {
  if (
    direction === 'front_right' ||
    direction === 'front_left' ||
    direction === 'rear_right' ||
    direction === 'rear_left'
  )
    throw new Error(`A vehicle with four sides has no ${direction}`);
  return direction;
}

function tableLocation(
  roll: number,
  direction: VehicleAttackDirection,
  options: IVehicleHitLocationOptions,
  d6: D6Roller,
): VehicleHitLocation {
  if (options.isVTOL) return vtolLocation(roll, direction, options);
  if (roll === 5) return ON_FIVE[direction];
  if (roll === 9) return ON_NINE[direction];
  if (roll >= 10 && options.hasTurret) {
    return rollTurret(direction, options, d6);
  }
  return STRUCK_SIDE[direction];
}

/** Rolls that are a critical hit whatever the armor: 2, 12 and, from a side, 8. */
function isThroughArmor(roll: number, direction: VehicleAttackDirection) {
  const fromSide = direction === 'left' || direction === 'right';
  return roll === 2 || roll === 12 || (roll === 8 && fromSide);
}

/** What the attacker's side adds to a motive roll (`Entity.java:13726-13739`). */
export const MOTIVE_SIDE_MODIFIER: Readonly<
  Record<VehicleAttackDirection, number>
> = {
  front: 0,
  left: 2,
  right: 2,
  rear: 1,
};

/**
 * A 3, 4, 5 or 9 damages the motive system (`Tank.java:1378-1420`), and so does
 * every hit on a VTOL's rotor (`VTOL.java:236-272`).
 */
function motiveModifier(
  roll: number,
  direction: VehicleAttackDirection,
  location: VehicleHitLocation,
  { isVTOL }: IVehicleHitLocationOptions,
): Pick<IVehicleHitLocationResult, 'motiveModifier'> {
  if (isVTOL) return location === 'rotor' ? { motiveModifier: 0 } : {};
  return [3, 4, 5, 9].includes(roll)
    ? { motiveModifier: MOTIVE_SIDE_MODIFIER[direction] }
    : {};
}

const HULL_DOWN_FIXED_DICE: readonly [number, number] = [0, 0];

/**
 * True when hull-down cover decides the location without a roll
 * (`Tank.java:1322-1361`): the side it moved in by, and both flanks. The
 * six-side tables roll as usual.
 */
export function hullDownFixesVehicleHit(
  direction: VehicleAttackDirection | VehicleSixSide,
  { hullDown, sixSides }: IVehicleHitLocationOptions,
): boolean {
  if (hullDown?.active !== true || sixSides) return false;
  const exposed = hullDown.backedIntoHullDown === true ? 'front' : 'rear';
  return direction !== exposed;
}

function createHullDownFixedResult(
  direction: VehicleAttackDirection | VehicleSixSide,
  options: IVehicleHitLocationOptions,
  dice: readonly [number, number],
  d6: D6Roller,
): IVehicleHitLocationResult {
  const [d1, d2] = dice;
  return {
    dice: [d1, d2],
    roll: d1 + d2,
    direction,
    // Two turrets always take 2 off the die here (`Tank.java:1340`).
    location: options.hasTurret
      ? rollTurret('front', options, d6)
      : STRUCK_SIDE[fourSided(direction)],
    isTAC: false,
    hullDownFixedLocation: true,
    hullDownReason: 'vehicle-hull-down-fixed-location',
  };
}

/**
 * Roll 2d6 and resolve a vehicle hit location.
 */
export function determineVehicleHitLocation(
  direction: VehicleAttackDirection | VehicleSixSide,
  diceRoller: D6Roller = defaultD6Roller,
  options: IVehicleHitLocationOptions = {},
): IVehicleHitLocationResult {
  if (hullDownFixesVehicleHit(direction, options)) {
    return createHullDownFixedResult(
      direction,
      options,
      HULL_DOWN_FIXED_DICE,
      diceRoller,
    );
  }

  const dice = roll2d6(diceRoller);
  return determineVehicleHitLocationFromRoll(
    direction,
    dicePair(dice),
    options,
    diceRoller,
  );
}

/**
 * An aim that holds hits that location, with no through-armor critical and no
 * motive damage but the rotor's own (Tank.java:1367-1375, VTOL.java:223-229,
 * TWGameManager.java:31603-31632).
 */
function aimedResult(
  direction: VehicleAttackDirection | VehicleSixSide,
  [d1, d2]: readonly [number, number],
  location: VehicleHitLocation,
): IVehicleHitLocationResult {
  return {
    dice: [d1, d2],
    roll: d1 + d2,
    direction,
    location,
    isTAC: false,
    ...(location === 'rotor' && { motiveModifier: 0 }),
  };
}

/**
 * Resolve a vehicle hit location for a given pre-determined 2d6 result.
 * Used in tests and deterministic replays.
 */
export function determineVehicleHitLocationFromRoll(
  direction: VehicleAttackDirection | VehicleSixSide,
  dice: readonly [number, number],
  options: IVehicleHitLocationOptions = {},
  d6: D6Roller = defaultD6Roller,
): IVehicleHitLocationResult {
  if (hullDownFixesVehicleHit(direction, options)) {
    return createHullDownFixedResult(direction, options, dice, d6);
  }

  const { aimed } = options;
  if (aimed && aimHolds(dice[0] + dice[1])) {
    return aimedResult(direction, dice, aimed.location);
  }
  const [d1, d2] = aimed?.roll() ?? dice;
  const roll = d1 + d2;
  const dice_ = [d1, d2] as const;
  if (options.sixSides) {
    const hit = vehicleSixSideHit(roll, direction, {
      sixSides: options.sixSides,
      hasTurret: options.hasTurret,
    });
    // Only a superheavy tank can hit its front turret
    // (`LargeSupportTank.java:207-218`).
    const turret =
      hit.location === 'turret' &&
      options.sixSides === 'superheavy' &&
      roll >= 10
        ? rollTurret(direction, options, d6)
        : hit.location;
    return { ...hit, dice: dice_, roll, direction, location: turret };
  }
  const side = fourSided(direction);
  const location = tableLocation(roll, side, options, d6);
  return {
    dice: dice_,
    roll,
    direction,
    location,
    isTAC: options.critical === true || isThroughArmor(roll, side),
    ...motiveModifier(roll, side, location, options),
  };
}
