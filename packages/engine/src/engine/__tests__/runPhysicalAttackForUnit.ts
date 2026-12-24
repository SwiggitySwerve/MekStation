import type { IGameState, IHexGrid } from '@/types/gameplay';

import {
  declareRunnerPhysicalAttack,
  type IRunnerPhysicalTurnOptions,
  resolveRunnerPhysicalAttack,
} from '@/simulation/runner/phases/physicalAttackTurn';

/** One simulator unit declares its blow and resolves it, with nobody else. */
export function runPhysicalAttackForUnit(options: IRunnerPhysicalTurnOptions): {
  readonly state: IGameState;
  readonly grid?: IHexGrid;
} {
  const declaration = declareRunnerPhysicalAttack(options);
  return declaration
    ? resolveRunnerPhysicalAttack(options, declaration)
    : { state: options.currentState, grid: options.grid };
}
