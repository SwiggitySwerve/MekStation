/** What the side giving an order can see of the battle in its log. */
import type {
  IGameCreatedPayload,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type { IOrderLog } from './orderLog';

import { createGridFromHexTerrain } from './sessionTerrain';
import { applyTerrainOverridesToGrid } from './terrainState';
import { getUnitOperability } from './unitOperability';
import { buildVisibilityState, canPlayerSeeUnit } from './visibility';

/** How the battle was set up. */
export function openingOf({
  events,
}: IOrderLog): IGameCreatedPayload | undefined {
  return events[0]?.type === GameEventType.GameCreated
    ? (events[0].payload as IGameCreatedPayload)
    : undefined;
}

/** The board as it stands now. */
export function boardOf(
  { currentState }: IOrderLog,
  { config, hexTerrain }: IGameCreatedPayload,
): IHexGrid {
  const board = createGridFromHexTerrain(config.mapRadius, hexTerrain ?? []);
  return currentState.terrainOverrides
    ? applyTerrainOverridesToGrid(board, currentState.terrainOverrides)
    : board;
}

/** The enemies on the field; under fog only those the unit's side sees. */
export function enemiesKnownTo(
  log: IOrderLog,
  unit: IUnitGameState,
): readonly IUnitGameState[] {
  const state = log.currentState;
  const enemies = Object.values(state.units).filter(
    (other) => other.side !== unit.side && getUnitOperability(other).onField,
  );
  const opening = openingOf(log);
  if (enemies.length === 0 || !opening?.config.fogOfWar) return enemies;
  const visibility = buildVisibilityState(state, {
    grid: boardOf(log, opening),
    optionalRules: opening.config.optionalRules,
    rosterUnits: opening.units,
  });
  return enemies.filter(({ id }) =>
    canPlayerSeeUnit(unit.side, id, visibility),
  );
}

/** A name for each unit; two of one name also say which hex they are in. */
export function orderNames(
  log: IOrderLog,
  units: readonly IUnitGameState[],
): readonly string[] {
  const roster = openingOf(log)?.units ?? [];
  const names = units.map(
    ({ id }) => roster.find((unit) => unit.id === id)?.name ?? id,
  );
  return units.map(({ position }, index) => {
    const name = names[index] ?? '';
    return names.indexOf(name) === names.lastIndexOf(name)
      ? name
      : `${name} (${position.q}, ${position.r})`;
  });
}
