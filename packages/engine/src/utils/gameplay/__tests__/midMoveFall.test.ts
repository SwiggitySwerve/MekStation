/**
 * A movement check is rolled where the unit meets it. A failed one drops the
 * unit there and ends the move (MegaMek 48fcb2f64 MovePathHandler.java:4145,
 * TWGameManager.java:9312-9400).
 */
import { describe, expect, it } from '@jest/globals';

import {
  GameEventType,
  GameSide,
  type IGameSession,
  type IHexCoordinate,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';

import {
  routeBoard,
  walkingUnit,
  walkThreeHexes,
} from './midMove.test-helpers';

const WATER = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const RUBBLE = JSON.stringify([{ type: TerrainType.Rubble, level: 1 }]);

/** Walk three hexes straight ahead; `dice` are drawn first, then fours. */
function walk(
  terrain: Readonly<Record<number, string>>,
  dice: readonly number[],
  backwardHexes?: readonly number[],
): { session: IGameSession; route: readonly IHexCoordinate[] } {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [walkingUnit('m1', GameSide.Player), walkingUnit('opp', GameSide.Opponent)],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const board = routeBoard(session, 3, terrain);
  return {
    session: walkThreeHexes(session, board, dice, backwardHexes),
    route: board.route,
  };
}

const typesAfterDeclaration = (session: IGameSession): GameEventType[] => {
  const from = session.events.findIndex(
    (event) => event.type === GameEventType.MovementDeclared,
  );
  return session.events.slice(from + 1).map((event) => event.type);
};

const checksRolled = (session: IGameSession) =>
  session.events.filter((event) => event.type === GameEventType.PSRTriggered);

describe('a movement check rolled where the unit meets it', () => {
  it('drops the unit in the water it failed in and leaves the rest of the move undone', () => {
    const { session, route } = walk({ 1: WATER, 2: RUBBLE }, [1, 1]);
    const unit = session.currentState.units.m1;

    expect(typesAfterDeclaration(session).slice(0, 4)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementInterrupted,
      GameEventType.UnitFell,
    ]);
    expect(checksRolled(session)).toHaveLength(1);
    expect(coordToKey(unit.position)).toBe(coordToKey(route[1]));
    expect(unit.hexesMovedThisTurn).toBe(1);
    expect(unit.prone).toBe(true);
    expect(unit.pendingPSRs ?? []).toEqual([]);
    const replayed = deriveState(session.id, session.events).units.m1;
    expect(replayed).toEqual(unit);
    // Screens draw the route only as far as the unit got.
    const declared = session.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )!;
    expect(movementAsMade(session.events, declared)).toMatchObject({
      to: route[1],
      path: route.slice(0, 2),
      hexesMoved: 1,
    });
  });

  // A fogged hosted screen gets a sealed order only at its lock, after the fall.
  it('stays down on a screen told of the order after the fall', () => {
    const { session, route } = walk({ 1: WATER }, [1, 1]);
    const sealed = (type: GameEventType): boolean =>
      type === GameEventType.MovementDeclared ||
      type === GameEventType.MovementInterrupted;
    const late = [
      ...session.events.filter((event) => !sealed(event.type)),
      ...session.events.filter((event) => sealed(event.type)),
    ].map((event, sequence) => ({ ...event, sequence }));
    const unit = deriveState(session.id, late).units.m1;

    expect(unit.prone).toBe(true);
    expect(coordToKey(unit.position)).toBe(coordToKey(route[1]));
  });

  it('counts the hexes since the last change of gear in a mixed move', () => {
    const { session, route } = walk({ 2: WATER }, [1, 1], [2, 3]);
    const unit = session.currentState.units.m1;

    expect(coordToKey(unit.position)).toBe(coordToKey(route[2]));
    expect(unit.hexesMovedThisTurn).toBe(1);
  });

  it('goes on after a passed check and stops at the later one it fails', () => {
    const { session, route } = walk({ 1: WATER, 2: RUBBLE }, [6, 6, 1, 1]);
    const unit = session.currentState.units.m1;

    expect(checksRolled(session)).toHaveLength(2);
    expect(coordToKey(unit.position)).toBe(coordToKey(route[2]));
    expect(unit.hexesMovedThisTurn).toBe(2);
    expect(unit.prone).toBe(true);
  });

  it('ends where it was ordered when every check passes, with nothing left to roll', () => {
    const { session, route } = walk({ 1: WATER, 2: RUBBLE }, [6, 6, 6, 6]);
    const unit = session.currentState.units.m1;

    expect(typesAfterDeclaration(session)).not.toContain(
      GameEventType.MovementInterrupted,
    );
    expect(coordToKey(unit.position)).toBe(coordToKey(route[3]));
    expect(unit.prone).toBeFalsy();
    expect(unit.pendingPSRs ?? []).toEqual([]);
  });
});
