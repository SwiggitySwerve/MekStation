import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { experiencePatches } from '@/lib/campaign/coop/coopBattleResult';

import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * Give a guest's roster the experience a recorded battle earned; the shared
 * ledger the rest of the page folds has none in it. Any other event changes
 * nothing. The host's page reopens its own saved record instead.
 */
export function applyBattleExperience(event: ICampaignEvent): void {
  if (event.type !== 'BattleResultRecorded') return;
  const roster = useCampaignRosterStore.getState();
  if (roster.campaignId !== event.campaignId) return;
  roster.applyPilotPatches(experiencePatches(event.payload));
}
