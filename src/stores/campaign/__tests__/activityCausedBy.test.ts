import type { IDayEvent } from '@/lib/campaign/dayPipeline';
/**
 * Which activity entries name the entry that brought them: a battle's lines,
 * an ended contract's payment and standing change, a jump's fee.
 */
import type { DayReport } from '@/lib/campaign/dayReportTypes';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap } from '@/lib/starmap/starMap';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type { CampaignGet } from '../useCampaignStore.types';

import {
  emitBattleActivityEntries,
  emitDailyActivityEntries,
} from '../campaignDayActivity';
import { journeyAdvance } from '../campaignJourney';

const DATE = new Date('3025-02-01T00:00:00.000Z');
const campaign = {
  id: 'c1',
  currentDate: DATE,
  campaignStartDate: DATE,
} as ICampaign;

// A journey's arrival reads the star map, as its preview did.
beforeAll(loadStarMap);

const event = (type: string, data: Record<string, unknown>): IDayEvent => ({
  type,
  description: `${type} happened`,
  severity: 'info',
  data,
});

function logDay(
  events: readonly IDayEvent[],
  report: Partial<DayReport> = {},
): IActivityLogEntry[] {
  const entries: IActivityLogEntry[] = [];
  emitDailyActivityEntries(
    (entry) => entries.push(entry),
    {
      campaign,
      date: DATE,
      healedPersonnel: [],
      expiredContracts: [],
      costs: {},
      ...report,
    } as unknown as DayReport,
    { dayNumber: 4 },
    events,
  );
  return entries;
}

it('says what the day cost and what for', () => {
  const entries = logDay([], {
    costs: {
      salaries: new Money(300),
      maintenance: Money.ZERO,
      loanRepayment: new Money(200),
      otherBills: [{ type: TransactionType.Rent, amount: new Money(50) }],
      total: new Money(550),
      personnelCount: 3,
      unitCount: 1,
    },
  });
  expect(entries.map(({ message }) => message)).toEqual([
    'Daily costs: 550 C-bills (salaries 300 C-bills, loans 200 C-bills, other bills 50 C-bills)',
  ]);
});

/** Each entry that has a cause, as "what <- what brought it". */
function links(entries: readonly IActivityLogEntry[]): string[] {
  // A payment's line by what it is; a day event's by its own words.
  const name = (entry: IActivityLogEntry): string => {
    const { event } = entry.payload as { readonly event?: string };
    return event && event !== 'day-event' ? event : entry.message;
  };
  return entries
    .filter((entry) => entry.causedBy)
    .map((entry) => {
      const cause = entries.find(({ id }) => id === entry.causedBy);
      return `${name(entry)} <- ${cause ? name(cause) : 'missing'}`;
    })
    .sort();
}

const BATTLE: readonly IDayEvent[] = [
  event('post_battle_applied', { matchId: 'm1', contractId: 'k1' }),
  event('prisoners_taken', { matchId: 'm1', taken: 1 }),
  event('people_captured', { matchId: 'm1' }),
  event('battle_loss_compensation', { matchId: 'm1', contractId: 'k1' }),
  event('contract_fulfilled', { matchId: 'm1', contractId: 'k1' }),
  event('contract_payment', { contractId: 'k1', payoutAmount: 100 }),
  event('faction_standing_changed', { factionId: 'ls', contractId: 'k1' }),
  event('contract_morale_changed', { contractId: 'k1' }),
];

it('links what a battle brought to the battle, and the end of its contract onwards', () => {
  expect(links(logDay(BATTLE))).toEqual([
    'battle_loss_compensation happened <- post_battle_applied happened',
    'contract-payout <- contract_fulfilled happened',
    'contract_fulfilled happened <- post_battle_applied happened',
    'faction_standing_changed happened <- contract_fulfilled happened',
    'people_captured happened <- post_battle_applied happened',
    'prisoners_taken happened <- post_battle_applied happened',
  ]);
});

it('gives the same battle the same chain when its day is logged again', () => {
  const chain = (entries: readonly IActivityLogEntry[]) =>
    entries.map(({ id, causedBy }) => [id, causedBy]);
  expect(chain(logDay(BATTLE))).toEqual(chain(logDay(BATTLE)));
});

