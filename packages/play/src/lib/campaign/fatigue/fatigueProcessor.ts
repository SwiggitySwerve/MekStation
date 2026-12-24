/** The Monday recovery of fatigue; the amounts are in `fatigue.ts`. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  DayPhase,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import { fatigueAfterDays } from './fatigue';

/** The day's recovery for everyone on the roster; see `fatigueAfterDays`. */
export function createFatigueProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'fatigue',
    phase: DayPhase.PERSONNEL,
    displayName: 'Fatigue Recovery',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      const today = { ...campaign, currentDate: date };
      const patches = new Map<string, Partial<ICampaignRosterEntry>>();
      for (const entry of stores.roster.getState().pilots) {
        const { fatigue } = fatigueAfterDays(entry, today, 1);
        if (fatigue !== entry.fatigue) patches.set(entry.pilotId, { fatigue });
      }
      if (patches.size > 0) stores.roster.getState().applyPilotPatches(patches);
      return { campaign, events: [] };
    },
  };
}
