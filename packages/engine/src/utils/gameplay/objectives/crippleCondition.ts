/**
 * How a battle records the "Cripple enemy force" condition. Kept apart from the
 * rule in crippleVictory.ts, which needs the whole combat code: match lists and
 * reports only read the record.
 */
import type { IGameConfig } from '@/types/gameplay';

export const DEFAULT_CRIPPLE_THRESHOLD = 50;

/**
 * Battles recorded before the condition worked carry `cripple:50` and ended by
 * elimination or the turn limit. They must keep that result when replayed, so
 * the working condition is recorded under another name.
 */
const TOKEN = 'cripple_force:';

/** How a battle opening records the condition, in `config.victoryConditions`. */
export function crippleVictoryToken(
  threshold = DEFAULT_CRIPPLE_THRESHOLD,
): string {
  const share = Math.min(100, Math.max(1, Math.trunc(threshold)));
  return `${TOKEN}${share}`;
}

/** The share of a force, in percent, or undefined when the battle has no such condition. */
export function crippleThreshold(
  conditions: IGameConfig['victoryConditions'] | undefined,
): number | undefined {
  const token = conditions?.find((entry) => entry.startsWith(TOKEN));
  const share = Number(token?.slice(TOKEN.length));
  return Number.isInteger(share) && share >= 1 && share <= 100
    ? share
    : undefined;
}
