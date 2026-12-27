import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { maintenanceToday } from '@/lib/finances/FinanceService';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { createTestForce } from '../../__tests__/marketCampaign.test-helpers';
import { selectDailyCostProjection } from '../../dailyCostProjection';
import { processDailyCosts } from '../../dailyCostsProcessing';
import { createMaintenanceProcessor } from '../maintenanceProcessor';

/** One unit, so a day's maintenance is one unit's. */
function company(
  options: Partial<ICampaign['options']> = {},
  contract?: AtBContractType,
  arrivesOn?: string,
): ICampaign {
  const base = createCampaign('Test', 'davion', {}, CampaignType.MERCENARY);
  const root = createTestForce(
    base.rootForceId,
    'Company',
    undefined,
    [],
    ['unit'],
  );
  const missions = new Map(base.missions);
  if (contract)
    missions.set('c', {
      ...createContract({
        id: 'c',
        name: 'c',
        status: MissionStatus.ACTIVE,
        employerId: 'davion',
        targetId: 'liao',
        systemId: 'terra',
      }),
      atbContractType: contract,
    } as IContract);
  return {
    ...base,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    arrivesOn,
    missions,
    forces: new Map([[root.id, root]]),
    finances: { transactions: [], balance: new Money(10000) },
    options: { ...base.options, ...options },
  };
}

/** What the day charges, after checking both forecasts say the same. */
function charged(campaign: ICampaign): number {
  const { maintenance } = processDailyCosts(campaign, []).costs;
  expect(
    selectDailyCostProjection(campaign, [], new Map()).perDay.find(
      ({ id }) => id === 'maintenance',
    )?.amount ?? 0,
  ).toBe(maintenance.amount);
  expect(maintenanceToday(campaign).costOf(['unit'], 1)).toBe(
    maintenance.amount,
  );
  return maintenance.amount;
}

const { GARRISON_DUTY, RETAINER, CADRE_DUTY, OBJECTIVE_RAID } = AtBContractType;
const AWAY = '3025-01-05T00:00:00.000Z';

describe('maintenance charge', () => {
  it('costs a new campaign the same a day on and off combat contracts', () => {
    for (const contract of [undefined, GARRISON_DUTY, RETAINER, CADRE_DUTY])
      expect(charged(company({}, contract))).toBe(100);
    expect(charged(company({}, OBJECTIVE_RAID))).toBe(100);
  });

  it('multiplies the cost on a combat contract, four times as often', () => {
    const full = { combatMaintenanceCostMultiplier: 1 };
    expect(charged(company(full, OBJECTIVE_RAID))).toBe(400);
    // Cadre duty is a combat contract to MekHQ; garrison duty is not.
    expect(charged(company(full, CADRE_DUTY))).toBe(400);
    expect(charged(company(full, GARRISON_DUTY))).toBe(100);
    expect(charged(company(full, RETAINER))).toBe(100);
  });

  it('charges an older save in full every day', () => {
    const older = {
      combatMaintenanceCostMultiplier: undefined,
      transitMaintenanceCostMultiplier: undefined,
      maintenanceOnContract: undefined,
      maintenanceOffContract: undefined,
      maintenanceInTransit: undefined,
    };
    expect(charged(company(older))).toBe(100);
    expect(charged(company(older, OBJECTIVE_RAID, AWAY))).toBe(100);
  });

  it('follows the contract and transit switches', () => {
    const on = company({ maintenanceOnContract: false }, OBJECTIVE_RAID);
    expect(charged(on)).toBe(0);
    expect(charged(company({ maintenanceOnContract: false }))).toBe(100);
    expect(charged(company({ maintenanceOffContract: false }))).toBe(0);
    const stowed = { maintenanceInTransit: false };
    expect(charged(company(stowed, undefined, AWAY))).toBe(0);
    expect(charged(company(stowed, undefined, '3025-01-01'))).toBe(100);
  });

  it('multiplies the cost while the force travels', () => {
    const options = { transitMaintenanceCostMultiplier: 2 };
    expect(charged(company(options, undefined, AWAY))).toBe(200);
    expect(charged(company(options))).toBe(100);
  });

  it('charges role based salary campaigns by the same rule', () => {
    const campaign = company({
      useRoleBasedSalaries: true,
      maintenanceOffContract: false,
    });
    expect(maintenanceToday(campaign).costOf(['unit'], 1)).toBe(0);
  });
});

describe('maintenance checks', () => {
  it('stand still while maintenance is off, and count MekHQ quiet days', () => {
    const step = createMaintenanceProcessor({
      roster: {
        getState: () => ({
          pilots: [],
          units: [],
          applyPilotPatches: () => undefined,
        }),
      },
    });
    const counted = (campaign: ICampaign) =>
      step.process(campaign, campaign.currentDate).campaign.unitMaintenance?.[
        'unit'
      ]?.cycleDays;
    const on = { checkMaintenance: true };
    expect(counted(company(on, GARRISON_DUTY))).toBe(0.25);
    expect(counted(company(on, CADRE_DUTY))).toBe(1);
    expect(
      counted(company({ ...on, maintenanceOffContract: false })),
    ).toBeUndefined();
  });
});
