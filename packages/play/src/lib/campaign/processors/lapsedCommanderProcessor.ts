/** Forgets, at the end of a day, a chosen commander who can no longer command. */
import type { ICampaign } from '@/types/campaign/Campaign';

import type { ICampaignDayStores } from '../campaignDayStores';

import { withoutLapsedCommanders } from '../campaignForces';
import {
  DayPhase,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';

/** See `withoutLapsedCommanders`; runs after everything that changes people. */
export function createLapsedCommanderProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'lapsed-commanders',
    phase: DayPhase.CLEANUP,
    displayName: 'Force Commanders',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      const { units, pilots } = stores.roster.getState();
      const vault = stores.vault.getState().pilots;
      const forces = withoutLapsedCommanders(
        campaign.forces,
        {
          units,
          pilots,
          vaultPilot: (id) => vault.find((pilot) => pilot.id === id) ?? null,
        },
        date.toISOString(),
      );
      return {
        campaign:
          forces === campaign.forces ? campaign : { ...campaign, forces },
        events: [],
      };
    },
  };
}
