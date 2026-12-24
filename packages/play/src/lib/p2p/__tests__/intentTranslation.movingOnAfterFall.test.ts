/**
 * A hosted player whose unit moves on after a fall may end its move where it
 * lies; the host answers with the lock alone and keeps the turn's figures.
 */
import { describe, expect, it } from '@jest/globals';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { translateDeclareMovement } from '@/lib/p2p/intentTranslationCombatTranslators';
import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  MovementType,
  type IGameUnit,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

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

const movementByUnit = new Map([['m1', { walkMP: 6, runMP: 9, jumpMP: 0 }]]);

/** `m1` walks into water, fails its roll and lies there with 2 MP spent. */
function fallen() {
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
  const grid = createHexGrid({ radius: 12 });
  const key = coordToKey(route[1]);
  grid.hexes.set(key, {
    ...grid.hexes.get(key)!,
    terrain: JSON.stringify([{ type: TerrainType.Water, level: 1 }]),
  });
  const ones = [1, 1, 1, 1];
  const fell = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit,
    unitId: 'm1',
    to: route[2],
    facing,
    movementType: MovementType.Walk,
    path: route,
    // Only the walk's check fails: each of its dice reads a pair of ones.
    diceRoller: diceRollerFromD6(() => ones.shift() ?? 6),
  });
  return { session: fell, grid };
}

/** The player's order to hold, facing `turn` hexsides off the unit's. */
function hold({ session, grid }: ReturnType<typeof fallen>, turn: number) {
  const { position, facing } = session.currentState.units.m1;
  return translateDeclareMovement(
    {
      type: 'declareMovement',
      playerId: 'p1',
      payload: {
        unitId: 'm1',
        from: position,
        to: position,
        facing: (facing + turn) % 6,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      },
    } as never,
    session,
    { grid, movementByUnit } as never,
  );
}

describe('a hosted unit moving on after a fall', () => {
  it('may end its move with the lock alone', () => {
    expect(hold(fallen(), 0)).toMatchObject({
      ok: true,
      events: [{ type: GameEventType.MovementLocked }],
    });
  });

  it('may not turn or move by holding', () => {
    expect(hold(fallen(), 1)).toMatchObject({ ok: false });
  });
});
