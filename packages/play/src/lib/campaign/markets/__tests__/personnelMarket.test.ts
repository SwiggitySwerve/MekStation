import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  PersonnelMarketStyle,
  MarketExperienceLevel,
} from '@/types/campaign/markets/marketTypes';

import { createTestCampaign as createMarketCampaign } from '../../__tests__/marketCampaign.test-helpers';
import { createSeededRandom } from '../../events/eventProbability';
import {
  getExpirationDays,
  calculateDailyRecruits,
  selectRandomRole,
  selectExperienceLevel,
  generateDefaultSkills,
  calculateHireCost,
  generateRandomName,
  addDays,
  generatePersonnelForDay,
  removeExpiredOffers,
} from '../personnelMarket';

// =============================================================================
// Test Helpers
// =============================================================================

function createTestCampaign(overrides?: {
  personnelMarketStyle?: PersonnelMarketStyle;
  currentDate?: Date;
}): ICampaign {
  const base = createMarketCampaign();
  return {
    ...base,
    currentDate: overrides?.currentDate ?? base.currentDate,
    options: {
      ...base.options,
      personnelMarketStyle:
        overrides?.personnelMarketStyle ?? PersonnelMarketStyle.MEKHQ,
    },
  };
}

function createTestOffer(
  overrides?: Partial<IPersonnelMarketOffer>,
): IPersonnelMarketOffer {
  return {
    id: overrides?.id ?? 'pmo-test-001',
    name: overrides?.name ?? 'Test Person',
    role: overrides?.role ?? CampaignPersonnelRole.PILOT,
    experienceLevel:
      overrides?.experienceLevel ?? MarketExperienceLevel.REGULAR,
    skills: overrides?.skills ?? { gunnery: 4, piloting: 4 },
    hireCost: overrides?.hireCost ?? 50000,
    expirationDate: overrides?.expirationDate ?? '3025-06-29',
  };
}

// =============================================================================
// Tests
// =============================================================================

