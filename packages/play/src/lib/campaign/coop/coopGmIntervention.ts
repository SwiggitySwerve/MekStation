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

import { sendCoopHostIntent, type CoopHostAnswer } from './coopHostIntent';

/** What the GM is told when nobody knows whether the correction was applied. */
export const GM_CORRECTION_UNCONFIRMED =
  "The co-op host's answer did not arrive, so this correction may already be applied. Check the balance once you are connected. If it has not changed, approve the same correction again. It will not be applied twice.";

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
 * Send `intent` to the live host. Only the host's ack accepts it: a
 * FundsChanged with its delta and summary names no intent, and an equal
 * correction makes the same one. Two approvals of one correction are the same
 * order only while the first has no answer and has not shown in the ledger.
 */
export function sendCoopGmIntervention(
  campaign: ICampaign,
  intent: ICampaignApplyGmInterventionIntent,
): Promise<CoopHostAnswer> {
  const { deltaCBills, summary } = intent.payload;
  return sendCoopHostIntent(campaign, {
    key: `${deltaCBills} ${summary}`,
    intent,
    canRecur: true,
    isDoneBy: (event) =>
      event.type === 'FundsChanged' &&
      event.payload.delta === deltaCBills &&
      event.payload.reason === summary,
  });
}
