/**
 * Producer 3 on isolated simulation runs: the runner records the full
 * opening it actually plays, and the snapshot reader restores that opening.
 */

import type { IGameEvent } from '@/types/gameplay';

import { DENSE_FOREST } from '@/constants/scenario/mapPresets';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { readBattleOpening } from '@/utils/gameplay/battleOpening';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';

import type { ISimulationConfig } from '../core/types';

import { BotPlayer } from '../ai/BotPlayer';
import { SimulationRunner } from '../runner/SimulationRunner';
import {
  config,
  run,
  opening,
  hydration,
  FLAGS,
} from './simulationDevelopmentOpening.test-helpers';

// Timestamps are wall-clock and some phase events take random UUIDs.
// Every other field, including runner-numbered ids, must match exactly.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const comparable = (events: readonly IGameEvent[]) =>
  JSON.stringify(
    events.map((event) => ({
      ...event,
      id: UUID.test(event.id) ? '' : event.id,
      timestamp: '',
    })),
  );
const SEEDS = [3, 8] as const;

describe('simulation runner recorded opening', () => {
  it('starts at the recorded seed again when a runner is reused', () => {
    const input = config(8);
    const runner = new SimulationRunner(
      input.seed,
      undefined,
      undefined,
      undefined,
      undefined,
      hydration(),
    );
    const first = runner.run(input);
    const again = runner.run(input);
    expect(comparable(again.events) === comparable(first.events)).toBe(true);
    expect(again.matchTerminalState).toEqual(first.matchTerminalState);
  });

  it('uses recorded options throughout play even when the caller changes the scenario after opening', () => {
    const options = [...FLAGS];
    const input = { ...config(3), optionalRules: options };
    const runner = new SimulationRunner(
      3,
      undefined,
      undefined,
      (random, behavior) => {
        options.push('not-a-live-patch');
        input.turnLimit = 1;
        return new BotPlayer(random, behavior);
      },
      undefined,
      hydration(),
    );
    const result = runner.run(input);
    expect(opening(result.events).config.optionalRules).toEqual(FLAGS);
    expect(result.turns).toBeGreaterThan(1);
    expect(comparable(result.events) === comparable(run(3).result.events)).toBe(
      true,
    );
  });
  it('cannot be downgraded by a scenario field', () => {
    const { result } = run(3);
    const payload = opening(result.events);
    expect(payload.replayFidelityVersion).toBe(3);
    expect(payload.config).toEqual({
      mapRadius: 7,
      turnLimit: 6,
      victoryConditions: ['destruction'],
      optionalRules: FLAGS,
      seed: 3,
      houseRules: STANDALONE_HOUSE_RULES,
    });
    // A scenario cannot select a different release.
    const smuggled = {
      ...config(3),
      developmentBattle: false,
      replayFidelityVersion: 2,
    } as ISimulationConfig;
    expect(comparable(run(3, smuggled).result.events)).toBe(
      comparable(result.events),
    );
  });

  it.each(SEEDS)(
    'records the verified producer-3 opening with flags, seed and full defaults for seed %i',
    (seed) => {
      const { result } = run(seed);
      const payload = opening(result.events);
      expect(payload.replayFidelityVersion).toBe(3);
      expect(payload.config).toEqual({
        mapRadius: 7,
        turnLimit: 6,
        victoryConditions: ['destruction'],
        optionalRules: FLAGS,
        seed,
        houseRules: STANDALONE_HOUSE_RULES,
      });
      expect(Object.isFrozen(payload)).toBe(true);
      expect(readBattleOpening(payload)).toBe(payload);
      // The recorded flags are a copy, not the scenario's live array.
      expect(payload.config.optionalRules).not.toBe(FLAGS);
    },
  );

  it.each(SEEDS)(
    'repeats the same rolls and actions on the recorded values for seed %i',
    (seed) => {
      const published = run(seed);
      const repeated = run(seed);
      expect(repeated.result.events.length).toBe(
        published.result.events.length,
      );
      expect(comparable(repeated.result.events.slice(1))).toBe(
        comparable(published.result.events.slice(1)),
      );
      expect(repeated.result.winner).toBe(published.result.winner);
      expect(repeated.result.turns).toBe(published.result.turns);
      const recorded = opening(repeated.result.events).config.houseRules!;
      expect(repeated.endState?.rangedRules).toBe(recorded.values);
      expect(published.endState?.rangedRules).toBe(
        opening(published.result.events).config.houseRules?.values,
      );
    },
  );

  it.each([
    ['the synthetic roster', undefined, {}],
    [
      'capture objectives and preset terrain',
      hydration(),
      {
        objectiveType: ScenarioObjectiveType.Capture,
        mapPreset: DENSE_FOREST,
      },
    ],
  ] as const)(
    'records and folds a complete producer-3 opening for %s',
    (_label, units, patch) => {
      const input = { ...config(5), ...patch };
      const runner = () =>
        new SimulationRunner(
          5,
          undefined,
          undefined,
          undefined,
          undefined,
          units,
        ).run(input);
      const published = runner();
      const repeated = runner();
      const payload = opening(repeated.events);
      expect(payload).toEqual(opening(published.events));
      expect(payload.replayFidelityVersion).toBe(3);
      expect(payload.config).toMatchObject({
        seed: 5,
        houseRules: STANDALONE_HOUSE_RULES,
      });
      if ('objectiveType' in patch) {
        expect(Object.keys(payload.objectives ?? {}).length).toBeGreaterThan(0);
        expect(payload.hexTerrain?.length).toBeGreaterThan(0);
      }
      expect(comparable(repeated.events.slice(1))).toBe(
        comparable(published.events.slice(1)),
      );
      const gameId = repeated.events[0].gameId;
      const session = hydrateGameSessionFromEvents(
        gameId,
        JSON.parse(JSON.stringify(repeated.events)),
      );
      expect(session.config).toEqual(payload.config);
      expect(session.currentState).toEqual(
        deriveState(gameId, repeated.events),
      );
    },
  );

  it('folds the recorded log into the runner state with the recorded values', () => {
    const { result, endState } = run(8);
    const gameId = result.events[0].gameId;
    const serialized = JSON.parse(JSON.stringify(result.events));
    const session = hydrateGameSessionFromEvents(gameId, serialized);
    expect(session.config).toEqual(opening(result.events).config);
    expect(session.currentState).toEqual(deriveState(gameId, result.events));
    expect(session.currentState.rangedRules).toEqual(endState?.rangedRules);
    // The battle may be decided after the last End phase the runner reached.
    const atEndPhase = hydrateGameSessionFromEvents(
      gameId,
      serialized.filter(({ turn }: IGameEvent) => turn <= endState!.turn),
    );
    for (const unit of Object.values(endState!.units)) {
      expect(atEndPhase.currentState.units[unit.id].facing).toBe(unit.facing);
    }
  });

  it.each([
    [
      'a battle choice smuggled in as a flag',
      { optionalRules: ['hull_down_cover=stack'] },
    ],
    ['a scenario seed that differs from the producer seed', { seed: 9 }],
  ])('refuses %s', (_label, patch) => {
    expect(() => run(8, { ...config(8), ...patch })).toThrow();
  });

  it.each([-1, 2 ** 32, 0.5])(
    'refuses an actual seed outside uint32 (%s)',
    (seed) => {
      expect(() => run(seed, { ...config(seed) })).toThrow();
    },
  );

  it('records producer 3 in production builds', () => {
    const env = process.env as Record<string, string | undefined>;
    const previous = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      expect(opening(run(8).result.events)).toMatchObject({
        replayFidelityVersion: 3,
        config: { seed: 8, houseRules: STANDALONE_HOUSE_RULES },
      });
    } finally {
      env.NODE_ENV = previous;
    }
  });
});
