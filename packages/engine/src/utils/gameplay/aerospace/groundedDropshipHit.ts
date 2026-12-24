/**
 * Grounded DropShip Hit-Location Owner
 *
 * Pure, deterministic incoming-side and Small Craft hit-location resolution for
 * grounded DropShips (standard `HIT_NORMAL` weapon fire).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `ComputeSideTable.java:138` (center hex + facing incoming side)
 * - `Entity.java:13419-13520` (same-hex `FRONT`, grounded spheroid L/R hemisphere,
 *   grounded aerodyne 60°/120°/60°/120° arcs with `dividedLeftBetter` boundary tie-breaks)
 * - `Dropship.java:658-738` (`HIT_NORMAL` delegates to `SmallCraft.rollHitLocation`)
 * - `SmallCraft.java:77-78,418-635` (2d6 location roll FIRST, spheroid 1d6 override SECOND,
 *   Small Craft Nose / LeftSide / RightSide / Aft chart)
 *
 * See `groundedDropshipHit.RULES.md` for full scope, boundaries, and local-SI/TAC notes.
 */

import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import { type D6Roller, dicePair, roll2d6 } from '../diceTypes';
import { facingToAngle, hexAngle, hexEquals } from '../hexMath';
import { AerospaceAttackDirection } from './state';

// ============================================================================
// Types
// ============================================================================

/**
 * Board-evaluated divided-bearing preference (`LosEffects.dividedLeftBetter`,
 * `Entity.java:13435-13457`):
 * - `'equal'` (default): MegaMek `leftBetter === 2` (both split paths equal or no board context).
 * - `'left'`: MegaMek `leftBetter === 1` (left split path is defender-favorable).
 * - `'right'`: MegaMek `leftBetter === 0` (right split path is defender-favorable).
 */
export type GroundedDropshipDividedLosPreference = 'equal' | 'left' | 'right';

export interface IGroundedDropshipIncomingDirectionInput {
  /** Firing attacker's axial hex coordinate. */
  readonly attackerPosition: IHexCoordinate;
  /** Grounded DropShip's center hex coordinate (never a secondary footprint hex). */
  readonly targetPosition: IHexCoordinate;
  /** Grounded DropShip's hex facing (`Facing.North` = 0 .. `Facing.Northwest` = 5). */
  readonly facing: Facing;
  /**
   * Explicit DropShip hull shape (`true` = Spheroid, `false` = Aerodyne).
   * Must be supplied explicitly from unit data — never defaulted or guessed.
   */
  readonly isSpheroid: boolean;
  /**
   * Optional board-evaluated divided-LOS tie-break for aerodyne boundary bearings
   * (`relativeAngle` in `{30, 150, 210, 330}`). Defaults to `'equal'` (`leftBetter = 2`).
   * Ignored for grounded spheroid DropShips (`Entity.java:13485-13490`).
   */
  readonly dividedLosPreference?: GroundedDropshipDividedLosPreference;
}

interface IRollGroundedDropshipHitInput extends IGroundedDropshipIncomingDirectionInput {
  /** Required injected d6 roller returning integers in 1..6. No default RNG fallback. */
  readonly d6Roller: D6Roller;
}

export interface IGroundedDropshipHitResult {
  /** Incoming side computed from ship center, facing, and shape (`ComputeSideTable.sideTable`). */
  readonly incomingDirection: AerospaceAttackDirection;
  /**
   * Effective hit-table direction used on the Small Craft chart.
   * For aerodyne DropShips, equals `incomingDirection`.
   * For spheroid DropShips, reflects the 1d6 ground/atmospheric side roll
   * (`1 -> FRONT`, `6 -> REAR`, `2-5 -> incomingDirection`).
   */
  readonly direction: AerospaceAttackDirection;
  /** Struck DropShip armor arc (`Nose`, `LeftSide`, `RightSide`, or `Aft`). */
  readonly arc: AerospaceArc;
  /**
   * Local aerospace TAC flag (`roll.total === 2 || roll.total === 12`), matching
   * `aerospace/damage.ts` local critical-hit handling.
   */
  readonly isTAC: boolean;
  /** Exact 2d6 location roll drawn first (`SmallCraft.java:425`). */
  readonly roll: {
    readonly dice: readonly [number, number];
    readonly total: number;
  };
  /**
   * Spheroid 1d6 side-override die drawn second (`SmallCraft.java:430`),
   * or `undefined` for aerodyne DropShips (which draw only 2d6).
   */
  readonly spheroidDirectionRoll?: number;
}

