/**
 * Applies every finished battle still waiting on the live campaign, through
 * the store's own apply. A battle's damage is on the record only after that,
 * so a launch that skips it would start the units from before the battle.
 * Throws when one cannot be applied; it stays queued with its error.
 */
import { CAMPAIGN_LEFT, whileOpen } from './campaignVisit';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export async function settleQueuedBattles(): Promise<void> {
  const store = getCampaignStore();
  const isHere = whileOpen();
  for (const { matchId } of store.getState().pendingBattleOutcomes) {
    const applied = await store.getState().retryOutcomeApplication(matchId);
    // The rest of this queue and any refusal belong to the visit that began it.
    if (!isHere()) throw new Error(CAMPAIGN_LEFT);
    if (applied) continue;
    const { reviewReady, outcomeApplyErrors } = store.getState();
    if (!reviewReady(matchId)) continue;
    throw new Error(
      `The last battle's results could not be recorded on the campaign. ${outcomeApplyErrors[matchId] ?? 'Open its review and try again.'}`,
    );
  }
}
