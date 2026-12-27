/**
 * PSR Resolution Core
 * Implements PSR resolution logic, modifier calculation, and batch processing.
 */

import type { IComponentDamageState, IPendingPSR } from '@/types/gameplay';

import type { D6Roller } from '../hitLocation';

import { defaultD6Roller } from '../diceTypes';
import { hasPilotingAptitude, rollSkillDice } from '../naturalAptitude';
import { legsCannotHold } from './legModifiers';
import {
  calculatePSRModifiers,
  gyroCannotHold,
  type IPSRModifierCalculationInput,
  type IPSRResolutionOptions,
} from './modifierResolution';
import { getPSRTrigger } from './psrTrigger';
import { type IPSRResult, type IPSRBatchResult, PSRTrigger } from './types';

interface IPSRResolveInput extends IPSRModifierCalculationInput {
  readonly pilotingSkill: number;
  readonly diceRoller?: D6Roller;
}

interface IPSRBatchResolveInput extends IPSRResolutionOptions {
  readonly pilotingSkill: number;
  readonly pendingPSRs: readonly IPendingPSR[];
  readonly componentDamage: IComponentDamageState;
  readonly pilotWounds: number;
  readonly diceRoller?: D6Roller;
}

export function psrModifierTotal(result: IPSRResult): number {
  return result.modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
}

function isStuckFailurePSR(psr: IPendingPSR): boolean {
  return getPSRTrigger(psr) === PSRTrigger.SwampBogDown;
}

/**
 * Resolve a single PSR.
 * Formula: 2d6 >= (pilotingSkill + allModifiers) = success
 *
 * @param input - Piloting skill, the pending PSR, the unit facts its modifiers
 * read, and an injectable dice roller
 * @returns PSR result with roll details and pass/fail
 */
export function resolvePSR(input: IPSRResolveInput): IPSRResult {
  const { pilotingSkill, psr, diceRoller = defaultD6Roller } = input;
  const usesFixedTargetNumber = psr.fixedTargetNumber !== undefined;
  const modifiers = calculatePSRModifiers(input);

  const totalModifier = modifiers.reduce((sum, m) => sum + m.value, 0);

  // An unconscious pilot fails every check (MegaMek 48fcb2f64
  // Entity.java:8869-8872, TWGameManager.java:18418-18445), and so does a 'Mech
  // without the legs or the gyro to stand on.
  const automaticFailure =
    psr.automaticFailure === true ||
    input.pilotConscious === false ||
    legsCannotHold(input) ||
    gyroCannotHold(input);

  // Internal diagnostic TN retains the old arithmetic/dice behavior. Events
  // project the explicit automatic-failure arm and never store this Infinity.
  const targetNumber = automaticFailure
    ? Infinity
    : usesFixedTargetNumber
      ? psr.fixedTargetNumber + totalModifier
      : pilotingSkill + totalModifier;

  // A MASC or supercharger check is not a piloting roll (Entity.java:16472).
  const roll = rollSkillDice(
    diceRoller,
    !usesFixedTargetNumber && hasPilotingAptitude(input.pilotAbilities),
  );

  return {
    psr,
    targetNumber,
    roll: roll.total,
    dice: roll.dice,
    passed: roll.total >= targetNumber,
    modifiers,
  };
}

/**
 * Resolve all pending PSRs for a unit.
 * Implements the first-failure-clears-remaining rule:
 * - PSRs are resolved in order
 * - First failure causes fall and clears all remaining PSRs
 * - A lost leg fails first and rolls no dice
 *
 * @param input - Piloting skill, all pending PSRs for this unit, the unit facts
 * their modifiers read, and an injectable dice roller
 * @returns Batch result with all rolled PSRs and any cleared ones
 */
export function resolveAllPSRs(input: IPSRBatchResolveInput): IPSRBatchResult {
  const { pendingPSRs, diceRoller = defaultD6Roller } = input;

  if (pendingPSRs.length === 0) {
    return {
      results: [],
      unitFell: false,
      clearedPSRs: [],
    };
  }

  // A lost leg fells the unit without a roll, whatever else it owes.
  const lostLeg = pendingPSRs.find(
    ({ reasonCode }) => reasonCode === PSRTrigger.LegDestroyed,
  );
  if (lostLeg) {
    const failedResult: IPSRResult = {
      psr: lostLeg,
      targetNumber: Infinity,
      roll: 0,
      dice: [],
      passed: false,
      modifiers: calculatePSRModifiers({ ...input, psr: lostLeg }),
    };
    return {
      results: [failedResult],
      unitFell: true,
      failedResult,
      clearedPSRs: pendingPSRs.filter((psr) => psr !== lostLeg),
    };
  }

  const results: IPSRResult[] = [];
  const clearedPSRs: IPendingPSR[] = [];

  for (const [i, psr] of pendingPSRs.entries()) {
    const result = resolvePSR({ ...input, psr, diceRoller });
    results.push(result);

    if (!result.passed) {
      // First failure: clear all remaining PSRs
      for (const cleared of pendingPSRs.slice(i + 1)) {
        clearedPSRs.push(cleared);
      }
      if (isStuckFailurePSR(psr)) {
        return {
          results,
          unitFell: false,
          unitStuck: true,
          failedResult: result,
          clearedPSRs,
        };
      }
      return {
        results,
        unitFell: true,
        failedResult: result,
        clearedPSRs,
      };
    }
  }

  return {
    results,
    unitFell: false,
    clearedPSRs: [],
  };
}
