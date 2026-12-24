/**
 * Contract Market Panel
 *
 * The Contract Market surface (CP2b — `add-campaign-command-ui`,
 * design D5). Renders the current contract-market offers — one row per
 * offer showing employer, pay, salvage share, and duration — with
 * accept / decline actions per offer.
 *
 * The panel owns NO mutation: accept / decline are callbacks the page
 * wires to `campaignCommandActions.acceptContractOffer` /
 * `declineContractOffer`.
 *
 * @module components/campaign/command/ContractMarketPanel
 */

import React from 'react';

import type { IContract } from '@/types/campaign/Mission';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, EmptyState } from '@/components/ui';
import {
  contractSalvageShare,
  contractTermFacts,
} from '@/pages-modules/gameplay/campaigns/missionContractDisplay';
import { contractInertReason } from '@/types/campaign/ContractLifecycleRules';

// =============================================================================
// Duration Helper
// =============================================================================

/**
 * Derive a human-readable contract duration from its start / end dates.
 * Falls back to "Unspecified" when either date is missing.
 *
 * @param contract - the contract offer
 */
function formatDuration(contract: IContract): string {
  if (!contract.startDate || !contract.endDate) return 'Unspecified';
  const start = new Date(contract.startDate).getTime();
  const end = new Date(contract.endDate).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    return 'Unspecified';
  }
  const days = Math.round((end - start) / (24 * 60 * 60 * 1000));
  return `${days} days`;
}

interface OfferCardProps {
  /** The contract-market offer for this row. */
  readonly offer: IContract;
  /** Accept callback — invoked with the offer id. */
  readonly onAccept: (offerId: string) => void;
  /** Decline callback — invoked with the offer id. */
  readonly onDecline: (offerId: string) => void;
  /** Opens the negotiation of an offer; absent where nobody can bargain. */
  readonly onNegotiate?: (offerId: string) => void;
  /** True while an action for this offer is in flight. */
  readonly isBusy: boolean;
  readonly blockedReason?: string;
}

/** One contract-market offer — its terms, with accept / decline buttons. */
export function OfferCard({
  offer,
  onAccept,
  onDecline,
  onNegotiate,
  isBusy,
  blockedReason,
}: OfferCardProps): React.ReactElement {
  // An offer this build cannot process cannot be accepted (S1b); it says why.
  const inertReason = contractInertReason(offer);
  const acceptBlockedReason =
    blockedReason ??
    (inertReason === null
      ? undefined
      : inertReason === 'newer-rules'
        ? 'This offer uses rules from a newer version of MekStation. Update to accept it.'
        : 'This offer has data this version of MekStation cannot read.');
  return (
    <CampaignRow
      title={offer.name}
      data-testid={`offer-card-${offer.id}`}
      facts={
        <>
          <CampaignFact
            icon="players"
            word="Employer"
            data-testid={`offer-employer-${offer.id}`}
          >
            {offer.employerId}
          </CampaignFact>
          <CampaignFact
            icon="money"
            word="Base pay"
            data-testid={`offer-pay-${offer.id}`}
          >
            {offer.paymentTerms.basePayment.format()}
          </CampaignFact>
          <CampaignFact
            icon="clock"
            word="Duration"
            data-testid={`offer-duration-${offer.id}`}
          >
            {formatDuration(offer)}
          </CampaignFact>
          <span data-testid={`offer-target-${offer.id}`}>
            Against: {offer.targetId}
          </span>
          <span data-testid={`offer-salvage-${offer.id}`}>
            Salvage: {contractSalvageShare(offer)}
          </span>
          {contractTermFacts(offer).map(({ label, value }) => (
            <span key={label}>
              {label}: {value}
            </span>
          ))}
        </>
      }
      actions={
        <>
          {inertReason && (
            <Badge variant="amber" data-testid={`offer-inert-${offer.id}`}>
              {inertReason === 'newer-rules'
                ? 'Needs a Newer MekStation'
                : 'Unreadable Contract Data'}
            </Badge>
          )}
          {onNegotiate && offer.terms && inertReason === null && (
            <Button
              type="button"
              size="sm"
              onClick={() => onNegotiate(offer.id)}
              disabled={isBusy || !!blockedReason}
              title={blockedReason}
            >
              Negotiate
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onAccept(offer.id)}
            disabled={isBusy || !!acceptBlockedReason}
            title={acceptBlockedReason}
            data-testid={`offer-accept-${offer.id}`}
          >
            Accept
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => onDecline(offer.id)}
            disabled={isBusy || !!blockedReason}
            title={blockedReason}
            data-testid={`offer-decline-${offer.id}`}
          >
            Decline
          </Button>
        </>
      }
    />
  );
}

// =============================================================================
// Panel
// =============================================================================

export interface ContractMarketPanelProps {
  /** The visible contract-market offers (declined offers already filtered). */
  readonly offers: readonly IContract[];
  /** Accept callback — invoked with the offer id. */
  readonly onAccept: (offerId: string) => void;
  /** Decline callback — invoked with the offer id. */
  readonly onDecline: (offerId: string) => void;
  /** Opens the negotiation of an offer; absent where nobody can bargain. */
  readonly onNegotiate?: (offerId: string) => void;
  /** Offer id of an action currently in flight, if any. */
  readonly busyOfferId?: string | null;
  readonly blockedReason?: string;
  /** The campaign's options turned the market off. */
  readonly marketOff?: boolean;
}

/**
 * The Contract Market panel — an offer grid over the contract market.
 * Renders an empty state when the market has no offers this cycle
 * (design D7 — empty, not error).
 */
export function ContractMarketPanel({
  offers,
  onAccept,
  onDecline,
  onNegotiate,
  busyOfferId,
  blockedReason,
  marketOff,
}: ContractMarketPanelProps): React.ReactElement {
  if (offers.length === 0 && marketOff) {
    return (
      <EmptyState
        title="The Contract Market Is Off"
        message="Turn it on under Options, Contracts. New offers come on the first of the next month."
        data-testid="command-empty"
      />
    );
  }
  if (offers.length === 0) {
    return (
      <EmptyState
        title="No Contracts on the Market"
        message="The contract market has no offers this cycle. Advance to the next month to refresh the market."
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-3" data-testid="contract-market-grid">
      {offers.map((offer) => (
        <OfferCard
          key={offer.id}
          offer={offer}
          onAccept={onAccept}
          onDecline={onDecline}
          onNegotiate={onNegotiate}
          isBusy={busyOfferId === offer.id}
          blockedReason={blockedReason}
        />
      ))}
    </div>
  );
}
