/**
 * A co-op host's market commands, committed by the live campaign host.
 *
 * The host's Hire and Accept buttons no longer write the local store: they
 * send `HireOffer` / `AcceptContract` on the host's active campaign-sync
 * transport. The campaign host judges each against the market it holds
 * and commits `FundsChanged` + `PilotHired` or `ContractAccepted`,
 * which every viewer folds like any other event - so the result reaches the
 * host's own page through the ledger, not through a local write that could
 * disagree with it.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { IContract } from '@/types/campaign/Mission';

import { hiredPilotId } from '@/lib/campaign/markets/offerLifecycle';

import {
  NO_LIVE_HOST,
  sendCoopHostIntent,
  type CoopHostAnswer,
} from './coopHostIntent';

/**
 * One id per press, as the GM ledger's corrections are. A press that repeats
 * an order whose answer was lost sends the earlier intent instead
 * (sendCoopHostIntent), so that the authority answers with what it did. Any
 * other second hire or acceptance of an offer it refuses (`offer-consumed`).
 */
function pressIntentId(prefix: string, offerId: string): string {
  return `${prefix}-${offerId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The intent a host's Hire of `offerId` sends: the offer id, nothing else. */
function hireOfferIntent(
  campaign: Pick<ICampaign, 'id'>,
  offerId: string,
): Extract<ICampaignIntent, { kind: 'HireOffer' }> {
  return {
    kind: 'HireOffer',
    campaignId: campaign.id,
    intentId: pressIntentId('coop-hire', offerId),
    payload: { offerId },
  };
}

/**
 * The intent a host's Accept of `offer` sends. The intent schema still
 * carries the compact contract, so it names the listed offer as listed; the
 * authority uses only `contractId` and takes the name and employer from the
 * market it holds, never from this payload.
 */
function acceptContractIntent(
  campaign: Pick<ICampaign, 'id'>,
  offer: Pick<IContract, 'id' | 'name' | 'employerId'>,
): Extract<ICampaignIntent, { kind: 'AcceptContract' }> {
  return {
    kind: 'AcceptContract',
    campaignId: campaign.id,
    intentId: pressIntentId('coop-accept', offer.id),
    payload: {
      contract: {
        contractId: offer.id,
        name: offer.name,
        employerFactionId: offer.employerId,
      },
    },
  };
}

/** A Hire of `offerId`; the PilotHired of its deterministic pilot shows it. */
export function sendCoopHireOffer(
  campaign: ICampaign,
  offerId: string,
): Promise<CoopHostAnswer> {
  const pilotId = hiredPilotId(offerId);
  return sendCoopHostIntent(campaign, {
    key: offerId,
    intent: hireOfferIntent(campaign, offerId),
    isDoneBy: (event) =>
      event.type === 'PilotHired' && event.payload.pilot.pilotId === pilotId,
  });
}

/** An Accept of `offer`; the ContractAccepted of that contract shows it. */
export function sendCoopAcceptContract(
  campaign: ICampaign,
  offer: Pick<IContract, 'id' | 'name' | 'employerId'>,
): Promise<CoopHostAnswer> {
  return sendCoopHostIntent(campaign, {
    key: offer.id,
    intent: acceptContractIntent(campaign, offer),
    isDoneBy: (event) =>
      event.type === 'ContractAccepted' &&
      event.payload.contract.contractId === offer.id,
  });
}

/** Sentences for the refusals both commands can meet. */
const SHARED_REFUSAL_SENTENCES: Readonly<Record<string, string>> = {
  [NO_LIVE_HOST]:
    'The co-op host connection is unavailable. Reconnect and try again.',
  'offer-source-unavailable':
    "The campaign host can't read its market right now. Try again shortly.",
  'not-saved':
    'The campaign host could not save it, so nothing was changed. Try again.',
};

const HIRE_REFUSAL_SENTENCES: Readonly<Record<string, string>> = {
  ...SHARED_REFUSAL_SENTENCES,
  'insufficient-funds': 'The campaign cannot afford this hire.',
  'offer-not-found': "This recruit is no longer on the host's market.",
  'offer-consumed': 'This recruit has already been hired.',
  'offer-expired': 'This offer has expired.',
};

const ACCEPT_REFUSAL_SENTENCES: Readonly<Record<string, string>> = {
  ...SHARED_REFUSAL_SENTENCES,
  'offer-not-found': "This contract is no longer on the host's market.",
  'offer-consumed': 'This contract has already been accepted.',
  'offer-declined': 'This contract was declined and cannot be accepted.',
  'offer-expired': 'This contract has already ended.',
};

type NotAccepted = Exclude<CoopHostAnswer, { kind: 'accepted' }>;

/** What a co-op hire shows that was refused or not confirmed. */
export function coopHireProblem(answer: NotAccepted): string {
  if (answer.kind === 'unconfirmed')
    return 'The co-op host has not confirmed it, so this recruit may already be hired. If the offer is still listed once you are connected, press Hire again. You will not pay twice.';
  return (
    HIRE_REFUSAL_SENTENCES[answer.reason] ??
    `The co-op host did not hire this recruit: ${answer.reason}.`
  );
}

/** What a co-op acceptance shows that was refused or not confirmed. */
export function coopAcceptProblem(answer: NotAccepted): string {
  if (answer.kind === 'unconfirmed')
    return 'The co-op host has not confirmed it, so this contract may already be accepted. If the offer is still listed once you are connected, press Accept again. It cannot be signed twice.';
  return (
    ACCEPT_REFUSAL_SENTENCES[answer.reason] ??
    `The co-op host did not accept this contract: ${answer.reason}.`
  );
}
