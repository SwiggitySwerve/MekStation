/**
 * A move stopped on the way records the MP it had really cost: terrain, turns
 * and anything paid before the first hex, not one per hex.
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  MovementType,
  type IGameUnit,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';

const feature = (type: TerrainType): string =>
  JSON.stringify([{ type, level: 1 }]);

const unit = (id: string, side: GameSide): IGameUnit =>
  ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
    unitType: 'BattleMech',
    tonnage: 50,
  }) as IGameUnit;

/** Walk two hexes ahead: water at `waterAt`, light woods in the other. */
function walk(waterAt: 1 | 2) {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [unit('m1', GameSide.Player), unit('opp', GameSide.Opponent)],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const { position, facing } = session.currentState.units.m1;
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  const route = [0, 1, 2].map((i) => ({
    q: position.q + delta.q * i,
    r: position.r + delta.r * i,
  }));
  const hexes = new Map<string, IHex>();
  for (let q = -12; q <= 12; q++) {
    for (let r = -12; r <= 12; r++) {
      const at = route.findIndex((hex) => hex.q === q && hex.r === r);
      const terrain =
        at < 1
          ? TerrainType.Clear
          : feature(
              at === waterAt ? TerrainType.Water : TerrainType.LightWoods,
            );
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain,
        elevation: 0,
      });
    }
  }
  const grid: IHexGrid = { config: { radius: 12 }, hexes };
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
  const payload = <T>(type: GameEventType): T =>
    moved.events.find((event) => event.type === type)?.payload as T;
  return {
    declared: payload<IMovementDeclaredPayload>(GameEventType.MovementDeclared),
    stopped: payload<IMovementInterruptedPayload>(
      GameEventType.MovementInterrupted,
    ),
  };
}

describe('the MP spent by a move stopped on the way', () => {
  it('prices the hexes walked by their terrain', () => {
    const first = walk(1);
    const second = walk(2);

    expect(first.declared.mpUsed).toBe(4);
    expect(first.stopped.mpSpent).toBe(2);
    expect(second.stopped.mpSpent).toBe(4);
  });
});
