/**
 * Replica durable-store types (design D6, task 2.3).
 *
 * STRUCTURAL LAW: this folder records scoped delivery into local
 * `campaign-replica` journal streams only. It must never append to a
 * source `campaign` stream, never import a source-side campaign event
 * store, and never mutate a grant store. UI wiring is task 3.6;
 * transport is 3.3.
 *
 * @see openspec/changes/archive/2026-12-09-design-campaign-authority-and-sync/design.md (D6)
 * @spec openspec/specs/campaign-replication/spec.md
 */

import type { ApplyCampaignGrantDeliveryResult } from '@/lib/campaign/delivery/applyCampaignGrantDelivery';
import type { IDeliveryCursor } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

/** Journal stream type for a consuming device's scoped replica log. */
export const CAMPAIGN_REPLICA_STREAM_TYPE = 'campaign-replica' as const;

/** Injected clock. Replica production sources never read the system clock. */
export type CampaignReplicaClock = () => string;

/** Runtime link to the source. Not durable; restart defaults to disconnected. */
export type CampaignReplicaConnectionStatus = 'connected' | 'disconnected';

/** Offline mutation refusal. Distinct from `failed` so UI can say offline. */
export const REPLICA_OFFLINE_REFUSAL_REASON = 'replica-offline' as const;

/** Connected-path validation failure; never used for a mere disconnect. */
export const REPLICA_INVALID_INTENT_REASON = 'invalid-intent' as const;

/**
 * Builds the per-grant replica stream id. The hash separator is literal
 * because grant ids are opaque hex and do not contain it.
 */
export function campaignReplicaStreamId(
  campaignId: string,
  grantId: string,
): string {
  if (campaignId.trim().length === 0) {
    throw new Error('Replica stream requires a non-empty campaignId');
  }
  if (grantId.trim().length === 0 || grantId.includes('#')) {
    throw new Error('Replica stream requires a non-empty grantId without #');
  }
  return `${campaignId}#${grantId}`;
}

/**
 * The campaign and grant an item stream id names, or null for an id
 * `campaignReplicaStreamId` would not build. A grant id has no `#`, so the
 * last `#` is the only place the two can meet. When inspecting an unknown
 * copy, require a recognized grant and reject a second possible grant in
 * the campaign portion before reporting that ID.
 */
export function parseCampaignReplicaStreamId(
  streamId: string,
  recognizesGrant?: (id: string) => boolean,
): { readonly campaignId: string; readonly grantId: string } | null {
  const cut = streamId.lastIndexOf('#');
  if (cut < 0) return null;
  const campaignId = streamId.slice(0, cut);
  const grantId = streamId.slice(cut + 1);
  if (
    recognizesGrant &&
    (!recognizesGrant(grantId) ||
      campaignId.split('#').slice(1).some(recognizesGrant))
  )
    return null;
  try {
    return campaignReplicaStreamId(campaignId, grantId) === streamId
      ? { campaignId, grantId }
      : null;
  } catch {
    return null;
  }
}

/**
 * Durable journal payload for one received delivery item.
 *
 * deliveryEpochId lives here (on every row) so a restart can resume
 * from the last stored envelope without a second cursor table. The
 * field is inside the journal's canonical payload, so it is
 * digest-protected with the event. afterSequence is deliverySequence.
 */
export interface ICampaignReplicaEnvelope {
  readonly deliveryEpochId: string;
  readonly deliverySequence: number;
  readonly event: ICampaignGrantDeliveryItem['event'];
}

/**
 * The public committed battle rules a delivered grant page carried, as of
 * the replica row `throughDeliverySequence` in `deliveryEpochId`. A page
 * whose rules commit was withheld delivers no item, so this replica-owned
 * fact is how the replica learns them; `houseRules` undefined means none
 * are committed. It is never a delivered item and never on the wire.
 */
export interface ICampaignReplicaCommittedRules {
  readonly deliveryEpochId: string;
  readonly throughDeliverySequence: number;
  readonly houseRules: CampaignHouseRules | undefined;
}

/**
 * `recorded` appended a fact; `unchanged` found the replica already reading
 * these rules; `not-at-head` refused a fact that does not name the stored
 * head (a failed ingest or a stale page), so it cannot outrun its items.
 */
export type CampaignReplicaRulesRecordResult =
  | { readonly kind: 'recorded' }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'not-at-head' };

/** A stream layout's reader: the stored items and the latest valid rules fact. */
export type CampaignReplicaFold = (
  campaignId: string,
  items: readonly ICampaignGrantDeliveryItem[],
  committedRules?: ICampaignReplicaCommittedRules,
) => ICampaignAuthoritativeState;

/** Folded replica projection plus the resume cursor derived from the log. */
export interface ICampaignReplicaReadResult {
  readonly state: ICampaignAuthoritativeState;
  readonly lastDeliverySequence: number;
  readonly lastCursor: IDeliveryCursor | null;
}

/** Caller-supplied mutation intent. This module never queues or sends it. */
export interface ICampaignReplicaMutationIntent {
  readonly campaignId: string;
  readonly grantId: string;
  readonly commandId: string;
  readonly type: string;
}

/**
 * Mutation decision. `refused` is offline; `failed` is a real error;
 * `forward` means the caller may send (task 3.5/3.6 owns the wire).
 */
export type CampaignReplicaMutationResult =
  | {
      readonly kind: 'refused';
      readonly reason: typeof REPLICA_OFFLINE_REFUSAL_REASON;
    }
  | {
      readonly kind: 'failed';
      readonly reason: typeof REPLICA_INVALID_INTENT_REASON;
    }
  | {
      readonly kind: 'forward';
      readonly intent: ICampaignReplicaMutationIntent;
    };

/** Fail-closed ingest faults reuse the task-3.3 apply vocabulary. */
export type CampaignReplicaIngestFault = Extract<
  ApplyCampaignGrantDeliveryResult,
  { kind: 'gap' | 'collision' | 'foreign-epoch' }
>;

export type CampaignReplicaIngestResult =
  | {
      readonly kind: 'applied';
      readonly appended: number;
      readonly lastCursor: IDeliveryCursor;
    }
  | {
      readonly kind: 'duplicate';
      readonly lastCursor: IDeliveryCursor | null;
    }
  | CampaignReplicaIngestFault;

/** Chain walk over a replica stream using the journal's digest fields. */
export type CampaignReplicaChainVerifyResult =
  | { readonly kind: 'valid'; readonly eventCount: number }
  | {
      readonly kind: 'invalid';
      readonly reason: 'digest-mismatch' | 'chain-break' | 'revision-gap';
      readonly eventId: string;
    };

export type { IDeliveryCursor };
