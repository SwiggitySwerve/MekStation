import type {
  IComponentDamageState,
  IHexGrid,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  type IPSRBatchResult,
  resolveAllPSRs,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';

/** A player's battle rolls through the same `resolveAllPSRs`. */
export function resolveRunnerPSRs(options: {
  readonly unit: IUnitGameState;
  readonly pendingPSRs: readonly IPendingPSR[];
  readonly componentDamage: IComponentDamageState;
  readonly pilotingSkill: number;
  readonly d6Roller: D6Roller;
  /** The runner keeps the critical slots beside the unit. */
  readonly manifest?: CriticalSlotManifest;
  readonly optionalRules?: readonly string[];
  readonly grid: IHexGrid | undefined;
}): IPSRBatchResult {
  const { unit } = options;
  return resolveAllPSRs({
    pilotingSkill: options.pilotingSkill,
    pendingPSRs: options.pendingPSRs,
    componentDamage: options.componentDamage,
    pilotWounds: unit.pilotWounds,
    diceRoller: options.d6Roller,
    ...buildPsrUnitModifierInputs(
      {
        ...unit,
        criticalSlotManifest: options.manifest ?? unit.criticalSlotManifest,
      },
      { grid: options.grid },
    ),
    optionalRules: options.optionalRules,
  });
}
