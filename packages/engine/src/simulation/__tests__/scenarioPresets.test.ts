import { isGameSession, GameSide, type IGameUnit } from '@/types/gameplay';

import { SeededRandom } from '../core/SeededRandom';
import {
  ScenarioGenerator,
  LIGHT_SKIRMISH,
  STANDARD_LANCE,
  STRESS_TEST,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '../generator';

describe('Scenario Presets', () => {
  let generator: ScenarioGenerator;

  beforeEach(() => {
    generator = new ScenarioGenerator(
      createDefaultUnitWeights(),
      createDefaultTerrainWeights(),
    );
  });

  describe('LIGHT_SKIRMISH', () => {
    it('should create 2v2 scenario', () => {
      const configWithSeed = { ...LIGHT_SKIRMISH, seed: 12345 };
      const random = new SeededRandom(configWithSeed.seed);
      const session = generator.generate(configWithSeed, random);

      const playerUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Player,
      );
      const opponentUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Opponent,
      );

      expect(playerUnits.length).toBe(2);
      expect(opponentUnits.length).toBe(2);
    });

    it('should use small map', () => {
      expect(LIGHT_SKIRMISH.mapRadius).toBe(5);
    });

    it('should have reasonable turn limit', () => {
      expect(LIGHT_SKIRMISH.turnLimit).toBeGreaterThan(0);
      expect(LIGHT_SKIRMISH.turnLimit).toBeLessThanOrEqual(20);
    });
  });

  describe('STANDARD_LANCE', () => {
    it('should create 4v4 scenario', () => {
      const configWithSeed = { ...STANDARD_LANCE, seed: 12345 };
      const random = new SeededRandom(configWithSeed.seed);
      const session = generator.generate(configWithSeed, random);

      const playerUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Player,
      );
      const opponentUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Opponent,
      );

      expect(playerUnits.length).toBe(4);
      expect(opponentUnits.length).toBe(4);
    });

    it('should use medium map', () => {
      expect(STANDARD_LANCE.mapRadius).toBe(7);
    });

    it('should have adequate turn limit for lance combat', () => {
      expect(STANDARD_LANCE.turnLimit).toBeGreaterThanOrEqual(20);
    });
  });

  describe('STRESS_TEST', () => {
    it('should create 4v4 scenario', () => {
      const configWithSeed = { ...STRESS_TEST, seed: 12345 };
      const random = new SeededRandom(configWithSeed.seed);
      const session = generator.generate(configWithSeed, random);

      const playerUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Player,
      );
      const opponentUnits = session.units.filter(
        (u: IGameUnit) => u.side === GameSide.Opponent,
      );

      expect(playerUnits.length).toBe(4);
      expect(opponentUnits.length).toBe(4);
    });

    it('should use large map', () => {
      expect(STRESS_TEST.mapRadius).toBe(10);
    });

    it('should have high turn limit for stress testing', () => {
      expect(STRESS_TEST.turnLimit).toBeGreaterThanOrEqual(50);
    });
  });

  describe('all presets produce valid scenarios', () => {
    const presets = [
      { name: 'LIGHT_SKIRMISH', config: LIGHT_SKIRMISH },
      { name: 'STANDARD_LANCE', config: STANDARD_LANCE },
      { name: 'STRESS_TEST', config: STRESS_TEST },
    ];

    it.each(presets)(
      '$name should produce valid session with multiple seeds',
      ({ config }) => {
        for (const seed of [1, 100, 9999, 123456789]) {
          const configWithSeed = { ...config, seed };
          const random = new SeededRandom(seed);
          const session = generator.generate(configWithSeed, random);

          expect(isGameSession(session)).toBe(true);
          expect(session.units.length).toBeGreaterThan(0);
        }
      },
    );

    it.each(presets)(
      '$name should have all units with valid stats',
      ({ config }) => {
        const configWithSeed = { ...config, seed: 42 };
        const random = new SeededRandom(42);
        const session = generator.generate(configWithSeed, random);

        for (const unitId of Object.keys(session.currentState.units)) {
          const unit = session.currentState.units[unitId];

          expect(Object.keys(unit.armor).length).toBeGreaterThanOrEqual(8);
          expect(Object.keys(unit.structure).length).toBeGreaterThanOrEqual(8);

          for (const value of Object.values(unit.armor)) {
            expect(value).toBeGreaterThanOrEqual(0);
          }
          for (const value of Object.values(unit.structure)) {
            expect(value).toBeGreaterThan(0);
          }
        }
      },
    );
  });
});
