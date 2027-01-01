/**
 * Co-op Campaign Play — runtime proposal validation.
 *
 * A Zod schema that rejects a malformed `IGuestProposal`
 * at the server boundary BEFORE it reaches the `CampaignMatchHost`
 * arbitration step. The analogue for proposals of
 * `campaignSyncSchemas.parseCampaignIntent` — the host trusts a parsed
 * proposal's *shape* and only re-checks the wrapped intent against
 * authoritative state.
 *
 * A proposal's wrapped `intent` is validated with the campaign sync's own
 * `CampaignIntentSchema`, so a structurally-invalid intent fails the
 * proposal parse — there is one boundary, not two.
 */

import { z } from 'zod';

import type { IGuestProposal } from './CoopCampaign';

import { CampaignIntentSchema } from './campaignSyncSchemas';
import { isSourceIntentId } from './SourceIntentIds';

/**
 * The schema for an `IGuestProposal`. The wrapped `intent` reuses the
 * `CampaignIntentSchema` discriminated union, so a malformed intent
 * fails the whole proposal parse — the proposal boundary is the single
 * boundary for both shapes. So does an id of the source's own orders: under
 * it, the proposal would keep the source's order from committing later.
 */
const GuestProposalSchema = z.object({
  proposalId: z.string().min(1),
  campaignId: z.string().min(1),
  proposingPlayerId: z.string().min(1),
  ts: z.string().min(1),
  intent: CampaignIntentSchema.refine(
    ({ intentId }) => !isSourceIntentId(intentId),
  ),
});

/**
 * Parse an untrusted candidate into a typed `IGuestProposal`, or `null`
 * when it is malformed. The `CampaignMatchHost` GM surface calls this as
 * its malformed-check step — a `null` result is a malformed proposal the
 * host rejects without touching authoritative state.
 */
export function parseGuestProposal(candidate: unknown): IGuestProposal | null {
  const result = GuestProposalSchema.safeParse(candidate);
  return result.success ? (result.data as IGuestProposal) : null;
}
