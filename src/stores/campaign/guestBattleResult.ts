import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { experiencePatches } from '@/lib/campaign/coop/coopBattleResult';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * Give a guest's page what a recorded battle left: the experience at once, and
 * the rest with the saved record, which also tells a corrected battle from the
 * one it replaces. The shared ledger the page folds has neither in it. Any
 * other event changes nothing. The host's page reopens its own saved record.
 */
export function applyBattleResult(event: ICampaignEvent): void {
  if (event.type !== 'BattleResultRecorded') return;
  const roster = useCampaignRosterStore.getState();
  if (roster.campaignId !== event.campaignId) return;
  roster.applyPilotPatches(experiencePatches(event.payload));
  void useCampaignPersistenceStore.getState().loadCampaign(event.campaignId);
}
