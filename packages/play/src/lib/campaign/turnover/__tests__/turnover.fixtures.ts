/** Turnover test fixtures, shared by the check and modifier suites. */

import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

export function createTestEntry(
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
    hireDate: new Date('3000-01-01'),
    injuries: [],
    ...overrides,
  };
}

export function createTestPilot(overrides: Partial<IPilot> = {}): IPilot {
  return {
    id: 'person-001',
    name: 'Test Person',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    createdAt: '3000-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
  };
}

function createTestOptions(): ICampaignOptions {
  return {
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
  };
}

export function createTestCampaign(
  overrides: Partial<ICampaign> = {},
): ICampaign {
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
    options: createTestOptions(),
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
    campaignType: CampaignType.MERCENARY,
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: overrides.unitCombatStates ?? {},
  };
}

export function createPermanentInjury(
  id: string,
  location = 'Left Arm',
): IInjury {
  return {
    id,
    type: 'Broken Bone',
    location,
    severity: 3,
    daysToHeal: 0,
    permanent: true,
    acquired: new Date('3024-01-01'),
  };
}
