/** @spec openspec/specs/encounter-system/spec.md */
import type { CampaignRosterBinding } from '@/components/gameplay/pages/preBattleSessionBuilder';
import type { IForce } from '@/types/force';

import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import {
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import type { IResolvedLaunchCampaign } from './preBattleLaunchLinkage';

/**
 * The roster of the campaign this launch is linked to, so roster-linked
 * slots fight as their assigned revision. A loaded roster for another
 * campaign is never borrowed: `null` makes those slots refuse.
 */
export async function linkedCampaignRoster(
  resolved: IResolvedLaunchCampaign,
  force: IForce,
): Promise<readonly CampaignRosterBinding[] | null | undefined> {
  if (!force.assignments?.some((slot) => slot.unitId && slot.rosterUnitId))
    return undefined;
  if (resolved.conflict) return null;
  const campaignId = resolved.campaignId;
  if (!campaignId) return undefined;
  const roster = useCampaignRosterStore.getState();
  const live = getCampaignStore().getState().campaign;
  if (
    (roster.campaignId && roster.campaignId !== campaignId) ||
    (live && live.id !== campaignId)
  )
    return null;
  if (roster.campaignId === campaignId && live) return roster.units;
  // A direct encounter link can precede the campaign page's first load.
  // Use the normal campaign loader so the launch manifest has a live owner.
  if (hasUnsettledCampaignPersistence()) return null;
  installCampaignPersistenceWiring();
  if (!(await useCampaignPersistenceStore.getState().loadCampaign(campaignId)))
    return null;
  const loaded = useCampaignRosterStore.getState();
  return loaded.campaignId === campaignId &&
    getCampaignStore().getState().campaign?.id === campaignId
    ? loaded.units
    : null;
}