// ============================================================================
// Validation helpers (fail closed; never invent missing facts)
// ============================================================================

function assertValidCoord(coord: IHexCoordinate, label: string): void {
  if (
    !coord ||
    typeof coord !== 'object' ||
    !Number.isInteger(coord.q) ||
    !Number.isInteger(coord.r)
  ) {
    throw new RangeError(
      `Invalid ${label}: expected integer axial coordinate { q, r }`,
    );
  }
}

function assertValidFacing(facing: Facing): void {
  if (!Number.isInteger(facing) || facing < 0 || facing > 5) {
    throw new RangeError(
      `Invalid grounded DropShip facing: expected integer in 0..5, received ${String(facing)}`,
    );
  }
}

function assertExplicitBoolean(value: boolean, label: string): void {
  if (typeof value !== 'boolean') {
    throw new TypeError(
      `Missing or non-boolean ${label}: DropShip shape must be supplied explicitly`,
    );
  }
}

function normalizeDividedPreference(
  preference: GroundedDropshipDividedLosPreference | undefined,
): GroundedDropshipDividedLosPreference {
  if (preference === undefined) return 'equal';
  if (
    preference === 'equal' ||
    preference === 'left' ||
    preference === 'right'
  ) {
    return preference;
  }
  throw new RangeError(
    `Invalid dividedLosPreference: expected 'equal' | 'left' | 'right', received ${String(preference)}`,
  );
}

function drawValidatedD6(d6Roller: D6Roller, label: string): number {
  const value = d6Roller();
  if (!Number.isInteger(value) || value < 1 || value > 6) {
    throw new RangeError(
      `Invalid ${label} d6 roll: expected integer in 1..6, received ${String(value)}`,
    );
  }
  return value;
}

// ============================================================================
// Shape helper
// ============================================================================

/**
 * Derive explicit DropShip hull shape (`isSpheroid`) from a known motion type.
 * Returns `undefined` when missing or unrecognized (e.g. landed `'Wheeled'`
 * movement mode) so callers never silently invent a shape.
 */
export function resolveDropshipIsSpheroid(
  motionType: AerospaceMotionType | string | undefined,
): boolean | undefined {
  if (motionType === AerospaceMotionType.SPHEROID) return true;
  if (motionType === AerospaceMotionType.AERODYNE) return false;
  return undefined;
}

// ============================================================================
// Incoming side (`ComputeSideTable.java:138`, `Entity.java:13419-13520`)
// ============================================================================

/**
 * Compute the incoming attack side against a grounded DropShip's center hex
 * (`targetPosition`) and `facing`. Grounded DropShips are never spaceborne or
 * rolled (`isRolled() === false`).
 */
