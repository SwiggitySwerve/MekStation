import type { IUnitGameState } from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameSide } from '@/types/gameplay';

export const state = (
  id: string,
  side: GameSide,
  patch: Partial<IUnitGameState> = {},
): IUnitGameState => ({
  ...createMinimalUnitState(id, side, { q: 0, r: 0 }),
  ...patch,
});
