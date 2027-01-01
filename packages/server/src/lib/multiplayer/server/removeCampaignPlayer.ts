/**
 * Remove Player, asked for from outside the campaign socket: withdrawing a
 * player's grant takes their seat in the running session as well.
 */

import { campaignStreamRef } from '@/lib/campaign/authority/campaignLaunchHead';
import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import {
  activeCampaignSessionMembership,
  listCampaignPlayerSeats,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { SourceIntentPrefix } from '@/types/campaign/SourceIntentIds';

import { commitCampaignHostIntent } from './bindCampaignSyncConnection';
import { getCampaignHostRegistry } from './CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from './campaignSessionMembershipPort';

/**
 * Removes a player from every session of the campaign that has not ended,
 * also one that is not in memory. `removed` when they are out of all of them
 * now, by this call or an earlier one; `no-seat` when they had no player seat
 * in any (the game master's is not one); `refused` when a host did not take
 * the removal or the seat is still theirs after it.
 *
 * The intent id is the same on every call for a session, so a repeat applies
 * the removal already in the record instead of recording another.
 */
export async function removeCampaignPlayer(
  campaignId: string,
  participantId: string,
): Promise<'removed' | 'no-seat' | 'refused'> {
  let outcome: 'removed' | 'no-seat' = 'no-seat';
  for (const seat of listCampaignPlayerSeats(campaignId, participantId)) {
    const entry = await getCampaignHostRegistry().getOrCreate(seat.sessionId);
    if (!entry) continue;
    outcome = 'removed';
    if (seat.revokedAt !== null) continue;
    if (readDurableStreamRebuild(campaignStreamRef(campaignId)))
      return 'refused';
    const result = await commitCampaignHostIntent(
      entry,
      {
        kind: 'RemoveParticipant',
        campaignId,
        intentId: `${SourceIntentPrefix.Removal}${participantId}-${seat.sessionId}`,
        payload: { participantId },
      },
      createCampaignSessionMembershipPort(),
    );
    // With the clock set back since they joined, the removal counts as older
    // than the seat and leaves it.
    if (
      !result.ok ||
      activeCampaignSessionMembership(campaignId, seat.sessionId, participantId)
    )
      return 'refused';
  }
  return outcome;
}
