import { describe, it, expect } from '@jest/globals';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IMission } from '@/types/campaign/Mission';
import type { IInjury } from '@/types/campaign/Person';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';

import {
  createPermanentInjury,
  createTestCampaign,
  createTestEntry as createEntry,
  createTestPilot,
} from '../../__tests__/turnover.fixtures';
import {
  getFounderModifier,
  getRecentPromotionModifier,
  getAgeModifier,
  getInjuryModifier,
  getOfficerModifier,
  getServiceContractModifier,
  getSkillDesirabilityModifier,
  getBaseTargetModifier,
  getMissionStatusModifier,
} from '../index';

const createTestEntry = (overrides: Partial<ICampaignRosterEntry> = {}) =>
  createEntry({ hireDate: new Date('3020-01-01'), ...overrides });

function createNonPermanentInjury(id: string): IInjury {
  return {
    id,
    type: 'Bruise',
    location: 'Torso',
    severity: 1,
    daysToHeal: 7,
    permanent: false,
    acquired: new Date('3025-06-01'),
  };
}

// =============================================================================
// Personal Modifiers
// =============================================================================

describe('Turnover Personal Modifiers', () => {
  describe('getFounderModifier', () => {
    it('should return -2 for a founder', () => {
      const entry = createTestEntry({ isFounder: true });
      expect(getFounderModifier(entry, null)).toBe(-2);
    });

    it('should return 0 for a non-founder', () => {
      const entry = createTestEntry({ isFounder: false });
      expect(getFounderModifier(entry, null)).toBe(0);
    });

    it('should return 0 when isFounder is undefined', () => {
      const entry = createTestEntry();
      expect(getFounderModifier(entry, null)).toBe(0);
    });
  });

  describe('getRecentPromotionModifier', () => {
    it('should return 0 when no promotion date exists', () => {
      const campaign = createTestCampaign();
      const entry = createTestEntry();
      expect(getRecentPromotionModifier(entry, null, campaign)).toBe(0);
    });

    it('should return -1 when promoted exactly 5 months ago', () => {
      const campaign = createTestCampaign({
        currentDate: new Date('3025-06-15'),
      });
      const entry = createTestEntry({
        lastPromotionDate: new Date('3025-01-15'),
      });
      expect(getRecentPromotionModifier(entry, null, campaign)).toBe(-1);
    });

    // MekHQ RetirementDefectionTracker (e7adc2c): whole months, six included.
    it.each([
      ['within six months', '3025-03-01', '3025-06-15', -1],
      ['more than six months ago', '3024-01-01', '3025-06-15', 0],
      ['exactly six months ago', '3025-01-15', '3025-07-15', -1],
      ['a day short of seven months ago', '3025-01-15', '3025-08-14', -1],
      ['seven months ago', '3025-01-15', '3025-08-15', 0],
      ['at a month end, short of seven months', '3025-01-31', '3025-08-01', -1],
    ])('counts whole months: %s', (_when, promoted, today, expected) => {
      const campaign = createTestCampaign({ currentDate: new Date(today) });
      const entry = createTestEntry({ lastPromotionDate: new Date(promoted) });
      expect(getRecentPromotionModifier(entry, null, campaign)).toBe(expected);
    });

    it('should accept persisted ISO promotion dates', () => {
      const campaign = createTestCampaign({
        currentDate: new Date('3025-06-15'),
      });
      const entry = createTestEntry({
        lastPromotionDate: '3025-03-01T00:00:00.000Z' as unknown as Date,
      });
      expect(getRecentPromotionModifier(entry, null, campaign)).toBe(-1);
    });
  });

  describe('getAgeModifier', () => {
    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
    });
    const bornOn = (birthDate?: string) => createTestPilot({ birthDate });

    it.each([
      ['3010-01-01', -1],
      ['3005-06-16', -1],
      ['3005-06-15', -1],
      ['3004-06-15', 0],
      ['2975-01-01', 3],
      ['2960-01-01', 4],
      ['2950-01-01', 5],
      ['2940-01-01', 6],
      ['2930-01-01', 7],
      ['2920-01-01', 8],
    ])('reads the age from the birth date %s', (birthDate, modifier) => {
      expect(
        getAgeModifier(createTestEntry(), bornOn(birthDate), campaign),
      ).toBe(modifier);
    });

    it.each(['3024-01-01', '2960-01-01'])(
      'does not take the hire date %s for a birth date',
      (hireDate) => {
        const entry = createTestEntry({ hireDate: new Date(hireDate) });
        expect(getAgeModifier(entry, bornOn(), campaign)).toBe(0);
        expect(getAgeModifier(entry, null, campaign)).toBe(0);
      },
    );
  });

  describe('getInjuryModifier', () => {
    it('should return 0 for no injuries', () => {
      const entry = createTestEntry({ injuries: [] });
      expect(getInjuryModifier(entry, null)).toBe(0);
    });

    it('should return +1 for 1 permanent injury', () => {
      const entry = createTestEntry({
        injuries: [createPermanentInjury('inj-1')],
      });
      expect(getInjuryModifier(entry, null)).toBe(1);
    });

    it('should return +3 for 3 permanent injuries', () => {
      const entry = createTestEntry({
        injuries: [
          createPermanentInjury('inj-1'),
          createPermanentInjury('inj-2'),
          createPermanentInjury('inj-3'),
        ],
      });
      expect(getInjuryModifier(entry, null)).toBe(3);
    });

    it('should not count non-permanent injuries', () => {
      const entry = createTestEntry({
        injuries: [
          createPermanentInjury('inj-1'),
          createNonPermanentInjury('inj-2'),
          createNonPermanentInjury('inj-3'),
        ],
      });
      expect(getInjuryModifier(entry, null)).toBe(1);
    });

    it('should return 0 for only non-permanent injuries', () => {
      const entry = createTestEntry({
        injuries: [
          createNonPermanentInjury('inj-1'),
          createNonPermanentInjury('inj-2'),
        ],
      });
      expect(getInjuryModifier(entry, null)).toBe(0);
    });
  });

  describe('getOfficerModifier', () => {
    const campaign = createTestCampaign();
    it.each([
      ['a commander', { isCommander: true }, -1],
      ['an officer', { rankIndex: 40 }, -1],
      ['anyone else', {}, 0],
    ])('counts %s, pilot or staff', (_name, overrides, expected) => {
      const entry = createTestEntry(overrides);
      expect(getOfficerModifier(entry, createTestPilot(), campaign)).toBe(
        expected,
      );
      expect(getOfficerModifier(entry, null, campaign)).toBe(expected);
    });
  });

  it.each([
    ['3022-06-16', -3],
    ['3022-06-15', 0],
  ])('counts a service contract from %s as %d', (hired, expected) => {
    const entry = createTestEntry({ hireDate: new Date(hired) });
    expect(getServiceContractModifier(entry, null, createTestCampaign())).toBe(
      expected,
    );
  });

  describe('getSkillDesirabilityModifier', () => {
    const campaign = createTestCampaign();
    it.each([
      [2, 3, 2],
      [3, 4, 1],
      [4, 5, 0],
      [5, 6, -1],
      [2, 5, 0],
    ])('counts gunnery %d and piloting %d as %d', (gun, pilot, expected) => {
      const skills = { gunnery: gun, piloting: pilot };
      expect(
        getSkillDesirabilityModifier(
          createTestEntry(),
          createTestPilot({ skills }),
          campaign,
        ),
      ).toBe(expected);
      expect(
        getSkillDesirabilityModifier(
          createTestEntry({ statblockData: { name: 'NPC', ...skills } }),
          null,
          campaign,
        ),
      ).toBe(expected);
    });

    it('stops at the age of retirement', () => {
      const elite = createTestPilot({
        skills: { gunnery: 2, piloting: 3 },
        birthDate: '2970-01-01',
      });
      expect(
        getSkillDesirabilityModifier(createTestEntry(), elite, campaign),
      ).toBe(0);
    });
  });
});

