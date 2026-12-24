import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRandomEvent } from '@/types/campaign/events/randomEventTypes';

import { processGrayMonday } from '@/lib/campaign/events/grayMonday';
import { processLifeEvents } from '@/lib/campaign/events/lifeEvents';
import {
  homecoming,
  processCaptiveDay,
} from '@/lib/campaign/prisoners/captives';
import { processPrisonerDay } from '@/lib/campaign/prisoners/prisonerDay';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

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
      description: `A ransom of ${new Money(offer.amount).format()} is offered for ${offer.prisonerIds.length} prisoner(s). Answer it on the Personnel page.`,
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
      const prisoners = processPrisonerDay(before, date, roster.pilots);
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

      const dateStr = date.toISOString();
      // D-10 (2026-06-09 audit, W3.4): life event rolls draw from
      // the campaign's seeded daily stream so days are replayable.
      const random: () => number = createDailyRandom(
        campaign,
        date,
        'random-events',
      );
      const allRandomEvents: IRandomEvent[] = [...prisoners.events];

      // Read entries directly from roster store (canonical source per PR4
      // of `wire-iperson-hard-cutover`). NPC entries whose pilotId has no
      // vault counterpart resolve to null.
      const rosterEntries = stores.roster.getState().pilots;
      const vault = stores.vault.getState().pilots;
      const pilotsByPilotId = buildPilotLookup(vault);
      const entries = rosterEntries.map((entry) => ({
        entry,
        pilot: pilotsByPilotId.get(entry.pilotId) ?? null,
      }));

      // Life events (daily)
      if (campaign.options.useLifeEvents !== false) {
        allRandomEvents.push(...processLifeEvents(dateStr));
      }

      // Gray Monday (daily - checks specific dates)
      const grayEvent = processGrayMonday(
        dateStr,
        campaign.options.simulateGrayMonday === true,
        campaign.finances.balance.amount,
      );
      let updatedCampaign = campaign;
      if (grayEvent) {
        allRandomEvents.push(grayEvent);
        updatedCampaign = debitGrayMondayLoss(campaign, grayEvent, date);
      }

      const dayEvents: IDayEvent[] = [
        ...ransom,
        ...allRandomEvents.map(randomEventToDay),
      ];

      return { events: dayEvents, campaign: updatedCampaign };
    },
  };
}
