/**
 * What a campaign tells the pilot records about the people on its roster:
 * how much experience each earned here, who a recruit is and which implants
 * and veteran's ability the campaign gave them. The body of
 * POST /api/pilots/campaign-roster; both sides read this one shape.
 */
import { z } from 'zod';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { MAX_SKILL_VALUE, MIN_SKILL_VALUE } from '@/constants/PilotConstants';
import { isSoldImplant } from '@/lib/spa/catalog/implantPrices';
import { isVeteranAbility } from '@/lib/spa/random';

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const skill = z.number().int().min(MIN_SKILL_VALUE).max(MAX_SKILL_VALUE);

/**
 * The campaign a page writes to a pilot for, and how many battle corrections
 * its copy has seen. Each one takes experience, battles and awards back, so a
 * page that has seen fewer is refused.
 */
export const pilotWriteCampaignSchema = z.object({
  campaignId: z.string().trim().min(1),
  corrections: count,
});

export type PilotWriteCampaign = z.infer<typeof pilotWriteCampaignSchema>;

export const campaignPilotRecordsSchema = z.object({
  campaignId: pilotWriteCampaignSchema.shape.campaignId,
  /** Missing from a page older than this field. */
  corrections: count.optional(),
  pilots: z
    .array(
      z.object({
        pilotId: z.string().trim().min(1),
        /** Everything earned in this campaign, spent or not. Only grows. */
        earned: count,
        /** Not spent yet; what the pilot's total gains the first time. */
        unspent: count,
        /** A recruit's skills from the offer, for a pilot without a record. */
        recruit: z
          .object({
            name: z.string().trim().min(1),
            gunnery: skill,
            piloting: skill,
          })
          .optional(),
        /** Bought in this campaign. */
        implants: z.array(z.string().refine(isSoldImplant)).optional(),
        /** Gained here by becoming a veteran. */
        veteranAbility: z.string().refine(isVeteranAbility).optional(),
      }),
    )
    .max(1000),
});

export type CampaignPilotRecords = z.infer<typeof campaignPilotRecordsSchema>;

/**
 * The records of `roster`. An entry whose counts are not whole numbers is
 * left out rather than guessed at, so its experience stays where it is.
 */
export function campaignPilotRecords(
  campaignId: string,
  roster: readonly ICampaignRosterEntry[],
): CampaignPilotRecords {
  const row = campaignPilotRecordsSchema.shape.pilots.element;
  return {
    campaignId,
    pilots: roster.flatMap((entry) => {
      const { pilotId, campaignXpEarned, xp, statblockData } = entry;
      const recruit = row.shape.recruit.safeParse(statblockData);
      const parsed = row.safeParse({
        pilotId,
        earned: campaignXpEarned,
        unspent: xp,
        recruit: recruit.success ? recruit.data : undefined,
        implants: entry.implants?.filter(isSoldImplant),
        veteranAbility:
          entry.veteranAbility && isVeteranAbility(entry.veteranAbility)
            ? entry.veteranAbility
            : undefined,
      });
      return parsed.success ? [parsed.data] : [];
    }),
  };
}
