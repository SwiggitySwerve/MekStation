/**
 * Contract expiry, and the daily salary, maintenance and payroll charges.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';

import {
  createDefaultCampaignOptions,
  type ICampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import {
  MissionStatus,
  CampaignPersonnelRole,
  ForceRole,
  FormationLevel,
} from '@/types/campaign/enums';
import {
  type IMission,
  createContract,
  createMission,
} from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { processContracts } from '../contractProcessing';
import { processDailyCosts } from '../dailyCostsProcessing';
import {
  DEFAULT_DAILY_SALARY,
  DEFAULT_DAILY_MAINTENANCE,
} from '../dayReportTypes';
import { createTestCampaign } from './dayCampaign.test-helpers';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestForce(
  id: string,
  unitIds: string[] = [],
  subForceIds: string[] = [],
  parentForceId?: string,
): IForce {
  return {
    id,
    name: `Force ${id}`,
    parentForceId,
    subForceIds,
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

/** Builds a minimal ICampaignRosterEntry. */
function makeRosterEntry(
  id: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: id,
    pilotName: `Pilot ${id}`,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3025-01-01'),
    injuries: [],
    ...overrides,
  };
}

// =============================================================================
// processContracts Tests
// =============================================================================

describe('processContracts', () => {
  it('should expire active contract past end date', () => {
    const missions = new Map<string, IMission>();
    const contract = createContract({
      id: 'contract-001',
      name: 'Garrison Duty',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      startDate: '3025-01-01',
      endDate: '3025-06-01',
    });
    missions.set('contract-001', contract);

    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
      missions,
    });

    const result = processContracts(campaign);

    const updatedContract = result.missions.get('contract-001')!;
    expect(updatedContract.status).toBe(MissionStatus.SUCCESS);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].contractId).toBe('contract-001');
    expect(result.events[0].previousStatus).toBe(MissionStatus.ACTIVE);
    expect(result.events[0].newStatus).toBe(MissionStatus.SUCCESS);
  });

  it('should NOT expire contract before end date', () => {
    const missions = new Map<string, IMission>();
    const contract = createContract({
      id: 'contract-001',
      name: 'Garrison Duty',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      endDate: '3025-12-31',
    });
    missions.set('contract-001', contract);

    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
      missions,
    });

    const result = processContracts(campaign);

    expect(result.missions.get('contract-001')!.status).toBe(
      MissionStatus.ACTIVE,
    );
    expect(result.events).toHaveLength(0);
  });

  it('should expire contract on exact end date', () => {
    const missions = new Map<string, IMission>();
    const contract = createContract({
      id: 'contract-001',
      name: 'Garrison Duty',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      endDate: '3025-06-15T00:00:00Z',
    });
    missions.set('contract-001', contract);

    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
      missions,
    });

    const result = processContracts(campaign);

    expect(result.missions.get('contract-001')!.status).toBe(
      MissionStatus.SUCCESS,
    );
    expect(result.events).toHaveLength(1);
  });

  it('should NOT process non-contract missions', () => {
    const missions = new Map<string, IMission>();
    const mission = createMission({
      id: 'mission-001',
      name: 'Raid',
      status: MissionStatus.ACTIVE,
      endDate: '3025-01-01',
    });
    missions.set('mission-001', mission);

    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
      missions,
    });

    const result = processContracts(campaign);

    expect(result.missions.get('mission-001')!.status).toBe(
      MissionStatus.ACTIVE,
    );
    expect(result.events).toHaveLength(0);
  });

  it('should NOT process inactive contracts', () => {
    const missions = new Map<string, IMission>();
    const contract = createContract({
      id: 'contract-001',
      name: 'Garrison Duty',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.PENDING,
      endDate: '3025-01-01',
    });
    missions.set('contract-001', contract);

    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
      missions,
    });

    const result = processContracts(campaign);

    expect(result.missions.get('contract-001')!.status).toBe(
      MissionStatus.PENDING,
    );
    expect(result.events).toHaveLength(0);
  });

  it('should NOT process contracts without end date', () => {
    const missions = new Map<string, IMission>();
    const contract = createContract({
      id: 'contract-001',
      name: 'Garrison Duty',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      // No endDate
    });
    missions.set('contract-001', contract);

    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
      missions,
    });

    const result = processContracts(campaign);

    expect(result.missions.get('contract-001')!.status).toBe(
      MissionStatus.ACTIVE,
    );
    expect(result.events).toHaveLength(0);
  });
});

// =============================================================================
// processDailyCosts Tests
// =============================================================================

