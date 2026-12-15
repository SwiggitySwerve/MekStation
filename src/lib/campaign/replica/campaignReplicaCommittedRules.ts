/**
 * Replica-owned committed-rules facts.
 *
 * A grant page whose rules commit the baseline law withheld delivers no
 * item, yet its public committed rules (`page.houseRules`, chosen by
 * `campaignCommittedHouseRules`) still belong to the viewer. They are kept
 * beside the delivered items in their own `campaign-replica` stream, so the
 * item stream's rows, digests and delivery sequences never change. Each fact
 * names the stored row it stands at; the reader decides what it means.
 *
 * STRUCTURAL LAW: like the item stream, this writes only
 * `campaign-replica` rows on the consuming device.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-replication/spec.md
 */

import { z } from 'zod';

import type { ICampaignGrantReplicaApplyState } from '@/lib/campaign/delivery/applyCampaignGrantDelivery';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { DELIVERY_EPOCH_ID_PATTERN } from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';
import { campaignHouseRulesSchema } from '@/types/gameplay/HouseRules';

import type {
  CampaignReplicaRulesRecordResult,
  ICampaignReplicaCommittedRules,
} from './campaignReplicaTypes';

import { campaignReplicaStreamId } from './campaignReplicaTypes';

/** Journal event type of one rules fact. */
export const CAMPAIGN_REPLICA_RULES_EVENT_TYPE =
  'CampaignReplicaCommittedRules';

const RULES_STREAM_SUFFIX = '#committed-rules#';

/**
 * Stream id of a grant's rules facts. An item stream id ends with a grant
 * id, which never contains `#`, so an id ending in `#` never names one.
 */
export function campaignReplicaRulesStreamId(
  campaignId: string,
  grantId: string,
): string {
  return campaignReplicaStreamId(campaignId, grantId) + RULES_STREAM_SUFFIX;
}

/** The associated item key, even if only the committed rules survive. */
export function campaignReplicaItemStreamId(streamId: string): string {
  return streamId.endsWith(RULES_STREAM_SUFFIX)
    ? streamId.slice(0, -RULES_STREAM_SUFFIX.length)
    : streamId;
}

/** Durable payload: the committed-rules schema, `null` for none. */
const rulesEnvelopeSchema = z.strictObject({
  deliveryEpochId: z.string().regex(DELIVERY_EPOCH_ID_PATTERN),
  throughDeliverySequence: z.int().positive(),
  houseRules: campaignHouseRulesSchema.nullable(),
});

export type ICampaignReplicaRulesEnvelope = z.infer<typeof rulesEnvelopeSchema>;

/** The durable payload for a fact; throws on rules the schema refuses. */
export function campaignReplicaRulesEnvelope(
  fact: ICampaignReplicaCommittedRules,
): ICampaignReplicaRulesEnvelope {
  return rulesEnvelopeSchema.parse({
    deliveryEpochId: fact.deliveryEpochId,
    throughDeliverySequence: fact.throughDeliverySequence,
    houseRules: fact.houseRules ?? null,
  });
}

/** Parses a stored fact; throws so a corrupt row is never read as rules. */
export function parseCampaignReplicaRulesEnvelope(
  payload: unknown,
): ICampaignReplicaCommittedRules {
  const parsed = rulesEnvelopeSchema.parse(payload);
  return {
    deliveryEpochId: parsed.deliveryEpochId,
    throughDeliverySequence: parsed.throughDeliverySequence,
    houseRules: parsed.houseRules ?? undefined,
  };
}

/**
 * The fact that stands for the stored items: the one at the highest stored
 * row of their epoch (the later one on a tie); a fact past the stored head
 * or from another epoch stands for nothing stored.
 */
export function latestCampaignReplicaRules(
  facts: readonly ICampaignReplicaCommittedRules[],
  stored: Pick<
    ICampaignGrantReplicaApplyState,
    'deliveryEpochId' | 'lastAppliedSequence'
  >,
): ICampaignReplicaCommittedRules | undefined {
  let latest: ICampaignReplicaCommittedRules | undefined;
  for (const fact of facts) {
    if (fact.deliveryEpochId !== stored.deliveryEpochId) continue;
    if (fact.throughDeliverySequence > stored.lastAppliedSequence) continue;
    if (
      latest === undefined ||
      fact.throughDeliverySequence >= latest.throughDeliverySequence
    ) {
      latest = fact;
    }
  }
  return latest;
}

/**
 * Whether `fact` should be appended. It must stand at the stored head, so
 * it never outruns its items. It is skipped when the latest fact already
 * carries these rules and no snapshot row was stored after it (a later
 * snapshot would otherwise decide the reader's answer).
 */
export function planCampaignReplicaRulesRecord(
  stored: ICampaignGrantReplicaApplyState,
  latest: ICampaignReplicaCommittedRules | undefined,
  fact: ICampaignReplicaCommittedRules,
): CampaignReplicaRulesRecordResult['kind'] | 'append' {
  if (
    fact.deliveryEpochId !== stored.deliveryEpochId ||
    fact.throughDeliverySequence !== stored.lastAppliedSequence
  ) {
    return 'not-at-head';
  }
  if (latest === undefined) return 'append';
  if (
    canonicalizeJsonV1(latest.houseRules ?? null) !==
    canonicalizeJsonV1(fact.houseRules ?? null)
  ) {
    return 'append';
  }
  const snapshotAfter = stored.applied.some(function (item) {
    return (
      item.deliverySequence > latest.throughDeliverySequence &&
      item.event.type === 'CampaignSnapshotPublished'
    );
  });
  return snapshotAfter ? 'append' : 'unchanged';
}
