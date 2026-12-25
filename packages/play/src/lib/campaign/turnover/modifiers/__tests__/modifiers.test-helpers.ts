import { describe, it, expect } from '@jest/globals';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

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

function createTestEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'person-001',
    pilotName: 'Test Person',
    status: CampaignPilotStatus.Active,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    wounds: 0,
    recoveryTime: 0,
    xp: 100,
    campaignXpEarned: 200,
    campaignKills: 3,
    campaignMissions: 5,
    hireDate: new Date('3020-01-01'),
    injuries: [],
    ...overrides,
  };
}

function createTestPilot(overrides: Partial<IPilot> = {}): IPilot {
  return {
    id: 'person-001',
    name: 'Test Person',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
  };
}

function createTestCampaign(overrides: Partial<ICampaign> = {}): ICampaign {
  return {
    id: 'campaign-001',
    name: 'Test Campaign',
    currentDate: new Date('3025-06-15'),
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    shoppingList: { items: [] },
    options: {
      healingRateMultiplier: 1.0,
      salaryMultiplier: 1.0,
      healingWaitingPeriod: 1,
      medicalSystem: MedicalSystem.STANDARD,
      maxPatientsPerDoctor: 25,
      doctorsUseAdministration: false,
      xpPerMission: 1,
      xpPerKill: 1,
      xpCostMultiplier: 1.0,
      trackTimeInService: true,
      useEdge: true,
      startingFunds: 0,
      maintenanceCostMultiplier: 1.0,
      repairCostMultiplier: 1.0,
      acquisitionCostMultiplier: 1.0,
      payForMaintenance: true,
      payForRepairs: true,
      payForSalaries: true,
      payForAmmunition: true,
      maintenanceCycleDays: 7,
      useLoanSystem: true,
      useTaxes: true,
      taxRate: 10,
      overheadPercent: 5,
      useRoleBasedSalaries: false,
      payForSecondaryRole: true,
      maxLoanPercent: 50,
      defaultLoanRate: 5,
      taxFrequency: 'annually',
      useFoodAndHousing: true,
      clanPriceMultiplier: 2.0,
      mixedTechPriceMultiplier: 1.5,
      usedEquipmentMultiplier: 0.5,
      damagedEquipmentMultiplier: 0.33,
      allowPilotCapture: true,
      autoEject: true,
      maxUnitsPerLance: 4,
      maxLancesPerCompany: 3,
      enforceFormationRules: false,
      allowMixedFormations: true,
      requireForceCommanders: false,
      useCombatTeams: false,
      dateFormat: 'yyyy-MM-dd',
      useFactionRules: false,
      techLevel: 1,
      limitByYear: true,
      allowClanEquipment: false,
      useRandomEvents: false,
      enableDayReportNotifications: true,
      useTurnover: true,
      turnoverFixedTargetNumber: 3,
      turnoverCheckFrequency: 'monthly',
      turnoverCommanderImmune: true,
      turnoverPayoutMultiplier: 12,
      trackFactionStanding: true,
      regardChangeMultiplier: 1.0,
    },
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
    campaignType: CampaignType.MERCENARY,
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: overrides.unitCombatStates ?? {},
  };
}

function createPermanentInjury(id: string): IInjury {
  return {
    id,
    type: 'Broken Bone',
    location: 'Left Arm',
    severity: 3,
    daysToHeal: 0,
    permanent: true,
    acquired: new Date('3024-01-01'),
  };
}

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
    it('should return -1 when promoted within 6 months', () => {
      const campaign = createTestCampaign({
        currentDate: new Date('3025-06-15'),
      });
      const entry = createTestEntry({
        lastPromotionDate: new Date('3025-03-01'),
      });
      expect(getRecentPromotionModifier(entry, null, campaign)).toBe(-1);
    });

    it('should return 0 when promoted more than 6 months ago', () => {
      const campaign = createTestCampaign({
        currentDate: new Date('3025-06-15'),
      });
      const entry = createTestEntry({
        lastPromotionDate: new Date('3024-01-01'),
      });
      expect(getRecentPromotionModifier(entry, null, campaign)).toBe(0);
    });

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

    it('should return -1 for last mission SUCCESS', () => {
      const missions = new Map();
      missions.set('m1', {
        id: 'm1',
        name: 'Mission 1',
        status: MissionStatus.SUCCESS,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-01-01T00:00:00Z',
        updatedAt: '3025-01-01T00:00:00Z',
      });
      const campaign = createTestCampaign({ missions });
      expect(getMissionStatusModifier(campaign)).toBe(-1);
    });

    it('should return +1 for last mission FAILED', () => {
      const missions = new Map();
      missions.set('m1', {
        id: 'm1',
        name: 'Mission 1',
        status: MissionStatus.FAILED,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-01-01T00:00:00Z',
        updatedAt: '3025-01-01T00:00:00Z',
      });
      const campaign = createTestCampaign({ missions });
      expect(getMissionStatusModifier(campaign)).toBe(1);
    });

    it('should return +2 for last mission BREACH', () => {
      const missions = new Map();
      missions.set('m1', {
        id: 'm1',
        name: 'Mission 1',
        status: MissionStatus.BREACH,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-01-01T00:00:00Z',
        updatedAt: '3025-01-01T00:00:00Z',
      });
      const campaign = createTestCampaign({ missions });
      expect(getMissionStatusModifier(campaign)).toBe(2);
    });

    it('should ignore ACTIVE missions and use last completed', () => {
      const missions = new Map();
      missions.set('m1', {
        id: 'm1',
        name: 'Mission 1',
        status: MissionStatus.SUCCESS,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-01-01T00:00:00Z',
        updatedAt: '3025-01-01T00:00:00Z',
      });
      missions.set('m2', {
        id: 'm2',
        name: 'Mission 2',
        status: MissionStatus.ACTIVE,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-02-01T00:00:00Z',
        updatedAt: '3025-02-01T00:00:00Z',
      });
      const campaign = createTestCampaign({ missions });
      expect(getMissionStatusModifier(campaign)).toBe(-1);
    });

    it('should use the last completed mission when multiple exist', () => {
      const missions = new Map();
      missions.set('m1', {
        id: 'm1',
        name: 'Mission 1',
        status: MissionStatus.SUCCESS,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-01-01T00:00:00Z',
        updatedAt: '3025-01-01T00:00:00Z',
      });
      missions.set('m2', {
        id: 'm2',
        name: 'Mission 2',
        status: MissionStatus.FAILED,
        type: 'mission' as const,
        systemId: 'test',
        scenarioIds: [],
        createdAt: '3025-02-01T00:00:00Z',
        updatedAt: '3025-02-01T00:00:00Z',
      });
      const campaign = createTestCampaign({ missions });
      expect(getMissionStatusModifier(campaign)).toBe(1);
    });
  });
});
