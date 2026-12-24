import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

/**
 * The options with the part limits that count. Before the parts list came,
 * campaigns and preset files saved three limits that did nothing and nobody
 * chose. Options without the mark `partLimitsCount` are such a save, so theirs
 * read as no limit. New campaigns carry the mark, and `campaignOptionsWith`
 * adds it to an older one with the first option its player changes.
 */
export function withPartLimits<T extends Partial<ICampaignOptions>>(
  options: T,
): T {
  return options.partLimitsCount
    ? options
    : {
        ...options,
        techLevel: 3,
        limitByYear: false,
        allowClanEquipment: true,
        partLimitsCount: true,
      };
}