describe('processDailyCosts', () => {
  it('should apply salary multiplier from options', () => {
    const options: ICampaignOptions = {
      ...createDefaultCampaignOptions(),
      salaryMultiplier: 2.0,
    };

    const campaign = createTestCampaign({ options });
    const result = processDailyCosts(campaign, [makeRosterEntry('p1')]);

    expect(result.costs.salaries.amount).toBe(DEFAULT_DAILY_SALARY * 2.0);
  });

  it('should calculate maintenance for units', () => {
    const forces = new Map<string, IForce>();
    forces.set(
      'force-root',
      createTestForce('force-root', ['unit-1', 'unit-2', 'unit-3']),
    );

    const campaign = createTestCampaign({ forces });
    const result = processDailyCosts(campaign, []);

    const expectedMaintenance = DEFAULT_DAILY_MAINTENANCE * 3;
    expect(result.costs.maintenance.amount).toBe(expectedMaintenance);
    expect(result.costs.unitCount).toBe(3);
  });

  it('should apply maintenance multiplier from options', () => {
    const forces = new Map<string, IForce>();
    forces.set('force-root', createTestForce('force-root', ['unit-1']));

    const options: ICampaignOptions = {
      ...createDefaultCampaignOptions(),
      maintenanceCostMultiplier: 1.5,
    };

    const campaign = createTestCampaign({ forces, options });
    const result = processDailyCosts(campaign, []);

    expect(result.costs.maintenance.amount).toBe(
      DEFAULT_DAILY_MAINTENANCE * 1.5,
    );
  });

  it('should skip maintenance when payForMaintenance is false', () => {
    const forces = new Map<string, IForce>();
    forces.set('force-root', createTestForce('force-root', ['unit-1']));

    const options: ICampaignOptions = {
      ...createDefaultCampaignOptions(),
      payForMaintenance: false,
    };

    const campaign = createTestCampaign({ forces, options });
    const result = processDailyCosts(campaign, []);

    expect(result.costs.maintenance.amount).toBe(0);
  });

  it('should deduct costs from balance', () => {
    const forces = new Map<string, IForce>();
    forces.set('force-root', createTestForce('force-root', ['unit-1']));

    const campaign = createTestCampaign({
      forces,
      finances: { transactions: [], balance: new Money(10000) },
    });

    const result = processDailyCosts(campaign, [makeRosterEntry('p1')]);

    const expectedTotal = DEFAULT_DAILY_SALARY + DEFAULT_DAILY_MAINTENANCE;
    expect(result.finances.balance.amount).toBe(10000 - expectedTotal);
  });

  it('should calculate total as sum of salaries and maintenance', () => {
    const forces = new Map<string, IForce>();
    forces.set('force-root', createTestForce('force-root', ['unit-1']));

    const campaign = createTestCampaign({ forces });
    const result = processDailyCosts(campaign, [makeRosterEntry('p1')]);

    const expectedTotal = DEFAULT_DAILY_SALARY + DEFAULT_DAILY_MAINTENANCE;
    expect(result.costs.total.amount).toBe(expectedTotal);
  });

  it('should handle empty campaign (no personnel, no units)', () => {
    const campaign = createTestCampaign();
    const result = processDailyCosts(campaign, []);

    expect(result.costs.salaries.amount).toBe(0);
    expect(result.costs.maintenance.amount).toBe(0);
    expect(result.costs.total.amount).toBe(0);
    expect(result.costs.personnelCount).toBe(0);
    expect(result.costs.unitCount).toBe(0);
  });

  it('should add transactions to existing list', () => {
    const forces = new Map<string, IForce>();
    forces.set('force-root', createTestForce('force-root', ['unit-1']));

    const campaign = createTestCampaign({ forces });
    const result = processDailyCosts(campaign, [makeRosterEntry('p1')]);

    // Should have 2 transactions: salary + maintenance
    expect(result.finances.transactions).toHaveLength(2);
    expect(result.finances.transactions[0].description).toContain('salaries');
    expect(result.finances.transactions[1].description).toContain(
      'maintenance',
    );
  });

  it('should allow balance to go negative', () => {
    const campaign = createTestCampaign({
      finances: { transactions: [], balance: new Money(0) },
    });

    const result = processDailyCosts(campaign, [makeRosterEntry('p1')]);

    expect(result.finances.balance.isNegative()).toBe(true);
  });
});

describe('departed daily payroll exclusion', () => {
  it('pays only serving pilots, preserving wounded/critical/MIA eligibility', () => {
    const result = processDailyCosts(createTestCampaign(), [
      makeRosterEntry('active'),
      makeRosterEntry('wounded', { status: CampaignPilotStatus.Wounded }),
      makeRosterEntry('critical', { status: CampaignPilotStatus.Critical }),
      makeRosterEntry('mia', { status: CampaignPilotStatus.MIA }),
      makeRosterEntry('kia', { status: CampaignPilotStatus.KIA }),
      makeRosterEntry('retired', { status: CampaignPilotStatus.Retired }),
      makeRosterEntry('deserted', { status: CampaignPilotStatus.Deserted }),
      makeRosterEntry('legacy', { departureReason: 'retired' }),
      makeRosterEntry('unknown', {
        departureReason: 'unknown-legacy-reason',
      }),
    ]);
    expect(result.costs.personnelCount).toBe(4);
    expect(result.costs.salaries.amount).toBe(DEFAULT_DAILY_SALARY * 4);
  });
});
