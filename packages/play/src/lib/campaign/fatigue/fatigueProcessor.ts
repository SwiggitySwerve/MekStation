/** The Monday recovery of fatigue; the amounts are in `fatigue.ts`. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  DayPhase,
  isMonday,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import { weeklyFatigueRecovery } from './fatigue';

/**
 * Recovers everyone who has fatigue and is not missing, whether or not the
 * option is still on (`CampaignNewDayManager.java:1017-1021`, e7adc2c).
 */
export function createFatigueProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'fatigue',
    phase: DayPhase.PERSONNEL,
    displayName: 'Fatigue Recovery',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      if (!isMonday(date)) return { campaign, events: [] };
      const recovered = weeklyFatigueRecovery(campaign);
      const patches = new Map<string, Partial<ICampaignRosterEntry>>();
      for (const entry of stores.roster.getState().pilots) {
        if (!entry.fatigue || entry.status === CampaignPilotStatus.MIA)
          continue;
        patches.set(entry.pilotId, {
          fatigue: Math.max(0, entry.fatigue - recovered),
        });
      }
      if (patches.size > 0) stores.roster.getState().applyPilotPatches(patches);
      return { campaign, events: [] };
    },
  };
}
