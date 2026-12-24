import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IDamageAppliedPayload,
  type IGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { runMovementPhase } from '../phases/movement';

import { applyMovementMinefieldEffects } from '../phases/movementMines';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  setTerrain,
  setTerrainFeatures,
  runScriptedMove,
} from './movementPhase.behavior.test-helpers';

it('applies encoded represented minefield damage level without promoting minefield variants', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrainFeatures(createMinimalGrid(3), target, [
    { type: TerrainType.Mines, level: 6 },
  ]);

  const { next, events } = runScriptedMove(grid, target);
  const damagePayloads = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(next.units['player-1']).toMatchObject({
    position: target,
    damageThisPhase: 12,
    armor: {
      left_leg: 15,
      right_leg: 15,
    },
    pendingPSRs: [],
  });
  expect(damagePayloads).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      location: 'left_leg',
      damage: 6,
      armorRemaining: 15,
      structureRemaining: 14,
    }),
    expect.objectContaining({
      unitId: 'player-1',
      location: 'right_leg',
      damage: 6,
      armorRemaining: 15,
      structureRemaining: 14,
    }),
  ]);
  expect(
    events.some((event) => event.type === GameEventType.PSRTriggered),
  ).toBe(false);
});

it('rolls the neural feedback of a mine from the battle dice', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const enter = (unseeded: number) => {
    const random = jest.spyOn(Math, 'random').mockReturnValue(unseeded);
    const next = applyMovementMinefieldEffects({
      currentState: {
        gameId: 'runner-mine-neural-feedback',
        status: GameStatus.Active,
        turn: 1,
        phase: GamePhase.Movement,
        activationIndex: 0,
        units: {
          'player-1': {
            ...unit,
            abilities: ['vdni'],
            armor: { ...unit.armor, left_leg: 0, right_leg: 0 },
          },
        },
        minefields: {
          [coordToKey(target)]: {
            type: 'conventional',
            damagePerLeg: 2,
            source: 'scenario',
          },
        },
        turnEvents: [],
      },
      events: [],
      gameId: 'runner-mine-neural-feedback',
      grid: setTerrain(createMinimalGrid(3), target, TerrainType.Clear),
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
    random.mockRestore();
    return next.units['player-1'].pilotWounds;
  };

  // Both legs take structure damage and 12 is a feedback wound each time,
  // whatever the unseeded generator would have said.
  expect([enter(0), enter(0.99)]).toEqual([2, 2]);
});

it('applies represented battle-wide minefield state damage from coordinate entries', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);
  const unit = createMinimalUnitState('player-1', GameSide.Player, source);
  const state: IGameState = {
    gameId: 'runner-minefield-state-entry-damage',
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
        damagePerLeg: 7,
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
  const damagePayloads = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(next.units['player-1']).toMatchObject({
    damageThisPhase: 14,
    armor: {
      left_leg: 14,
      right_leg: 14,
    },
    pendingPSRs: [],
  });
  expect(damagePayloads).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      location: 'left_leg',
      damage: 7,
      armorRemaining: 14,
      structureRemaining: 14,
    }),
    expect.objectContaining({
      unitId: 'player-1',
      location: 'right_leg',
      damage: 7,
      armorRemaining: 14,
      structureRemaining: 14,
    }),
  ]);
  expect(next.minefields?.[coordToKey(target)]).toEqual({
    type: 'conventional',
    damagePerLeg: 7,
    detonated: true,
    source: 'scenario',
  });
  expect(
    events.find((event) => event.type === GameEventType.MinefieldChanged),
  ).toMatchObject({
    actorId: 'player-1',
    payload: {
      operation: 'detonate',
      hex: target,
      minefield: {
        type: 'conventional',
        damagePerLeg: 7,
        detonated: true,
        source: 'scenario',
      },
      reason: 'movement_detonation',
      sourceUnitId: 'player-1',
    },
  });
  expect(
    events.some((event) => event.type === GameEventType.PSRTriggered),
  ).toBe(false);
});
