/**
 * The day's care for the wounded and the surgery ordered for the day. The
 * rules are in `healingProcessing.ts`; every roll comes from the campaign's
 * seeded stream for the day, so a repeated day gives the same result.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  DayPhase,
  personnelNews,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import { theatreBeds } from '../facilities/theatres';
import { processHealing } from '../healingProcessing';
import { asEventDataRecord } from '../utils/processorHelpers';

export function createHealingProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'healing',
    phase: DayPhase.PERSONNEL,
    displayName: 'Personnel Healing',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      const { patches, events, news } = processHealing({
        campaign,
        date,
        entries: stores.roster.getState().pilots,
        pilots: buildPilotLookup(stores.vault.getState().pilots),
        random: createDailyRandom(campaign, date, 'healing'),
        beds: theatreBeds(campaign, stores.roster.getState()),
      });
      if (patches.size > 0) stores.roster.getState().applyPilotPatches(patches);
      return {
        campaign,
        events: [
          ...events.map((event) => ({
            type: 'healing',
            description: event.returnedToActive
              ? `${event.personName} returned to active duty`
              : `${event.personName} healed ${plural(event.healedInjuries.length, 'injury', 'injuries')}`,
            severity: 'info' as const,
            data: asEventDataRecord(event),
          })),
          ...news.map(({ personId, text }) => personnelNews(personId, text)),
        ],
      };
    },
  };
}
