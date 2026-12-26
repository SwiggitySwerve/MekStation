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
import { applyEvent } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { runMovementPhase } from '../phases/movement';

import { applyMovementMinefieldEffects } from '../phases/movementMines';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  scriptedD6Roller,
  setTerrain,
} from './movementPhase.behavior.test-helpers';

it('applies represented EMP minefield shutdown without conventional mine damage', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  // Heavier than the setting less 10 tons, so it sets the field off.
  const unit = {
    ...createMinimalUnitState('player-1', GameSide.Player, source),
    tonnage: 60,
  };
  const empMinefield: IRepresentedMinefieldState = {
    type: 'emp',
    damagePerLeg: 10,
    density: 20,
    setting: 50,
    source: 'scenario',
  };
  const state: IGameState = {
    gameId: 'runner-minefield-emp-fail-closed',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    minefields: {
      [coordToKey(target)]: empMinefield,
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
    d6Roller: scriptedD6Roller([5, 4, 4]),
  });

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: unit.armor,
    pendingPSRs: [],
    shutdown: true,
    empShutdownTurns: 4,
  });
  expect(
    events.find(
      (event) => event.type === GameEventType.EmpMinefieldEffectApplied,
    )?.payload,
  ).toMatchObject({
    unitId: 'player-1',
    hex: target,
    roll: 9,
    modifier: 0,
    modifiedRoll: 9,
    effect: 'shutdown',
    durationTurns: 4,
    source: 'minefield',
  });
  expect(
    events.find((event) => event.type === GameEventType.MinefieldChanged)
      ?.payload,
  ).toEqual({
    operation: 'remove',
    hex: target,
    reason: 'movement_detonation',
    // Everybody sees a field go off, so the event names it.
    minefield: expect.objectContaining({ type: 'emp' }),
    sourceUnitId: 'player-1',
  });
  const replayed = events.reduce(
    (replayedState, event) => applyEvent(replayedState, event),
    state,
  );
  expect(replayed.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    shutdown: true,
    empShutdownTurns: 4,
  });
  // One EMP pulse uses the field up (TWGameManager.checkEMPMines :8532-8581).
  expect(replayed.minefields?.[coordToKey(target)]).toBeUndefined();
});

it('triggers represented vibrabomb damage on same-hex BattleMech movement', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = {
    ...createMinimalUnitState('player-1', GameSide.Player, source),
    tonnage: 60,
  };
  const state: IGameState = {
    gameId: 'runner-minefield-vibrabomb-same-hex',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    minefields: {
      [coordToKey(target)]: {
        type: 'vibrabomb',
        damagePerLeg: 0,
        density: 10,
        setting: 50,
        source: 'scenario',
      },
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];
  const rolls = [1, 4];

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
    d6Roller: () => rolls.shift() ?? 1,
  });
  const damagePayloads = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 10,
    armor: {
      left_leg: 16,
      right_leg: 16,
    },
    pendingPSRs: [],
  });
  expect(damagePayloads).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      location: 'right_leg',
      damage: 5,
      armorRemaining: 16,
    }),
    expect.objectContaining({
      unitId: 'player-1',
      location: 'left_leg',
      damage: 5,
      armorRemaining: 16,
    }),
  ]);
  expect(next.minefields?.[coordToKey(target)]).toEqual({
    type: 'vibrabomb',
    damagePerLeg: 0,
    density: 5,
    setting: 50,
    detonated: false,
    source: 'event',
  });
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.MinefieldChanged,
      payload: expect.objectContaining({
        operation: 'set',
        hex: target,
        reason: 'movement_detonation',
        sourceUnitId: 'player-1',
        minefield: expect.objectContaining({
          type: 'vibrabomb',
          density: 5,
          setting: 50,
        }),
      }),
    }),
  );
});
