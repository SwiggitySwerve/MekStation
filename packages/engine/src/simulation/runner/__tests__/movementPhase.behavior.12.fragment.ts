import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { applyEvent } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { runMovementPhase } from '../phases/movement';

import { applyMovementMinefieldEffects } from '../phases/movementMines';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import { setTerrain } from './movementPhase.behavior.test-helpers';

it('does not apply represented coordinate minefield damage after explicit detonation state', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const state: IGameState = {
    gameId: 'runner-minefield-state-detonated-entry-suppression',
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
        damagePerLeg: 10,
        detonated: true,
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
      },
    ],
  });

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
  });
  expect(events).toEqual([]);
});

it('consumes event-sourced coordinate minefield lifecycle state during movement', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const baseState: IGameState = {
    gameId: 'runner-minefield-event-lifecycle',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    turnEvents: [],
  };
  const stateWithMinefield = applyEvent(baseState, {
    id: 'minefield-add',
    gameId: baseState.gameId,
    sequence: 1,
    timestamp: '2026-06-14T00:00:00Z',
    type: GameEventType.MinefieldChanged,
    turn: 1,
    phase: GamePhase.Movement,
    payload: {
      operation: 'add',
      hex: target,
      minefield: { type: 'conventional', damagePerLeg: 4 },
    },
  });
  const damageEvents: Parameters<typeof runMovementPhase>[0]['events'] = [];

  const damaged = applyMovementMinefieldEffects({
    currentState: stateWithMinefield,
    events: damageEvents,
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
  const stateWithDetonatedMinefield = applyEvent(stateWithMinefield, {
    id: 'minefield-detonate',
    gameId: baseState.gameId,
    sequence: 2,
    timestamp: '2026-06-14T00:00:01Z',
    type: GameEventType.MinefieldChanged,
    turn: 1,
    phase: GamePhase.Movement,
    payload: {
      operation: 'detonate',
      hex: target,
    },
  });
  const suppressedEvents: Parameters<typeof runMovementPhase>[0]['events'] = [];

  const suppressed = applyMovementMinefieldEffects({
    currentState: stateWithDetonatedMinefield,
    events: suppressedEvents,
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

  expect(damaged.units['player-1']).toMatchObject({
    damageThisPhase: 8,
    armor: {
      left_leg: 17,
      right_leg: 17,
    },
  });
  expect(
    damageEvents.filter((event) => event.type === GameEventType.DamageApplied),
  ).toHaveLength(2);
  expect(stateWithDetonatedMinefield.minefields?.[coordToKey(target)]).toEqual({
    type: 'conventional',
    damagePerLeg: 4,
    detonated: true,
    source: 'event',
  });
  expect(suppressed.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
  });
  expect(suppressedEvents).toEqual([]);
});
