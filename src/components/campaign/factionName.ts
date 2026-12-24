import { campaignFactionChoices } from '@/lib/campaign/campaignFaction';
import {
  CAMPAIGN_TYPE_DISPLAY,
  CampaignType,
  isCampaignType,
} from '@/types/campaign/CampaignType';

/**
 * A campaign's `factionId` as shown: "House Davion", "Clan Wolf", or the kind
 * of force where no House or Clan was chosen.
 */
export function campaignFactionName(factionId: string): string {
  if (isCampaignType(factionId)) return CAMPAIGN_TYPE_DISPLAY[factionId];
  if (campaignFactionChoices(CampaignType.HOUSE_COMMAND).includes(factionId))
    return `House ${factionId}`;
  if (campaignFactionChoices(CampaignType.CLAN).includes(factionId))
    return `Clan ${factionId}`;
  return factionName(factionId);
}

/** A faction id as a name: `free-worlds-league` reads "Free Worlds League". */
export function factionName(factionId: string): string {
  return factionId
    .split(/[\s_-]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
