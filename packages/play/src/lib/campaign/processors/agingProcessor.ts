/**
 * Gives everyone still on the books a birth date once, and applies each
 * birthday once. `agedTo` on the roster entry records the last one applied.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  calculateAge,
  isBirthday,
} from '@/lib/campaign/events/eventProbability';
import { isRosterPilotDeparted } from '@/lib/campaign/personnel/statusRules';
import {
  birthDateOf,
  passBirthdays,
  rollBirthDate,
} from '@/lib/campaign/progression/aging';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  DayPhase,
  personnelNews,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';

export function createAgingProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'aging',
    phase: DayPhase.PERSONNEL,
    displayName: 'Aging',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      const today = date.toISOString();
      const vault = buildPilotLookup(stores.vault.getState().pilots);
      const patches = new Map<string, Partial<ICampaignRosterEntry>>();
      const events: IDayEvent[] = [];

      for (const entry of stores.roster.getState().pilots) {
        if (
          entry.status === CampaignPilotStatus.KIA ||
          isRosterPilotDeparted(entry)
        ) {
          continue;
        }
        const pilot = vault.get(entry.pilotId) ?? null;
        const known = birthDateOf(entry, pilot);
        // One stream per person, so roster order does not change anyone's age.
        const birthDate =
          known ??
          rollBirthDate(
            entry,
            pilot,
            createDailyRandom(campaign, date, `birth:${entry.pilotId}`),
            date,
          );
        const age = calculateAge(birthDate, today);
        // A birthday already known and falling on the first day still counts.
        const agedTo =
          entry.agedTo ?? (known && isBirthday(known, today) ? age - 1 : age);
        const { patch, news } = passBirthdays(
          entry,
          agedTo,
          age,
          campaign.options.useAgingEffects === true,
        );
        if (!known || entry.agedTo === undefined || age > agedTo) {
          patches.set(entry.pilotId, {
            ...patch,
            ...(known ? {} : { birthDate: String(birthDate) }),
            agedTo: Math.max(age, agedTo),
          });
        }
        events.push(...news.map((text) => personnelNews(entry.pilotId, text)));
      }

      if (patches.size > 0) stores.roster.getState().applyPilotPatches(patches);
      return { campaign, events };
    },
  };
}
