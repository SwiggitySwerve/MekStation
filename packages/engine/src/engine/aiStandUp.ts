/**
 * What the computer knows about standing a prone unit up: whether it may try,
 * which move that is, and the heat it records.
 */
import type {
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { canAttemptRunnerStandUp } from '@/simulation/runner/phases/movementStandUp';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { getHeatAdjustedMovementCapability } from '@/utils/gameplay/movement/calculations';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { getStandingCost } from '@/utils/gameplay/movement/validation';

/** The runner's stand-up check, with the roster's skill and unit type. */
export function canAttemptAIStandUp(
  session: IGameSession,
  unitId: string,
  unit: IUnitGameState,
  capability: IMovementCapability,
): boolean {
  const sessionUnit = session.units.find((entry) => entry.id === unitId);
  const standUnit: IUnitGameState = {
    ...unit,
    ...(unit.piloting === undefined && sessionUnit?.piloting !== undefined
      ? { piloting: sessionUnit.piloting }
      : {}),
    ...(unit.unitType === undefined && sessionUnit?.unitType !== undefined
      ? { unitType: sessionUnit.unitType }
      : {}),
  };
  return canAttemptRunnerStandUp({
    unit: standUnit,
    capability,
    validationHeat: unit.heat,
    optionalRules: session.config.optionalRules,
  });
}

/** The move and MP a stand in place is recorded as. */
export function inPlaceStandUpPlan(
  unit: IUnitGameState,
  capability: IMovementCapability,
): {
  readonly movementType: MovementType;
  readonly standingCost: number;
} {
  const runtimeCapability =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  const effectiveCapability =
    unit.heat > 0
      ? getHeatAdjustedMovementCapability(runtimeCapability, unit.heat)
      : runtimeCapability;
  const standingCost = getStandingCost(effectiveCapability, 'normal');
  // MegaMek 48fcb2f64 `MoveStep.java:2680-2685`: 1-MP Mek uses MOVE_RUN for
  // GET_UP; Walk-1/Run-2 paying 2 MP exceeds Walk MP and also uses Run.
  const movementType =
    effectiveCapability.runMP === 1 || effectiveCapability.walkMP < standingCost
      ? MovementType.Run
      : MovementType.Walk;
  return { movementType, standingCost };
}

/** The movement heat of a stand in place. */
export function standUpHeat(
  movementType: MovementType,
  capability: IMovementCapability,
): number {
  return calculateMovementHeat(movementType, 0, {
    movementMode: capability.movementMode,
    movementHeatProfile: capability.movementHeatProfile,
    partialWingJumpBonus: capability.partialWingJumpBonus,
  });
}
