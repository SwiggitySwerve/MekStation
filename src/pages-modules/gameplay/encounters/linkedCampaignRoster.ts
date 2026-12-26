import type { CampaignRosterBinding } from '@/lib/battle-session/preBattleSessionBuilder';
import type { IResolvedLaunchCampaign } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import type { IForce } from '@/types/force';

import { openCampaignForBattle } from '@/stores/campaign/openCampaignForBattle';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import { OpenCampaignConflict } from './openCampaignConflict';

/**
 * The roster of the campaign this launch is linked to, so roster-linked
 * slots fight as their assigned revision. The campaign is opened first if
 * another one is open; if that fails, `null` makes those slots refuse. Throws
 * when the open one has changes in a save conflict, which the player settles.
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
  if (await openCampaignForBattle(campaignId))
    return useCampaignRosterStore.getState().units;
  const { campaign } = getCampaignStore().getState();
  const { saveState, dirty } = useCampaignPersistenceStore.getState();
  if (
    campaign &&
    campaign.id !== campaignId &&
    saveState === 'conflict' &&
    dirty
  )
    throw new OpenCampaignConflict(campaign);
  return null;
}
