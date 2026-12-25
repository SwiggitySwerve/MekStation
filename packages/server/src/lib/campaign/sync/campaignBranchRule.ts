/**
 * A command that names a branch must name the stream's current effective one.
 *
 * The journal stores any non-empty branch id, so this rule is the only
 * refusal of an arbitrary one. Only an activation through the branches leaf
 * moves the branch a stream accepts.
 */

import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';

import { readActiveBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';

/** The stream type every campaign journal record carries. */
export const CAMPAIGN_STREAM_TYPE = 'campaign';

/** The stream a campaign's authoritative history lives on. */
export function campaignStreamRef(campaignId: string): IEventHistoryStreamRef {
  return { streamType: CAMPAIGN_STREAM_TYPE, streamId: campaignId };
}

/**
 * A command named a branch that is not the stream's effective one.
 *
 * Typed rather than a bare Error because the campaign refusal vocabulary
 * already carries `STALE_BRANCH`, and a client handling it should not
 * have to parse a message to know what happened.
 */
export class CampaignStaleBranchError extends Error {
  public override readonly name = 'CampaignStaleBranchError';
  public readonly code = 'STALE_BRANCH';
  public constructor(
    public readonly campaignId: string,
    public readonly requestedBranchId: string,
    public readonly effectiveBranchId: string,
  ) {
    super(
      `Campaign ${campaignId} is answering from branch '${effectiveBranchId}', not '${requestedBranchId}'`,
    );
  }
}

/**
 * The branch a campaign's next command lands on.
 *
 * `branches` ABSENT is the production shape today: without a way to read
 * the effective head, the answer is genesis, which is exactly where every
 * campaign wrote before branches existed - so adopting this rule changed
 * nothing observable until someone hands a store in.
 *
 * A caller that NAMES a branch is checked; one that names nothing gets
 * whatever is effective. Naming is how a rewind-aware caller says which
 * history it believes it is writing to, and being refused is how it finds
 * out that belief is stale.
 */
export function resolveCampaignBranchId(
  campaignId: string,
  requested: string | undefined,
  branches: SQLiteEventHistoryBranchStore | undefined,
): string {
  const effective =
    branches === undefined
      ? ROOT_EVENT_BRANCH_ID
      : readActiveBranchHead(branches, campaignStreamRef(campaignId), 0)
          .branchId;
  if (requested !== undefined && requested !== effective) {
    throw new CampaignStaleBranchError(campaignId, requested, effective);
  }
  return effective;
}
