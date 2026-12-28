/**
 * Tests for variable contract length calculation
 *
 * Verifies the MekHQ AtB formula implementation across all 19 contract types
 * with deterministic and randomized test cases.
 *
 * @module campaign/contracts/__tests__/contractLength
 */

import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import { createSeededRandom } from '../../events/eventProbability';
import {
  calculateContractLength,
  contractLengthToDays,
} from '../contractLength';

describe('contractLength', () => {
  describe('calculateContractLength', () => {
    describe('All 19 contract types', () => {
      it('should produce positive lengths for all types', () => {
        const allTypes = Object.values(AtBContractType);
        const random = () => 0.5;

        allTypes.forEach((type) => {
          const result = calculateContractLength(type, random);
          expect(result).toBeGreaterThan(0);
        });
      });

      it('should produce consistent results with same random seed', () => {
        const allTypes = Object.values(AtBContractType);
        const results1 = allTypes.map((type) =>
          calculateContractLength(type, createSeededRandom(123)),
        );
        const results2 = allTypes.map((type) =>
          calculateContractLength(type, createSeededRandom(123)),
        );

        expect(results1).toEqual(results2);
      });
    });

    // MekHQ AtB: round(base * 0.75) months plus a roll below round(base * 0.5).
    // Garrison Duty's 18 months give 14 to 22.
    it.each([
      [AtBContractType.GARRISON_DUTY, 14, 22],
      [AtBContractType.DIVERSIONARY_RAID, 2, 3],
      [AtBContractType.GUERRILLA_WARFARE, 18, 29],
      [AtBContractType.CADRE_DUTY, 9, 14],
      [AtBContractType.RIOT_DUTY, 3, 4],
      [AtBContractType.SECURITY_DUTY, 5, 7],
      [AtBContractType.RETAINER, 9, 14],
      [AtBContractType.OBJECTIVE_RAID, 2, 3],
      [AtBContractType.RECON_RAID, 2, 3],
      [AtBContractType.EXTRACTION_RAID, 2, 3],
      [AtBContractType.ASSASSINATION, 2, 3],
      [AtBContractType.OBSERVATION_RAID, 2, 3],
      [AtBContractType.ESPIONAGE, 9, 14],
      [AtBContractType.SABOTAGE, 18, 29],
      [AtBContractType.TERRORISM, 2, 3],
      [AtBContractType.PLANETARY_ASSAULT, 7, 11],
      [AtBContractType.RELIEF_DUTY, 7, 11],
      [AtBContractType.PIRATE_HUNTING, 5, 7],
      [AtBContractType.MOLE_HUNTING, 5, 7],
    ])('gives %s from %i to %i months', (type, min, max) => {
      expect(calculateContractLength(type, () => 0)).toBe(min);
      expect(calculateContractLength(type, () => 0.999)).toBe(max);
    });
  });

  describe('contractLengthToDays', () => {
    it('should convert 1 month to 30 days', () => {
      expect(contractLengthToDays(1)).toBe(30);
    });

    it('should convert 6 months to 180 days', () => {
      expect(contractLengthToDays(6)).toBe(180);
    });

    it('should convert 18 months to 540 days', () => {
      expect(contractLengthToDays(18)).toBe(540);
    });

    it('should convert 0 months to 0 days', () => {
      expect(contractLengthToDays(0)).toBe(0);
    });

    it('should handle fractional months', () => {
      expect(contractLengthToDays(1.5)).toBe(45);
    });
  });
});
