/**
 * A move stopped on the way records the MP it had really cost: terrain, turns
 * and anything paid before the first hex, not one per hex.
 */
import { describe, expect, it } from '@jest/globals';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { GameEventType, MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';

import { movementPhase, routeBoard } from './midMove.test-helpers';

const feature = (type: TerrainType): string =>
  JSON.stringify([{ type, level: 1 }]);

/** Walk two hexes ahead: water at `waterAt`, light woods in the other. */
function walk(waterAt: 1 | 2) {
  const session = movementPhase([]);
  const { facing, route, grid } = routeBoard(session, 2, {
    1: feature(waterAt === 1 ? TerrainType.Water : TerrainType.LightWoods),
    2: feature(waterAt === 2 ? TerrainType.Water : TerrainType.LightWoods),
  });
  const moved = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit: new Map([['m1', { walkMP: 6, runMP: 9, jumpMP: 0 }]]),
    unitId: 'm1',
    to: route[2],
    facing,
    movementType: MovementType.Walk,
    path: route,
    diceRoller: diceRollerFromD6(() => 1),
  });
  const payload = (type: GameEventType) =>
    moved.events.find((event) => event.type === type)?.payload;
  return {
    declared: payload(GameEventType.MovementDeclared),
    stopped: payload(GameEventType.MovementInterrupted),
  };
}

describe('the MP spent by a move stopped on the way', () => {
  it('prices the hexes walked by their terrain', () => {
    const first = walk(1);
    const second = walk(2);

    expect(first.declared).toMatchObject({ mpUsed: 4 });
    expect(first.stopped).toMatchObject({ mpSpent: 2 });
    expect(second.stopped).toMatchObject({ mpSpent: 4 });
  });
});
