/**
 * Damage to a vehicle's motive system (Total Warfare p. 193, MegaMek 48fcb2f64
 * TWGameManager.java:31569-31735 and Tank.java:1990-2020). Which hits cause it
 * is decided by the hit location roll, `vehicleHitLocation.ts`.
 */

import type {
  IEffectiveVehicleMP,
  IMotiveDamageRollResult,
  IMotiveDamageState,
  MotiveDamageSeverity,
} from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { computeFlankMP } from '@/utils/construction/vehicle/engine';

import { type D6Roller, dicePair, roll2d6 } from './diceTypes';

// =============================================================================
// Motive-Damage Table
// =============================================================================

/**
 * Roll 2d6 on the motive system damage table.
 *
 * @param cruiseMP what earlier motive hits left of the cruise MP
 */
export function rollMotiveDamage(
  diceRoller: D6Roller,
  modifier: number,
  cruiseMP: number,
): IMotiveDamageRollResult {
  const dice = dicePair(roll2d6(diceRoller));
  return motiveDamageFromRoll(dice, modifier, cruiseMP);
}

/**
 * The outcome of a motive roll: to 5 nothing, to 7 minor, to 9 moderate, to 11
 * heavy, from 12 immobilized. Minor damage only makes the vehicle harder to
 * steer, moderate costs 1 cruise MP and heavy half of what is left, keeping
 * the odd point (Tank.java:1990-2020).
 */
export function motiveDamageFromRoll(
  dice: readonly [number, number],
  modifier: number,
  cruiseMP: number,
): IMotiveDamageRollResult {
  const roll = dice[0] + dice[1] + modifier;
  const severity = motiveSeverity(roll);
  return {
    dice: [dice[0], dice[1]],
    roll,
    severity,
    mpPenalty: motiveMPPenalty(severity, cruiseMP),
    immobilized: severity === 'immobilized',
  };
}

/** The cruise MP a degree of motive damage costs (Tank.java:1990-2020). */
export function motiveMPPenalty(
  severity: MotiveDamageSeverity,
  cruiseMP: number,
): number {
  if (severity === 'moderate') return 1;
  return severity === 'heavy' ? Math.floor(cruiseMP / 2) : 0;
}

function motiveSeverity(roll: number): MotiveDamageSeverity {
  if (roll <= 5) return 'none';
  if (roll <= 7) return 'minor';
  if (roll <= 9) return 'moderate';
  return roll <= 11 ? 'heavy' : 'immobilized';
}

// =============================================================================
// Motion-Type Policies
// =============================================================================

/**
 * Flat movement-mode modifier applied before the motive-damage table lookup.
 * Mirrors MegaMek TWGameManager.vehicleMotiveDamage (31571-31602).
 */
export function motiveRollModifierForMotionType(
  motionType: GroundMotionType,
  jumpDamage = false,
): number {
  switch (motionType) {
    case GroundMotionType.HOVER:
    case GroundMotionType.HYDROFOIL:
      return jumpDamage ? -1 : 3;
    case GroundMotionType.WHEELED:
      return jumpDamage ? 1 : 2;
    case GroundMotionType.WIGE:
      return jumpDamage ? -2 : 4;
    case GroundMotionType.TRACKED:
      return jumpDamage ? 2 : 0;
    default:
      return 0;
  }
}

// =============================================================================
// State Updates
// =============================================================================

/**
 * Apply a motive-damage roll outcome to the accumulated motive state.
 * Penalties STACK cumulatively. Immobilized is one-way.
 */
export function applyMotiveDamageToState(
  state: IMotiveDamageState,
  {
    mpPenalty,
    severity,
  }: Pick<IMotiveDamageRollResult, 'mpPenalty' | 'severity'>,
): IMotiveDamageState {
  if (state.immobilized) {
    // Already immobilized — no further motive damage changes anything.
    return state;
  }

  const nextPenalty = Math.max(0, state.penaltyMP + mpPenalty);

  return {
    ...state,
    penaltyMP: nextPenalty,
    immobilized: severity === 'immobilized',
    ...(severity in STEERING_PENALTY &&
    !state.steeringDamage?.includes(severity)
      ? { steeringDamage: [...(state.steeringDamage ?? []), severity] }
      : {}),
  };
}

const STEERING_PENALTY: Partial<Record<MotiveDamageSeverity, number>> = {
  minor: 1,
  moderate: 2,
  heavy: 3,
};

/** Each degree of motive damage makes driving harder once (Tank.java:1990-2010). */
export function steeringPenalty({
  steeringDamage = [],
}: IMotiveDamageState): number {
  return steeringDamage.reduce(
    (sum, severity) => sum + (STEERING_PENALTY[severity] ?? 0),
    0,
  );
}

/**
 * Create a fresh motive-damage state for a vehicle entering combat.
 */
export function createMotiveDamageState(
  originalCruiseMP: number,
): IMotiveDamageState {
  return {
    originalCruiseMP,
    penaltyMP: 0,
    immobilized: false,
    sinking: false,
    turretLocked: false,
    engineHits: 0,
    driverHits: 0,
    commanderHits: 0,
    crewStunnedPhases: 0,
  };
}

// =============================================================================
// Effective MP
// =============================================================================

/**
 * Effective cruise/flank MP after motive penalties.
 *  - Cruise MP = max(0, original - penalty)
 *  - Flank MP = ceil(cruise × 1.5), from the construction flank owner
 *    (MegaMek Tank.getWalkMP subtracts motive damage, Entity.getRunMP rounds up)
 *  - Both clamp to 0 when immobilized.
 */
export function computeEffectiveMP(
  state: IMotiveDamageState,
): IEffectiveVehicleMP {
  if (state.immobilized) {
    return { cruiseMP: 0, flankMP: 0, immobilized: true };
  }

  const cruiseMP = Math.max(0, state.originalCruiseMP - state.penaltyMP);
  const flankMP = computeFlankMP(cruiseMP);

  return { cruiseMP, flankMP, immobilized: false };
}
