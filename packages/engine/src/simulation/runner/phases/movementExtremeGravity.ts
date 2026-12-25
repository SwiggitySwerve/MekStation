import type {
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  MovementType,
} from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { extremeGravityEvents } from '@/utils/gameplay/extremeGravityEvents';
import { planExtremeGravityCheck } from '@/utils/gameplay/movement/extremeGravity';

import {
  applyRunnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';

/** Roll the extreme gravity check of the move the simulator just made. */
export function applyRunnerExtremeGravity(
  state: IGameState,
  context: IRunnerFallContext & {
    readonly grid: IHexGrid;
    readonly unitId: string;
    readonly d6Roller: D6Roller;
  },
  move: {
    readonly movementType: MovementType;
    readonly mpUsed: number;
    readonly path?: readonly IHexCoordinate[];
    readonly capability: IMovementCapability;
  },
): IGameState {
  const { d6Roller, grid, unitId } = context;
  const unit = state.units[unitId];
  const check = unit
    ? planExtremeGravityCheck({ ...move, unitId, unit, grid })
    : null;
  return check
    ? applyRunnerCombatLog(state, context, unitId, (log) =>
        extremeGravityEvents(log, { unitId, check, d6Roller, grid }),
      )
    : state;
}
