/**
 * Whether the computer may try to stand a prone unit up.
 */
import type {
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { canAttemptRunnerStandUp } from '@/simulation/runner/phases/movementStandUp';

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
