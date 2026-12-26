import type { CampaignRosterBinding } from '@/lib/battle-session/preBattleSessionBuilder';
import type { IResolvedLaunchCampaign } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import type { IForce } from '@/types/force';

import { openCampaignForBattle } from '@/stores/campaign/openCampaignForBattle';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

/**
 * The roster of the campaign this launch is linked to, so roster-linked
 * slots fight as their assigned revision. The campaign is opened first if
 * another one is open; if that fails, `null` makes those slots refuse.
 */
export async function linkedCampaignRoster(
  resolved: IResolvedLaunchCampaign,
  force: IForce,
): Promise<readonly CampaignRosterBinding[] | null | undefined> {
  if (!force.assignments?.some((slot) => slot.unitId && slot.rosterUnitId))
    return undefined;
  if (resolved.conflict) return null;
  const { campaignId } = resolved;
  if (!campaignId) return undefined;
  return (await openCampaignForBattle(campaignId))
    ? useCampaignRosterStore.getState().units
    : null;
}
