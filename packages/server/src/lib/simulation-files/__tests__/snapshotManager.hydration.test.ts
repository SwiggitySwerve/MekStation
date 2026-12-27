/**
 * SnapshotManager Hydration Tests
 * Verifies canonical replay hydration on valid complete logs, actual
 * SimulationRunner save/load round-trips against independent replay,
 * pre-GameCreated / fragment compatibility without fabricating missing facts,
 * and ID/config trust-boundary contracts.
 */

import * as fs from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

import type { ISimulationConfig } from '@/simulation/core/types';
import type { ISimulationRunResult } from '@/simulation/runner/types';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type {
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  type ISnapshot,
  SnapshotManager,
} from '@/lib/simulation-files/SnapshotManager';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
} from '@/types/gameplay';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import {
  hydrateGameSessionFromEvents,
  isOwnedGameSession,
} from '@/utils/gameplay/gameSession';

const ENV: IEnvironmentalConditions = {
  light: 'dusk',
  precipitation: 'light_rain',
  fog: 'none',
  blowingSand: false,
  wind: 'moderate',
  gravity: 1,
  atmosphere: 'standard',
  temperature: 'normal',
};

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: `${id} Atlas AS7-D`,
    unitRef: 'atlas-as7-d',
    pilotRef: `pilot-${id}`,
    side,
    unitType: UnitType.BATTLEMECH,
    tonnage: 100,
    gunnery: 4,
    piloting: 5,
    armorByLocation: {
      head: 9,
      center_torso: 47,
      left_torso: 32,
      right_torso: 32,
      left_arm: 34,
      right_arm: 34,
      left_leg: 41,
      right_leg: 41,
    },
    structureByLocation: {
      head: 3,
      center_torso: 31,
      left_torso: 21,
      right_torso: 21,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
  };
}

function makeResult(
  seed: number,
  events: readonly IGameEvent[],
): ISimulationRunResult {
  return {
    seed,
    winner: 'player',
    turns: 2,
    durationMs: 25,
    events,
    violations: [],
    keyMoments: [],
    anomalies: [],
    haltedByCriticalAnomaly: false,
  };
}

