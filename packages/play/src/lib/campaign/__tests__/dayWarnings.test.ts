/** Which coming days are worth stopping for, one rule at a time. */
import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { dayAdvanceWarnings } from '@/lib/campaign/dayWarnings';
import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums';
import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

const stores = {
  roster: { getState: () => ({ pilots: [] }) },
  vault: { getState: () => ({ pilots: [] }) },
} as unknown as ICampaignDayStores;

const base = (over: Partial<ICampaignWithCommand> = {}): ICampaignWithCommand =>
  ({
    ...createCampaign('Gray Dawn', 'mercenary'),
    currentDate: new Date('3025-01-30T00:00:00.000Z'),
    ...over,
  }) as ICampaignWithCommand;

const contract = (dueOn: string, endDate = '3025-03-02T00:00:00.000Z') =>
  new Map([
    [
      'c',
      {
        ...createContract({
          id: 'c',
          name: 'Border Raid',
          employerId: 'Davion',
          targetId: 'Kurita',
          status: MissionStatus.ACTIVE,
          endDate,
        }),
        battles: [{ id: 'b', dueOn, offeredOn: '3025-01-27' }],
      },
    ],
  ]) as unknown as ICampaignWithCommand['missions'];

const ids = (
  campaign: ICampaignWithCommand,
  days: number,
  queuedOutcomes: readonly ICombatOutcome[] = [],
  departureFee?: Money,
) =>
  dayAdvanceWarnings(campaign, days, {
    stores,
    queuedOutcomes,
    departureFee,
  }).map(({ id }) => id);

it('warns of a battle only when its last day is among the days passing', () => {
  const campaign = base({ missions: contract('3025-02-01') });
  expect(ids(campaign, 2)).toEqual([]);
  expect(ids(campaign, 3)).toEqual(['battle-due-c']);
});

it('counts a battle whose result is waiting as fought, and says it waits', () => {
  const campaign = base({ missions: contract('3025-01-30') });
  const outcome = {
    matchId: 'm',
    contractId: 'c',
    scenarioId: 'b',
    unitDeltas: [] as ICombatOutcome['unitDeltas'],
  } as ICombatOutcome;
  expect(ids(campaign, 1, [outcome])).toEqual(['battle-results']);
});

it('warns when the contract ends with a battle still open', () => {
  const campaign = base({
    missions: contract('3025-02-05', '3025-02-01T00:00:00.000Z'),
  });
  expect(ids(campaign, 2)).toEqual([]);
  expect(ids(campaign, 3)).toEqual(['contract-ending-c']);
});

it('warns when the charges of the days are more than the balance', () => {
  const campaign = base();
  const fee = new Money(500);
  const with_ = (balance: number) => ({
    ...campaign,
    finances: { ...campaign.finances, balance: new Money(balance) },
  });
  expect(ids(with_(500), 1, [], fee)).toEqual([]);
  expect(ids(with_(499), 1, [], fee)).toEqual(['funds']);
  // Nothing falls due, so an empty account is no news.
  expect(ids(with_(-1), 1)).toEqual([]);
});

it('warns when a ransom offer would lapse at the first of the month', () => {
  const campaign = base({
    prisonerRansomOffer: {
      prisonerIds: ['p'],
      amount: 1000,
      offeredOn: '3025-01-10',
    },
  });
  // 30 and 31 January pass, then 1 February.
  expect(ids(campaign, 2)).toEqual([]);
  expect(ids(campaign, 3)).toEqual(['ransom-offer']);
});

it('warns when an open prisoner matter would lapse at the next check', () => {
  // The fortnightly check of Monday 3025-01-10 passes when that day is run.
  const campaign = base({
    currentDate: new Date('3025-01-09T00:00:00.000Z'),
    prisoners: [
      {
        id: 'p',
        name: 'Captive',
        faction: 'Kurita',
        capturedOn: '3025-01-01',
        matchId: 'm',
        contractId: 'c',
        willingToDefect: false,
      },
    ],
    prisonerCustody: {
      decision: {
        kind: 'event',
        openedOn: '3024-12-27',
        eventType: PrisonerEventType.HOLIDAY,
      },
    },
  });
  expect(ids(campaign, 1)).toEqual([]);
  expect(ids(campaign, 2)).toEqual(['prisoner-choice']);
});
