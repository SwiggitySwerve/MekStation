import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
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
import { setTerrain } from './movementPhase.behavior.test-helpers';

it('uses represented minefield density for detonation target thresholds', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Clear);

  const runEntry = (
    minefield: NonNullable<IGameState['minefields']>[string],
    d6Roller: () => number,
  ) => {
    const unit = createMinimalUnitState('player-1', GameSide.Player, source);
    const state: IGameState = {
      gameId: 'runner-minefield-density-trigger-target',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.Movement,
      activationIndex: 0,
      units: {
        'player-1': unit,
      },
      minefields: {
        [coordToKey(target)]: minefield,
      },
      turnEvents: [],
    };
    const events: Parameters<typeof runMovementPhase>[0]['events'] = [];

    return {
      next: applyMovementMinefieldEffects({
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
        d6Roller,
      }),
      events,
    };
  };

  const baseline = runEntry(
    { type: 'conventional', damagePerLeg: 5, source: 'scenario' },
    () => 4,
  );
  const density20 = runEntry(
    {
      type: 'conventional',
      damagePerLeg: 5,
      density: 20,
      source: 'scenario',
    },
    () => 4,
  );
  const density25Rolls = [3, 4];
  const density25 = runEntry(
    {
      type: 'conventional',
      damagePerLeg: 5,
      density: 25,
      source: 'scenario',
    },
    () => density25Rolls.shift() ?? 1,
  );

  expect(baseline.next.units['player-1']).toMatchObject({
    damageThisPhase: 0,
    armor: {
      left_leg: 21,
      right_leg: 21,
    },
  });
  expect(baseline.events).toEqual([]);

  expect(density20.next.units['player-1']).toMatchObject({
    damageThisPhase: 10,
    armor: {
      left_leg: 16,
      right_leg: 16,
    },
  });
  expect(
    density20.events.filter(
      (event) => event.type === GameEventType.DamageApplied,
    ),
  ).toHaveLength(2);
  expect(density20.next.minefields?.[coordToKey(target)]).toEqual({
    type: 'conventional',
    damagePerLeg: 5,
    density: 15,
    source: 'event',
    detonated: false,
  });
  expect(
    density20.events.filter(
      (event) => event.type === GameEventType.MinefieldChanged,
    ),
  ).toHaveLength(1);

  expect(density25.next.units['player-1']).toMatchObject({
    damageThisPhase: 10,
    armor: {
      left_leg: 16,
      right_leg: 16,
    },
  });
  expect(
    density25.events.filter(
      (event) => event.type === GameEventType.DamageApplied,
    ),
  ).toHaveLength(2);
});
