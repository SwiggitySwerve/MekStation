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

import { INTENT_IDENTITY_CONFLICT_REASON } from '@/types/campaign/CampaignSync';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { SourceIntentPrefix } from '@/types/campaign/SourceIntentIds';

import { readHostedCoopMatch } from './coopCampaignAuthTokenStore';
import {
  coopHostTransport,
  NO_LIVE_HOST,
  sendCoopHostIntent,
  type CoopHostAnswer,
} from './coopHostIntent';
import {
  forgetCorrection,
  keepCorrection,
  noteCorrections,
  unansweredCorrections,
  type IUnansweredCorrection,
} from './unansweredCorrections';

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

/** Corrections that this window has sent and still waits for. */
const underWay = new Set<string>();
export const isCorrectionUnderWay = (intentId: string): boolean =>
  underWay.has(intentId);

/** Reasons this page has for not sending a correction. */
const EARLIER_UNANSWERED = 'earlier-unanswered';
const NO_ROOM = 'no-room';

const PROBLEMS: Readonly<Record<string, string>> = {
  [NO_LIVE_HOST]:
    'The co-op host connection is unavailable, so nothing was sent. Reconnect and try again.',
  [EARLIER_UNANSWERED]:
    'Nothing was sent, because an earlier correction still has no answer. Settle that one first.',
  [NO_ROOM]:
    "Nothing was sent, because this browser's storage has no room to remember the correction until it is answered. Free some space and try again.",
  [INTENT_IDENTITY_CONFLICT_REASON]:
    'The co-op host already has another correction under this id. Check the balance before you correct it again.',
  'not-saved':
    'The co-op host could not save the correction, so nothing was changed. Try again.',
};

/** What the GM is told about a correction that was not confirmed. */
export function coopCorrectionProblem(
  answer: Exclude<CoopHostAnswer, { kind: 'accepted' }>,
): string {
  if (answer.kind === 'unconfirmed')
    return 'The co-op host has not confirmed it, so this correction may already be applied. Settle it with Send Again in the notice on this page before you make another. Once that notice is gone, it has its answer.';
  return (
    PROBLEMS[answer.reason] ??
    `GM correction was not applied by the co-op host: ${answer.reason}.`
  );
}

/**
 * Send a new correction to the live host. It is kept in the browser first, and
 * is not sent if that fails or while an earlier one has no answer: the game
 * master could be repeating that one, and only its own id can tell.
 */
export async function sendCoopGmIntervention(
  campaign: ICampaign,
  intent: ICampaignApplyGmInterventionIntent,
): Promise<CoopHostAnswer> {
  const host = coopHostTransport(campaign);
  if (!host) return { kind: 'refused', reason: NO_LIVE_HOST };
  if (unansweredCorrections(campaign.id).length > 0)
    return { kind: 'refused', reason: EARLIER_UNANSWERED };
  const { matchId, playerId } = host;
  underWay.add(intent.intentId);
  try {
    if (!keepCorrection({ matchId, playerId, intent }))
      return { kind: 'refused', reason: NO_ROOM };
    return await settled(campaign, intent, false);
  } finally {
    underWay.delete(intent.intentId);
    noteCorrections();
  }
}

/**
 * Whether `campaign`'s host here can ask about a kept correction, or why not.
 * The server takes an order only from the session's host, who sent it.
 */
export type CorrectionPlace =
  | 'here'
  | 'damaged'
  | 'another-session'
  | 'another-player';

export function correctionPlace(
  { coopSession }: ICampaign,
  { sent }: IUnansweredCorrection,
): CorrectionPlace {
  if (!sent) return 'damaged';
  const { matchId, playerId } = sent;
  if (coopSession?.mode !== 'host' || matchId !== getCoopMatchId(coopSession))
    return 'another-session';
  return (readHostedCoopMatch(matchId) ?? playerId) === playerId
    ? 'here'
    : 'another-player';
}

/**
 * Ask for the receipt of a kept correction by sending the same intent. It goes
 * out only on the connection of the host who sent it, for the same match.
 */
export async function repeatCoopGmIntervention(
  campaign: ICampaign,
  correction: IUnansweredCorrection,
): Promise<CoopHostAnswer> {
  const { campaignId, sent } = correction;
  if (
    !sent ||
    campaignId !== campaign.id ||
    correctionPlace(campaign, correction) !== 'here' ||
    coopHostTransport(campaign)?.playerId !== sent.playerId
  )
    return { kind: 'unconfirmed' };
  return settled(campaign, sent.intent, true);
}

/** Only an answer that names the intent ends it. */
async function settled(
  campaign: ICampaign,
  intent: ICampaignApplyGmInterventionIntent,
  wasSent: boolean,
): Promise<CoopHostAnswer> {
  const answer = await sendCoopHostIntent(campaign, { intent, wasSent });
  if (answer.kind !== 'unconfirmed') forgetCorrection(intent);
  return answer;
}
