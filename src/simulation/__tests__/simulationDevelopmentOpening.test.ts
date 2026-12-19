/**
 * Producer 3 on isolated simulation runs: the runner records the full
 * opening it actually plays, and the snapshot reader restores that opening.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import * as fs from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameState,
} from '@/types/gameplay';

import { DENSE_FOREST } from '@/constants/scenario/mapPresets';
import { GamePhase, GameSide } from '@/types/gameplay';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { readBattleOpening } from '@/utils/gameplay/battleOpening';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';

import type { ISimulationConfig } from '../core/types';

import atlas from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { BotPlayer } from '../ai/BotPlayer';
import { InvariantRunner } from '../invariants/InvariantRunner';
import { SimulationRunner } from '../runner/SimulationRunner';
import {
  buildWeaponLookupFromCatalogFiles,
  hydrateAIWeaponsFromFullUnit,
  type IHydratedUnitData,
} from '../runner/UnitHydration';
import { SnapshotManager } from '../snapshot/SnapshotManager';

const fullUnit = atlas as unknown as IFullUnit;
const aiWeapons = hydrateAIWeaponsFromFullUnit(
  fullUnit,
  buildWeaponLookupFromCatalogFiles(WEAPON_CATALOG_FILES),
);
const FLAGS = ['tacops_grappling'];

function config(seed: number): ISimulationConfig {
  return {
    seed,
    turnLimit: 6,
    unitCount: { player: 2, opponent: 2 },
    mapRadius: 7,
    optionalRules: FLAGS,
  };
}

function hydration(): ReadonlyMap<string, IHydratedUnitData> {
  const out = new Map<string, IHydratedUnitData>();
  for (const side of [GameSide.Player, GameSide.Opponent]) {
    for (let index = 1; index <= 2; index++) {
      const runnerUnitId = `${side}-${index}`;
      out.set(runnerUnitId, {
        runnerUnitId,
        side,
        position: { q: 0, r: 0 },
        fullUnit,
        aiWeapons,
        gunnery: 4,
        piloting: 5,
      });
    }
  }
  return out;
}

function run(seed: number, input: ISimulationConfig = config(seed)) {
  let endState: IGameState | undefined;
  const invariants = new InvariantRunner();
  invariants.register({
    name: 'observe-recorded-opening-state',
    description: 'Observe the runner state without changing the run',
    severity: 'warning',
    check: (state) => {
      if (state.phase === GamePhase.End) endState = state;
      return [];
    },
  });
  const result = new SimulationRunner(
    seed,
    invariants,
    undefined,
    undefined,
    undefined,
    hydration(),
  ).run(input);
  return { result, endState };
}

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
const opening = (events: readonly IGameEvent[]) =>
  events[0].payload as IGameCreatedPayload;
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
    for (const unit of Object.values(endState!.units)) {
      expect(session.currentState.units[unit.id].facing).toBe(unit.facing);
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

describe('simulation snapshot recorded opening', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), 'mekstation-sim-dev-opening-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('restores the exact recorded opening, flags, seed and state from a producer-3 snapshot', () => {
    const { result, endState } = run(8);
    const manager = new SnapshotManager(dir);
    const file = manager.saveFailedScenario(result, config(8));
    const loaded = manager.loadSnapshot(file);
    const gameId = result.events[0].gameId;
    expect(loaded.id).toBe(gameId);
    expect(loaded.config).toEqual(opening(result.events).config);
    expect(loaded.currentState).toEqual(deriveState(gameId, result.events));
    expect(loaded.currentState.rangedRules).toEqual(endState?.rangedRules);
    expect(JSON.stringify(loaded.events)).toBe(JSON.stringify(result.events));
    expect(loaded).toEqual(
      hydrateGameSessionFromEvents(
        gameId,
        JSON.parse(JSON.stringify(result.events)),
      ),
    );
  });

  type Payload = Record<string, unknown> & {
    config: Record<string, unknown>;
  };
  it.each([
    ['the recorded seed', (payload: Payload) => delete payload.config.seed],
    ['the rules block', (payload: Payload) => delete payload.config.houseRules],
    [
      'a flag change to a battle choice',
      (payload: Payload) => {
        payload.config.optionalRules = ['hull_down_cover=stack'];
      },
    ],
    // The legacy reader would show this as an empty review snapshot.
    [
      'the rules block and the roster',
      (payload: Payload) => {
        delete payload.config.houseRules;
        delete payload.units;
      },
    ],
  ])(
    'refuses a producer-3 snapshot missing or changing %s',
    (_label, tamper) => {
      const { result } = run(8);
      const manager = new SnapshotManager(dir);
      const file = manager.saveFailedScenario(result, config(8));
      const saved = JSON.parse(fs.readFileSync(file, 'utf-8'));
      tamper(saved.events[0].payload);
      fs.writeFileSync(file, JSON.stringify(saved));
      expect(() => manager.loadSnapshot(file)).toThrow();
    },
  );

  it('refuses a producer-2 snapshot that claims recorded rules', () => {
    const { result } = run(8);
    const manager = new SnapshotManager(dir);
    const file = manager.saveFailedScenario(result, config(8));
    const saved = JSON.parse(fs.readFileSync(file, 'utf-8'));
    saved.events[0].payload.replayFidelityVersion = 2;
    saved.events[0].payload.config.houseRules = STANDALONE_HOUSE_RULES;
    // Without a roster the legacy reader would return an empty review.
    delete saved.events[0].payload.units;
    fs.writeFileSync(file, JSON.stringify(saved));
    expect(() => manager.loadSnapshot(file)).toThrow(
      'houseRules, campaignCondition and turnSequence require a recorded battle opening',
    );
  });
});
