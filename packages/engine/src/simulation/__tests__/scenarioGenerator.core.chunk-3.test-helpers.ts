import { GamePhase, GameStatus } from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';

import { SeededRandom } from '../core/SeededRandom';
import {
  ScenarioGenerator,
  UNIT_TEMPLATES,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '../generator';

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
    it('should have at least 4 unit templates defined', () => {
      expect(UNIT_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    });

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
