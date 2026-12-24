/** Loading a saved preset file into the loaded campaign's options. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { importPreset } from '@/lib/campaign/presetService';
import { withPartLimits } from '@/types/campaign/options/partLimits';
import {
  priceGroup,
  type IPriceCell,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';
import {
  campaignOptionRefusal,
  campaignOptionSections,
  campaignOptionsWith,
  campaignPresetValue,
} from '@/types/campaign/options/workingOptions';

import type { ICommandActionResult } from './campaignCommandActions';

import { optionChangeRefusal } from './campaignOptionActions';
import { priceCellOf, priceCellRefusal } from './priceGroupActions';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

const NOT_A_PRESET = 'This file is not a campaign preset.';

/**
 * The file's group prices, or why one of them is refused. Cells of a group
 * this version does not know are left out, and so are cells of a root, whose
 * values are options of their own.
 */
function presetPriceGroups(
  saved: unknown,
): { cells: Record<string, IPriceCell> } | { reason: string } {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved))
    return { reason: 'The group prices in this file are not valid.' };
  const cells: Record<string, IPriceCell> = {};
  for (const [id, cell] of Object.entries(saved)) {
    const [group = '', tech = ''] = id.split('|');
    if (!priceGroup(group)?.parent) continue;
    const reason = priceCellRefusal(group, tech as PriceTech, cell);
    if (reason) return { reason };
    const own = priceCellOf(cell as IPriceCell);
    if (own) cells[id] = own;
  }
  return { cells };
}

/**
 * Applies the file's values for the options the Options page offers, and its
 * group prices in place of the campaign's; other keys are ignored. One refused
 * value refuses the whole file, so the campaign changes all at once or not at
 * all.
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
  if (preset.priceGroups !== undefined) {
    const saved = presetPriceGroups(preset.priceGroups);
    if ('reason' in saved) return { applied: false, reason: saved.reason };
    options = { ...options, priceGroups: saved.cells };
    recognised = true;
  }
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
