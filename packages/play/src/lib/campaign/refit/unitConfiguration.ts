/**
 * The build a campaign has recorded for a unit.
 *
 * `campaign.unitConfigurations[unitId]` is written when a refit completes
 * (`add-campaign-refit-and-prestige` design D5) or a GM correction sets it.
 * The refit editor reads it for a unit with no design reference.
 *
 * @module lib/campaign/refit/unitConfiguration
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

/**
 * The recorded configuration of a unit, or undefined when the campaign has
 * none.
 *
 * @param campaign - the campaign to read
 * @param unitId - the unit whose configuration is wanted
 */
export function resolveUnitConfiguration(
  campaign: ICampaign,
  unitId: string,
): MechBuildConfig | undefined {
  return campaign.unitConfigurations?.[unitId];
}
