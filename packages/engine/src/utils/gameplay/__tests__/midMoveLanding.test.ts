/**
 * A unit that stops in mid-move keeps to the stacking limits. A 'Mech standing
 * where it falls is pushed on, a fall of two levels rolls to hit them, and mines past
 * the stop stay untouched (MegaMek 48fcb2f64 TWGameManager.java:9554-9690).
 */
import { describe, expect, it } from '@jest/globals';

import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameSession,
  type IHexCoordinate,
  type IMovementInterruptedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createMinefieldChangedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  routeBoard,
  walkingUnit,
  walkThreeHexes,
} from './midMove.test-helpers';

const feature = (type: TerrainType, level: number): string =>
  JSON.stringify([{ type, level }]);
const WATER = feature(TerrainType.Water, 1);
const DEEP = feature(TerrainType.Water, 2);
const SWAMP = feature(TerrainType.Swamp, 1);

/**
 * `m1` walks three hexes straight ahead. `friendAt` first puts a friend in
 * that hex of the route; `mineAt` lays a mine in one. `dice` are drawn first,
 * then fours.
 */
function walk(options: {
  readonly terrain: Readonly<Record<number, string>>;
  readonly dice: readonly number[];
  readonly friendAt?: number;
  readonly mineAt?: number;
}): { session: IGameSession; route: readonly IHexCoordinate[] } {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      walkingUnit('m1', GameSide.Player),
      walkingUnit('friend', GameSide.Player),
      walkingUnit('opp', GameSide.Opponent),
    ],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const board = routeBoard(session, 3, options.terrain);
  const { facing, route } = board;
  if (options.mineAt !== undefined) {
    session = appendEvent(
      session,
      createMinefieldChangedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        {
          operation: 'set',
          hex: route[options.mineAt],
          minefield: { type: 'conventional', damagePerLeg: 6, density: 30 },
        } as never,
      ),
    );
  }
  if (options.friendAt !== undefined) {
    const from = session.currentState.units.friend.position;
    const to = route[options.friendAt];
    session = declareMovement(
      session,
      'friend',
      from,
      to,
      facing,
      MovementType.Walk,
      1,
      1,
      [from, to],
      { hexesMoved: 1 },
    );
  }
  return {
    session: walkThreeHexes(session, board, options.dice),
    route,
  };
}

const interrupted = (
  session: IGameSession,
): IMovementInterruptedPayload | undefined =>
  session.events.find(
    (event) => event.type === GameEventType.MovementInterrupted,
  )?.payload as IMovementInterruptedPayload | undefined;

const hexOf = (session: IGameSession, unitId: string): string =>
  coordToKey(session.currentState.units[unitId].position);

describe('a unit that stops in mid-move on an occupied hex', () => {
  it('pushes the friend whose hex it fell in on the way through', () => {
    const { session, route } = walk({
      terrain: { 1: WATER },
      friendAt: 1,
      dice: [1, 1],
    });

    expect(hexOf(session, 'm1')).toBe(coordToKey(route[1]));
    expect(hexOf(session, 'friend')).toBe(coordToKey(route[2]));
    expect(interrupted(session)?.displaced).toEqual([
      expect.objectContaining({ unitId: 'friend', reason: 'domino' }),
    ]);
    expect(
      deriveState(session.id, session.events).units.friend.position,
    ).toEqual(session.currentState.units.friend.position);
  });

  it('lands beside the unit below when a two-level fall misses it', () => {
    const { session, route } = walk({
      terrain: { 1: DEEP },
      friendAt: 1,
      dice: [1, 1, 1, 1],
    });

    expect(interrupted(session)?.fallOnUnit).toMatchObject({
      targetId: 'friend',
      hit: false,
    });
    expect(hexOf(session, 'friend')).toBe(coordToKey(route[1]));
    expect(hexOf(session, 'm1')).not.toBe(coordToKey(route[1]));
    expect(session.currentState.units.m1.prone).toBe(true);
  });

  it('hits and pushes the unit below when a two-level fall lands on it', () => {
    const { session, route } = walk({
      terrain: { 1: DEEP },
      friendAt: 1,
      dice: [1, 1, 6, 6],
    });

    expect(interrupted(session)?.fallOnUnit).toMatchObject({
      targetId: 'friend',
      hit: true,
      damage: 10,
    });
    expect(hexOf(session, 'm1')).toBe(coordToKey(route[1]));
    expect(hexOf(session, 'friend')).not.toBe(coordToKey(route[1]));
    expect(
      session.events.some(
        (event) =>
          event.type === GameEventType.DamageApplied &&
          (event.payload as { unitId: string }).unitId === 'friend',
      ),
    ).toBe(true);
  });
});

describe('what else a stop in mid-move leaves undone', () => {
  it('bogs the unit down in the swamp it failed to cross', () => {
    const { session, route } = walk({ terrain: { 1: SWAMP }, dice: [1, 1] });

    expect(interrupted(session)?.cause).toBe('bog-down');
    expect(hexOf(session, 'm1')).toBe(coordToKey(route[1]));
    expect(session.currentState.units.m1.isStuck).toBe(true);
    expect(session.currentState.units.m1.prone).toBeFalsy();
  });

  it('cuts nothing off when the bog-down is in the last hex', () => {
    const { session, route } = walk({ terrain: { 3: SWAMP }, dice: [1, 1] });

    expect(interrupted(session)).toBeUndefined();
    expect(hexOf(session, 'm1')).toBe(coordToKey(route[3]));
    expect(session.currentState.units.m1.isStuck).toBe(true);
  });

  it('does not set off a mine past the hex it fell in', () => {
    // One mine event lays it; any later one is the mine going off or showing.
    const mine = (dice: readonly number[]): boolean =>
      walk({ terrain: { 1: WATER }, mineAt: 2, dice }).session.events.filter(
        (event) => String(event.type).includes('mine'),
      ).length > 1;

    expect(mine([1, 1])).toBe(false);
    expect(mine([6, 6, 6, 6, 6, 6, 6, 6])).toBe(true);
  });
});
