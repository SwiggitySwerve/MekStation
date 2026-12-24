/**
 * Rented facilities and MASH theatres: FacilityRentals.java,
 * MASHCapacity.java and OptimizeInfirmaryAssignments.java at e7adc2c.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IContract } from '@/types/campaign/Mission';

import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { facilitiesOf } from '../../maxState/unitFacilities';
import { payRent, rentedCapacity, rentFacilities } from '../rentals';
import { theatreBeds } from '../theatres';

const FIRST = new Date('3025-07-01T00:00:00.000Z');
const crew = {
  pilotId: 'ann',
  status: 'active',
} as unknown as ICampaignRosterEntry;

const contract = {
  ...createContract({
    id: 'job',
    name: 'Garrison',
    employerId: 'davion',
    targetId: 'liao',
  }),
  status: MissionStatus.ACTIVE,
} as IContract;

function campaignWith(
  options: Partial<ICampaign['options']>,
  {
    funds = 1_000_000,
    job = contract,
  }: { funds?: number; job?: IContract } = {},
): ICampaign {
  return {
    id: 'c',
    currentDate: FIRST,
    options: { ...createDefaultCampaignOptions(), ...options },
    missions: new Map([[job.id, job]]),
    forces: new Map([['f', { id: 'f', unitIds: ['truck'] }]]),
    finances: { balance: new Money(funds), transactions: [] },
    unitMaxStates: { truck: { mashTheatres: 2 } },
  } as unknown as ICampaign;
}

const PRICES = {
  useMASHTheatres: true,
  useFatigue: true,
  rentedHospitalPrice: 5000,
  rentedKitchenPrice: 3000,
};
const company = {
  pilots: [crew],
  units: [{ unitId: 'truck', pilotId: 'ann', readiness: 'Ready' } as never],
};

const rent = (
  campaign: ICampaign,
  more: Parameters<typeof rentFacilities>[2],
): ICampaign => {
  const next = rentFacilities(campaign, contract, more);
  if (typeof next === 'string') throw new Error(next);
  // The first month is judged by a test of its own.
  return { ...campaign, missions: next.missions };
};

it('adds 25 beds, 150 meals and 35 places for each one rented', () => {
  const campaign = rent(campaignWith({ ...PRICES, rentedGuardPrice: 1 }), {
    hospitalBeds: 2,
    kitchens: 1,
    holdingCells: 3,
  });
  expect(rentedCapacity(campaign, 'hospitalBeds')).toBe(50);
  expect(rentedCapacity(campaign, 'kitchens')).toBe(150);
  expect(rentedCapacity(campaign, 'holdingCells')).toBe(105);
});

it('rents nothing without a price, a running contract or a number', () => {
  const free = campaignWith({ useMASHTheatres: true });
  expect(rentFacilities(free, contract, { hospitalBeds: 1 })).toMatch(
    /Nobody rents out/,
  );
  const over = { ...contract, status: MissionStatus.SUCCESS } as IContract;
  expect(
    rentFacilities(campaignWith(PRICES, { job: over }), over, { kitchens: 1 }),
  ).toBe('This contract is not running.');
  expect(rentFacilities(campaignWith(PRICES), contract, {})).toMatch(/Choose/);
  expect(
    rentFacilities(campaignWith(PRICES), contract, { kitchens: 21 }),
  ).toMatch(/between 0 and 20/);
});

it('takes the first month in advance, and refuses without the money', () => {
  const next = rentFacilities(campaignWith(PRICES), contract, {
    hospitalBeds: 2,
    kitchens: 1,
  });
  if (typeof next === 'string') throw new Error(next);
  expect(next.finances.balance.amount).toBe(987_000);
  expect(
    rentFacilities(campaignWith(PRICES, { funds: 4000 }), contract, {
      hospitalBeds: 1,
    }),
  ).toMatch(/more than you have/);
});

it('charges each kind once, on the first of the month only', () => {
  const campaign = rent(campaignWith(PRICES), { hospitalBeds: 2, kitchens: 1 });
  expect(payRent(campaign, new Date('3025-07-02T00:00:00.000Z')).news).toEqual(
    [],
  );
  const paid = payRent(campaign, FIRST);
  expect(paid.campaign.finances.balance.amount).toBe(987_000);
  expect(paid.news.map(({ amount }) => amount)).toEqual([10_000, 3000]);
  expect(payRent(paid.campaign, FIRST).campaign).toBe(paid.campaign);
});

it('ends the rental it cannot pay and keeps the one it can', () => {
  const campaign = {
    ...rent(campaignWith(PRICES), { hospitalBeds: 1, kitchens: 1 }),
    finances: campaignWith(PRICES, { funds: 4000 }).finances,
  };
  const { campaign: after, news } = payRent(campaign, FIRST);
  expect(after.finances.balance.amount).toBe(1000);
  expect(rentedCapacity(after, 'hospitalBeds')).toBe(0);
  expect(rentedCapacity(after, 'kitchens')).toBe(150);
  expect(news.map(({ amount }) => amount)).toEqual([undefined, 3000]);
  expect(news[0]?.text).toMatch(/could not be paid/);
});

it('counts the beds of working theatres and rented ones, on contract only', () => {
  expect(theatreBeds(campaignWith({}), company)).toBeUndefined();
  const campaign = campaignWith(PRICES);
  expect(theatreBeds(campaign, company)).toBe(50);
  expect(theatreBeds(rent(campaign, { hospitalBeds: 1 }), company)).toBe(75);
  expect(theatreBeds(campaign, { ...company, pilots: [] })).toBe(0);
  expect(
    theatreBeds({ ...campaign, missions: new Map() }, company),
  ).toBeUndefined();
});

it('reads theatres from the design', () => {
  const of = (id: string, unitType?: string, role = 'VEHICLE_DRIVER') =>
    facilitiesOf(
      { equipment: [{ id }], unitType },
      CampaignPersonnelRole[role as keyof typeof CampaignPersonnelRole],
    ).mashTheatres;
  expect(of('mash-equipment:size:11.0')).toBe(11);
  expect(of('mash-equipment:omni:size:5.0')).toBe(5);
  expect(of('medium-laser')).toBe(0);
  expect(of('mash-equipment:size:1.0', 'DropShip', 'VESSEL_PILOT')).toBe(2);
  expect(of('medium-laser', 'WarShip', 'VESSEL_PILOT')).toBe(2);
  expect(of('medium-laser', 'Space Station', 'VESSEL_PILOT')).toBe(3);
  expect(facilitiesOf({ equipment: [] }, undefined)).toEqual({});
});