export function resolveGroundedDropshipIncomingDirection(
  input: IGroundedDropshipIncomingDirectionInput,
): AerospaceAttackDirection {
  assertValidCoord(input.attackerPosition, 'attackerPosition');
  assertValidCoord(input.targetPosition, 'targetPosition');
  assertValidFacing(input.facing);
  assertExplicitBoolean(input.isSpheroid, 'isSpheroid');
  const dividedPref = normalizeDividedPreference(input.dividedLosPreference);

  // Entity.java:13427-13430 — same-hex precedes spheroid/aerodyne angle checks.
  if (hexEquals(input.attackerPosition, input.targetPosition)) {
    return AerospaceAttackDirection.FRONT;
  }

  // Entity.java:13433 — (effectivePos.degree(src) + ((6 - face) * 60)) % 360.
  // Uses shared hexMath.hexAngle & hexMath.facingToAngle (MegaMek IdealHex geometry).
  const bearing = hexAngle(input.targetPosition, input.attackerPosition);
  const relativeAngle =
    (((bearing - facingToAngle(input.facing)) % 360) + 360) % 360;

  // Entity.java:13485-13490 — grounded/atmospheric spheroid uses L/R hemispheres.
  if (input.isSpheroid) {
    return relativeAngle >= 0 && relativeAngle < 180
      ? AerospaceAttackDirection.SIDE_RIGHT
      : AerospaceAttackDirection.SIDE_LEFT;
  }

  // Entity.java:13491-13519 — upright grounded aerodyne (isRolled() === false).
  // leftBetter: 'left' => 1, 'right' => 0, 'equal' => 2.
  if (dividedPref === 'left' && relativeAngle === 150) {
    return AerospaceAttackDirection.REAR;
  }
  if (dividedPref === 'left' && relativeAngle === 30) {
    return AerospaceAttackDirection.SIDE_RIGHT;
  }
  if (dividedPref === 'right' && relativeAngle === 330) {
    return AerospaceAttackDirection.SIDE_LEFT;
  }
  if (dividedPref === 'right' && relativeAngle === 210) {
    return AerospaceAttackDirection.REAR;
  }
  if (relativeAngle > 30 && relativeAngle <= 150) {
    return AerospaceAttackDirection.SIDE_RIGHT;
  }
  if (relativeAngle > 150 && relativeAngle < 210) {
    return AerospaceAttackDirection.REAR;
  }
  if (relativeAngle >= 210 && relativeAngle < 330) {
    return AerospaceAttackDirection.SIDE_LEFT;
  }
  return AerospaceAttackDirection.FRONT;
}

// ============================================================================
// Small Craft / DropShip 2d6 hit location chart (`SmallCraft.java:487-633`)
// ============================================================================

/** The totals two six-sided dice can show. */
type SmallCraftRoll = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
type SmallCraftTable = Readonly<Record<SmallCraftRoll, AerospaceArc>>;

function isSmallCraftRoll(total: number): total is SmallCraftRoll {
  return Number.isInteger(total) && total >= 2 && total <= 12;
}

const SMALL_CRAFT_FRONT_TABLE: SmallCraftTable = {
  2: AerospaceArc.NOSE,
  3: AerospaceArc.NOSE,
  4: AerospaceArc.RIGHT_SIDE,
  5: AerospaceArc.RIGHT_SIDE,
  6: AerospaceArc.NOSE,
  7: AerospaceArc.NOSE,
  8: AerospaceArc.NOSE,
  9: AerospaceArc.LEFT_SIDE,
  10: AerospaceArc.LEFT_SIDE,
  11: AerospaceArc.NOSE,
  12: AerospaceArc.NOSE,
};

const SMALL_CRAFT_SIDE_LEFT_TABLE: SmallCraftTable = {
  2: AerospaceArc.NOSE,
  3: AerospaceArc.NOSE,
  4: AerospaceArc.NOSE,
  5: AerospaceArc.LEFT_SIDE,
  6: AerospaceArc.LEFT_SIDE,
  7: AerospaceArc.LEFT_SIDE,
  8: AerospaceArc.LEFT_SIDE,
  9: AerospaceArc.LEFT_SIDE,
  10: AerospaceArc.AFT,
  11: AerospaceArc.AFT,
  12: AerospaceArc.AFT,
};

const SMALL_CRAFT_SIDE_RIGHT_TABLE: SmallCraftTable = {
  2: AerospaceArc.NOSE,
  3: AerospaceArc.NOSE,
  4: AerospaceArc.NOSE,
  5: AerospaceArc.RIGHT_SIDE,
  6: AerospaceArc.RIGHT_SIDE,
  7: AerospaceArc.RIGHT_SIDE,
  8: AerospaceArc.RIGHT_SIDE,
  9: AerospaceArc.RIGHT_SIDE,
  10: AerospaceArc.AFT,
  11: AerospaceArc.AFT,
  12: AerospaceArc.AFT,
};

