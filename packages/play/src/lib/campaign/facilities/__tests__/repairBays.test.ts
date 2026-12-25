/** Rented repair bays: FacilityRentals.java and Unit.java:1577-1586 (e7adc2c). */
import type { ICampaign } from '@/types/campaign/Campaign';

import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { repairSite } from '../../maintenance/repairSite';
import { campaignWithoutUnit } from '../../markets/unitDeparture';
import { refitTarget } from '../../refit/refitCheck';
import { changeBays, payBays } from '../repairBays';

const { GARRISON_DUTY, OBJECTIVE_RAID, RETAINER } = AtBContractType;
const day = (text: string): Date => new Date(`${text}T00:00:00.000Z`);
const FRIDAY = day('3025-06-17');
const MONDAY = day('3025-06-20');

const job = (id: string, atbContractType: AtBContractType) => ({
  ...createContract({
    id,
    name: id,
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  }),
  atbContractType,
});
const running = (...jobs: ReturnType<typeof job>[]): ICampaign['missions'] =>
  new Map(jobs.map((one) => [one.id, one]));

const company = (change: Partial<ICampaign> = {}, funds = 10_000): ICampaign =>
  ({
    currentDate: FRIDAY,
    currentSystemId: 'galatea',
    options: { rentedRepairBayPrice: 100 },
    missions: new Map(),
    forces: new Map(),
    finances: { balance: new Money(funds), transactions: [] },
    ...change,
  }) as unknown as ICampaign;

const rent = (
  campaign: ICampaign,
  wanted: Parameters<typeof changeBays>[1],
): ICampaign => {
  const next = changeBays(campaign, wanted);
  if (typeof next === 'string') throw new Error(next);
  return { ...campaign, ...next };
};
const site = (campaign: ICampaign, unitId = 'atlas') =>
  repairSite(campaign, unitId).modifier;

it('falls on a Friday and a Monday', () => {
  expect([FRIDAY.getUTCDay(), MONDAY.getUTCDay()]).toEqual([5, 1]);
});

it('eases the rolls of the rented unit only, and asks the first week', () => {
  const after = rent(company(), { atlas: 'maintenance', wolf: 'factory' });
  expect(after.finances.balance.amount).toBe(10_000 - 100 - 2000);
  expect(['atlas', 'wolf', 'locust'].map((id) => site(after, id))).toEqual([
    -2, -4, 0,
  ]);
  expect(refitTarget(after, undefined, 'wolf', 3)).toBe(
    refitTarget(company(), undefined, 'wolf', 3) - 4,
  );
});

it('goes back without a refund, and pays again only for a new bay', () => {
  const rented = rent(company(), { atlas: 'maintenance', wolf: 'maintenance' });
  const after = rent(rented, { atlas: null, wolf: 'maintenance' });
  expect(after.finances).toBe(rented.finances);
  expect([site(after), site(after, 'wolf')]).toEqual([0, -2]);
  expect(rent(after, { wolf: null }).rentedBays).toBeUndefined();
});

it.each<[string, ICampaign, RegExp]>([
  ['without a price', company({ options: {} as never }), /Nobody rents out/],
  [
    'on a raid',
    company({ missions: running(job('a', OBJECTIVE_RAID)) }),
    /only without a contract/,
  ],
  ['on the way', company({ arrivesOn: '3025-06-30' }), /arrived/],
  ['without the money', company({}, 99), /more than you have/],
])('is refused %s', (_when, campaign, reason) => {
  expect(changeBays(campaign, { atlas: 'maintenance' })).toMatch(reason);
});

it('is there on a garrison contract, even beside a raid', () => {
  for (const missions of [
    running(job('a', GARRISON_DUTY)),
    running(job('a', OBJECTIVE_RAID), job('b', RETAINER)),
  ])
    expect(site(rent(company({ missions }), { atlas: 'maintenance' }))).toBe(
      -2,
    );
});

