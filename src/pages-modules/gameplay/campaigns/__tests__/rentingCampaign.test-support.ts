import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

/** A new standard campaign with its running costs off, plus `options`. */
export function createRentingCampaign(options: object): void {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  registerBuiltinProcessors(campaignDayStores);
  campaignStore()
    .getState()
    .createCampaign('Gray Dawn', 'mercenary', {
      ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
      payForSalaries: false,
      payForMaintenance: false,
      useRoleBasedSalaries: false,
      useTurnover: false,
      useRandomEvents: false,
      ...options,
    });
}
