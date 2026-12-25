/**
 * When the computer sprints (the optional rule, `movement/sprint.ts`). A
 * sprinter cannot shoot, punch or spot, is easier to hit and rolls to stay up
 * at +2, so the computer sprints only when it gives up nothing it could use:
 * while retreating, or with every enemy it sees out of reach even after a run.
 */
import type {
  IEnvironmentalConditions,
  IMovementCapability,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';
import {
  calculateMovementHeat,
  getEnvironmentalMaxMP,
} from '@/utils/gameplay/movement';
import { sprintBlockedReason } from '@/utils/gameplay/movement/sprint';

import type { IAIUnitState } from './types';

import { maximumWeaponRange } from './AILoadedWeapon';

/**
 * The movement type to plan with: `rolled`, or a sprint in place of a walk or
 * run. Never for a unit that is prone, hull-down or just stood, that would owe
 * a roll for running on its damage, or whose heat budget the sprint overruns.
 * A retreating unit only sprints in place of a run. Draws no random number.
 */
export function sprintWhenItCostsNothing({
  unit,
  capability,
  rolled,
  enemies,
  heatBudget,
  optionalRules,
  environmentalConditions,
}: {
  readonly unit: IAIUnitState;
  readonly capability: IMovementCapability;
  readonly rolled: MovementType;
  readonly enemies: readonly IAIUnitState[];
  readonly heatBudget: number;
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
}): MovementType {
  if (
    (rolled !== MovementType.Walk && rolled !== MovementType.Run) ||
    sprintBlockedReason(capability, optionalRules) !== null ||
    unit.prone ||
    unit.hullDown ||
    unit.hasJustStood ||
    unit.rollsWhenRunning ||
    unit.heat + calculateMovementHeat(MovementType.Sprint, 0, capability) >
      heatBudget
  ) {
    return rolled;
  }
  if (unit.isRetreating) {
    return rolled === MovementType.Run ? MovementType.Sprint : rolled;
  }
  const reach =
    getEnvironmentalMaxMP(
      capability,
      MovementType.Run,
      getHeatMovementPenalty(unit.heat),
      environmentalConditions,
    ) +
    Math.max(
      0,
      ...unit.weapons
        .filter((weapon) => !weapon.destroyed)
        .map((weapon) => maximumWeaponRange(unit, weapon)),
    );
  const outOfReach =
    enemies.length > 0 &&
    enemies.every(
      (enemy) => hexDistance(unit.position, enemy.position) > reach,
    );
  return outOfReach ? MovementType.Sprint : rolled;
}