// =============================================================================
// Campaign Modifiers
// =============================================================================

describe('Turnover Campaign Modifiers', () => {
  describe('getBaseTargetModifier', () => {
    it('should return default value of 3 when turnoverFixedTargetNumber not set', () => {
      const campaign = createTestCampaign();
      const unset = {
        ...campaign,
        options: {
          ...campaign.options,
          turnoverFixedTargetNumber: undefined as unknown as number,
        },
      };
      expect(getBaseTargetModifier(unset)).toBe(3);
    });

    it('should return custom value when turnoverFixedTargetNumber is set', () => {
      const campaign = createTestCampaign();
      const optionsWithTurnover = {
        ...campaign.options,
        turnoverFixedTargetNumber: 5,
      };
      const campaignWithTurnover = {
        ...campaign,
        options: optionsWithTurnover,
      };
      expect(getBaseTargetModifier(campaignWithTurnover as ICampaign)).toBe(5);
    });
  });

  describe('getMissionStatusModifier', () => {
    it('should return 0 when no missions exist', () => {
      const campaign = createTestCampaign();
      expect(getMissionStatusModifier(campaign)).toBe(0);
    });

    const mission = (status: MissionStatus, index: number): IMission => ({
      id: `m${index + 1}`,
      name: `Mission ${index + 1}`,
      status,
      type: 'mission',
      systemId: 'test',
      scenarioIds: [],
      createdAt: `3025-0${index + 1}-01T00:00:00Z`,
      updatedAt: `3025-0${index + 1}-01T00:00:00Z`,
    });

    it.each([
      ['a last SUCCESS', [MissionStatus.SUCCESS], -1],
      ['a last FAILED', [MissionStatus.FAILED], 1],
      ['a last BREACH', [MissionStatus.BREACH], 2],
      ['ACTIVE ignored', [MissionStatus.SUCCESS, MissionStatus.ACTIVE], -1],
      ['the last of two', [MissionStatus.SUCCESS, MissionStatus.FAILED], 1],
    ])('counts %s', (_name, statuses, expected) => {
      const missions = new Map(
        statuses.map(mission).map((entry) => [entry.id, entry]),
      );
      const campaign = createTestCampaign({ missions });
      expect(getMissionStatusModifier(campaign)).toBe(expected);
    });
  });
});
