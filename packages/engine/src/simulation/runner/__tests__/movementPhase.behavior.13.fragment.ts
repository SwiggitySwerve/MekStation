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

import { applyRunnerMinefieldManualDetonation } from '../phases/minefieldActions';
import { applyMovementMinefieldEffects } from '../phases/movementMines';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import { setTerrain } from './movementPhase.behavior.test-helpers';

it('manually detonates represented conventional coordinate minefields without damage side effects', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const baseState: IGameState = {
    gameId: 'runner-minefield-manual-conventional-detonation',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    minefields: {
      [coordToKey(target)]: {
        type: 'conventional',
        damagePerLeg: 4,
        source: 'scenario',
      },
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];

  const detonated = applyRunnerMinefieldManualDetonation({
    state: baseState,
    events,
    gameId: baseState.gameId,
    hex: target,
    unitId: 'player-1',
  });

  expect(events).toEqual([
    expect.objectContaining({
      type: GameEventType.MinefieldChanged,
      phase: GamePhase.Movement,
      actorId: 'player-1',
      payload: expect.objectContaining({
        operation: 'detonate',
        hex: target,
        reason: 'manual_adjustment',
        sourceUnitId: 'player-1',
        minefield: {
          type: 'conventional',
          damagePerLeg: 4,
          detonated: true,
          source: 'scenario',
        },
      }),
    }),
  ]);
  expect(
    events.filter((event) => event.type === GameEventType.DamageApplied),
  ).toEqual([]);
  expect(
    events.filter((event) => event.type === GameEventType.PSRTriggered),
  ).toEqual([]);
  expect(detonated.minefields?.[coordToKey(target)]).toEqual({
    type: 'conventional',
    damagePerLeg: 4,
    detonated: true,
    source: 'scenario',
  });
  expect(detonated.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
  });

  const movementEvents: Parameters<typeof runMovementPhase>[0]['events'] = [];
  const afterEntry = applyMovementMinefieldEffects({
    currentState: detonated,
    events: movementEvents,
    gameId: baseState.gameId,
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

  expect(afterEntry.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
  });
  expect(movementEvents).toEqual([]);
});

it('does not manually detonate non-conventional coordinate minefield variants as represented conventional mines', () => {
  const target = { q: 1, r: 0 };
  const nonConventionalMinefield: IRepresentedMinefieldState = {
    type: 'command-detonated',
    damagePerLeg: 4,
    source: 'scenario',
  };
  const baseState: IGameState = {
    gameId: 'runner-minefield-manual-non-conventional-guard',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': createMinimalUnitState('player-1', GameSide.Player, {
        q: 0,
        r: 0,
      }),
    },
    minefields: {
      [coordToKey(target)]: nonConventionalMinefield,
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];

  const next = applyRunnerMinefieldManualDetonation({
    state: baseState,
    events,
    gameId: baseState.gameId,
    hex: target,
    unitId: 'player-1',
  });

  expect(next).toBe(baseState);
  expect(events).toEqual([]);
});