describe('Personnel Market', () => {
  describe('getExpirationDays', () => {
    it.each([
      ['ELITE', MarketExperienceLevel.ELITE, 3],
      ['VETERAN', MarketExperienceLevel.VETERAN, 7],
      ['REGULAR', MarketExperienceLevel.REGULAR, 14],
      ['GREEN', MarketExperienceLevel.GREEN, 30],
    ])('should return the days for %s', (_, level, days) => {
      expect(getExpirationDays(level)).toBe(days);
    });
  });

  describe('calculateDailyRecruits', () => {
    it('should return a value between 1 and 3', () => {
      const random = createSeededRandom(42);
      for (let i = 0; i < 100; i++) {
        const count = calculateDailyRecruits(random);
        expect(count).toBeGreaterThanOrEqual(1);
        expect(count).toBeLessThanOrEqual(3);
      }
    });

    it('should return an integer', () => {
      const random = createSeededRandom(99);
      for (let i = 0; i < 20; i++) {
        const count = calculateDailyRecruits(random);
        expect(Number.isInteger(count)).toBe(true);
      }
    });
  });

  describe('selectRandomRole', () => {
    it('should return both combat and support roles over many iterations', () => {
      const random = createSeededRandom(7);
      const roles = new Set<CampaignPersonnelRole>();
      for (let i = 0; i < 200; i++) {
        roles.add(selectRandomRole(random));
      }
      expect(roles.has(CampaignPersonnelRole.PILOT)).toBe(true);
      expect(roles.has(CampaignPersonnelRole.MEK_TECH)).toBe(true);
    });
  });

  describe('selectExperienceLevel', () => {
    it('should produce all experience levels over many iterations', () => {
      const random = createSeededRandom(1);
      const levels = new Set<MarketExperienceLevel>();
      for (let i = 0; i < 500; i++) {
        levels.add(selectExperienceLevel(random));
      }
      expect(levels.has(MarketExperienceLevel.GREEN)).toBe(true);
      expect(levels.has(MarketExperienceLevel.REGULAR)).toBe(true);
      expect(levels.has(MarketExperienceLevel.VETERAN)).toBe(true);
      expect(levels.has(MarketExperienceLevel.ELITE)).toBe(true);
    });
  });

  describe('generateDefaultSkills', () => {
    it('should return technician for support roles', () => {
      const skills = generateDefaultSkills(
        CampaignPersonnelRole.MEK_TECH,
        MarketExperienceLevel.REGULAR,
      );
      expect(skills).toHaveProperty('technician');
      expect(skills).not.toHaveProperty('gunnery');
    });

    it.each([
      [5, 'GREEN', MarketExperienceLevel.GREEN],
      [4, 'REGULAR', MarketExperienceLevel.REGULAR],
      [3, 'VETERAN', MarketExperienceLevel.VETERAN],
      [2, 'ELITE', MarketExperienceLevel.ELITE],
    ])('should set skill level %i for %s', (skill, _, level) => {
      const skills = generateDefaultSkills(CampaignPersonnelRole.PILOT, level);
      expect(skills.gunnery).toBe(skill);
      expect(skills.piloting).toBe(skill);
    });

    it('should set technician level based on experience for support', () => {
      expect(
        generateDefaultSkills(
          CampaignPersonnelRole.DOCTOR,
          MarketExperienceLevel.GREEN,
        ).technician,
      ).toBe(5);
      expect(
        generateDefaultSkills(
          CampaignPersonnelRole.DOCTOR,
          MarketExperienceLevel.ELITE,
        ).technician,
      ).toBe(2);
    });
  });

  describe('calculateHireCost', () => {
    const { PILOT, MEK_TECH } = CampaignPersonnelRole;
    const { GREEN, REGULAR, ELITE } = MarketExperienceLevel;

    it.each([
      ['combat REGULAR', PILOT, REGULAR, 50000],
      ['combat GREEN', PILOT, GREEN, 25000],
      ['combat ELITE', PILOT, ELITE, 200000],
      ['support REGULAR', MEK_TECH, REGULAR, 30000],
    ])('should price %s', (_, role, level, cost) => {
      expect(calculateHireCost(role, level)).toBe(cost);
    });
  });

  describe('generateRandomName', () => {
    it('should produce different names with different seeds', () => {
      const name1 = generateRandomName(createSeededRandom(1));
      const name2 = generateRandomName(createSeededRandom(999));
      expect(name1).not.toBe(name2);
    });
  });

  describe('addDays', () => {
    it('should handle month rollover', () => {
      expect(addDays('3025-06-28', 5)).toBe('3025-07-03');
    });
  });

  describe('generatePersonnelForDay', () => {
    it('should return empty array when style is DISABLED', () => {
      const campaign = createTestCampaign({
        personnelMarketStyle: PersonnelMarketStyle.DISABLED,
      });
      const random = createSeededRandom(42);
      const offers = generatePersonnelForDay(campaign, random);
      expect(offers).toEqual([]);
    });

    it('should set expiration based on experience level', () => {
      const campaign = createTestCampaign({
        personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
        currentDate: new Date('3025-01-01T00:00:00Z'),
      });

      // Run many iterations to get different experience levels
      for (let seed = 0; seed < 50; seed++) {
        const random = createSeededRandom(seed);
        const offers = generatePersonnelForDay(campaign, random);
        for (const offer of offers) {
          const expectedDays = getExpirationDays(offer.experienceLevel);
          const expectedDate = addDays('3025-01-01', expectedDays);
          expect(offer.expirationDate).toBe(expectedDate);
        }
      }
    });
  });

  describe('removeExpiredOffers', () => {
    it('should remove expired offers', () => {
      const offers: IPersonnelMarketOffer[] = [
        createTestOffer({ id: 'expired', expirationDate: '3025-06-01' }),
        createTestOffer({ id: 'valid', expirationDate: '3025-06-30' }),
      ];
      const result = removeExpiredOffers(offers, '3025-06-15');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('valid');
    });

    it('should keep offers expiring on current date', () => {
      const offers: IPersonnelMarketOffer[] = [
        createTestOffer({ id: 'today', expirationDate: '3025-06-15' }),
      ];
      const result = removeExpiredOffers(offers, '3025-06-15');
      expect(result).toHaveLength(1);
    });
  });
});
