import type { IQuickGameScenarioConfig } from '@/types/quickgame/QuickGameInterfaces';

import { Faction, FACTION_OPTIONS } from '@/constants/scenario/rats';

/**
 * The enemy faction a Quick Game uses: the one the scenario config names, or
 * Pirates when it names none or one without a unit list (an older saved game),
 * which the generator fields as Pirates.
 * Setup, review and scenario generation all read it here so the faction the
 * player sees is the faction the generator uses.
 */
export function resolveQuickGameEnemyFaction(
  config: Pick<IQuickGameScenarioConfig, 'enemyFaction'> | undefined,
): Faction {
  return (
    FACTION_OPTIONS.find(({ value }) => value === config?.enemyFaction)
      ?.value ?? Faction.PIRATES
  );
}
