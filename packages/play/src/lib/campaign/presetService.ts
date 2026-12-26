import {
  createDefaultCampaignOptions,
  type ICampaign,
  type ICampaignOptions,
} from '@/types/campaign/Campaign';
import {
  ALL_PRESETS,
  CampaignPreset,
  PRESET_CASUAL,
  PRESET_STANDARD,
  PRESET_FULL,
  PRESET_CUSTOM,
  type IPresetDefinition,
} from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

export function getPresetDefinition(preset: CampaignPreset): IPresetDefinition {
  switch (preset) {
    case CampaignPreset.CASUAL:
      return PRESET_CASUAL;
    case CampaignPreset.STANDARD:
      return PRESET_STANDARD;
    case CampaignPreset.FULL:
      return PRESET_FULL;
    case CampaignPreset.CUSTOM:
      return PRESET_CUSTOM;
  }
}

export function getCampaignTypeDefaults(
  type: CampaignType,
): Partial<ICampaignOptions> {
  switch (type) {
    case CampaignType.CLAN:
      return { allowClanEquipment: true, useFactionRules: true };
    case CampaignType.HOUSE_COMMAND:
      return { salaryMultiplier: 0, payForSalaries: false };
    case CampaignType.PIRATE:
      return { startingFunds: 500000, trackFactionStanding: false };
    case CampaignType.COMSTAR:
      return { techLevel: 2, allowClanEquipment: false };
    case CampaignType.MERCENARY:
    default:
      return {};
  }
}

/** In how many contract battles of a hundred a new campaign meets fighters. */
export const NEW_CAMPAIGN_AIR_SUPPORT = 10;

/** The options a new campaign starts with. */
export function applyPreset(
  preset: CampaignPreset,
  campaignType: CampaignType,
): ICampaignOptions {
  const defaults = createDefaultCampaignOptions();
  const typeDefaults = getCampaignTypeDefaults(campaignType);
  const presetDef = getPresetDefinition(preset);
  return {
    ...defaults,
    // Only new campaigns hire from the start. The defaults keep hiring off,
    // because a save without the setting reads as off.
    personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
    // The same holds for weekly contract battles.
    useAtBScenarios: true,
    // The same for units that arrive later.
    reinforcementsArriveLater: true,
    // The same for enemy fighters, which no older save had.
    enemyAirSupport: NEW_CAMPAIGN_AIR_SUPPORT,
    // The same for maintenance and the unit market, which older saves never had.
    checkMaintenance: true,
    unitMarketMethod: 'atb_monthly',
    ...typeDefaults,
    ...presetDef.overrides,
  };
}

/** The preset a campaign was made from; one that never stored it has Custom. */
export const presetOf = ({
  activePreset,
}: Pick<ICampaign, 'activePreset'>): IPresetDefinition =>
  ALL_PRESETS.find(({ id }) => id === activePreset) ?? PRESET_CUSTOM;

/** What a campaign made today from the same preset and type starts with. */
export const newCampaignOptions = (
  campaign: Pick<ICampaign, 'activePreset' | 'campaignType'>,
): ICampaignOptions =>
  applyPreset(presetOf(campaign).id, campaign.campaignType);

export function exportPreset(options: ICampaignOptions): string {
  return JSON.stringify(options, null, 2);
}

export function importPreset(json: string): Partial<ICampaignOptions> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid preset format: expected an object');
  }
  return parsed as Partial<ICampaignOptions>;
}
