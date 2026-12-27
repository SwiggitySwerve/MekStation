import { createTacticalMapUnitState } from '@/testing/tactical-map.fixture-helpers';
import { Facing, GameSide, type IUnitGameState } from '@/types/gameplay';

/** An undamaged opponent unit at (1,1); posture and status fields stay absent. */
export function opponentUnitState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return createTacticalMapUnitState({
    id: 'unit-1',
    side: GameSide.Opponent,
    position: { q: 1, r: 1 },
    facing: Facing.North,
    ...overrides,
  });
}
