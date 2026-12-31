/**
 * How much longer work on each unit takes where the company is, for showing.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { useStarMap } from '@/components/campaign/useStarMap';
import { isInTransit } from '@/lib/campaign/isInTransit';
import { planetWork } from '@/lib/campaign/maintenance/planetWork';

/**
 * A function from unit id to the hours of a shift one hour of work takes: 1
 * with the option off, on a journey, with no system recorded, and until the
 * star map is there.
 */
export function usePlanetTimeFactor(
  campaign: ICampaign | null | undefined,
): (unitId: string) => number {
  const isNeeded =
    !!campaign?.options.planetAffectsRepairs &&
    !!campaign.currentSystemId &&
    !isInTransit(campaign.arrivesOn, campaign.currentDate);
  const { map } = useStarMap(isNeeded);
  return (unitId) =>
    !campaign || !isNeeded || typeof map === 'string'
      ? 1
      : planetWork(campaign, unitId, campaign.currentDate).timeFactor;
}
