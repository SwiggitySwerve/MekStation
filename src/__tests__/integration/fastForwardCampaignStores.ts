/** The app's own campaign, roster and pilot stores, for the headless runner. */

import type { IFastForwardCampaignStores } from '@/lib/campaign/fastForward/fastForwardCombatRunner';

import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';

export const liveCampaignStores: IFastForwardCampaignStores = {
  // `useCampaignStore` is a lazy store accessor, not a React hook.
  getCampaign: () => useCampaignStore().getState().getCampaign(),
  getRoster: () => useCampaignRosterStore.getState(),
  setRoster: (roster) => useCampaignRosterStore.setState(roster),
  getPilots: () => usePilotStore.getState().pilots,
  recordBattleUnitManifest: recordCampaignBattleUnitManifest,
};
