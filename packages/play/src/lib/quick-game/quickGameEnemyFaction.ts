import type { IQuickGameScenarioConfig } from '@/types/quickgame/QuickGameInterfaces';

import {
  type IEnemyChoice,
  resolveEnemyChoice,
} from '@/constants/scenario/rats';

/**
 * The enemy faction and era a Quick Game uses, from what its scenario config
 * names. Setup, review and scenario generation all read them here so the force
 * the player is told about is the one the generator draws.
 */
export function resolveQuickGameEnemy(
  config: Pick<IQuickGameScenarioConfig, 'enemyFaction' | 'era'> | undefined,
): IEnemyChoice {
  return resolveEnemyChoice({
    faction: config?.enemyFaction,
    era: config?.era,
  });
}
