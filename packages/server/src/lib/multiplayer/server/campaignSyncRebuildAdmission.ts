/**
 * LIVE campaign-stream rebuild admission.
 *
 * Mirrors `refuseDuringHistoryRebuild` on the combat host: a synchronous
 * read of the durable rebuild state, a typed Error, and no queue. The
 * three mutating campaign arms (CampaignProposal, CampaignDecision,
 * CampaignHostIntent) consult this before dispatch so a command cannot
 * commit into the history a correction is replacing.
 *
 * CampaignGmArbiter.commitProposal is private and reachable only through
 * submitProposal and decide, both under those arms, so gating them is
 * the whole LIVE door.
 */

import type { StreamRebuildRefusal } from '@/lib/events/journal/EventHistoryCommandAdmission';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { campaignStreamRef } from '@/lib/campaign/authority/campaignLaunchHead';
import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import { nowIso } from '@/types/multiplayer/Protocol';

/** Typed PROJECTION_REBUILDING Error naming the active head. */
function campaignRebuildErrorFrame(
  matchId: string,
  rebuilding: StreamRebuildRefusal,
  correlationId?: string,
): Extract<IServerMessage, { kind: 'Error' }> {
  // HTTP emits this pair as activeHead; the socket Error carries it as both
  // conflictHead (Protocol) and activeHead. Only these two fields of the
  // head go on the wire.
  const { branchId, revision } = rebuilding.activeHead;
  const head = { branchId, revision };
  return {
    kind: 'Error',
    matchId,
    ts: nowIso(),
    code: rebuilding.code,
    reason: rebuilding.action,
    ...(correlationId !== undefined ? { intentId: correlationId } : {}),
    conflictHead: head,
    activeHead: head,
    recoveryAction: rebuilding.action,
  };
}

/**
 * Sends that refusal when the campaign stream is being rebuilt. A store with no
 * lease table answers null.
 */
export function refusedWhileCampaignRebuilding(
  campaignId: string,
  matchId: string,
  send: (message: IServerMessage) => void,
  correlationId?: string,
): boolean {
  const rebuilding = readDurableStreamRebuild(campaignStreamRef(campaignId));
  if (rebuilding === null) return false;
  send(campaignRebuildErrorFrame(matchId, rebuilding, correlationId));
  return true;
}
