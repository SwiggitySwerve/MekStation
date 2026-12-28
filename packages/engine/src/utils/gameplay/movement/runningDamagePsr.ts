import {
  MovementType,
  type IComponentDamageState,
  type IPendingPSR,
  type MovementMekLegProfile,
  type MovementMotiveMode,
  type MovementStandUpLegProfile,
  type MovementUnitHeightProfile,
} from '@/types/gameplay';
import {
  createRunningDamagedGyroPSR,
  createRunningDamagedHipPSR,
} from '@/utils/gameplay/pilotingSkillRolls';

import { isHeavyDutyGyro } from '../gyroRules';
import { hasHipCrit } from './hipCrit';
import { isRunningMovementType } from './mode';
import { canFall, type ITerrainPsrMover } from './terrainPsrTriggers';

export type RunningDamageStep = {
  readonly kind: string;
  readonly index: number;
};

/** The unit facts the running-with-damage roll reads, taken after the move. */
export interface IRunningDamageMover extends ITerrainPsrMover {
  readonly componentDamage?: IComponentDamageState;
  readonly gyroType?: string;
  readonly destroyedLocations?: readonly string[];
  readonly coreBreachedLeg?: true;
  readonly isQuad?: boolean;
}

export interface IRunningDamageContextOptions {
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
  readonly mekLegProfile?: MovementMekLegProfile;
  readonly standUpLegProfile?: MovementStandUpLegProfile;
  readonly convertingNow?: boolean;
}

/**
 * Gyro hits that count toward the roll: a heavy-duty gyro ignores its first
 * hit (`TWRulesPSR.java` L63-L65).
 */
function effectiveGyroDamage(unit: IRunningDamageMover): number {
  const hits = unit.componentDamage?.gyroHits ?? 0;
  return isHeavyDutyGyro(unit.gyroType) ? hits - 1 : hits;
}

/**
 * The single producer of the running-with-damaged-hip-or-gyro roll. MegaMek
 * 48fcb2f64 makes one roll after the whole move (`MovePathHandler.java`
 * L1282-L1286, `doSkillCheckInPlace`), for a Run or Sprint by a unit that can
 * fall, when the gyro has taken damage that counts or a leg has a hip crit.
 * A hip and a gyro together are still one roll. The roll is stamped with the
 * last step of the path. MekStation keeps separate reason codes; the gyro is
 * tested first, as in the pin's condition (`TWRulesPSR.java` L69-L70).
 */
export function planRunningWithDamagePSR(
  options: IRunningDamageContextOptions & {
    readonly unitId: string;
    readonly unit: IRunningDamageMover | undefined;
    readonly movementType: MovementType;
    readonly steps: readonly RunningDamageStep[];
  },
): IPendingPSR | undefined {
  const { movementType, steps, unit, unitId } = options;
  if (
    !unit ||
    !isRunningMovementType(movementType) ||
    !canFall(unit, {
      movementMode: options.movementMode,
      unitHeightProfile: options.unitHeightProfile,
      inMovementPhase: true,
      convertingNow: options.convertingNow,
    })
  ) {
    return undefined;
  }
  const lastStep = steps[steps.length - 1];
  if (!lastStep) return undefined;

  if (effectiveGyroDamage(unit) > 0) {
    return createRunningDamagedGyroPSR(unitId, lastStep.index);
  }
  if (hasHipCrit(unit, options)) {
    return createRunningDamagedHipPSR(unitId, lastStep.index);
  }
  return undefined;
}
