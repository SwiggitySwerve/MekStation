import { sha256 } from 'js-sha256';

import type { ICampaignCommandBatchInput } from '@/lib/campaign/sync/ICampaignEventStore';
/**
 * Derive a command batch from the verified source projection and compare
 * the post-append projection before a caller can acknowledge the command.
 */
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';

import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';

import type { CampaignCommandResult } from './campaignCommandPipeline';

/**
 * What a command asks for. The intent id is left out: a retry may mint a
 * new one.
 */
export function campaignWorkFingerprint({
  kind,
  payload,
}: ICampaignIntent): string {
  return sha256(canonicalizeJsonV1({ kind, payload }));
}

export function prepareCampaignCommand(
  prior: ICampaignAuthoritativeState,
  {
    campaignId,
    commandId,
  }: { readonly campaignId: string; readonly commandId: string },
  events: readonly ICampaignEvent[],
): Pick<
  ICampaignCommandBatchInput,
  'commandId' | 'events' | 'expectedPostStateDigest'
> & { readonly campaignId: string } {
  const expected = events.reduce(applyCampaignEvent, prior);
  return {
    campaignId,
    commandId,
    events,
    expectedPostStateDigest: computeCampaignStateDigest(expected),
  };
}

export function checkCampaignCommandProjection(
  projected: ICampaignAuthoritativeState,
  events: readonly ICampaignEvent[],
  expectedDigest: string,
): Extract<CampaignCommandResult, { kind: 'committed' | 'divergent' }> {
  const actualDigest = computeCampaignStateDigest(projected);
  if (actualDigest !== expectedDigest)
    return { kind: 'divergent', expectedDigest, actualDigest } as const;
  return { kind: 'committed', events, state: projected } as const;
}
