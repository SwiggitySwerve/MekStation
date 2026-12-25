import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type {
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import type { IAdaptedUnit, IGameEngineConfig } from './types';

import { GameEngine } from './GameEngine';

type LiveBattleConfig = Omit<IGameEngineConfig, 'sequencedTurns'>;

/** All that one automatic battle is played from. */
export interface IAutomaticBattle {
  readonly engineConfig: LiveBattleConfig;
  readonly playerUnits: readonly IAdaptedUnit[];
  readonly opponentUnits: readonly IAdaptedUnit[];
  readonly gameUnits: readonly IGameUnit[];
  readonly linkage?: IBattleLaunchLinkage;
}

/** New local battles use one turn sequence whether played or auto-resolved.
 * Recovery reads the recorded opening. Simulations choose their own rules. */
export function createLiveBattleEngine(config: LiveBattleConfig): GameEngine {
  return new GameEngine({ ...config, sequencedTurns: true });
}

/** Plays one battle to its end on this thread. Saves and publishes nothing. */
export function playBattle(battle: IAutomaticBattle): IGameSession {
  return createLiveBattleEngine(battle.engineConfig).runToCompletion(
    battle.playerUnits,
    battle.opponentUnits,
    battle.gameUnits,
    battle.linkage,
  );
}
