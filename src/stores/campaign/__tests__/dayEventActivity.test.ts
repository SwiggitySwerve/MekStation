/**
 * Which day events become activity log entries, and under which ids.
 */
import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import { appendDayEventActivityEntries } from '../dayEventActivity';

const event = (type: string, description: string): IDayEvent => ({
  type,
  description,
  severity: 'info',
});

function log(events: readonly IDayEvent[], dayId = '1'): IActivityLogEntry[] {
  const entries: IActivityLogEntry[] = [];
  appendDayEventActivityEntries((entry) => entries.push(entry), events, {
    campaignId: 'c1',
    campaignDay: Number(dayId),
    dayId,
    timestamp: '2026-01-01T00:00:00.000Z',
  });
  return entries;
}

it('logs a kind it has never seen, with its description and a tab', () => {
  expect(
    log([
      event('maintenance_failed', 'Atlas failed maintenance'),
      event('unit_sale', 'Sold a Locust'),
      event('restock', 'Restocked LRM ammunition'),
      event('random_event_social', 'A night out'),
    ]).map(({ category, message }) => [category, message]),
  ).toEqual([
    ['technical', 'Atlas failed maintenance'],
    ['acquisitions', 'Sold a Locust'],
    ['acquisitions', 'Restocked LRM ammunition'],
    ['personnel', 'A night out'],
  ]);
});

it('leaves out routine events and those the day commit writes itself', () => {
  expect(
    log([
      event('repair_progress', 'Repair progressed for u1'),
      event('refit-progressed', 'Refit advanced 8h'),
      event('market_refresh', 'Contract market refreshed'),
      event('healing', 'Ace returned to active duty'),
      event('daily_costs', 'Daily costs'),
      event('contract_payment', 'Paid'),
      event('silent', ''),
    ]),
  ).toEqual([]);
});

it('gives the same day the same ids, and keeps two identical events', () => {
  const twice = [event('acquisition', 'Delivery arrived: Laser (1x)')];
  twice.push(twice[0]);
  const ids = log(twice).map((entry) => entry.id);
  expect(new Set(ids).size).toBe(2);
  expect(log(twice).map((entry) => entry.id)).toEqual(ids);
  expect(log(twice, '2')[0].id).not.toBe(ids[0]);
});

it('keeps one id for a condition that lasts several days', () => {
  const blocked = [event('repair_blocked', 'Repair blocked for u1')];
  expect(log(blocked, '2')[0].id).toBe(log(blocked, '1')[0].id);
});

it('keeps one line for the repairs of a unit that wait, whatever their number', () => {
  const wait = (count: number, unitId = 'u1') => [
    {
      ...event('repair_blocked', `${count} wait`),
      data: { unitId, ticketCount: count },
    },
  ];
  expect(log(wait(3), '2')[0].id).toBe(log(wait(5), '1')[0].id);
  expect(log(wait(3, 'u2'))[0].id).not.toBe(log(wait(3))[0].id);
});

it('logs a unit whose repairs wait once, but every missed loan payment', () => {
  const blocked = event('repair_blocked', 'Repair blocked for u1');
  const missed = event('loan_missed', 'Missed a loan payment of 5,000 C-bills');
  const entries = log([blocked, blocked, missed, missed]);
  expect(entries.map(({ message }) => message)).toEqual([
    blocked.description,
    missed.description,
    missed.description,
  ]);
  expect(new Set(entries.map(({ id }) => id)).size).toBe(3);
});

it('calls a unit by its name', () => {
  const messages: string[] = [];
  appendDayEventActivityEntries(
    ({ message }) => messages.push(message),
    [
      {
        ...event('repair_completed', 'Repair completed for u1'),
        data: { unitId: 'u1' },
      },
    ],
    {
      campaignId: 'c1',
      campaignDay: 1,
      dayId: '1',
      timestamp: '2026-01-01T00:00:00.000Z',
    },
    [{ unitId: 'u1', unitName: 'Atlas AS7-D' }],
  );
  expect(messages).toEqual(['Repair completed for Atlas AS7-D']);
});
