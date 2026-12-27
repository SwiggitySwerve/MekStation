import {
  GameSide,
  type IGameUnit,
  GamePhase,
  GameStatus,
} from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';

import { SeededRandom } from '../core/SeededRandom';
import {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
  UNIT_TEMPLATES,
} from '../generator';
import { expectWholeSession } from './expectWholeSession.test-helpers';

// The generation budgets below are wall-clock averages. A multi-worker unit
// shard or the instrumented Nightly coverage job measures runner contention,
// not the generator (PR Checks run 48866063258: 10.83 ms against 10 ms), so
// they run only where a perf lane pins them: the Simulation Checks
// "wall-clock budgets" step, the Nightly perf job and
// `npm run test:perf-sensitive` set SIMULATION_PERF_ASSERTIONS=true; jobs that
// set JEST_EXCLUDE_PERF_SENSITIVE=true skip them. Same gate as simulation.test.ts.
const perfIt =
  process.env.SIMULATION_PERF_ASSERTIONS === 'true' ||
  process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true'
    ? it
    : it.skip;

describe('ScenarioGenerator', () => {
  let generator: ScenarioGenerator;

  let config: ISimulationConfig;

  beforeEach(() => {
    generator = new ScenarioGenerator(
      createDefaultUnitWeights(),
      createDefaultTerrainWeights(),
    );
    config = {
      seed: 12345,
      turnLimit: 20,
      unitCount: { player: 2, opponent: 2 },
      mapRadius: 7,
    };
  });

  describe('generate()', () => {
    it('should produce a valid IGameSession', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      expectWholeSession(session);
      expect(session.id).toContain('sim-');
    });

    it('should generate correct number of player units', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      const playerUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Player,
      );
      expect(playerUnits.length).toBe(config.unitCount.player);
    });

    it('should generate correct number of opponent units', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      const opponentUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Opponent,
      );
      expect(opponentUnits.length).toBe(config.unitCount.opponent);
    });

    it('should set map radius correctly', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      expect(session.config.mapRadius).toBe(config.mapRadius);
    });

    it('should set turn limit correctly', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      expect(session.config.turnLimit).toBe(config.turnLimit);
    });
  });

  describe('determinism', () => {
    it('should produce identical scenarios with same seed', () => {
      const random1 = new SeededRandom(12345);
      const random2 = new SeededRandom(12345);

      const session1 = generator.generate(config, random1);
      const session2 = generator.generate(config, random2);

      expect(session1.units.length).toBe(session2.units.length);
      for (let i = 0; i < session1.units.length; i++) {
        expect(session1.units[i].name).toBe(session2.units[i].name);
        expect(session1.units[i].side).toBe(session2.units[i].side);
      }

      const state1 = session1.currentState;
      const state2 = session2.currentState;
      for (const unitId of Object.keys(state1.units)) {
        expect(state1.units[unitId].position).toEqual(
          state2.units[unitId].position,
        );
        expect(state1.units[unitId].facing).toEqual(
          state2.units[unitId].facing,
        );
      }
    });
  });

  describe('performance', () => {
    perfIt('should generate scenarios in less than 10ms', () => {
      const iterations = 100;
      const totalStart = Date.now();

      for (let i = 0; i < iterations; i++) {
        const random = new SeededRandom(i);
        generator.generate(config, random);
      }

      const totalDuration = Date.now() - totalStart;
      const avgDuration = totalDuration / iterations;

      expect(avgDuration).toBeLessThan(10);
    });

    perfIt(
      'should generate large scenarios (4v4, radius 10) in less than 10ms',
      () => {
        const largeConfig: ISimulationConfig = {
          seed: 12345,
          turnLimit: 50,
          unitCount: { player: 4, opponent: 4 },
          mapRadius: 10,
        };

        const iterations = 50;
        const totalStart = Date.now();

        for (let i = 0; i < iterations; i++) {
          const random = new SeededRandom(i);
          generator.generate(largeConfig, random);
        }

        const totalDuration = Date.now() - totalStart;
        const avgDuration = totalDuration / iterations;

        expect(avgDuration).toBeLessThan(10);
      },
    );
  });

  describe('unit generation', () => {
    it('should generate units with valid armor values', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      for (const unitId of Object.keys(session.currentState.units)) {
        const unit = session.currentState.units[unitId];
        const armor = unit.armor;

        for (const [_location, value] of Object.entries(armor)) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(typeof value).toBe('number');
        }

        expect(armor.head).toBeDefined();
        expect(armor.center_torso).toBeDefined();
        expect(armor.left_arm).toBeDefined();
        expect(armor.right_arm).toBeDefined();
        expect(armor.left_torso).toBeDefined();
        expect(armor.right_torso).toBeDefined();
        expect(armor.left_leg).toBeDefined();
        expect(armor.right_leg).toBeDefined();
      }
    });

    it('should assign units to correct sides', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      const playerUnitIds = session.units
        .filter((u: IGameUnit) => u.side === GameSide.Player)
        .map((u: IGameUnit) => u.id);
      const opponentUnitIds = session.units
        .filter((u: IGameUnit) => u.side === GameSide.Opponent)
        .map((u: IGameUnit) => u.id);

      for (const unitId of playerUnitIds) {
        expect(session.currentState.units[unitId].side).toBe(GameSide.Player);
      }

      for (const unitId of opponentUnitIds) {
        expect(session.currentState.units[unitId].side).toBe(GameSide.Opponent);
      }
    });
  });

  describe('game state initialization', () => {
    it('should initialize turn to 1', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      expect(session.currentState.turn).toBe(1);
    });

    it('should initialize phase to Initiative', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      expect(session.currentState.phase).toBe(GamePhase.Initiative);
    });

    it('should initialize status to Setup or Active', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      expect([GameStatus.Setup, GameStatus.Active]).toContain(
        session.currentState.status,
      );
    });

    it('should initialize all units as not destroyed', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      for (const unitId of Object.keys(session.currentState.units)) {
        const unit = session.currentState.units[unitId];
        expect(unit.destroyed).toBe(false);
      }
    });

    it('should initialize all units with zero heat', () => {
      const random = new SeededRandom(config.seed);
      const session = generator.generate(config, random);

      for (const unitId of Object.keys(session.currentState.units)) {
        const unit = session.currentState.units[unitId];
        expect(unit.heat).toBe(0);
      }
    });
  });

  describe('unit templates', () => {
    it('should have templates with valid tonnages', () => {
      for (const template of UNIT_TEMPLATES) {
        expect(template.tonnage).toBeGreaterThanOrEqual(20);
        expect(template.tonnage).toBeLessThanOrEqual(100);
      }
    });

    it('should have templates with valid MP values', () => {
      for (const template of UNIT_TEMPLATES) {
        expect(template.walkMP).toBeGreaterThan(0);
        expect(template.walkMP).toBeLessThanOrEqual(12);
      }
    });
  });
});
