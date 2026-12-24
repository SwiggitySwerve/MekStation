/**
 * Era Utils Tests
 *
 * Tests for era determination and boundary functions.
 */

import { Era, ERA_DEFINITIONS } from '@/types/temporal/Era';
import { getEraForYear } from '@/utils/temporal/eraUtils';

describe('eraUtils', () => {
  // ============================================================================
  // getEraForYear()
  // ============================================================================
  describe('getEraForYear()', () => {
    it('should return undefined for non-finite year', () => {
      expect(getEraForYear(NaN)).toBeUndefined();
      expect(getEraForYear(Infinity)).toBeUndefined();
      expect(getEraForYear(-Infinity)).toBeUndefined();
    });

    it('keeps ilClan open-ended like the pinned table', () => {
      expect(getEraForYear(10000)).toBe(Era.IL_CLAN);
    });

    it('should return Age of War for early years', () => {
      expect(getEraForYear(2200)).toBe(Era.AGE_OF_WAR);
      expect(getEraForYear(2400)).toBe(Era.AGE_OF_WAR);
      expect(getEraForYear(2570)).toBe(Era.AGE_OF_WAR);
    });

    it('should return Star League for its era', () => {
      expect(getEraForYear(2571)).toBe(Era.STAR_LEAGUE);
      expect(getEraForYear(2750)).toBe(Era.STAR_LEAGUE);
      expect(getEraForYear(2780)).toBe(Era.STAR_LEAGUE);
    });

    it('should return Early Succession Wars for its era', () => {
      expect(getEraForYear(2781)).toBe(Era.EARLY_SUCCESSION_WARS);
      expect(getEraForYear(2850)).toBe(Era.EARLY_SUCCESSION_WARS);
      expect(getEraForYear(2900)).toBe(Era.EARLY_SUCCESSION_WARS);
    });

    it('should return Late Succession Wars for its era', () => {
      expect(getEraForYear(2901)).toBe(Era.LATE_SUCCESSION_WARS);
      expect(getEraForYear(3000)).toBe(Era.LATE_SUCCESSION_WARS);
      expect(getEraForYear(3019)).toBe(Era.LATE_SUCCESSION_WARS);
    });

    it('should return Renaissance for its era', () => {
      expect(getEraForYear(3020)).toBe(Era.RENAISSANCE);
      expect(getEraForYear(3025)).toBe(Era.RENAISSANCE);
      expect(getEraForYear(3049)).toBe(Era.RENAISSANCE);
    });

    it('should return Clan Invasion for its era', () => {
      expect(getEraForYear(3050)).toBe(Era.CLAN_INVASION);
      expect(getEraForYear(3055)).toBe(Era.CLAN_INVASION);
      expect(getEraForYear(3061)).toBe(Era.CLAN_INVASION);
    });

    it('should return Civil War for its era', () => {
      expect(getEraForYear(3062)).toBe(Era.CIVIL_WAR);
      expect(getEraForYear(3065)).toBe(Era.CIVIL_WAR);
      expect(getEraForYear(3067)).toBe(Era.CIVIL_WAR);
    });

    it('should return Jihad for its era', () => {
      expect(getEraForYear(3068)).toBe(Era.JIHAD);
      expect(getEraForYear(3075)).toBe(Era.JIHAD);
      expect(getEraForYear(3080)).toBe(Era.JIHAD);
    });

    it('should distinguish the Republic eras', () => {
      expect(getEraForYear(3081)).toBe(Era.EARLY_REPUBLIC);
      expect(getEraForYear(3100)).toBe(Era.EARLY_REPUBLIC);
      expect(getEraForYear(3101)).toBe(Era.LATE_REPUBLIC);
      expect(getEraForYear(3130)).toBe(Era.LATE_REPUBLIC);
    });

    it('should return Dark Age for its era', () => {
      expect(getEraForYear(3131)).toBe(Era.DARK_AGE);
      expect(getEraForYear(3150)).toBe(Era.DARK_AGE);
    });

    it('should return ilClan for its era', () => {
      expect(getEraForYear(3152)).toBe(Era.IL_CLAN);
      expect(getEraForYear(3160)).toBe(Era.IL_CLAN);
    });

    it('should return Pre-Spaceflight for year 1500', () => {
      expect(getEraForYear(1500)).toBe(Era.PRE_SPACEFLIGHT);
    });
  });

  // ============================================================================
  // Era Boundary Edge Cases
  // ============================================================================
  describe('Era Boundary Edge Cases', () => {
    it('should handle year at era boundary correctly', () => {
      // End of Star League era
      expect(getEraForYear(2780)).toBe(Era.STAR_LEAGUE);
      // Start of Early Succession Wars
      expect(getEraForYear(2781)).toBe(Era.EARLY_SUCCESSION_WARS);
    });

    it('should have no gaps between eras', () => {
      // Check all consecutive eras
      for (let i = 0; i < ERA_DEFINITIONS.length - 1; i++) {
        const current = ERA_DEFINITIONS[i];
        const next = ERA_DEFINITIONS[i + 1];

        // End of current should be 1 less than start of next
        expect(next.startYear).toBe(current.endYear + 1);
      }
    });
  });
});