const SMALL_CRAFT_REAR_TABLE: SmallCraftTable = {
  2: AerospaceArc.AFT,
  3: AerospaceArc.AFT,
  4: AerospaceArc.RIGHT_SIDE,
  5: AerospaceArc.RIGHT_SIDE,
  6: AerospaceArc.AFT,
  7: AerospaceArc.AFT,
  8: AerospaceArc.AFT,
  9: AerospaceArc.LEFT_SIDE,
  10: AerospaceArc.LEFT_SIDE,
  11: AerospaceArc.AFT,
  12: AerospaceArc.AFT,
};

/**
 * Pure Small Craft / DropShip normal hit-location table lookup (`SmallCraft.java:487-633`,
 * `SmallCraft.java:77-78`, `Dropship.java:736`).
 */
export function resolveSmallCraftHitLocationArc(
  direction: AerospaceAttackDirection,
  rollTotal: number,
): AerospaceArc {
  if (!isSmallCraftRoll(rollTotal)) {
    throw new RangeError(
      `Invalid 2d6 hit-location roll total: expected integer in 2..12, received ${String(rollTotal)}`,
    );
  }

  switch (direction) {
    case AerospaceAttackDirection.FRONT:
      return SMALL_CRAFT_FRONT_TABLE[rollTotal];
    case AerospaceAttackDirection.SIDE_LEFT:
      return SMALL_CRAFT_SIDE_LEFT_TABLE[rollTotal];
    case AerospaceAttackDirection.SIDE_RIGHT:
      return SMALL_CRAFT_SIDE_RIGHT_TABLE[rollTotal];
    case AerospaceAttackDirection.REAR:
      return SMALL_CRAFT_REAR_TABLE[rollTotal];
    default: {
      const exhaustive: never = direction;
      throw new RangeError(
        `Unsupported AerospaceAttackDirection: ${String(exhaustive)}`,
      );
    }
  }
}

// ============================================================================
// Primary grounded DropShip hit-location owner
// ============================================================================

/**
 * Resolve a grounded DropShip weapon hit (`HIT_NORMAL`) deterministically.
 *
 * Draw order (`SmallCraft.java:425-440`):
 * 1. Draw 2d6 for the Small Craft hit-location roll FIRST.
 * 2. When `isSpheroid === true`, draw 1d6 SECOND (`1 -> FRONT`, `6 -> REAR`,
 *    `2-5 -> incomingDirection`). Aerodyne DropShips draw only the 2d6 roll.
 *
 * Requires an injected `d6Roller`; never falls back to `Math.random()`.
 */
export function rollGroundedDropshipHit(
  input: IRollGroundedDropshipHitInput,
): IGroundedDropshipHitResult {
  if (typeof input.d6Roller !== 'function') {
    throw new TypeError(
      'rollGroundedDropshipHit requires an injected d6Roller function',
    );
  }

  const incomingDirection = resolveGroundedDropshipIncomingDirection(input);

  // SmallCraft.java:425 — 2d6 location roll is drawn FIRST.
  const locationRoll = roll2d6(() =>
    drawValidatedD6(input.d6Roller, 'location'),
  );
  const dice: readonly [number, number] = dicePair(locationRoll);

  // SmallCraft.java:429-440 — grounded/atmospheric spheroid 1d6 side override is drawn SECOND.
  let direction = incomingDirection;
  let spheroidDirectionRoll: number | undefined;
  if (input.isSpheroid) {
    spheroidDirectionRoll = drawValidatedD6(
      input.d6Roller,
      'spheroid direction',
    );
    if (spheroidDirectionRoll === 1) {
      direction = AerospaceAttackDirection.FRONT;
    } else if (spheroidDirectionRoll === 6) {
      direction = AerospaceAttackDirection.REAR;
    }
  }

  const arc = resolveSmallCraftHitLocationArc(direction, locationRoll.total);
  const isTAC = locationRoll.total === 2 || locationRoll.total === 12;

  return {
    incomingDirection,
    direction,
    arc,
    isTAC,
    roll: {
      dice,
      total: locationRoll.total,
    },
    spheroidDirectionRoll,
  };
}
