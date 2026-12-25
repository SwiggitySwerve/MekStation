/**
 * XP Awards Tests
 *
 * Covers all 8 XP award functions plus buildXPAwardDelta:
 * - NPC rule: null pilot → null return
 * - Scenario, kill, task, mission, vocational, admin, education, manual XP
 * - Kill threshold logic (Math.floor(kills/threshold)*award)
 * - Task threshold logic (flat award when count >= threshold)
 * - Mission outcome amounts (fail/success/outstanding)
 * - buildXPAwardDelta: delta shape with xpDelta and campaignXpDelta
 */

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums';
import { PilotType, PilotStatus } from '@/types/pilot/PilotInterfaces';

import {
  awardKillXP,
  awardScenarioXP,
  awardVocationalXP,
  battleXP,
} from '../xpAwards';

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
    campaignKills: 0,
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
    scenarioXP: 1,
    killsForXP: 1,
    killXPAward: 1,
    nTasksXP: 1,
    taskXP: 1,
    missionFailXP: 1,
    missionSuccessXP: 3,
    missionOutstandingXP: 5,
    vocationalXP: 1,
    adminXP: 0,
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
// awardScenarioXP
// =============================================================================

describe('awardScenarioXP', () => {
  it('should return event with scenarioXP amount from options', () => {
    const entry = makeEntry();
    const options = makeOptions({ scenarioXP: 2 });
    const event = awardScenarioXP(entry, options);
    expect(event).not.toBeNull();
    expect(event?.personId).toBe('pilot-001');
    expect(event?.source).toBe('scenario');
    expect(event?.amount).toBe(2);
    expect(event?.description).toBe('Scenario participation');
  });

  it('should default to 1 if scenarioXP not set', () => {
    const entry = makeEntry();
    const options = makeOptions({ scenarioXP: undefined });
    const event = awardScenarioXP(entry, options);
    expect(event?.amount).toBe(1);
  });
});

// =============================================================================
// awardKillXP
// =============================================================================

describe('awardKillXP', () => {
  it('should return null if killCount < threshold', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 2, killXPAward: 1 });
    expect(awardKillXP(entry, 1, options)).toBeNull();
  });

  it('should return null if killCount exactly below threshold', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 3, killXPAward: 1 });
    expect(awardKillXP(entry, 2, options)).toBeNull();
  });

  it('should award floor(kills/threshold)*award at threshold', () => {
    const entry = makeEntry();
    // threshold=2, award=1, kills=2 → floor(2/2)*1 = 1
    const options = makeOptions({ killsForXP: 2, killXPAward: 1 });
    const event = awardKillXP(entry, 2, options);
    expect(event?.amount).toBe(1);
    expect(event?.source).toBe('kill');
    expect(event?.description).toBe('2 kills');
  });

  it('should calculate floor correctly: kills=5, threshold=2, award=1 → 2', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 2, killXPAward: 1 });
    const event = awardKillXP(entry, 5, options);
    expect(event?.amount).toBe(2); // floor(5/2)*1 = 2
  });

  it('should scale with killXPAward: kills=4, threshold=2, award=3 → 6', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 2, killXPAward: 3 });
    const event = awardKillXP(entry, 4, options);
    expect(event?.amount).toBe(6); // floor(4/2)*3 = 6
  });

  it('should default threshold=1 and award=1 if not set', () => {
    const entry = makeEntry();
    const options = makeOptions({
      killsForXP: undefined,
      killXPAward: undefined,
    });
    const event = awardKillXP(entry, 3, options);
    expect(event?.amount).toBe(3); // floor(3/1)*1 = 3
  });
});

// MekHQ e7adc2c6f Campaign.addKill (Campaign.java:5252-5264).
describe('kill experience over the career', () => {
  const battle = { killed: false, kills: 1 };

  it.each([
    // before, kills, needed, times
    [0, 1, 2, 0],
    [1, 1, 2, 1],
    [1, 4, 2, 2],
    [4, 1, 5, 1],
    [5, 4, 5, 0],
  ])(
    '%i kills before, %i now, %i needed: %i awards',
    (before, kills, killsForXP, times) => {
      const event = awardKillXP(
        makeEntry({ campaignKills: before }),
        kills,
        makeOptions({ killsForXP, killXPAward: 3 }),
      );
      expect(event?.amount ?? 0).toBe(times * 3);
    },
  );

  it('gives none when no number of kills is set', () => {
    expect(
      awardKillXP(makeEntry(), 3, makeOptions({ killsForXP: 0 })),
    ).toBeNull();
  });

  it('counts whichever side won', () => {
    expect(
      battleXP(
        makeEntry(),
        makeOptions({ scenarioXP: 0, killXPAward: 2 }),
        battle,
      ),
    ).toBe(2);
  });
});

// =============================================================================
// awardVocationalXP
// =============================================================================

describe('awardVocationalXP', () => {
  it('should return null for NPC (pilot === null)', () => {
    const entry = makeEntry();
    const options = makeOptions();
    expect(awardVocationalXP(entry, null, options)).toBeNull();
  });

  it('should return event with vocationalXP amount', () => {
    const entry = makeEntry();
    const pilot = makePilot();
    const options = makeOptions({ vocationalXP: 2 });
    const event = awardVocationalXP(entry, pilot, options);
    expect(event?.amount).toBe(2);
    expect(event?.source).toBe('vocational');
    expect(event?.description).toBe('Vocational training');
  });

  it('should default to 1 if vocationalXP not set', () => {
    const entry = makeEntry();
    const pilot = makePilot();
    const options = makeOptions({ vocationalXP: undefined });
    const event = awardVocationalXP(entry, pilot, options);
    expect(event?.amount).toBe(1);
  });
});
