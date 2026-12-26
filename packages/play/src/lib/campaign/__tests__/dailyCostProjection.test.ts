/** The projected costs are the ones the day advance charges. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';

import { createCampaign } from '@/types/campaign/Campaign';
import { createCampaignLoan } from '@/types/campaign/CampaignLoan';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { selectDailyCostProjection } from '../dailyCostProjection';
import { createDailyCostsProcessor } from '../processors/dailyCostsProcessor';
import { createFinancialProcessor } from '../processors/financialProcessor';
import {
  campaignDayStores,
  useCampaignRosterStore,
} from './campaignDayStores.test-helpers';

const pilots: ICampaignRosterEntry[] = ['a', 'b', 'c'].map((pilotId) => ({
  pilotId,
  pilotName: pilotId,
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 600,
  campaignKills: 0,
  campaignMissions: 0,
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  hireDate: new Date('3000-01-01'),
}));

/** Pays by role, rents a field kitchen, owns two units and owes a loan. */
function company(day: string, balance = 20_000): ICampaignWithCommand {
  const base = createCampaign('Costs', 'mercenary');
  const root = {
    id: base.rootForceId,
    name: 'Costs',
    subForceIds: [],
    unitIds: ['u1', 'u2'],
  } as unknown as IForce;
  const contract = createContract({
    id: 'c1',
    name: 'Garrison',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    startDate: '3025-01-01T00:00:00.000Z',
    endDate: '3026-01-01T00:00:00.000Z',
  });
  return {
    ...base,
    currentDate: new Date(`${day}T00:00:00.000Z`),
    forces: new Map([[root.id, root]]),
    finances: { transactions: [], balance: new Money(balance) },
    missions: new Map([
      ['c1', { ...contract, rentedFacilities: { kitchens: 1 } }],
    ]),
    options: {
      ...base.options,
      useRoleBasedSalaries: true,
      payForFood: true,
      payForHousing: true,
      overheadPercent: 5,
      rentedKitchenPrice: 900,
      useTaxes: false,
    },
    loans: [
      createCampaignLoan({
        id: 'loan',
        principal: 100_000,
        interestRate: 0.1,
        termDays: 1000,
        takenOnDate: '3025-01-01T00:00:00.000Z',
      }),
    ],
  };
}

const project = (campaign: ICampaign) =>
  selectDailyCostProjection(campaign, pilots, new Map());

/** The campaign after its costs were charged for this many days. */
function charge(start: ICampaign, days: number): ICampaign {
  const processors = [
    createDailyCostsProcessor(campaignDayStores),
    createFinancialProcessor(campaignDayStores),
  ];
  let campaign = start;
  for (let day = 0; day < days; day += 1) {
    const date = campaign.currentDate;
    for (const processor of processors)
      ({ campaign } = processor.process(campaign, date));
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + 1);
    campaign = { ...campaign, currentDate: next };
  }
  return campaign;
}

const spent = (campaign: ICampaign, days: number): number =>
  campaign.finances.balance.subtract(charge(campaign, days).finances.balance)
    .amount;

beforeEach(() => useCampaignRosterStore.setState({ pilots }));

it('names every bill of the first, as it is then booked', () => {
  const start = company('3025-02-01');
  const booked = charge(start, 1).finances.transactions;
  const { bills } = project(start);
  expect(bills.map(({ label }) => label)).toEqual([
    'Salaries',
    'Overhead',
    'Food and Housing',
    'Rented Facilities',
  ]);
  for (const { amount } of bills)
    expect(booked.map((one) => one.amount.amount)).toContain(amount);
});

it.each(['3025-02-01', '3025-02-02', '3025-02-27'])(
  'counts from %s the days the money really lasts',
  (day) => {
    const { runwayDays } = project(company(day));
    // Enough money for the check itself: a loan or rent unpaid costs nothing.
    const rich = company(day, 1_000_000);
    expect(runwayDays).toBeGreaterThan(0);
    expect(spent(rich, runwayDays)).toBeLessThanOrEqual(20_000);
    expect(spent(rich, runwayDays + 1)).toBeGreaterThan(20_000);
  },
);

it('spreads the bills over the month for the average day', () => {
  const start = company('3025-04-01', 1_000_000);
  // April has thirty days, so the average day is a thirtieth of it.
  expect(Math.abs(project(start).total - spent(start, 30) / 30)).toBeLessThan(
    3,
  );
});

it('keeps the flat pay of an older campaign as it was', () => {
  const base = company('3025-02-02');
  const flat: ICampaign = {
    ...base,
    missions: new Map(),
    options: { ...base.options, useRoleBasedSalaries: false },
  };
  const { bills, total, runwayDays } = project(flat);
  expect(bills).toEqual([]);
  expect(total).toBe(spent(flat, 1));
  expect(runwayDays).toBe(Math.floor(20_000 / total));
});

it('counts a very long runway from the average and none without costs', () => {
  expect(project(company('3025-02-01', 1e12)).runwayDays).toBeGreaterThan(1e8);
  const free = createCampaign('Free', 'mercenary');
  expect(selectDailyCostProjection(free, [], new Map()).runwayDays).toBe(
    Infinity,
  );
});
