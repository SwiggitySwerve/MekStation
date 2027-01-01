/**
 * Stable campaign intent identity and retry replay.
 *
 * A client intent carrying an `intentId` maps to the durable command id
 * `campaign-intent:<campaignId>:<intentId>` - the identity a retry
 * reproduces - and a resend answers with the PRIOR committed events
 * rather than a second command. Reused identity over different work is
 * a typed refusal. Intents without an id offer no retry identity and
 * deliberately never dedupe.
 *
 * Free functions rather than host methods so the host file keeps its
 * modularity budget for orchestration.
 */

import { sha256 } from 'js-sha256';

import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type {
  CampaignHostCommand,
  CampaignIntentResult,
} from '@/types/campaign/CampaignSync';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SourceCommandPrefix } from '@/lib/events/journal/SourceCommandIds';
import {
  INTENT_IDENTITY_CONFLICT_REASON,
  INVALID_CAMPAIGN_INTENT,
} from '@/types/campaign/CampaignSync';

/** The answer to a reused intent identity that carries different work. */
export const INTENT_IDENTITY_CONFLICT: Extract<
  CampaignIntentResult,
  { ok: false }
> = {
  ok: false,
  code: INVALID_CAMPAIGN_INTENT,
  reason: INTENT_IDENTITY_CONFLICT_REASON,
};

/** Thrown by a commit path when a reused command id carries different work. */
export class CampaignIntentIdentityConflictError extends Error {
  constructor(public readonly commandId: string) {
    super(`Campaign intent identity conflict: ${commandId}`);
    this.name = 'CampaignIntentIdentityConflictError';
  }
}

/** The durable identity a retryable client intent maps to. */
export interface ICampaignIntentCommandIdentity {
  readonly commandId: string;
  readonly intentFingerprint: string;
  /**
   * The GM intervention an ApplyGmIntervention commits (its payload's
   * interventionId); absent for every other kind. The saved-record rewrite
   * lists it in the campaign's intervention history (roadmap unit U97).
   */
  readonly gmInterventionId?: string;
  /**
   * Where an AdvanceDay that is a journey goes; absent for every other
   * intent. The saved-record rewrite lists the journey with the days it owes.
   */
  readonly travelToSystemId?: string;
}

/**
 * The identity for an intent, or undefined when the client offered no
 * `intentId` - in which case no dedupe is possible or wanted. An
 * ApplyGmIntervention's identity also carries its intervention id, and a
 * journey's its destination.
 */
export function intentCommandIdentity(
  campaignId: string,
  intent: CampaignHostCommand,
): ICampaignIntentCommandIdentity | undefined {
  if (!intent.intentId) {
    return undefined;
  }
  return {
    commandId: `${SourceCommandPrefix.Intent}${campaignId}:${intent.intentId}`,
    intentFingerprint: sha256(canonicalizeJsonV1(intent)),
    ...(intent.kind === 'ApplyGmIntervention'
      ? { gmInterventionId: intent.payload.interventionId }
      : {}),
    ...(intent.kind === 'AdvanceDay' && intent.payload.travelToSystemId
      ? { travelToSystemId: intent.payload.travelToSystemId }
      : {}),
  };
}

/**
 * Answer a retry from the committed receipt, if one exists.
 *
 * `null` means "no prior commitment - run the command". The synchronous
 * lookup is preferred when the store offers one so the wire's existing
 * microtask timing is preserved; the durable journal answers async.
 */
export async function replayCommittedIntent(
  campaignId: string,
  eventStore: ICampaignEventStore,
  intent: CampaignHostCommand,
): Promise<CampaignIntentResult | null> {
  const identity = intentCommandIdentity(campaignId, intent);
  if (!identity) return null;
  if (eventStore.getCommandReceiptNow) {
    return replayReceipt(
      identity,
      eventStore.getCommandReceiptNow(campaignId, identity.commandId),
    );
  }
  if (!eventStore.getCommandReceipt) return null;
  const prior = await eventStore.getCommandReceipt(
    campaignId,
    identity.commandId,
  );
  return replayReceipt(identity, prior);
}

function replayReceipt(
  identity: ICampaignIntentCommandIdentity,
  prior: Awaited<
    ReturnType<NonNullable<ICampaignEventStore['getCommandReceipt']>>
  >,
): CampaignIntentResult | null {
  if (!prior) return null;
  if (prior.intentFingerprint !== identity.intentFingerprint) {
    return INTENT_IDENTITY_CONFLICT;
  }
  return { ok: true, events: prior.events };
}
