import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';
import { aeroState } from '@/utils/gameplay/aerospace/flightStatus';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/**
 * A battle in its first Movement phase with `file` as 'flier' at `altitude`.
 * Its dice come from `dice`, then 1s.
 */
export function aircraftBattle(
  file: string,
  dice: readonly number[],
  mapRadius: number,
  altitude: number,
) {
  const flier = adapted(file, GameSide.Player, 'flier');
  const session = new GameEngine({
    seed: 5,
    mapRadius,
    turnLimit: 6,
  }).createInteractiveSession(
    [{ ...flier, aerospaceInit: { ...flier.aerospaceInit!, altitude } }],
    [adapted(ATLAS, GameSide.Opponent, 'foe')],
    [pilot('flier', GameSide.Player), pilot('foe', GameSide.Opponent)],
  );
  while (session.getState().phase !== GamePhase.Movement)
    session.advancePhase();
  const queue = [...dice];
  (session as unknown as { d6Roller: () => number }).d6Roller = () =>
    queue.shift() ?? 1;
  return session;
}

/** The unit with a changed combat state. */
export function having(
  unit: IUnitGameState,
  change: Partial<NonNullable<ReturnType<typeof aeroState>>>,
): IUnitGameState {
  return {
    ...unit,
    combatState: { kind: 'aero', state: { ...aeroState(unit)!, ...change } },
  };
}

/** The battle with `unit` in place of its own. */
export function withUnit(
  log: IGameSession,
  unit: IUnitGameState,
): IGameSession {
  const currentState = {
    ...log.currentState,
    units: { ...log.currentState.units, [unit.id]: unit },
  };
  stampFoldRevision(currentState, log.events);
  return { ...log, currentState };
}
