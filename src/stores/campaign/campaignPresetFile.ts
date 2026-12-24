/** Loading a saved preset file into the loaded campaign's options. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { importPreset } from '@/lib/campaign/presetService';
import { withPartLimits } from '@/types/campaign/options/partLimits';
import {
  campaignOptionRefusal,
  campaignOptionSections,
  campaignOptionsWith,
  campaignPresetValue,
} from '@/types/campaign/options/workingOptions';

import type { ICommandActionResult } from './campaignCommandActions';

import { optionChangeRefusal } from './campaignOptionActions';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

const NOT_A_PRESET = 'This file is not a campaign preset.';

/**
 * Applies the file's values for the options the Options page offers; other
 * keys are ignored. One refused value refuses the whole file, so the campaign
 * changes all at once or not at all.
 */
export function loadCampaignPresetFile(text: string): ICommandActionResult {
  const store = getCampaignStore();
  const { campaign } = store.getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded.' };
  const locked = optionChangeRefusal(campaign);
  if (locked) return { applied: false, reason: locked };

  let preset: Partial<ICampaignOptions>;
  try {
    preset = importPreset(text);
    // A saved file holds every option; one written by hand means what it says.
    if (
      'techLevel' in preset &&
      'limitByYear' in preset &&
      'allowClanEquipment' in preset
    )
      preset = withPartLimits(preset);
  } catch {
    return { applied: false, reason: NOT_A_PRESET };
  }

  let options: ICampaignOptions = campaign.options;
  let recognised = false;
  // Turning one option on can bring others into view, so look again after
  // every change until the file has nothing more to say.
  for (let changed = true; changed; ) {
    changed = false;
    const fields = campaignOptionSections(options).flatMap((s) => s.fields);
    for (const { id, value } of fields) {
      const next = campaignPresetValue(preset, id);
      if (next === undefined) continue;
      recognised = true;
      if (next === value) continue;
      const reason = campaignOptionRefusal(options, id, next);
      if (reason) return { applied: false, reason };
      options = campaignOptionsWith(options, id, next);
      changed = true;
      break;
    }
  }
  if (!recognised) return { applied: false, reason: NOT_A_PRESET };

  store.getState().updateCampaign({ options });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
