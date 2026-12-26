/** Changing one option of the loaded campaign. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { homeFaction, homeFactionChoices } from '@/lib/campaign/homeFaction';
import { newCampaignOptions } from '@/lib/campaign/presetService';
import { loadStarMap } from '@/lib/starmap/starMap';
import { servesFaction } from '@/types/campaign/CampaignType';
import {
  campaignOptionRefusal,
  campaignOptionResetRefusal,
  campaignOptionsReset,
  campaignOptionsWith,
  type CampaignOptionValue,
} from '@/types/campaign/options/workingOptions';

import type { ICommandActionResult } from './campaignCommandActions';

import { hostChoiceRefusal } from './hostChoiceRefusal';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Options decide what is charged and paid, so only the owner sets them. */
export function optionChangeRefusal(campaign: ICampaign): string | undefined {
  return hostChoiceRefusal(campaign, 'Only the host can change the options.');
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

/**
 * Names the House or Clan of a campaign that has none yet. It stays from then
 * on, as with one named in the wizard.
 */
export async function setHomeFaction(
  faction: string,
): Promise<ICommandActionResult> {
  const id = getCampaignStore().getState().campaign?.id;
  try {
    await loadStarMap();
  } catch {
    return {
      applied: false,
      reason: 'The list of factions could not be loaded.',
    };
  }
  const { campaign, updateCampaign } = getCampaignStore().getState();
  if (!campaign || campaign.id !== id)
    return { applied: false, reason: 'No campaign loaded' };
  const { campaignType, currentDate } = campaign;
  const isChoice = homeFactionChoices(campaignType, currentDate).some(
    ({ name }) => name === faction,
  );
  const reason =
    optionChangeRefusal(campaign) ??
    (homeFaction(campaign) !== undefined
      ? 'This campaign already serves a faction.'
      : !servesFaction(campaignType) || !isChoice
        ? 'This campaign cannot serve that faction.'
        : undefined);
  if (reason) return { applied: false, reason };
  await updateCampaign({ factionId: faction });
  // A co-op save the server refuses puts the campaign back.
  if (getCampaignStore().getState().campaign?.factionId !== faction)
    return { applied: false, reason: 'The faction could not be saved.' };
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
    options: campaignOptionsReset(
      campaign.options,
      ids,
      newCampaignOptions(campaign),
    ),
  });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
