/** The web app's stores, as the campaign day pipeline reads and writes them. */

import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';

import { quarantineUnappliedDeltas } from '@/lib/campaign/quarantineUnappliedDeltas';
import { usePilotStore } from '@/stores/usePilotStore';
import { markUnsavedPilotAwards } from '@/stores/usePilotStore.api';

import { useCampaignRosterStore } from './useCampaignRosterStore';

export const campaignDayStores: ICampaignDayStores = {
  roster: useCampaignRosterStore,
  vault: usePilotStore,
  markUnsavedPilotAwards,
  quarantineUnappliedDeltas,
};
