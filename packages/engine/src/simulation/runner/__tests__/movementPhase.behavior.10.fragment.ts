import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameState,
  type IRepresentedMinefieldState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { runMovementPhase } from '../phases/movement';

import { applyMovementMinefieldEffects } from '../phases/movementMines';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import { setTerrain } from './movementPhase.behavior.test-helpers';

it('triggers represented vibrabomb proximity without damaging the moving unit outside the mined hex', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const mineHex = { q: 2, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = {
    ...createMinimalUnitState('player-1', GameSide.Player, source),
    tonnage: 60,
  };
  const state: IGameState = {
    gameId: 'runner-minefield-vibrabomb-proximity',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    minefields: {
      [coordToKey(mineHex)]: {
        type: 'vibrabomb',
        damagePerLeg: 0,
        density: 5,
        setting: 50,
        source: 'scenario',
      },
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];

  const next = applyMovementMinefieldEffects({
    currentState: state,
    events,
    gameId: state.gameId,
    grid,
    unitId: 'player-1',
    steps: [
      {
        kind: 'forward',
        index: 0,
        from: source,
        to: target,
        terrainEntered: TerrainType.Clear,
      },
    ],
  });

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
  });
  expect(
    events.filter((event) => event.type === GameEventType.DamageApplied),
  ).toEqual([]);
  expect(next.minefields?.[coordToKey(mineHex)]).toBeUndefined();
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.MinefieldChanged,
      payload: expect.objectContaining({
        operation: 'remove',
        hex: mineHex,
        reason: 'movement_detonation',
        sourceUnitId: 'player-1',
      }),
    }),
  );
});

it('suppresses represented active coordinate minefield entry for ground BattleMech movement', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const activeMinefield: IRepresentedMinefieldState = {
    type: 'active',
    damagePerLeg: 10,
    density: 20,
    source: 'scenario',
  };
  const state: IGameState = {
    gameId: 'runner-minefield-active-ground-suppression',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    minefields: {
      [coordToKey(target)]: activeMinefield,
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];

  const next = applyMovementMinefieldEffects({
    currentState: state,
    events,
    gameId: state.gameId,
    grid,
    unitId: 'player-1',
    steps: [
      {
        kind: 'forward',
        index: 0,
        from: source,
        to: target,
        terrainEntered: TerrainType.Clear,
      },
    ],
    d6Roller: () => 6,
  });

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
    pendingPSRs: [],
  });
  expect(next.minefields?.[coordToKey(target)]).toEqual(activeMinefield);
  expect(events).toEqual([]);
});
