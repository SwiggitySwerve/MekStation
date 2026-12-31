/**
 * A co-op host's GM funds correction, committed by the live campaign host as
 * the host-only ApplyGmIntervention campaign intent (roadmap unit U92).
 *
 * The GM ledger page builds the intent from an approval and sends it on the
 * host's active campaign-sync transport; the host commits it as one
 * FundsChanged, which every viewer folds like any other.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignApplyGmInterventionIntent } from '@/types/campaign/CampaignSync';
import type {
  IGmCampaignFundsTransactionEffect,
  IGmCampaignProjectedEffect,
} from '@/types/interventions';

import { SourceIntentPrefix } from '@/types/campaign/SourceIntentIds';

import { sendCoopHostIntent } from './coopHostIntent';

/**
 * The ApplyGmIntervention intent for a GM ledger approval of `campaign`, or
 * null when the approval added no funds-transaction effect.
 *
 * `gmInterventionEvents` is the campaign's intervention list with the
 * approval's effects appended, so the approval's effects are the entries past
 * the length of `campaign.gmInterventionEvents`. The first funds-transaction
 * among them gives the summary (its public summary) and the delta (its
 * after-minus-before balance in cents, divided by 100). The intervention id is
 * the effect's own: the GM ledger control plane mints one per approval, so the
 * host's history entry and the GM's session row name the same intervention
 * (and merge into one row). The intent id is derived from it, so two approvals
 * of one canned correction are two commands while a resend of one is not; the
 * host replays only committed intents by id, so a retry after a refusal still
 * runs.
 */
export function gmFundsInterventionIntent(
  campaign: ICampaign,
  gmInterventionEvents: readonly IGmCampaignProjectedEffect[] | undefined,
): ICampaignApplyGmInterventionIntent | null {
  const effect = (gmInterventionEvents ?? [])
    .slice(campaign.gmInterventionEvents?.length ?? 0)
    .find(
      (candidate): candidate is IGmCampaignFundsTransactionEffect =>
        candidate.family === 'funds-transaction',
    );
  if (!effect) return null;
  const interventionId =
    effect.interventionId ??
    `gm-intervention-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    kind: 'ApplyGmIntervention',
    campaignId: campaign.id,
    intentId: `${SourceIntentPrefix.GmIntervention}${interventionId}`,
    payload: {
      interventionId,
      summary: effect.publicSummary,
      deltaCBills:
        (effect.after.balanceCents - effect.before.balanceCents) / 100,
    },
  };
}

/**
 * Send `intent` to the live host. It settles on the FundsChanged with the
 * intent's delta and summary, because that event carries no intent id.
 */
export function sendCoopGmIntervention(
  campaign: ICampaign,
  intent: ICampaignApplyGmInterventionIntent,
): Promise<string | null> {
  return sendCoopHostIntent(
    campaign,
    intent,
    (event) =>
      event.type === 'FundsChanged' &&
      event.payload.delta === intent.payload.deltaCBills &&
      event.payload.reason === intent.payload.summary,
  );
}
