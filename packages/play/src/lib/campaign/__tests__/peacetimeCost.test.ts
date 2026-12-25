/** MekHQ's peacetime costs: the force's total and the charge on the first. */
import { readFileSync } from 'node:fs';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { monthlyPeacetimeCosts } from '@/lib/finances/peacetimeCost';
import { unitRunningCosts } from '@/lib/unit-cost/runningCosts';
import { createCampaign } from '@/types/campaign/Campaign';
import { Money } from '@/types/campaign/Money';

import { selectDailyCostProjection } from '../dailyCostProjection';
import { processDailyCosts } from '../dailyCostsProcessing';
import { createDailyCostsProcessor } from '../processors/dailyCostsProcessor';
import { useCampaignRosterStore } from './campaignDayStores.test-helpers';

/** A unit's limits holding only what these costs are read from. */
function limits(path: string, maintenanceQuirks?: string[]): IUnitMaxState {
  const design = JSON.parse(
    readFileSync(`public/data/units/${path}.json`, 'utf8'),
  ) as object;
  const runningCosts = unitRunningCosts(design);
  return {
    maintenanceQuirks,
    newPrice: { cBills: 1, upkeep: { tons: 1, runningCosts } },
  } as unknown as IUnitMaxState;
}

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const DROPSHIP = 'capital/Achilles (2582)';

/** A campaign whose force holds these units, on the first of a month. */
function company(
  units: Record<string, IUnitMaxState | undefined>,
  options: Partial<ICampaign['options']> = { peacetimeCosts: true },
): ICampaign {
  const base = createCampaign('Test', 'davion', {
    payForSalaries: false,
    payForMaintenance: false,
  });
  const root = {
    id: base.rootForceId,
    name: 'Company',
    subForceIds: [],
    unitIds: Object.keys(units),
  } as unknown as IForce;
  return {
    ...base,
    currentDate: new Date('3025-02-01T00:00:00.000Z'),
    forces: new Map([[root.id, root]]),
    unitMaxStates: units as Record<string, IUnitMaxState>,
    finances: { transactions: [], balance: new Money(1_000_000) },
    options: { ...base.options, ...options },
  };
}

const entries = (campaign: ICampaign) =>
  processDailyCosts(campaign, []).finances.transactions.map(
    ({ description, amount }) => [description, amount.amount],
  );

describe('peacetime running costs', () => {
  it('takes the hydrogen fusion engines make off what others burn', () => {
    const alone = monthlyPeacetimeCosts(company({ ship: limits(DROPSHIP) }));
    // 27.6 t of hydrogen at 15000.
    expect(alone.fuel).toBe(414_000);
    const withAtlas = monthlyPeacetimeCosts(
      company({ ship: limits(DROPSHIP), atlas: limits(ATLAS) }),
    );
    expect(withAtlas.fuel).toBe(0);
    expect(withAtlas.spareParts).toBe(67_500 + 1_000);
  });

  it('counts units with no known costs and applies maintenance quirks', () => {
    const costs = monthlyPeacetimeCosts(
      company({
        atlas: limits(ATLAS, ['easy_maintain']),
        stranger: undefined,
      }),
    );
    expect(costs).toEqual({
      spareParts: 800,
      ammunition: 26_750,
      fuel: 0,
      total: 27_550,
      unknown: 1,
    });
  });

  it('is charged once on the first of the month', () => {
    const campaign = company({ atlas: limits(ATLAS) });
    const day = processDailyCosts(campaign, []);
    expect(entries(campaign)).toEqual([['Peacetime Running Costs', 27_750]]);
    expect(day.finances.balance.amount).toBe(1_000_000 - 27_750);
    expect(entries({ ...campaign, finances: day.finances })).toHaveLength(1);
    expect(
      entries({
        ...campaign,
        currentDate: new Date('3025-02-02T00:00:00.000Z'),
      }),
    ).toEqual([]);
  });

  it('lists spare parts, ammunition and fuel when they are shown', () => {
    const campaign = company(
      { tank: limits('vehicles/Scorpion Light Tank (Armor)') },
      { peacetimeCosts: true, peacetimeCostsShown: true },
    );
    expect(entries(campaign)).toEqual([
      ['Spare Parts', 200],
      ['Training Ammunition', 1_250],
      ['Fuel', 2_400],
    ]);
  });

  it('tells the day about each entry, though nothing else was spent', () => {
    const { events, campaign } = createDailyCostsProcessor({
      roster: useCampaignRosterStore,
    } as never).process(company({ atlas: limits(ATLAS) }), new Date());
    expect(campaign.finances.balance.amount).toBe(1_000_000 - 27_750);
    expect(events.map(({ type }) => type)).toEqual(['transaction']);
  });

  it('charges and forecasts nothing without the option', () => {
    const campaign = company(
      { atlas: limits(ATLAS) },
      { peacetimeCosts: undefined },
    );
    expect(entries(campaign)).toEqual([]);
    const bills = (one: typeof campaign) =>
      selectDailyCostProjection(one, [], new Map()).bills;
    expect(bills(campaign)).toEqual([]);
    expect(bills(company({ atlas: limits(ATLAS) }))).toMatchObject([
      { id: 'peacetime', amount: 27_750, due: 'month' },
    ]);
  });
});