it('links a standing change to a contract that ran out, or closed with a payment', () => {
  const standing = event('faction_standing_changed', { contractId: 'k2' });
  expect(
    links(
      logDay([standing], {
        expiredContracts: [{ contractId: 'k2', contractName: 'Garrison' }],
      } as unknown as Partial<DayReport>),
    ),
  ).toEqual(['faction_standing_changed happened <- contract-expiry']);
  expect(
    links(
      logDay([
        event('contract_closed', { contractId: 'k2', payoutAmount: 5 }),
        standing,
      ]),
    ),
  ).toEqual(['faction_standing_changed happened <- contract-payout']);
});

it('links a battle applied from its review page just as a day step does', () => {
  const entries: IActivityLogEntry[] = [];
  emitBattleActivityEntries(
    (...lines) => entries.push(...lines),
    campaign,
    BATTLE,
  );
  expect(links(entries)).toEqual(links(logDay(BATTLE)));
  // The log is shared by every campaign: each line says whose it is.
  expect(new Set(entries.map((entry) => entry.campaignId))).toEqual(
    new Set([campaign.id]),
  );
});

it('links the repairs of a later day to the battle, and names what each is about', () => {
  const [battle] = logDay([event('post_battle_applied', { matchId: 'm1' })]);
  const [repairs, news] = logDay([
    event('repair-tickets-created', { matchId: 'm1' }),
    event('personnel_news', { personId: 'p1', matchId: 'm1' }),
  ]);
  expect(repairs.causedBy).toBe(battle.id);
  expect(battle.about).toEqual({ matchId: 'm1' });
  expect(news.about).toEqual({ pilotId: 'p1', matchId: 'm1' });
});

it('stores the lines of a battle at once, as each write saves the campaign', () => {
  const write = jest.fn();
  emitBattleActivityEntries(write, campaign, BATTLE);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0].length).toBeGreaterThan(1);
});

it('links the travel fee to the jump it paid for, and stores both at once', () => {
  const write = jest.fn();
  const get = (() => ({
    campaign,
    appendActivityLogEntry: write,
  })) as unknown as CampaignGet;
  journeyAdvance(get, 'sirius', {
    elapsedDays: 7,
    departureDate: '3025-01-25T00:00:00.000Z',
    generatedAt: '2026-01-01T00:00:00.000Z',
    fromSystem: { id: 'terra', name: 'Terra' },
    destinationSystem: { id: 'sirius', name: 'Sirius' },
    travelFees: { isZero: () => false, amount: 10, format: () => '10 C-bills' },
  } as unknown as Parameters<typeof journeyAdvance>[2]).arrive?.([]);
  expect(write).toHaveBeenCalledTimes(1);
  const entries: IActivityLogEntry[] = write.mock.calls[0];
  expect(entries.map(({ causedBy }) => causedBy)).toEqual([
    undefined,
    entries[0].id,
  ]);
});

it('links profit shares to the payment they come from', () => {
  const shares = (data: Record<string, unknown>) =>
    event('personnel_news', data);
  const entries = logDay([
    event('contract_installment', {
      contractId: 'k3',
      number: 2,
      payoutAmount: 50,
    }),
    event('contract_payment', { contractId: 'k1', payoutAmount: 100 }),
    shares({ paymentId: 'tx-contract-installment-k3-2' }),
    shares({ paymentId: 'tx-contract-settlement-k1', contractId: 'k1' }),
  ]);
  expect(links(entries)).toEqual([
    'personnel_news happened <- contract-payout',
    'personnel_news happened <- contract-payout',
  ]);
  const causes = entries.flatMap(({ causedBy }) => causedBy ?? []);
  expect(new Set(causes).size).toBe(2);

  // The contract ended with a battle applied before this day step.
  const before: IActivityLogEntry[] = [];
  emitBattleActivityEntries((...lines) => before.push(...lines), campaign, [
    event('contract_payment', { contractId: 'k1', payoutAmount: 100 }),
  ]);
  const [late] = logDay([
    shares({ paymentId: 'tx-contract-close-k1-x', contractId: 'k1' }),
  ]);
  expect(late.causedBy).toBe(before[0].id);
});

it('links the pay of somebody who left to their leaving', () => {
  const left = { personId: 'p1', personName: 'Ann' };
  const entries = logDay([
    event('turnover_departure', { ...left, payout: 4000 }),
    event('turnover_departure', { personId: 'p2', payout: 0 }),
  ]);
  expect(entries.map(({ message }) => message)).toEqual([
    'turnover_departure happened',
    'Paid 4,000 C-bills to Ann on leaving',
    'turnover_departure happened',
  ]);
  expect(entries[1]).toMatchObject({
    causedBy: entries[0].id,
    about: { pilotId: 'p1' },
  });
});
