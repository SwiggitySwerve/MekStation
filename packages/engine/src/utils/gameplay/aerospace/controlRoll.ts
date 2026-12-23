/**
 * Aerospace control roll: 2d6 against the pilot's piloting skill plus
 * modifiers (MegaMek TWGameManager.java:18622 resolveControl).
 */

import type { IAerospaceCombatState } from './state';

import { defaultD6Roller, roll2d6, type D6Roller } from '../diceTypes';
import { effectiveSafeThrust } from './state';

export interface IAerospaceControlRollParams {
  readonly unitId: string;
  readonly pilotSkill: number;
  /** From `aerospaceControlModifier`. */
  readonly modifier: number;
  readonly diceRoller?: D6Roller;
}

export interface IAerospaceControlRollResult {
  readonly unitId: string;
  readonly targetNumber: number;
  readonly rollTotal: number;
  readonly dice: readonly [number, number];
  readonly passed: boolean;
  readonly modifier: number;
  readonly pilotSkill: number;
}

/** +2 for flying in air, less 1 for a fighter or small craft. */
const ATMOSPHERIC_FIGHTER_MODIFIER = 1;

/**
 * Modifiers to the control target number: damage this phase / 20 (MegaMek
 * TWGameManager.java:17899), then avionics, pilot hits, velocity above twice
 * safe thrust and atmospheric flight (Aero.java:1490-1545). Combat state holds
 * one avionics hit at most and does not record over-thrust, so those larger
 * MegaMek penalties cannot arise here.
 */
export function aerospaceControlModifier(input: {
  readonly state: Pick<
    IAerospaceCombatState,
    | 'armorByArc'
    | 'avionicsDamaged'
    | 'baseSafeThrust'
    | 'currentVelocity'
    | 'engineHits'
    | 'thrustPenalty'
  >;
  readonly damageThisPhase: number;
  readonly pilotWounds: number;
}): number {
  const { state, damageThisPhase, pilotWounds } = input;
  const safeThrust = effectiveSafeThrust(state);
  return (
    Math.floor(damageThisPhase / 20) +
    (state.avionicsDamaged ? 1 : 0) +
    pilotWounds +
    Math.max(0, state.currentVelocity - 2 * safeThrust) +
    ATMOSPHERIC_FIGHTER_MODIFIER
  );
}

export function rollAerospaceControlCheck(
  params: IAerospaceControlRollParams,
): IAerospaceControlRollResult {
  const roller: D6Roller = params.diceRoller ?? defaultD6Roller;
  const roll = roll2d6(roller);
  const targetNumber = params.pilotSkill + params.modifier;

  return {
    unitId: params.unitId,
    targetNumber,
    rollTotal: roll.total,
    dice: [roll.dice[0], roll.dice[1]],
    passed: roll.total >= targetNumber,
    modifier: params.modifier,
    pilotSkill: params.pilotSkill,
  };
}
