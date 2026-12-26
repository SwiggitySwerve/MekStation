/**
 * How a battle records the "Custom Objective" condition. Kept apart from the
 * rule in customVictory.ts, which needs the combat code: match lists and
 * reports only read the record.
 */
import type { IGameConfig, IGameState } from '@/types/gameplay';

/** How a battle opening records the condition, in `config.victoryConditions`. */
export function customVictoryToken(description?: string): string {
  return description ? `custom:${description}` : 'custom';
}

/** The recorded condition, or undefined when the opening has none. */
export function recordedCustomVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): IGameState['customVictory'] {
  const token = conditions?.find(
    (each) => each === 'custom' || each.startsWith('custom:'),
  );
  if (token === undefined) return undefined;
  const description = token.slice('custom:'.length);
  return description ? { description } : {};
}

/** What the opening adds to the battle's first state. */
export function seedCustomVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): Pick<IGameState, 'customVictory'> {
  const customVictory = recordedCustomVictory(conditions);
  return customVictory ? { customVictory } : {};
}
