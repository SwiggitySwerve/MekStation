import type { GameEventType, GamePhase } from '@/types/gameplay';

import { type CatalogUnitFile, type ICatalogBattle } from './catalogBattle';
import { unit } from './catalogSupport.test-helpers';

export { find, unit } from './catalogSupport.test-helpers';

/** The same unit read without any quirk. */
export const plain = (name: string): CatalogUnitFile => ({
  ...unit(name),
  quirks: [],
  weaponQuirks: {},
});

export const ATLAS = plain('Atlas AS7-D');

export function payloads<T>(
  battle: ICatalogBattle,
  type: GameEventType,
): readonly T[] {
  return battle.session
    .getSession()
    .events.filter((event) => event.type === type)
    .map((event) => event.payload as T);
}

export function reach(battle: ICatalogBattle, phase: GamePhase): void {
  while (battle.session.getSession().currentState.phase !== phase) {
    battle.session.advancePhase();
  }
}
