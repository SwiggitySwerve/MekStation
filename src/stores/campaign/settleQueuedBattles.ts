/**
 * Applies every finished battle still waiting on the live campaign, through
 * the store's own apply. A battle's damage is on the record only after that,
 * so a launch that skips it would start the units from before the battle.
 * Throws when one cannot be applied; it stays queued with its error.
 */
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export async function settleQueuedBattles(): Promise<void> {
  const store = getCampaignStore();
  for (const { matchId } of store.getState().pendingBattleOutcomes) {
    if (await store.getState().retryOutcomeApplication(matchId)) continue;
    const { reviewReady, outcomeApplyErrors } = store.getState();
    if (!reviewReady(matchId)) continue;
    throw new Error(
      `The last battle's results could not be recorded on the campaign. ${outcomeApplyErrors[matchId] ?? 'Open its review and try again.'}`,
    );
  }
}
