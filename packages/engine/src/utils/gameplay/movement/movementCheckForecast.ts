import type { IMovementCheckForecast } from '@/types/gameplay/TacticalMovementIntentInterfaces';
export type { IMovementCheckForecast } from '@/types/gameplay/TacticalMovementIntentInterfaces';
import type { IGameUnit, IPendingPSR, IUnitGameState } from '@/types/gameplay';

import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { isGyroDestroyedForType } from '@/utils/gameplay/gyroRules';
import { calculatePSRModifiers } from '@/utils/gameplay/pilotingSkillRolls';
import { legsCannotHold } from '@/utils/gameplay/pilotingSkillRolls/legModifiers';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';

import type { IPlannedMovementTerrainEffect } from './terrainPsrTriggers';

/** The unit facts the session's PSR resolution reads. */
interface IPsrForecastUnit {
  readonly state: IUnitGameState;
  /** Its roster entry; one that knows only the skill leaves the rest to `state`. */
  readonly unit: (Partial<IGameUnit> & Pick<IGameUnit, 'piloting'>) | undefined;
  readonly optionalRules: readonly string[] | undefined;
}

/**
 * Project planned movement effects, in the order given, with the target number
 * each PSR will be rolled against. Rolls nothing and writes nothing.
 */
export function projectMovementCheckForecast(
  planned: readonly IPlannedMovementTerrainEffect[],
  forecastUnit: IPsrForecastUnit,
): readonly IMovementCheckForecast[] {
  return planned.flatMap(({ effect, step }) => {
    // No roll, so nothing to forecast.
    if (effect.kind === 'wall') return [];
    const hex = step.to ?? step.at ?? step.from;
    if (!hex) {
      throw new Error(`Movement step ${step.index} has no hex`);
    }
    if (effect.kind === 'stuck') {
      return {
        reason: effect.reason,
        reasonCode: effect.reasonCode,
        hex,
        step: step.index,
        additionalModifier: 0,
      };
    }
    const { psr } = effect;
    const targetNumber = forecastPsrTargetNumber(psr, forecastUnit);
    return {
      reason: psr.reason,
      ...(psr.reasonCode !== undefined ? { reasonCode: psr.reasonCode } : {}),
      hex,
      step: step.index,
      ...(targetNumber !== undefined ? { targetNumber } : {}),
      additionalModifier: psr.additionalModifier,
    };
  });
}

/**
 * The target number `resolvePendingPSRs` (gameSessionPSRResolution.ts) will
 * roll this PSR against: no number for an unconscious or destroyed unit, a
 * destroyed gyro, too few legs or an automatic failure; otherwise the base (piloting or the
 * PSR's fixed number) plus `calculatePSRModifiers` with the unit inputs
 * `resolveBatchedPsr` also reads (`buildPsrUnitModifierInputs`).
 */
export function forecastPsrTargetNumber(
  psr: IPendingPSR,
  { state, unit, optionalRules }: IPsrForecastUnit,
): number | undefined {
  if (!unit || state.destroyed || !state.pilotConscious) return undefined;
  if (psr.automaticFailure) return undefined;
  const componentDamage = state.componentDamage;

  const input = {
    psr,
    componentDamage: componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    pilotWounds: state.pilotWounds,
    ...buildPsrUnitModifierInputs(state, unit),
    pilotingSkill: unit.piloting,
    optionalRules,
  };
  // A QuadVee on its tracks or wheels needs no gyro (Entity.java:8874-8886).
  if (
    (input.motiveDamage === undefined || input.convertingNow === true) &&
    isGyroDestroyedForType(input.componentDamage, input.gyroType, {
      optionalRules,
    })
  )
    return undefined;
  if (legsCannotHold(input)) return undefined;
  const modifiers = calculatePSRModifiers(input);
  const total = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
  return (psr.fixedTargetNumber ?? unit.piloting) + total;
}