it('pays every Monday, once, and not on the day it was rented', () => {
  const rented = rent(company(), { atlas: 'maintenance', wolf: 'factory' });
  expect(payBays(rented, day('3025-06-18'))).toEqual({
    campaign: rented,
    news: [],
  });
  const paid = payBays(rented, MONDAY);
  expect(paid.news.map(({ amount }) => amount)).toEqual([2100]);
  expect(paid.campaign.finances.balance.amount).toBe(5800);
  expect(payBays(paid.campaign, MONDAY).news).toEqual([]);
  const today = rent(company({ currentDate: MONDAY }), { atlas: 'factory' });
  expect(payBays(today, MONDAY).news).toEqual([]);
});

it('ends the bay it cannot pay and keeps the one it can', () => {
  const rented = {
    ...rent(company(), { wolf: 'factory', atlas: 'maintenance' }),
    finances: company({}, 150).finances,
  };
  const { campaign, news } = payBays(rented, MONDAY);
  expect(campaign.finances.balance.amount).toBe(50);
  expect([site(campaign), site(campaign, 'wolf')]).toEqual([-2, 0]);
  expect(news.at(-1)?.text).toMatch(/could not be paid/);
});

it('is left behind on a journey or when a contract starts, not when one ends', () => {
  const missions = running(job('a', GARRISON_DUTY));
  const rented = rent(company({ missions }), { atlas: 'maintenance' });
  expect(site({ ...rented, missions: new Map() })).toBe(-2);
  for (const moved of [
    { ...rented, currentSystemId: 'solaris' },
    {
      ...rented,
      missions: running(job('a', GARRISON_DUTY), job('b', GARRISON_DUTY)),
    },
  ]) {
    expect(site(moved)).toBe(0);
    const { campaign, news } = payBays(moved, MONDAY);
    expect(campaign.rentedBays).toBeUndefined();
    expect(campaign.finances).toBe(rented.finances);
    expect(news.map(({ text }) => text)).toEqual([
      'The rental of 1 repair bay has ended.',
    ]);
  }
});

it('is not paid for a unit beyond repair, but is for a wreck in the workshop', () => {
  const rented = rent(company(), { atlas: 'maintenance', wolf: 'factory' });
  const wreck = {
    ...createInitialCombatState({
      unitId: 'wolf',
      armorPerLocation: {},
      structurePerLocation: { center_torso: 10 },
      ammoPerBin: {},
    }),
    combatReady: false,
  };
  const pay = (state: object, date = MONDAY) =>
    payBays(
      { ...rented, unitCombatStates: { wolf: { ...wreck, ...state } } },
      date,
    );
  const after = (state: object): ICampaign => pay(state).campaign;
  const tuesday = pay({}, day('3025-06-17'));
  expect(Object.keys(tuesday.campaign.rentedBays!.units)).toEqual(['atlas']);
  expect(tuesday.campaign.finances).toBe(rented.finances);
  expect(tuesday.news.map(({ text }) => text)).toEqual([
    'The rental of 1 repair bay has ended.',
  ]);
  expect(pay({}).news.map(({ text }) => text)).toEqual([
    'The rental of 1 repair bay has ended.',
    expect.stringMatching(/^Rent for 1 repair bay: /),
  ]);
  expect(Object.keys(after({}).rentedBays!.units)).toEqual(['atlas']);
  expect(after({}).finances.balance.amount).toBe(10_000 - 2100 - 100);
  expect(
    Object.keys(after({ wreckRecovered: true }).rentedBays!.units),
  ).toEqual(['atlas', 'wolf']);
});

it('leaves with its unit, and an old campaign has none', () => {
  const rented = rent(company(), { atlas: 'maintenance' });
  const sold = { ...rented, ...campaignWithoutUnit(rented, 'atlas') };
  expect(payBays(sold, MONDAY)).toMatchObject({ news: [] });
  expect('rentedBays' in campaignWithoutUnit(company(), 'atlas')).toBe(false);
  const old = company();
  expect(payBays(old, MONDAY).campaign).toBe(old);
});
