import type { IQuickGameScenarioConfig } from '@/types/quickgame/QuickGameInterfaces';

import { Faction } from '@/constants/scenario/rats';

/**
 * The enemy faction a Quick Game uses when the scenario config names none.
 * Setup, review and scenario generation all read it here so the faction the
 * player sees is the faction the generator uses.
 */
export function resolveQuickGameEnemyFaction(
  config: Pick<IQuickGameScenarioConfig, 'enemyFaction'> | undefined,
): Faction {
  return (config?.enemyFaction as Faction) || Faction.PIRATES;
}
