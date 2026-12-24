/** Fatigue over real campaign days: battles, Mondays, turnover and saving. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  deserializeRosterEntry,
  serializeRosterEntry,
} from '@/lib/campaign/persistence/rosterEntry';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';

import type { ICampaignWithBattleState } from '../../processors/planBattleOutcome';

import { usePilotStore } from '../../__tests__/campaignDayStores.test-helpers';
import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
  rosterPilot,
} from '../../processors/__tests__/campaignDays.test-helpers';
import {
  outcomeFixture,
  unitDelta,
  vaultPilot,
} from '../../processors/__tests__/planBattleOutcome.scenarios';

const MONDAY = '3030-02-01T00:00:00.000Z';
const TUESDAY = '3030-02-02T00:00:00.000Z';

function campaignOn(date: string, options: object = {}): ICampaign {
  return {
    ...createCampaign('Tired', 'mercenary', {
      useRandomEvents: false,
      useTurnover: false,
      ...options,
    }),
    currentDate: new Date(date),
  };
}

/** One battle `p1` fought, waiting for the next day. */
function battle(campaign: ICampaign): ICampaignWithBattleState {
  usePilotStore.setState({ pilots: [vaultPilot('p1')] });
  return {
    ...campaign,
    pendingBattleOutcomes: [
      outcomeFixture({
        unitDeltas: [unitDelta('unit-A', { pilotRef: 'p1' })],
      }),
    ],
  };
}

const person = (overrides: Partial<ICampaignRosterEntry> = {}) =>
  makeRosterPilot('p1', overrides);

const news = (events: readonly { description: string }[]) =>
  events
    .map(({ description }) => description)
    .filter((text) => /tired|fatigued|exhausted/.test(text));

it('adds the rate once for a battle and reports the state reached', () => {
  resetCampaignDays([person({ fatigue: 3 })]);
  const start = battle(
    campaignOn(TUESDAY, { useFatigue: true, fatigueRate: 2 }),
  );
  const first = playDay(start);
  expect(rosterPilot('p1').fatigue).toBe(5);
  expect(news(first.events)).toEqual([
    'Pilot p1 is tired and in need of a break.',
  ]);

  // The same outcome queued again is not applied again.
  const again = playDay({
    ...first.campaign,
    pendingBattleOutcomes: start.pendingBattleOutcomes,
  } as ICampaignWithBattleState);
  expect(rosterPilot('p1').fatigue).toBe(5);
  expect(news(again.events)).toEqual([]);
});

it('leaves fatigue out of a battle while the option is off', () => {
  resetCampaignDays([person()]);
  const { events } = playDay(battle(campaignOn(TUESDAY)));
  expect(rosterPilot('p1').campaignMissions).toBe(1);
  expect(rosterPilot('p1')).not.toHaveProperty('fatigue');
  expect(news(events)).toEqual([]);
});

it('recovers on Monday only, 3 points without a contract, never below 0', () => {
  resetCampaignDays([
    person({ fatigue: 7 }),
    makeRosterPilot('p2', { fatigue: 2 }),
  ]);
  playDay(campaignOn(TUESDAY));
  expect(rosterPilot('p1').fatigue).toBe(7);
  playDay(campaignOn(MONDAY));
  expect(rosterPilot('p1').fatigue).toBe(4);
  expect(rosterPilot('p2').fatigue).toBe(0);
});

it.each([
  [{ useFatigue: true }, 3],
  [{}, undefined],
])('counts fatigue in a turnover check with options %p', (options, counted) => {
  resetCampaignDays([person({ fatigue: 30 })]);
  const { events } = playDay(
    campaignOn(MONDAY, {
      ...options,
      useTurnover: true,
      turnoverFixedTargetNumber: 40,
    }),
  );
  const departure = events.find(({ type }) => type === 'turnover_departure');
  const modifiers = departure?.data?.modifiers as {
    modifierId: string;
    value: number;
  }[];
  expect(modifiers.length).toBeGreaterThan(5);
  expect(
    modifiers.find(({ modifierId }) => modifierId === 'fatigue')?.value,
  ).toBe(counted);
});

it('keeps fatigue through saving and loading', () => {
  const saved = JSON.parse(
    JSON.stringify(serializeRosterEntry(person({ fatigue: 6 }))),
  );
  expect(deserializeRosterEntry(saved).fatigue).toBe(6);
});
