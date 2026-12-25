/**
 * Tests for Skill Cost Trait Modifiers
 *
 * Validates trait-based cost modifiers for skill improvement.
 * Tests trait stacking, tech skill detection, and cost calculations.
 * Uses (entry: ICampaignRosterEntry, pilot: IPilot | null) two-arg pattern.
 */

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums';
import { PilotType, PilotStatus } from '@/types/pilot/PilotInterfaces';

import {
  isTechSkill,
  calculateTraitMultiplier,
  getSkillImprovementCostWithTraits,
} from '../skillCostTraits';

// =============================================================================
// Test Factories
// =============================================================================

function makeEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-001',
    pilotName: 'John Smith',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 500,
    campaignXpEarned: 1500,
    campaignKills: 8,
    campaignMissions: 12,
    hireDate: new Date('3000-01-01'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

function makePilot(overrides: Partial<IPilot> = {}): IPilot {
  return {
    id: 'pilot-001',
    name: 'John Smith',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    createdAt: '3000-01-01T00:00:00Z',
    updatedAt: '3025-01-25T00:00:00Z',
    ...overrides,
  };
}

function makeOptions(
  overrides: Partial<ICampaignOptions> = {},
): ICampaignOptions {
  return {
    useAgingEffects: true,
    healingRateMultiplier: 1.0,
    salaryMultiplier: 1.0,
    healingWaitingPeriod: 7,
    maxPatientsPerDoctor: 4,
    doctorsUseAdministration: false,
    trackTimeInService: true,
    useEdge: true,
    startingFunds: 100000,
    maintenanceCostMultiplier: 1.0,
    repairCostMultiplier: 1.0,
    acquisitionCostMultiplier: 1.0,
    payForMaintenance: true,
    payForRepairs: true,
    payForSalaries: true,
    payForAmmunition: true,
    maintenanceCycleDays: 30,
    useLoanSystem: false,
    useTaxes: false,
    taxRate: 0,
    overheadPercent: 5,
    useRoleBasedSalaries: false,
    payForSecondaryRole: false,
    maxLoanPercent: 50,
    defaultLoanRate: 5,
    taxFrequency: 'monthly' as const,
    useFoodAndHousing: false,
    clanPriceMultiplier: 2.0,
    mixedTechPriceMultiplier: 1.5,
    usedEquipmentMultiplier: 0.5,
    damagedEquipmentMultiplier: 0.33,
    allowPilotCapture: true,
    autoEject: true,
    maxUnitsPerLance: 4,
    maxLancesPerCompany: 4,
    enforceFormationRules: false,
    allowMixedFormations: true,
    requireForceCommanders: false,
    useCombatTeams: false,
    dateFormat: 'yyyy-MM-dd',
    useFactionRules: false,
    techLevel: 1,
    limitByYear: false,
    allowClanEquipment: true,
    useRandomEvents: false,
    enableDayReportNotifications: true,
    useTurnover: false,
    turnoverFixedTargetNumber: 7,
    turnoverCheckFrequency: 'monthly',
    turnoverCommanderImmune: true,
    turnoverPayoutMultiplier: 1.0,
    trackFactionStanding: false,
    regardChangeMultiplier: 1.0,
    ...overrides,
  } as ICampaignOptions;
}

// =============================================================================
// isTechSkill Tests
// =============================================================================

describe('isTechSkill', () => {
  it('should return true for tech-mech skill', () => {
    expect(isTechSkill(SKILL_CATALOG['tech-mech'])).toBe(true);
  });

  it('should return true for tech-aero skill', () => {
    expect(isTechSkill(SKILL_CATALOG['tech-aero'])).toBe(true);
  });

  it('should return false for gunnery skill', () => {
    expect(isTechSkill(SKILL_CATALOG['gunnery'])).toBe(false);
  });

  it('should return false for piloting skill', () => {
    expect(isTechSkill(SKILL_CATALOG['piloting'])).toBe(false);
  });
});

// =============================================================================
// calculateTraitMultiplier Tests
// =============================================================================

describe('calculateTraitMultiplier', () => {
  it('should return 1.0 for NPC (null pilot)', () => {
    const entry = makeEntry();
    expect(calculateTraitMultiplier(entry, null, 'gunnery')).toBe(1.0);
  });

  it('should return 1.0 for entry with no traits', () => {
    const entry = makeEntry();
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'gunnery')).toBe(1.0);
  });

  it('should return 1.2 for Slow Learner on non-tech skill', () => {
    const entry = makeEntry({ traits: { slowLearner: true } });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'gunnery')).toBe(1.2);
  });

  it('should return 0.8 for Fast Learner on non-tech skill', () => {
    const entry = makeEntry({ traits: { fastLearner: true } });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'gunnery')).toBe(0.8);
  });

  it('should return 1.0 for both Slow Learner and Fast Learner (cancels out)', () => {
    const entry = makeEntry({
      traits: { slowLearner: true, fastLearner: true },
    });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'gunnery')).toBe(1.0);
  });

  it('should return 1.1 for Gremlins on tech-mech skill', () => {
    const entry = makeEntry({ traits: { gremlins: true } });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'tech-mech')).toBeCloseTo(
      1.1,
    );
  });

  it('should return 0.9 for Tech Empathy on tech-mech skill', () => {
    const entry = makeEntry({ traits: { techEmpathy: true } });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'tech-mech')).toBeCloseTo(
      0.9,
    );
  });

  it('should return 1.0 for Gremlins on non-tech skill (ignored)', () => {
    const entry = makeEntry({ traits: { gremlins: true } });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'gunnery')).toBe(1.0);
  });

  it('should return 1.0 for Tech Empathy on non-tech skill (ignored)', () => {
    const entry = makeEntry({ traits: { techEmpathy: true } });
    const pilot = makePilot();
    expect(calculateTraitMultiplier(entry, pilot, 'gunnery')).toBe(1.0);
  });

  it('should stack Slow Learner + Gremlins on tech-mech skill', () => {
    const entry = makeEntry({ traits: { slowLearner: true, gremlins: true } });
    const pilot = makePilot();
    // 1.0 + 0.2 + 0.1 = 1.3
    expect(calculateTraitMultiplier(entry, pilot, 'tech-mech')).toBeCloseTo(
      1.3,
    );
  });

  it('should stack Fast Learner + Tech Empathy on tech-mech skill', () => {
    const entry = makeEntry({
      traits: { fastLearner: true, techEmpathy: true },
    });
    const pilot = makePilot();
    // 1.0 - 0.2 - 0.1 = 0.7
    expect(calculateTraitMultiplier(entry, pilot, 'tech-mech')).toBeCloseTo(
      0.7,
    );
  });
});

