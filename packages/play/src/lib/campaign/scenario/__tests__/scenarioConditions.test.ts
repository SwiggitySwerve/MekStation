/**
 * Tests for scenario conditions generation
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
});
