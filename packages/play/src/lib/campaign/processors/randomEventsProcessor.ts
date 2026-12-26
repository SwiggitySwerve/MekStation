import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRandomEvent } from '@/types/campaign/events/randomEventTypes';

import { processGrayMonday } from '@/lib/campaign/events/grayMonday';
import { processLifeEvents } from '@/lib/campaign/events/lifeEvents';
import { theatreBeds } from '@/lib/campaign/facilities/theatres';
import {
  homecoming,
  processCaptiveDay,
} from '@/lib/campaign/prisoners/captives';
import { treatPrisoners } from '@/lib/campaign/prisoners/patients';
import { processPrisonerDay } from '@/lib/campaign/prisoners/prisonerDay';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignDayStores } from '../campaignDayStores';
import type {
  IDayProcessor,
  IDayProcessorResult,
  IDayEvent,
} from '../dayPipeline';

import { DayPhase } from '../dayPipeline';

function randomEventToDay(evt: IRandomEvent): IDayEvent {
  return {
    type: `random_event_${evt.category}`,
    description: `${evt.title}: ${evt.description}`,
    severity:
      evt.severity === 'critical'
        ? 'critical'
        : evt.severity === 'major'
          ? 'warning'
          : 'info',
    data: { randomEvent: evt },
  };
}

/** Where this campaign's player answers an offer: Solo has a desk of its own. */
const answerPlace = ({ options }: ICampaign): string =>
  options.soloDayCare ? 'campaign desk' : 'Personnel page';

/** Says that a ransom offer came in, on the day it does. */
function newRansomOffer(before: ICampaign, after: ICampaign): IDayEvent[] {
  const offer = after.prisonerRansomOffer;
  if (!offer || offer.offeredOn === before.prisonerRansomOffer?.offeredOn)
    return [];
  return [
    {
      type: 'prisoner_ransom_offer',
      description: `A ransom of ${new Money(offer.amount).format()} is offered for ${plural(offer.prisonerIds.length, 'prisoner')}. Answer it on the ${answerPlace(after)}.`,
      severity: 'info',
      data: { ...offer },
    },
  ];
}

/** Says who came home and what the enemy asks for the rest, on the day. */
function captiveEvents(
  freed: readonly string[],
  before: ICampaign,
  after: ICampaign,
): IDayEvent[] {
  const offer = after.capturedRansomOffer;
  return [
    ...(freed.length
      ? [
          {
            type: 'people_freed',
            description: `${freed.length} of your people came home from captivity.`,
            severity: 'info' as const,
            data: { pilotIds: freed },
          },
        ]
      : []),
    ...(offer && offer.offeredOn !== before.capturedRansomOffer?.offeredOn
      ? [
          {
            type: 'captive_ransom_offer',
            description: `The enemy asks ${new Money(offer.amount).format()} for ${offer.pilotIds.length} of your captured people. Answer on the ${answerPlace(after)}.`,
            severity: 'info' as const,
            data: { ...offer },
          },
        ]
      : []),
  ];
}

/** Take the money the Gray Monday event reports as seized. */
function debitGrayMondayLoss(
  campaign: ICampaign,
  event: IRandomEvent,
  date: Date,
): ICampaign {
  const seizure = event.effects.find(
    (effect) => effect.type === 'financial' && effect.amount < 0,
  );
  if (seizure?.type !== 'financial') return campaign;
  return {
    ...campaign,
    finances: {
      ...campaign.finances,
      ...recordTransaction(campaign.finances, {
        id: `gray-monday-${date.toISOString().slice(0, 10)}`,
        type: TransactionType.Expense,
        amount: new Money(-seizure.amount),
        date,
        description: seizure.description,
      }),
    },
  };
}

/**
 * The events the calendar brings on a day: celebrations and Gray Monday,
 * which takes money. None of them waits for an answer.
 */
export function processCalendarEvents(
  campaign: ICampaign,
  date: Date,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  const dateStr = date.toISOString();
  const events: IRandomEvent[] =
    campaign.options.useLifeEvents !== false ? processLifeEvents(dateStr) : [];
  // Gray Monday (checks specific dates)
  const grayEvent = processGrayMonday(
    dateStr,
    campaign.options.simulateGrayMonday === true,
    campaign.finances.balance.amount,
  );
  if (!grayEvent) return { campaign, events };
  return {
    campaign: debitGrayMondayLoss(campaign, grayEvent, date),
    events: [...events, grayEvent],
  };
}

/**
 * One day for captured people on either side: a doctor's care and the events
 * of the prisoners, who of ours comes home, and the offers. Changes the roster
 * of `stores`; `freed` names who came home.
 */
export function processHeldPeople(
  before: ICampaign,
  date: Date,
  stores: Pick<ICampaignDayStores, 'roster' | 'vault'>,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IDayEvent[];
  readonly freed: readonly string[];
} {
  const roster = stores.roster.getState();
  // A doctor's work comes first, so the day counts the wounds it leaves.
  const care = before.prisoners?.length
    ? treatPrisoners(
        before,
        date,
        roster.pilots,
        buildPilotLookup(stores.vault.getState().pilots),
        theatreBeds(before, roster),
      )
    : { campaign: before, patches: new Map<string, never>() };
  if (care.patches.size) roster.applyPilotPatches(care.patches);
  const prisoners = processPrisonerDay(care.campaign, date, roster);
  const { campaign, freed } = processCaptiveDay(
    prisoners.campaign,
    date,
    roster.pilots,
  );
  roster.applyPilotPatches(homecoming(freed, roster.pilots));
  return {
    campaign,
    freed,
    events: [
      ...newRansomOffer(before, campaign),
      ...captiveEvents(freed, before, campaign),
      ...prisoners.events.map(randomEventToDay),
    ],
  };
}

export function createRandomEventsProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'random-events',
    phase: DayPhase.EVENTS,
    displayName: 'Random Events',
    process(before: ICampaign, date: Date): IDayProcessorResult {
      // Prisoners have their own option and stream (processPrisonerDay).
      const held = processHeldPeople(before, date, stores);
      if (held.campaign.options.useRandomEvents === false)
        return { events: [...held.events], campaign: held.campaign };
      const calendar = processCalendarEvents(held.campaign, date);
      return {
        events: [...held.events, ...calendar.events.map(randomEventToDay)],
        campaign: calendar.campaign,
      };
    },
  };
}
