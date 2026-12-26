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
  contractPlanetConditions,
  generateRandomConditions,
} from '../scenarioConditions';

const HOME = { gravity: 1, atmosphere: 'standard' } as const;

describe('scenarioConditions', () => {
  // =========================================================================
  // generateRandomConditions Tests
  // =========================================================================

  describe('generateRandomConditions', () => {
    it('should generate conditions with all fields populated', () => {
      const mockRandom: RandomFn = () => 0.5;
      const conditions = generateRandomConditions(mockRandom, HOME);

      expect(conditions).toBeDefined();
      expect(conditions.light).toBeDefined();
      expect(conditions.weather).toBeDefined();
      expect(conditions.gravity).toBeDefined();
      expect(conditions.atmosphere).toBeDefined();
    });

    it('makes daylight and calm common, and pitch black rare', () => {
      const random = new SeededRandom(3025);
      const rolled = Array.from({ length: 2000 }, () =>
        generateRandomConditions(() => random.next(), HOME),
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
      const conditions = generateRandomConditions(mockRandom, HOME);

      expect(conditions.light).toBeDefined();
      expect(conditions.weather).toBeDefined();
      expect(conditions.atmosphere).toBeDefined();
    });

    it('should handle edge case: random = 0.999', () => {
      const mockRandom: RandomFn = () => 0.999;
      const conditions = generateRandomConditions(mockRandom, HOME);

      expect(conditions.light).toBeDefined();
      expect(conditions.weather).toBeDefined();
      expect(conditions.atmosphere).toBeDefined();
    });
  });

  describe('contractPlanetConditions', () => {
    beforeAll(loadStarMap);
    const on = (systemId: string) =>
      contractPlanetConditions(
        { systemId },
        new Date('3025-01-01T00:00:00.000Z'),
      );

    it.each([
      ['Tamar', 1.2],
      ['solaris-vii', 1.1],
      // Below what a battle can be set up with.
      ['Dark Nebula', 0.1],
      ['Unknown System', 1],
    ])('on %s is %d G', (systemId, gravity) => {
      expect(on(systemId).gravity).toBe(gravity);
    });

    it.each([
      ['Tamar', { atmosphere: 'standard' }],
      ['Unknown System', { atmosphere: 'standard' }],
      ['Dark Nebula', { atmosphere: 'vacuum' }],
      ['Aalzorg', { atmosphere: 'thin' }],
      ['Bremen (HL)', { taint: 'toxic', taintKind: 'poison' }],
      ['Altair', { taint: 'tainted', taintKind: 'poison', temperature: 57 }],
      ['Hesperus II', { atmosphere: 'standard', temperature: 85 }],
    ])('has the air of %s', (systemId, air) => {
      const { gravity: _, ...found } = on(systemId);
      expect(found).toMatchObject(air);
      expect(found.taint).toBe('taint' in air ? air.taint : undefined);
      expect(found.temperature).toBe(
        'temperature' in air ? air.temperature : undefined,
      );
    });

    it('puts the same air in the battle it offers', () => {
      expect(
        generateRandomConditions(() => 0.5, on('Bremen (HL)')),
      ).toMatchObject(on('Bremen (HL)'));
    });
  });
});
