import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  type IComponentDamageState,
  type IPendingPSR,
  type IUnitGameState,
  PSRTrigger,
} from '@/types/gameplay';
import {
  type IPSRBatchResult,
  type IPSRResult,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';

export interface IRunnerPSRBatchResult extends IPSRBatchResult {
  readonly unit: IUnitGameState;
}

function isStuckFailurePSR(psr: IPendingPSR): boolean {
  return (psr.reasonCode ?? psr.triggerSource) === PSRTrigger.SwampBogDown;
}

export function resolveRunnerPSRs(options: {
  readonly unit: IUnitGameState;
  readonly pendingPSRs: readonly IPendingPSR[];
  readonly componentDamage: IComponentDamageState;
  readonly pilotingSkill: number;
  readonly d6Roller: D6Roller;
  /** The runner keeps the critical slots beside the unit. */
  readonly manifest?: CriticalSlotManifest;
  readonly optionalRules?: readonly string[];
}): IRunnerPSRBatchResult {
  if (options.pendingPSRs.length === 0) {
    return {
      results: [],
      unitFell: false,
      clearedPSRs: [],
      unit: options.unit,
    };
  }

  const results: IPSRResult[] = [];
  const clearedPSRs: IPendingPSR[] = [];
  const unitInputs = {
    ...buildPsrUnitModifierInputs({
      ...options.unit,
      criticalSlotManifest:
        options.manifest ?? options.unit.criticalSlotManifest,
    }),
    optionalRules: options.optionalRules,
  };

  for (const [i, psr] of options.pendingPSRs.entries()) {
    const result: IPSRResult = resolvePSR({
      pilotingSkill: options.pilotingSkill,
      psr,
      componentDamage: options.componentDamage,
      pilotWounds: options.unit.pilotWounds,
      diceRoller: options.d6Roller,
      ...unitInputs,
    });
    results.push(result);

    if (result.passed) {
      continue;
    }

    clearedPSRs.push(...options.pendingPSRs.slice(i + 1));
    if (isStuckFailurePSR(psr)) {
      return {
        results,
        unitFell: false,
        unitStuck: true,
        clearedPSRs,
        failedResult: result,
        unit: options.unit,
      };
    }
    return {
      results,
      unitFell: true,
      clearedPSRs,
      failedResult: result,
      unit: options.unit,
    };
  }

  return {
    results,
    unitFell: false,
    clearedPSRs: [],
    unit: options.unit,
  };
}
