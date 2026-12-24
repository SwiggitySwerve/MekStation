/**
 * Coming days run without happening: the ordinary day pipeline over copies of
 * the roster and the pilot vault. The live stores and the campaign passed in
 * are left as they are, and nothing is saved or requested.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import type { ICampaignDayStores } from './campaignDayStores';

import {
  DayPipelineRegistry,
  describeDayProcessorFailure,
  type IDayPipelineCompleted,
} from './dayPipeline';
import { builtinProcessors } from './processors/processorRegistration';

export interface IDayRehearsal {
  /** The campaign the last day would leave. */
  readonly campaign: ICampaign;
  readonly days: readonly IDayPipelineCompleted[];
  readonly rosterBefore: readonly ICampaignRosterEntry[];
  readonly rosterAfter: readonly ICampaignRosterEntry[];
}

/** Stores that start as `live` is now and keep every write to themselves. */
function copiedStores(live: ICampaignDayStores): ICampaignDayStores {
  let rosterPilots = live.roster.getState().pilots;
  const { units } = live.roster.getState();
  const vault = live.vault.getState();
  let vaultPilots = vault.pilots;
  return {
    roster: {
      getState: () => ({
        pilots: rosterPilots,
        units,
        applyPilotPatches: (patches) => {
          rosterPilots = rosterPilots.map((pilot) => ({
            ...pilot,
            ...patches.get(pilot.pilotId),
          }));
        },
      }),
    },
    vault: {
      getState: () => ({
        pilots: vaultPilots,
        vaultLoaded: vault.vaultLoaded,
        loadPilots: async () => {},
        savePilotAwards: async () => true,
      }),
      setState: (update) => {
        vaultPilots = update({ pilots: vaultPilots }).pilots;
      },
    },
    markUnsavedPilotAwards: () => {},
    quarantineUnappliedDeltas: () => {},
  };
}

/**
 * What `count` ordinary days would do to `campaign`, which carries its battle
 * queue. Every draw is seeded by campaign and date, so playing the same days
 * from the same state gives the same result. Throws when a day would fail.
 */
export function rehearseDays(
  campaign: ICampaign,
  count: number,
  live: ICampaignDayStores,
): IDayRehearsal {
  const stores = copiedStores(live);
  const pipeline = new DayPipelineRegistry();
  builtinProcessors(stores).forEach(pipeline.register);
  const days: IDayPipelineCompleted[] = [];
  let current = campaign;
  for (let index = 0; index < count; index += 1) {
    const day = pipeline.processDay(current);
    if (day.failure) throw new Error(describeDayProcessorFailure(day.failure));
    days.push(day);
    current = day.campaign;
  }
  return {
    campaign: current,
    days,
    rosterBefore: live.roster.getState().pilots,
    rosterAfter: stores.roster.getState().pilots,
  };
}
