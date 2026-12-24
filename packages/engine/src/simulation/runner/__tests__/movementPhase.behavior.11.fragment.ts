import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IDamageAppliedPayload,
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

it('triggers represented active coordinate minefield damage for BattleMech jump entry', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const activeMinefield: IRepresentedMinefieldState = {
    type: 'active',
    damagePerLeg: 8,
    density: 20,
    source: 'scenario',
  };
  const state: IGameState = {
    gameId: 'runner-minefield-active-non-ground-trigger',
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
        kind: 'jump',
        index: 0,
        from: source,
        to: target,
        terrainEntered: TerrainType.Clear,
      },
    ],
    d6Roller: () => 6,
  });
  const damagePayloads = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 16,
    armor: {
      left_leg: 13,
      right_leg: 13,
    },
    pendingPSRs: [],
  });
  expect(damagePayloads).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      location: 'left_leg',
      damage: 8,
    }),
    expect.objectContaining({
      unitId: 'player-1',
      location: 'right_leg',
      damage: 8,
    }),
  ]);
  expect(next.minefields?.[coordToKey(target)]).toEqual({
    type: 'active',
    damagePerLeg: 8,
    density: 15,
    detonated: false,
    source: 'event',
  });
  expect(
    events.find((event) => event.type === GameEventType.MinefieldChanged),
  ).toMatchObject({
    payload: {
      operation: 'set',
      hex: target,
      minefield: {
        type: 'active',
        damagePerLeg: 8,
        density: 15,
        detonated: false,
        source: 'event',
      },
      reason: 'movement_detonation',
      sourceUnitId: 'player-1',
    },
  });
});

it('queues represented inferno coordinate minefield density as external heat without leg damage', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const state: IGameState = {
    gameId: 'runner-minefield-inferno-entry-heat',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    minefields: {
      [coordToKey(target)]: {
        type: 'inferno',
        damagePerLeg: 10,
        density: 10,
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
    d6Roller: () => 6,
  });

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
    pendingExternalHeat: 10,
    infernoBurning: true,
  });
  expect(
    events.filter((event) => event.type === GameEventType.DamageApplied),
  ).toEqual([]);
  expect(
    events.filter((event) => event.type === GameEventType.PSRTriggered),
  ).toEqual([]);
  // The reveal that carries the heat, then the thinned field, as in a
  // player's battle.
  const changes = events.filter(
    (event) => event.type === GameEventType.MinefieldChanged,
  );
  expect(changes.map((event) => event.payload)).toMatchObject([
    { operation: 'reveal', externalHeat: 10 },
    { operation: 'set' },
  ]);
  expect(changes[1]).toMatchObject({
    actorId: 'player-1',
    payload: {
      operation: 'set',
      hex: target,
      reason: 'movement_detonation',
      sourceUnitId: 'player-1',
      minefield: {
        type: 'inferno',
        damagePerLeg: 10,
        density: 5,
        detonated: false,
        source: 'event',
      },
    },
  });
});
