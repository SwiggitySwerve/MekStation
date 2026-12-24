import type { GameEventType, GamePhase } from '@/types/gameplay';

import {
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

export function find(name: string, family = 'battlemechs'): string {
  const file = catalogUnitFiles(family).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

export const unit = (name: string): CatalogUnitFile =>
  readCatalogUnit(find(name));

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
