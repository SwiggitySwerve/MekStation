import type { ICampaignCommandBatchInput } from '@/lib/campaign/sync/ICampaignEventStore';
/**
 * Derive a command batch from the verified source projection and compare
 * the post-append projection before a caller can acknowledge the command.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';

import type { CampaignCommandResult } from './campaignCommandPipeline';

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
