/** Changing one option of the loaded campaign. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  campaignOptionRefusal,
  type CampaignOptionValue,
} from '@/types/campaign/options/workingOptions';

import type { ICommandActionResult } from './campaignCommandActions';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Options decide what is charged and paid, so only the owner sets them. */
export function optionChangeRefusal(campaign: ICampaign): string | undefined {
  if (campaign.coopSession?.mode === 'guest')
    return 'Only the host can change the options.';
  return getCampaignStore().getState().dayAdvanceInFlight
    ? 'Wait for the campaign clock to finish advancing.'
    : undefined;
}

export function changeCampaignOption(
  key: keyof ICampaignOptions,
  value: CampaignOptionValue,
): ICommandActionResult {
  const store = getCampaignStore();
  const { campaign } = store.getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const reason =
    optionChangeRefusal(campaign) ??
    campaignOptionRefusal(campaign.options, key, value);
  if (reason) return { applied: false, reason };
  store
    .getState()
    .updateCampaign({ options: { ...campaign.options, [key]: value } });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
