import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IDamageAppliedPayload,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit';

import type { runMovementPhase } from '../phases/movement';

import { applyMovementMinefieldEffects } from '../phases/movementMines';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  setTerrain,
  runScriptedMove,
} from './movementPhase.behavior.test-helpers';

it('applies represented minefield damage when a BattleMech jumps into a mined hex', () => {
  const target = { q: 2, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Mines);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {},
    {
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 4 },
    },
  );
  const movementPayload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;
  const damagePayloads = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(movementPayload?.steps).toEqual([
    expect.objectContaining({
      kind: 'jump',
      to: target,
      terrainEntered: TerrainType.Mines,
    }),
  ]);
  expect(next.units['player-1']).toMatchObject({
    position: target,
    damageThisPhase: 20,
    armor: {
      left_leg: 11,
      right_leg: 11,
    },
  });
  expect(damagePayloads).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      location: 'left_leg',
      damage: 10,
    }),
    expect.objectContaining({
      unitId: 'player-1',
      location: 'right_leg',
      damage: 10,
    }),
  ]);
});

it('does not invent represented minefield damage for explicit non-Mek units', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Mines);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {
      unitType: UnitType.VEHICLE,
    },
    { movementType: MovementType.Walk },
  );

  expect(next.units['player-1']).toMatchObject({
    position: target,
    pendingPSRs: [],
    damageThisPhase: 0,
  });
  expect(
    events.some(
      (event) =>
        event.type === GameEventType.PSRTriggered ||
        event.type === GameEventType.UnitStuck ||
        event.type === GameEventType.DamageApplied,
    ),
  ).toBe(false);
});

it('does not apply represented minefield damage to same-hex non-entry steps', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Mines);
  const unit = createMinimalUnitState('player-1', GameSide.Player, target);
  const state = {
    gameId: 'runner-minefield-same-hex-entry-guard',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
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
        from: target,
        to: target,
        terrainEntered: TerrainType.Mines,
      },
    ],
  });

  expect(next.units['player-1']).toMatchObject({
    position: target,
    damageThisPhase: 0,
    armor: unit.armor,
  });
  expect(events).toEqual([]);
});

it('does not double-apply represented minefield damage for repeated entries into the same coordinate', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Mines);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const state = {
    gameId: 'runner-minefield-duplicate-coordinate-entry-guard',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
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
        terrainEntered: TerrainType.Mines,
      },
      {
        kind: 'lateral',
        index: 1,
        from: source,
        to: target,
        terrainEntered: TerrainType.Mines,
      },
    ],
  });

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 20,
    armor: {
      left_leg: 11,
      right_leg: 11,
    },
  });
  expect(
    events.filter((event) => event.type === GameEventType.DamageApplied),
  ).toHaveLength(2);
  expect(
    events.filter((event) => event.type === GameEventType.PSRTriggered),
  ).toHaveLength(1);
});
