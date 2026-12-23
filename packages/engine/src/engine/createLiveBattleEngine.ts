/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import type { IGameEngineConfig } from './types';

import { GameEngine } from './GameEngine';

/** New local battles use one turn sequence whether played or auto-resolved.
 * Recovery reads the recorded opening. Simulations choose their own rules. */
export function createLiveBattleEngine(
  config: Omit<IGameEngineConfig, 'sequencedTurns'>,
): GameEngine {
  return new GameEngine({ ...config, sequencedTurns: true });
}
