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
  type IPSRModifierCalculationInput,
  type IPSRResolutionOptions,
  normalizeResolutionOptions,
} from './modifierResolution';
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

type LegacyResolvePSRArgs = readonly [
  pilotingSkill: number,
  psr: IPendingPSR,
  componentDamage: IComponentDamageState,
  pilotWounds: number,
  diceRoller?: D6Roller,
  unitQuirks?: readonly string[] | IPSRResolutionOptions,
  pilotAbilities?: readonly string[],
  isQuadMek?: boolean,
  unitType?: string,
];

type ResolvePSRArgs = readonly [input: IPSRResolveInput] | LegacyResolvePSRArgs;

type LegacyResolveAllPSRsArgs = readonly [
  pilotingSkill: number,
  pendingPSRs: readonly IPendingPSR[],
  componentDamage: IComponentDamageState,
  pilotWounds: number,
  diceRoller?: D6Roller,
  unitQuirks?: readonly string[] | IPSRResolutionOptions,
  pilotAbilities?: readonly string[],
  isQuadMek?: boolean,
  unitType?: string,
];

type ResolveAllPSRsArgs =
  | readonly [input: IPSRBatchResolveInput]
  | LegacyResolveAllPSRsArgs;

function isStuckFailurePSR(psr: IPendingPSR): boolean {
  return (psr.reasonCode ?? psr.triggerSource) === PSRTrigger.SwampBogDown;
}

function normalizeResolvePSRInput(args: ResolvePSRArgs): IPSRResolveInput {
  if (typeof args[0] === 'object') {
    return args[0];
  }

  const legacyArgs = args as LegacyResolvePSRArgs;
  const [
    pilotingSkill,
    psr,
    componentDamage,
    pilotWounds,
    diceRoller,
    unitQuirks,
    pilotAbilities,
    isQuadMek,
    unitType,
  ] = legacyArgs;
  const options = normalizeResolutionOptions(
    unitQuirks,
    pilotAbilities ?? [],
    isQuadMek ?? false,
    unitType,
    pilotingSkill,
  );

  return {
    pilotingSkill,
    psr,
    componentDamage,
    pilotWounds,
    diceRoller,
    ...options,
  };
}

function normalizeResolveAllPSRsInput(
  args: ResolveAllPSRsArgs,
): IPSRBatchResolveInput {
  if (typeof args[0] === 'object') {
    return args[0];
  }

  const legacyArgs = args as LegacyResolveAllPSRsArgs;
  const [
    pilotingSkill,
    pendingPSRs,
    componentDamage,
    pilotWounds,
    diceRoller,
    unitQuirks,
    pilotAbilities,
    isQuadMek,
    unitType,
  ] = legacyArgs;
  const options = normalizeResolutionOptions(
    unitQuirks,
    pilotAbilities ?? [],
    isQuadMek ?? false,
    unitType,
    pilotingSkill,
  );

  return {
    pilotingSkill,
    pendingPSRs,
    componentDamage,
    pilotWounds,
    diceRoller,
    ...options,
  };
}

/**
 * Resolve a single PSR.
 * Formula: 2d6 >= (pilotingSkill + allModifiers) = success
 *
 * @param pilotingSkill - Base piloting skill (typically 4-6)
 * @param psr - The pending PSR to resolve
 * @param componentDamage - Current component damage state for modifier calculation
 * @param pilotWounds - Current pilot wound count
 * @param diceRoller - Injectable dice roller for deterministic testing
 * @returns PSR result with roll details and pass/fail
 */
export function resolvePSR(...args: ResolvePSRArgs): IPSRResult {
  const input = normalizeResolvePSRInput(args);
  const { pilotingSkill, psr, diceRoller = defaultD6Roller } = input;
  const usesFixedTargetNumber = psr.fixedTargetNumber !== undefined;
  const modifiers = calculatePSRModifiers({
    psr,
    componentDamage: input.componentDamage,
    pilotWounds: input.pilotWounds,
    gyroType: input.gyroType,
    optionalRules: input.optionalRules,
    unitQuirks: input.unitQuirks,
    pilotAbilities: input.pilotAbilities,
    neuralInterfaceActive: input.neuralInterfaceActive,
    neuralInterfaceMode: input.neuralInterfaceMode,
    hasDNICockpitMod: input.hasDNICockpitMod,
    isQuadMek: input.isQuadMek,
    isTripodMek: input.isTripodMek,
    destroyedLocations: input.destroyedLocations,
    unitType: input.unitType,
    sprintedThisTurn: input.sprintedThisTurn,
    cockpitType: input.cockpitType,
    headSensorHits: input.headSensorHits,
    weatherModifiers: input.weatherModifiers,
    fatigueModifier: input.fatigueModifier,
    pilotingSkill,
  });

  const totalModifier = modifiers.reduce((sum, m) => sum + m.value, 0);

  // An unconscious pilot fails every check (MegaMek 48fcb2f64
  // Entity.java:8869-8872, TWGameManager.java:18418-18445), and so does a 'Mech
  // without the legs to stand on.
  const automaticFailure =
    psr.automaticFailure === true ||
    input.pilotConscious === false ||
    legsCannotHold(input);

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
 *
 * @param pilotingSkill - Base piloting skill
 * @param pendingPSRs - All pending PSRs for this unit
 * @param componentDamage - Current component damage
 * @param pilotWounds - Current pilot wounds
 * @param diceRoller - Injectable dice roller
 * @returns Batch result with all rolled PSRs and any cleared ones
 */
export function resolveAllPSRs(...args: ResolveAllPSRsArgs): IPSRBatchResult {
  const input = normalizeResolveAllPSRsInput(args);
  const {
    pilotingSkill,
    pendingPSRs,
    componentDamage,
    pilotWounds,
    diceRoller = defaultD6Roller,
  } = input;

  if (pendingPSRs.length === 0) {
    return {
      results: [],
      unitFell: false,
      clearedPSRs: [],
    };
  }

  const results: IPSRResult[] = [];
  const clearedPSRs: IPendingPSR[] = [];

  for (const [i, psr] of pendingPSRs.entries()) {
    const result = resolvePSR({
      pilotingSkill,
      psr,
      componentDamage,
      pilotWounds,
      diceRoller,
      gyroType: input.gyroType,
      optionalRules: input.optionalRules,
      unitQuirks: input.unitQuirks,
      pilotAbilities: input.pilotAbilities,
      neuralInterfaceActive: input.neuralInterfaceActive,
      neuralInterfaceMode: input.neuralInterfaceMode,
      hasDNICockpitMod: input.hasDNICockpitMod,
      isQuadMek: input.isQuadMek,
      isTripodMek: input.isTripodMek,
      destroyedLocations: input.destroyedLocations,
      unitType: input.unitType,
      sprintedThisTurn: input.sprintedThisTurn,
      pilotConscious: input.pilotConscious,
      cockpitType: input.cockpitType,
      headSensorHits: input.headSensorHits,
      weatherModifiers: input.weatherModifiers,
      fatigueModifier: input.fatigueModifier,
    });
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