// =============================================================================
// getSkillImprovementCostWithTraits Tests
// =============================================================================

describe('getSkillImprovementCostWithTraits', () => {
  it('should apply Slow Learner +20% to base cost', () => {
    const cost = getSkillImprovementCostWithTraits(
      'gunnery',
      1,
      makeEntry({ traits: { slowLearner: true } }),
      makePilot(),
      makeOptions(),
    );
    // The catalog cost at level 1 is 8.
    expect(cost).toBe(10);
  });

  it('should apply Fast Learner -20% to base cost', () => {
    const cost = getSkillImprovementCostWithTraits(
      'gunnery',
      1,
      makeEntry({ traits: { fastLearner: true } }),
      makePilot(),
      makeOptions(),
    );
    // The catalog cost at level 1 is 8.
    expect(cost).toBe(6);
  });

  it('should apply Gremlins +10% to tech-mech skill', () => {
    const cost = getSkillImprovementCostWithTraits(
      'tech-mech',
      4,
      makeEntry({ traits: { gremlins: true } }),
      makePilot(),
      makeOptions(),
    );
    // The catalog cost at level 4 is 20.
    expect(cost).toBe(22);
  });

  it('should return minimum cost of 1 even with heavy discounts', () => {
    const entry = makeEntry({
      traits: { fastLearner: true, techEmpathy: true },
    });
    const pilot = makePilot();
    const options = makeOptions();
    const cost = getSkillImprovementCostWithTraits(
      'gunnery',
      0,
      entry,
      pilot,
      options,
    );
    expect(cost).toBeGreaterThanOrEqual(1);
  });

  it('should increase cost at higher skill levels', () => {
    const entry = makeEntry();
    const pilot = makePilot();
    const options = makeOptions();
    const costLevel0 = getSkillImprovementCostWithTraits(
      'gunnery',
      0,
      entry,
      pilot,
      options,
    );
    const costLevel3 = getSkillImprovementCostWithTraits(
      'gunnery',
      3,
      entry,
      pilot,
      options,
    );
    expect(costLevel3).toBeGreaterThanOrEqual(costLevel0);
  });
});
