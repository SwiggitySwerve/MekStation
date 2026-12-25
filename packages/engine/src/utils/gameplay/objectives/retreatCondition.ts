/**
 * How a battle records the "Force enemy retreat" condition. Kept apart from the
 * rule in retreatVictory.ts, which needs the whole combat code: match lists and
 * reports only read the record.
 */
import type { IGameConfig, IGameState } from '@/types/gameplay';

/**
 * How a battle opening records the condition, in `config.victoryConditions`.
 * Battles recorded before it worked carry `retreat`, which decides nothing;
 * they must keep their result when replayed.
 */
export const RETREAT_VICTORY_TOKEN = 'force_retreat';

export function isRetreatVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): boolean {
  return conditions?.includes(RETREAT_VICTORY_TOKEN) ?? false;
}

/** What the opening adds to the battle's first state. */
export function seedRetreatVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): Pick<IGameState, 'retreatVictory'> {
  return isRetreatVictory(conditions) ? { retreatVictory: true } : {};
}
