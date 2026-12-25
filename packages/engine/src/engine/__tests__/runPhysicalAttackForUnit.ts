import type { IGameState, IHexGrid } from '@/types/gameplay';

import {
  declareRunnerPhysicalAttack,
  type IRunnerPhysicalTurnOptions,
  resolveRunnerPhysicalAttack,
} from '@/simulation/runner/phases/physicalAttackTurn';

/** One simulator unit declares its blows and resolves them, with nobody else. */
export function runPhysicalAttackForUnit(options: IRunnerPhysicalTurnOptions): {
  readonly state: IGameState;
  readonly grid?: IHexGrid;
} {
  return declareRunnerPhysicalAttack(options).reduce<
    ReturnType<typeof resolveRunnerPhysicalAttack>
  >(
    ({ state, grid }, blow) =>
      resolveRunnerPhysicalAttack(
        { ...options, currentState: state, grid },
        blow,
      ),
    { state: options.currentState, grid: options.grid },
  );
}