describe('SnapshotManager canonical hydration and compatibility', () => {
  let manager: SnapshotManager;
  let snapshotDir: string;

  beforeEach(() => {
    snapshotDir = fs.mkdtempSync(
      path.join(tmpdir(), 'mekstation-snapshot-hydration-'),
    );
    manager = new SnapshotManager(snapshotDir);
  });

  afterEach(() => {
    fs.rmSync(snapshotDir, { recursive: true, force: true });
  });

  describe('Actual SimulationRunner saves vs independent canonical replay', () => {
    it('hydrates units and currentState identically to hydrateGameSessionFromEvents without altering saved events', () => {
      const config: ISimulationConfig = {
        seed: 42421,
        turnLimit: 4,
        mapRadius: 5,
        unitCount: { player: 2, opponent: 2 },
        optionalRules: ['tacops_los1'],
        environmentalConditions: ENV,
      };

      const runner = new SimulationRunner(config.seed);
      const result = runner.run(config);
      expect(result.events.length).toBeGreaterThan(1);
      expect(result.events[0].type).toBe(GameEventType.GameCreated);

      const filepath = manager.saveFailedScenario(result, config);
      const savedBeforeLoad = fs.readFileSync(filepath, 'utf-8');
      const rawSnapshot = JSON.parse(savedBeforeLoad) as ISnapshot;

      const loaded = manager.loadSnapshot(filepath);
      const savedAfterLoad = fs.readFileSync(filepath, 'utf-8');

      // Saving/loading must never mutate persisted recordings or emitted events.
      expect(savedAfterLoad).toBe(savedBeforeLoad);
      expect(toCanonicalJson(rawSnapshot.events)).toBe(
        toCanonicalJson(result.events),
      );

      // Independent canonical replay comparison.
      const independent = hydrateGameSessionFromEvents(
        `sim-${config.seed}`,
        rawSnapshot.events,
      );

      expect(loaded.id).toBe(`sim-${config.seed}`);
      expect(loaded.matchId).toBe(`sim-${config.seed}`);
      expect(loaded.units).toHaveLength(4);
      expect(Object.keys(loaded.currentState.units)).toHaveLength(4);
      expect(toCanonicalJson(loaded.units)).toBe(
        toCanonicalJson(independent.units),
      );
      expect(toCanonicalJson(loaded.events)).toBe(
        toCanonicalJson(independent.events),
      );
      expect(toCanonicalJson(loaded.currentState)).toBe(
        toCanonicalJson(independent.currentState),
      );
      expect(loaded.createdAt).toBe(independent.createdAt);
      expect(loaded.updatedAt).toBe(independent.updatedAt);
      expect(isOwnedGameSession(loaded)).toBe(true);

      expect(loaded.config).toEqual(independent.config);
      // Recorded sessions take the seed and environment from the opening.
      expect(loaded.config.mapRadius).toBe(5);
      expect(loaded.config.turnLimit).toBe(4);
      expect(loaded.config.optionalRules).toEqual(['tacops_los1']);
      expect(loaded.config.seed).toBe(42421);
      expect(loaded.config.environmentalConditions).toEqual(ENV);
    });

    it('hydrates objective-bearing SimulationRunner snapshots identically to independent replay', () => {
      const config: ISimulationConfig = {
        seed: 51519,
        turnLimit: 3,
        mapRadius: 5,
        unitCount: { player: 1, opponent: 1 },
        objectiveType: ScenarioObjectiveType.Capture,
      };

      const runner = new SimulationRunner(config.seed);
      const result = runner.run(config);
      const filepath = manager.saveFailedScenario(result, config);
      const rawSnapshot = JSON.parse(
        fs.readFileSync(filepath, 'utf-8'),
      ) as ISnapshot;

      const loaded = manager.loadSnapshot(filepath);
      const independent = hydrateGameSessionFromEvents(
        `sim-${config.seed}`,
        rawSnapshot.events,
      );

      expect(loaded.units).toHaveLength(2);
      expect(Object.keys(loaded.currentState.units)).toHaveLength(2);
      expect(loaded.config.victoryConditions).toEqual([
        ScenarioObjectiveType.Capture,
      ]);
      expect(loaded.currentState.objectives).toBeDefined();
      expect(
        Object.keys(loaded.currentState.objectives ?? {}).length,
      ).toBeGreaterThan(0);
      expect(toCanonicalJson(loaded.currentState)).toBe(
        toCanonicalJson(independent.currentState),
      );
      expect(isOwnedGameSession(loaded)).toBe(true);
    });
  });

  describe('Combat state hydration (defaults-review-28-neon Finding 7)', () => {
    it('restores unit roster, pilotWounds, hullDown posture, terrainOverrides, and exact turn/phase on complete logs', () => {
      const units = [
        makeUnit('player-1', GameSide.Player),
        makeUnit('opp-1', GameSide.Opponent),
      ];
      const events: IGameEvent[] = [
        {
          id: 'evt-0',
          gameId: 'live-match-1',
          sequence: 0,
          timestamp: '2026-12-13T10:00:00.000Z',
          type: GameEventType.GameCreated,
          turn: 0,
          phase: GamePhase.Initiative,
          payload: {
            config: {
              mapRadius: 6,
              turnLimit: 12,
              victoryConditions: ['destruction'],
              optionalRules: ['tacops_hull_down'],
              ...{ smuggledField: 'drop-me' },
            },
            units,
          },
        },
        {
          id: 'evt-1',
          gameId: 'live-match-1',
          sequence: 1,
          timestamp: '2026-12-13T10:00:01.000Z',
          type: GameEventType.GameStarted,
          turn: 1,
          phase: GamePhase.Initiative,
          payload: { firstSide: GameSide.Player },
        },
        {
          id: 'evt-2',
          gameId: 'live-match-1',
          sequence: 2,
          timestamp: '2026-12-13T10:00:02.000Z',
          type: GameEventType.PhaseChanged,
          turn: 1,
          phase: GamePhase.Movement,
          payload: {
            fromPhase: GamePhase.Initiative,
            toPhase: GamePhase.Movement,
          },
        },
        {
          id: 'evt-3',
          gameId: 'live-match-1',
          sequence: 3,
          timestamp: '2026-12-13T10:00:03.000Z',
          type: GameEventType.MovementDeclared,
          turn: 1,
          phase: GamePhase.Movement,
          payload: {
            unitId: 'opp-1',
            from: { q: -2, r: -5 },
            to: { q: 2, r: 0 },
            facing: Facing.Southwest,
            movementType: MovementType.Walk,
            mpUsed: 2,
            heatGenerated: 1,
            hullDownEntryAttempt: true,
          },
        },
        {
          id: 'evt-4',
          gameId: 'live-match-1',
          sequence: 4,
          timestamp: '2026-12-13T10:00:04.000Z',
          type: GameEventType.PilotHit,
          turn: 1,
          phase: GamePhase.WeaponAttack,
          payload: {
            unitId: 'player-1',
            wounds: 2,
            totalWounds: 2,
            source: 'head_hit',
            consciousnessCheckRequired: true,
            consciousnessCheckPassed: true,
          },
        },
        {
          id: 'evt-5',
          gameId: 'live-match-1',
          sequence: 5,
          timestamp: '2026-12-13T10:00:05.000Z',
          type: GameEventType.TerrainChanged,
          turn: 1,
          phase: GamePhase.WeaponAttack,
          payload: {
            hex: { q: 1, r: 0 },
            terrain: 'rough',
            elevation: 1,
            reason: 'battlefield_wreckage',
          },
        },
      ];

      const wrapperConfig: ISimulationConfig = {
        seed: 9001,
        turnLimit: 1,
        mapRadius: 2,
        unitCount: { player: 1, opponent: 1 },
        optionalRules: ['tampered-outer'],
        environmentalConditions: ENV,
      };

      const filepath = manager.saveFailedScenario(
        makeResult(9001, events),
        wrapperConfig,
      );
      const loaded = manager.loadSnapshot(filepath);
      const independent = hydrateGameSessionFromEvents('snapshot-9001', events);

      expect(loaded.id).toBe('snapshot-9001');
      expect(loaded.matchId).toBe('snapshot-9001');
      expect(loaded.units.map((u) => u.id)).toEqual(['player-1', 'opp-1']);
      expect(loaded.currentState.units['player-1']?.pilotWounds).toBe(2);
      expect(loaded.currentState.units['opp-1']?.hullDown).toBe(true);
      expect(loaded.currentState.units['opp-1']?.position).toEqual({
        q: 2,
        r: 0,
      });
      expect(loaded.currentState.terrainOverrides?.['1,0']?.terrain).toBe(
        'rough',
      );
      expect(loaded.currentState.terrainOverrides?.['1,0']?.elevation).toBe(1);
      expect(loaded.currentState.phase).toBe(GamePhase.Movement);
      expect(toCanonicalJson(loaded.currentState)).toBe(
        toCanonicalJson(independent.currentState),
      );
      expect(isOwnedGameSession(loaded)).toBe(true);

      // Config trust boundary still enforced alongside hydration.
      expect(loaded.config.mapRadius).toBe(6);
      expect(loaded.config.turnLimit).toBe(12);
      expect(loaded.config.optionalRules).toEqual(['tacops_hull_down']);
      expect(loaded.config.seed).toBe(9001);
      expect(loaded.config.environmentalConditions).toEqual(ENV);
      expect(
        (loaded.config as unknown as Record<string, unknown>).smuggledField,
      ).toBeUndefined();
    });

    it('hydrates out-of-order complete logs when GameCreated has the lowest sequence', () => {
      const units = [makeUnit('player-1', GameSide.Player)];
      const created: IGameEvent = {
        id: 'evt-created',
        gameId: 'out-of-order',
        sequence: 0,
        timestamp: '2026-12-13T11:00:00.000Z',
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload: {
          config: {
            mapRadius: 5,
            turnLimit: 8,
            victoryConditions: ['destruction'],
            optionalRules: [],
          },
          units,
        },
      };
      const started: IGameEvent = {
        id: 'evt-started',
        gameId: 'out-of-order',
        sequence: 1,
        timestamp: '2026-12-13T11:00:05.000Z',
        type: GameEventType.GameStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: { firstSide: GameSide.Player },
      };

      const filepath = manager.saveFailedScenario(
        makeResult(3030, [started, created]),
        {
          seed: 3030,
          turnLimit: 8,
          mapRadius: 5,
          unitCount: { player: 1, opponent: 0 },
        },
      );

      const loaded = manager.loadSnapshot(filepath);
      const independent = hydrateGameSessionFromEvents('snapshot-3030', [
        started,
        created,
      ]);

      expect(loaded.events.map((e) => e.sequence)).toEqual([0, 1]);
      expect(loaded.units.map((u) => u.id)).toEqual(['player-1']);
      expect(loaded.currentState.status).toBe(GameStatus.Active);
      expect(toCanonicalJson(loaded.currentState)).toBe(
        toCanonicalJson(independent.currentState),
      );
      expect(isOwnedGameSession(loaded)).toBe(true);
    });

    it('falls back to snapshot.timestamp only when GameCreated or last event timestamps are empty', () => {
      const created: IGameEvent = {
        id: 'evt-created-no-ts',
        gameId: 'no-ts',
        sequence: 0,
        timestamp: '',
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload: {
          config: {
            mapRadius: 5,
            turnLimit: 5,
            victoryConditions: ['destruction'],
            optionalRules: [],
          },
          units: [makeUnit('player-1', GameSide.Player)],
        },
      };

      const filepath = manager.saveFailedScenario(makeResult(4040, [created]), {
        seed: 4040,
        turnLimit: 5,
        mapRadius: 5,
        unitCount: { player: 1, opponent: 0 },
      });
      const rawSnapshot = JSON.parse(
        fs.readFileSync(filepath, 'utf-8'),
      ) as ISnapshot;
      const loaded = manager.loadSnapshot(filepath);

      expect(loaded.units).toHaveLength(1);
      expect(loaded.createdAt).toBe(rawSnapshot.timestamp);
      expect(loaded.updatedAt).toBe(rawSnapshot.timestamp);
    });
  });

  describe('Pre-GameCreated and fragment compatibility (never fabricate missing facts)', () => {
    it('falls back cleanly without fabricating units when a pre-GameCreated fragment starts with MovementDeclared', () => {
      const fragmentEvents: IGameEvent[] = [
        {
          id: 'evt-move-0',
          gameId: 'legacy-1',
          sequence: 0,
          timestamp: '2026-12-13T09:00:00.000Z',
          type: GameEventType.MovementDeclared,
          turn: 1,
          phase: GamePhase.Movement,
          payload: {
            unitId: 'player-1',
            from: { q: 0, r: 0 },
            to: { q: 1, r: 0 },
            facing: Facing.Northeast,
            movementType: MovementType.Walk,
            mpUsed: 1,
            heatGenerated: 1,
          },
        },
      ];

      const filepath = manager.saveFailedScenario(
        makeResult(1112, fragmentEvents),
        {
          seed: 1112,
          turnLimit: 10,
          mapRadius: 5,
          unitCount: { player: 2, opponent: 2 },
        },
      );
      const loaded = manager.loadSnapshot(filepath);

      expect(loaded.id).toBe('snapshot-1112');
      expect(loaded.createdAt).toBeTruthy();
      expect(loaded.updatedAt).toBeTruthy();
      expect(loaded.units).toEqual([]);
      expect(loaded.currentState.units).toEqual({});
      expect(loaded.currentState.gameId).toBe('snapshot-1112');
      expect(loaded.currentState.status).toBe(GameStatus.Active);
      expect(loaded.currentState.turn).toBe(1);
      expect(loaded.currentState.phase).toBe(GamePhase.Initiative);
      expect(loaded.events).toEqual(fragmentEvents);
    });

    it('falls back cleanly when an earlier sequence event precedes GameCreated', () => {
      const earlierEvent: IGameEvent = {
        id: 'evt-early',
        gameId: 'frag-2',
        sequence: 0,
        timestamp: '2026-12-13T09:00:00.000Z',
        type: GameEventType.TurnStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      };
      const lateCreated: IGameEvent = {
        id: 'evt-late-created',
        gameId: 'frag-2',
        sequence: 1,
        timestamp: '2026-12-13T09:00:01.000Z',
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload: {
          config: {
            mapRadius: 5,
            turnLimit: 10,
            victoryConditions: ['destruction'],
            optionalRules: [],
          },
          units: [makeUnit('player-1', GameSide.Player)],
        },
      };

      const filepath = manager.saveFailedScenario(
        makeResult(2223, [earlierEvent, lateCreated]),
        {
          seed: 2223,
          turnLimit: 10,
          mapRadius: 5,
          unitCount: { player: 1, opponent: 0 },
        },
      );
      const loaded = manager.loadSnapshot(filepath);

      expect(loaded.id).toBe('snapshot-2223');
      expect(loaded.units).toEqual([]);
      expect(loaded.currentState.units).toEqual({});
      expect(loaded.events).toHaveLength(2);
    });

    it('falls back cleanly when GameCreated payload is missing units array or config object', () => {
      const malformedPath = path.resolve(
        snapshotDir,
        'malformed-game-created.json',
      );
      fs.writeFileSync(
        malformedPath,
        JSON.stringify({
          seed: 3334,
          config: {
            seed: 3334,
            mapRadius: 5,
            turnLimit: 10,
            unitCount: { player: 1, opponent: 1 },
          },
          events: [
            {
              id: 'evt-bad-created',
              gameId: 'bad-1',
              sequence: 0,
              timestamp: '2026-12-13T09:00:00.000Z',
              type: GameEventType.GameCreated,
              turn: 0,
              phase: GamePhase.Initiative,
              payload: {
                config: {
                  mapRadius: 5,
                  turnLimit: 10,
                  victoryConditions: ['destruction'],
                  optionalRules: [],
                },
                // units intentionally omitted
              },
            },
          ],
          violations: [],
          timestamp: '2026-12-13T09:00:00.000Z',
        }),
        'utf-8',
      );

      const loaded = manager.loadSnapshot(malformedPath);
      expect(loaded.id).toBe('snapshot-3334');
      expect(loaded.units).toEqual([]);
      expect(loaded.currentState.units).toEqual({});
      expect(loaded.events).toHaveLength(1);
    });

    it('falls back cleanly when GameCreated has null config, invalid unit entry, or non-finite sequence', () => {
      const cases = [
        {
          name: 'null-config.json',
          seed: 3335,
          events: [
            {
              id: 'evt-null-cfg',
              gameId: 'bad-cfg',
              sequence: 0,
              timestamp: '2026-12-13T09:00:00.000Z',
              type: GameEventType.GameCreated,
              turn: 0,
              phase: GamePhase.Initiative,
              payload: {
                config: null,
                units: [],
              },
            },
          ],
        },
        {
          name: 'invalid-unit.json',
          seed: 3336,
          events: [
            {
              id: 'evt-bad-unit',
              gameId: 'bad-unit',
              sequence: 0,
              timestamp: '2026-12-13T09:00:00.000Z',
              type: GameEventType.GameCreated,
              turn: 0,
              phase: GamePhase.Initiative,
              payload: {
                config: {
                  mapRadius: 5,
                  turnLimit: 10,
                  victoryConditions: ['destruction'],
                  optionalRules: [],
                },
                units: [{ side: GameSide.Player }],
              },
            },
          ],
        },
        {
          name: 'null-sequence.json',
          seed: 3337,
          events: [
            {
              id: 'evt-null-seq',
              gameId: 'bad-seq',
              sequence: null,
              timestamp: '2026-12-13T09:00:00.000Z',
              type: GameEventType.GameCreated,
              turn: 0,
              phase: GamePhase.Initiative,
              payload: {
                config: {
                  mapRadius: 5,
                  turnLimit: 10,
                  victoryConditions: ['destruction'],
                  optionalRules: [],
                },
                units: [makeUnit('player-1', GameSide.Player)],
              },
            },
          ],
        },
      ];

      for (const testCase of cases) {
        const filepath = path.resolve(snapshotDir, testCase.name);
        fs.writeFileSync(
          filepath,
          JSON.stringify({
            seed: testCase.seed,
            config: {
              seed: testCase.seed,
              mapRadius: 5,
              turnLimit: 10,
              unitCount: { player: 1, opponent: 1 },
            },
            events: testCase.events,
            violations: [],
            timestamp: '2026-12-13T09:00:00.000Z',
          }),
          'utf-8',
        );

        const loaded = manager.loadSnapshot(filepath);
        expect(loaded.id).toBe(`snapshot-${testCase.seed}`);
        expect(loaded.units).toEqual([]);
        expect(loaded.currentState.units).toEqual({});
        expect(loaded.events).toHaveLength(1);
      }
    });

    it('fails loudly instead of swallowing reducer errors when a complete GameCreated log has invalid unit construction data', () => {
      const invalidVehicleUnit: IGameUnit = {
        id: 'veh-broken',
        name: 'Broken Demolisher',
        unitRef: 'demolisher',
        pilotRef: 'crew-broken',
        side: GameSide.Opponent,
        unitType: UnitType.VEHICLE,
        tonnage: 80,
        gunnery: 4,
        piloting: 5,
        // vehicleInit intentionally omitted -> buildCombatStateForUnit throws
      };
      const created: IGameEvent = {
        id: 'evt-created-broken-veh',
        gameId: 'broken-veh',
        sequence: 0,
        timestamp: '2026-12-13T09:00:00.000Z',
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload: {
          config: {
            mapRadius: 5,
            turnLimit: 10,
            victoryConditions: ['destruction'],
            optionalRules: [],
          },
          units: [invalidVehicleUnit],
        },
      };

      const filepath = manager.saveFailedScenario(makeResult(4445, [created]), {
        seed: 4445,
        turnLimit: 10,
        mapRadius: 5,
        unitCount: { player: 0, opponent: 1 },
      });

      expect(() => manager.loadSnapshot(filepath)).toThrow(/vehicleInit/);
    });
  });
});
