/**
 * Tests for scenario conditions generation and effects
 *
 * @module campaign/scenario/__tests__/scenarioConditions
 */

import { loadStarMap } from '@/lib/starmap/starMap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';

import { type RandomFn } from '../battleChance';
import {
  contractGravity,
  generateRandomConditions,
  getConditionEffects,
} from '../scenarioConditions';

describe('scenarioConditions', () => {
  // =========================================================================
  // generateRandomConditions Tests
  // =========================================================================

  describe('generateRandomConditions', () => {
    it('should generate conditions with all fields populated', () => {
      const mockRandom: RandomFn = () => 0.5;
      const conditions = generateRandomConditions(mockRandom, 1);

      expect(conditions).toBeDefined();
      expect(conditions.light).toBeDefined();
      expect(conditions.weather).toBeDefined();
      expect(conditions.gravity).toBeDefined();
      expect(conditions.temperature).toBeDefined();
      expect(conditions.atmosphere).toBeDefined();
    });

    it('makes daylight and calm common, and pitch black rare', () => {
      const random = new SeededRandom(3025);
      const rolled = Array.from({ length: 2000 }, () =>
        generateRandomConditions(() => random.next(), 1),
      );
      const share = (test: (one: IScenarioConditions) => boolean) =>
        rolled.filter(test).length / rolled.length;
      expect(share(({ light }) => light === 'daylight')).toBeCloseTo(0.68, 1);
      expect(share(({ light }) => light === 'pitch_black')).toBeLessThan(0.01);
      expect(share(({ weather }) => weather === 'clear')).toBeCloseTo(0.58, 1);
      expect(share(({ wind }) => wind === 'none')).toBeCloseTo(0.7, 1);
      expect(share(({ wind }) => wind === 'strong')).toBeCloseTo(0.11, 1);
    });

    it('should handle edge case: random = 0', () => {
      const mockRandom: RandomFn = () => 0;
      const conditions = generateRandomConditions(mockRandom, 1);

      expect(conditions.light).toBeDefined();
      expect(conditions.weather).toBeDefined();
      expect(conditions.temperature).toBeGreaterThanOrEqual(-30);
      expect(conditions.atmosphere).toBeDefined();
    });

    it('should handle edge case: random = 0.999', () => {
      const mockRandom: RandomFn = () => 0.999;
      const conditions = generateRandomConditions(mockRandom, 1);

      expect(conditions.light).toBeDefined();
      expect(conditions.weather).toBeDefined();
      expect(conditions.temperature).toBeLessThanOrEqual(50);
      expect(conditions.atmosphere).toBeDefined();
    });
  });

  describe('contractGravity', () => {
    beforeAll(loadStarMap);
    const on = (systemId: string) =>
      contractGravity({ systemId }, new Date('3025-01-01T00:00:00.000Z'));

    it.each([
      ['Tamar', 1.2],
      ['solaris-vii', 1.1],
      // Below what a battle can be set up with.
      ['Dark Nebula', 0.1],
      ['Unknown System', 1],
    ])('on %s is %d G', (systemId, gravity) => {
      expect(on(systemId)).toBe(gravity);
    });
  });

  // =========================================================================
  // getConditionEffects Tests
  // =========================================================================

  describe('getConditionEffects', () => {
    it('should allow all unit types with standard conditions', () => {
      const conditions: IScenarioConditions = {
        light: 'daylight',
        weather: 'clear',
        gravity: 1.0,
        temperature: 20,
        atmosphere: 'standard',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noTanks).toBe(false);
      expect(effects.noConvInfantry).toBe(false);
      expect(effects.noBattleArmor).toBe(false);
      expect(effects.noAerospace).toBe(false);
    });

    it('should ban tanks with low gravity (≤0.2)', () => {
      const conditions: IScenarioConditions = {
        gravity: 0.2,
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noTanks).toBe(true);
      expect(effects.description).toContain('Low gravity');
    });

    it('should ban tanks with gravity below 0.2', () => {
      const conditions: IScenarioConditions = {
        gravity: 0.15,
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noTanks).toBe(true);
    });

    it('should allow tanks with gravity above 0.2', () => {
      const conditions: IScenarioConditions = {
        gravity: 0.21,
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noTanks).toBe(false);
    });

    it('should ban conv infantry and tanks with toxic atmosphere', () => {
      const conditions: IScenarioConditions = {
        atmosphere: 'toxic',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noConvInfantry).toBe(true);
      expect(effects.noTanks).toBe(true);
      expect(effects.description).toContain('Toxic atmosphere');
    });

    it('should ban conv infantry and tanks with tainted atmosphere', () => {
      const conditions: IScenarioConditions = {
        atmosphere: 'tainted',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noConvInfantry).toBe(true);
      expect(effects.noTanks).toBe(true);
      expect(effects.description).toContain('Toxic atmosphere');
    });

    it('should allow conv infantry and tanks with thin atmosphere', () => {
      const conditions: IScenarioConditions = {
        atmosphere: 'thin',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noConvInfantry).toBe(false);
      expect(effects.noTanks).toBe(false);
    });

    it('should allow conv infantry and tanks with dense atmosphere', () => {
      const conditions: IScenarioConditions = {
        atmosphere: 'dense',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noConvInfantry).toBe(false);
      expect(effects.noTanks).toBe(false);
    });

    it('should accumulate description strings for multiple restrictions', () => {
      const conditions: IScenarioConditions = {
        gravity: 0.2,
        atmosphere: 'toxic',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.description).toContain('Low gravity');
      expect(effects.description).toContain('Toxic atmosphere');
      expect(effects.noTanks).toBe(true);
      expect(effects.noConvInfantry).toBe(true);
    });

    it('should handle empty conditions object', () => {
      const conditions: IScenarioConditions = {};

      const effects = getConditionEffects(conditions);

      expect(effects.noTanks).toBe(false);
      expect(effects.noConvInfantry).toBe(false);
      expect(effects.noBattleArmor).toBe(false);
      expect(effects.noAerospace).toBe(false);
    });

    it('should not ban battle armor or aerospace with any tested conditions', () => {
      const conditions: IScenarioConditions = {
        gravity: 0.1,
        atmosphere: 'toxic',
        weather: 'sandstorm',
        temperature: -30,
        light: 'pitch_black',
      };

      const effects = getConditionEffects(conditions);

      expect(effects.noBattleArmor).toBe(false);
      expect(effects.noAerospace).toBe(false);
    });
  });
});
