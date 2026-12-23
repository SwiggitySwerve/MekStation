import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRandomEvent } from '@/types/campaign/events/randomEventTypes';

import { processGrayMonday } from '@/lib/campaign/events/grayMonday';
import { processLifeEvents } from '@/lib/campaign/events/lifeEvents';
import {
  processPrisonerEvents,
  countPrisoners,
} from '@/lib/campaign/events/prisonerEvents';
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
    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      if (campaign.options.useRandomEvents === false) {
        return { events: [], campaign };
      }

      const dateStr = date.toISOString();
      // D-10 (2026-06-09 audit, W3.4): life/prisoner event rolls draw from
      // the campaign's seeded daily stream so days are replayable.
      const random: () => number = createDailyRandom(
        campaign,
        date,
        'random-events',
      );
      const allRandomEvents: IRandomEvent[] = [];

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
        allRandomEvents.push(...processLifeEvents(entries, dateStr, random));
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

      // Prisoner events (weekly on Mondays, monthly on 1st - handled internally)
      if (campaign.options.usePrisonerEvents !== false) {
        const prisonerCount = countPrisoners(entries.map((p) => p.entry));
        allRandomEvents.push(
          ...processPrisonerEvents(prisonerCount, dateStr, random),
        );
      }

      const dayEvents: IDayEvent[] = allRandomEvents.map(randomEventToDay);

      return { events: dayEvents, campaign: updatedCampaign };
    },
  };
}
