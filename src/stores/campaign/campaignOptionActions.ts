/** Changing one option of the loaded campaign. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { capturingForce } from '@/lib/campaign/prisoners/fate';
import {
  campaignOptionRefusal,
  campaignOptionResetRefusal,
  campaignOptionsReset,
  campaignOptionsWith,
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

/** `id` is a field of the Options page: an option's key, or one of its parts. */
export function changeCampaignOption(
  id: string,
  value: CampaignOptionValue,
): ICommandActionResult {
  const store = getCampaignStore();
  const { campaign } = store.getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const reason =
    optionChangeRefusal(campaign) ??
    campaignOptionRefusal(campaign.options, id, value);
  if (reason) return { applied: false, reason };
  store.getState().updateCampaign({
    options: campaignOptionsWith(campaign.options, id, value),
  });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}

/** The campaign's House or Clan, set under the same rule as the options. */
export function changeCampaignFaction(factionId: string): ICommandActionResult {
  const store = getCampaignStore();
  const { campaign } = store.getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const reason = optionChangeRefusal(campaign);
  if (reason) return { applied: false, reason };
  // Some older saves name their kind of force only in `factionId`, so it is
  // kept in the type before the faction takes that place.
  store.getState().updateCampaign({
    factionId,
    campaignType: capturingForce(campaign),
  });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}

/**
 * Sets the listed fields back to what a new campaign has, in one change.
 * `PRICE_GROUPS_RESET_ID` among them removes every group price.
 */
export function resetCampaignOptions(
  ids: readonly string[],
): ICommandActionResult {
  const store = getCampaignStore();
  const { campaign } = store.getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const reason =
    optionChangeRefusal(campaign) ??
    campaignOptionResetRefusal(campaign.options, ids);
  if (reason) return { applied: false, reason };
  store.getState().updateCampaign({
    options: campaignOptionsReset(campaign.options, ids),
  });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
