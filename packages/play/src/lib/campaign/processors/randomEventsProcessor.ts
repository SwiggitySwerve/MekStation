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

/** Says that a ransom offer came in, on the day it does. */
function newRansomOffer(before: ICampaign, after: ICampaign): IDayEvent[] {
  const offer = after.prisonerRansomOffer;
  if (!offer || offer.offeredOn === before.prisonerRansomOffer?.offeredOn)
    return [];
  return [
    {
      type: 'prisoner_ransom_offer',
      description: `A ransom of ${new Money(offer.amount).format()} is offered for ${plural(offer.prisonerIds.length, 'prisoner')}. Answer it on the Personnel page.`,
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
            description: `The enemy asks ${new Money(offer.amount).format()} for ${offer.pilotIds.length} of your captured people. Answer on the Personnel page.`,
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

export function createRandomEventsProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'random-events',
    phase: DayPhase.EVENTS,
    displayName: 'Random Events',
    process(before: ICampaign, date: Date): IDayProcessorResult {
      // Prisoners have their own option and stream (processPrisonerDay).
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
      const captives = processCaptiveDay(
        prisoners.campaign,
        date,
        roster.pilots,
      );
      roster.applyPilotPatches(homecoming(captives.freed, roster.pilots));
      const campaign = captives.campaign;
      const ransom = [
        ...newRansomOffer(before, campaign),
        ...captiveEvents(captives.freed, before, campaign),
      ];
      if (campaign.options.useRandomEvents === false) {
        return {
          events: [...ransom, ...prisoners.events.map(randomEventToDay)],
          campaign,
        };
      }

      const calendar = processCalendarEvents(campaign, date);
      const dayEvents: IDayEvent[] = [
        ...ransom,
        ...prisoners.events.map(randomEventToDay),
        ...calendar.events.map(randomEventToDay),
      ];

      return { events: dayEvents, campaign: calendar.campaign };
    },
  };
}
