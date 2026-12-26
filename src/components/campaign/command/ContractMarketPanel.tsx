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

import Link from 'next/link';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { CampaignRow } from '@/components/campaign/CampaignRow';
import { OfferStart } from '@/components/campaign/ContractStart';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Badge, Button, buttonClasses, EmptyState } from '@/components/ui';
import {
  contractPlanet,
  planetWords,
} from '@/lib/campaign/contracts/contractPlanet';
import {
  contractPayTotals,
  contractSalvageShare,
  contractTermFacts,
} from '@/pages-modules/gameplay/campaigns/missionContractDisplay';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { contractInertReason } from '@/types/campaign/ContractLifecycleRules';
import { plural } from '@/utils/formatting/plural';

import { OfferJourney } from './OfferJourney';
import { PlanetAirWarning } from './OfferPlanet';

/** The id the page gives the line that says why the market is held. */
const MARKET_BLOCKED_ID = 'market-blocked-reason';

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
  return plural(days, 'day');
}

interface OfferCardProps {
  /** The contract-market offer for this row. */
  readonly offer: IContract;
  /** Where the company is, and whether salvage is paid in cash. */
  readonly campaign?: ICampaign;
  /** Accept callback — invoked with the offer id. */
  readonly onAccept: (offerId: string) => void;
  /** Decline callback — invoked with the offer id. */
  readonly onDecline: (offerId: string) => void;
  /** Opens the negotiation of an offer; absent where nobody can bargain. */
  readonly onNegotiate?: (offerId: string) => void;
  /** True while an action for any offer is in flight: they run one by one. */
  readonly isBusy: boolean;
  readonly blockedReason?: string;
}

/** One named term of an offer; the same column in every row. */
function Term({
  label,
  testId,
  strong = false,
  children,
}: {
  readonly label: string;
  readonly testId?: string;
  /** The pay, which offers are compared by. */
  readonly strong?: boolean;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="min-w-0" data-testid={testId}>
      <dt className="text-text-theme-secondary text-xs">
        {label}
        <span className="sr-only">: </span>
      </dt>
      <dd
        className={`text-text-theme-primary [overflow-wrap:anywhere] ${
          strong ? 'text-base font-semibold tabular-nums' : 'text-[13px]'
        }`}
      >
        {children}
      </dd>
    </div>
  );
}

/** One contract-market offer: its terms, with decline / negotiate / accept. */
export function OfferCard({
  offer,
  campaign,
  onAccept,
  onDecline,
  onNegotiate,
  isBusy,
  blockedReason,
}: OfferCardProps): React.ReactElement {
  const { map } = useStarMap();
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const planet =
    typeof map !== 'string' && campaign
      ? contractPlanet(offer, campaign.currentDate)
      : undefined;
  // An offer this build cannot process cannot be accepted (S1b); it says why.
  const inertReason = contractInertReason(offer);
  const inertText =
    inertReason === null
      ? undefined
      : inertReason === 'newer-rules'
        ? 'This offer uses rules from a newer version of MekStation. Update to accept it.'
        : 'This offer has data this version of MekStation cannot read.';
  const acceptBlockedReason = blockedReason ?? inertText;
  const inertId = `offer-inert-why-${offer.id}`;
  // The page prints why the market is held; the row prints why an offer is inert.
  const blockedBy = blockedReason ? MARKET_BLOCKED_ID : undefined;
  return (
    <CampaignRow
      title={
        <>
          {offer.name}
          {offer.followUpOf && (
            <Badge variant="cyan" size="sm" className="ml-2">
              Follow-Up
            </Badge>
          )}
        </>
      }
      data-testid={`offer-card-${offer.id}`}
      actions={
        <>
          {inertReason && (
            <Badge variant="amber" data-testid={`offer-inert-${offer.id}`}>
              {inertReason === 'newer-rules'
                ? 'Needs a Newer MekStation'
                : 'Unreadable Contract Data'}
            </Badge>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => onDecline(offer.id)}
            disabled={isBusy || !!blockedReason}
            title={blockedReason}
            aria-describedby={blockedBy}
            data-testid={`offer-decline-${offer.id}`}
          >
            Decline
          </Button>
          {onNegotiate && offer.terms && inertReason === null && (
            <Button
              type="button"
              onClick={() => onNegotiate(offer.id)}
              disabled={isBusy || !!blockedReason}
              title={blockedReason}
              aria-describedby={blockedBy}
            >
              Negotiate
            </Button>
          )}
          <Button
            type="button"
            onClick={() => onAccept(offer.id)}
            disabled={isBusy || !!acceptBlockedReason}
            title={acceptBlockedReason}
            aria-describedby={blockedBy ?? (inertText ? inertId : undefined)}
            data-testid={`offer-accept-${offer.id}`}
          >
            Accept
          </Button>
        </>
      }
    >
      {planet && (
        <p
          className="text-text-theme-secondary mt-1 text-[13px]"
          data-testid={`offer-planet-${offer.id}`}
        >
          On {planet.name}: {planetWords(planet.conditions)}
        </p>
      )}
      {campaign && inertReason === null && (
        <>
          <OfferStart campaign={campaign} contract={offer} />
          <OfferJourney campaign={campaign} offer={offer} />
        </>
      )}
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 xl:grid-cols-[1.5fr_repeat(7,minmax(0,1fr))]">
        <Term label="Base Pay" testId={`offer-pay-${offer.id}`} strong>
          {offer.paymentTerms.basePayment.format()}
        </Term>
        {contractPayTotals(offer).map(({ label, value }) => (
          <Term key={label} label={label}>
            {value}
          </Term>
        ))}
        <Term label="Duration" testId={`offer-duration-${offer.id}`}>
          {formatDuration(offer)}
        </Term>
        <Term label="Employer" testId={`offer-employer-${offer.id}`}>
          {offer.employerId}
        </Term>
        <Term label="Against" testId={`offer-target-${offer.id}`}>
          {offer.targetId}
        </Term>
        <Term label="Salvage" testId={`offer-salvage-${offer.id}`}>
          {contractSalvageShare(offer, campaign)}
        </Term>
        {contractTermFacts(offer).map(({ label, value }) => (
          <Term key={label} label={label}>
            {value}
          </Term>
        ))}
      </dl>
      {planet && (
        <PlanetAirWarning conditions={planet.conditions} units={rosterUnits} />
      )}
      {inertText && (
        <p id={inertId} className="mt-1 text-xs text-amber-400">
          {inertText}
        </p>
      )}
    </CampaignRow>
  );
}

// =============================================================================
// Panel
// =============================================================================

export interface ContractMarketPanelProps {
  /** The visible contract-market offers (declined offers already filtered). */
  readonly offers: readonly IContract[];
  /** Where the company is, and whether salvage is paid in cash. */
  readonly campaign?: ICampaign;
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
  /** Where the empty market is filled; without it there is no link. */
  readonly campaignHref?: string;
}

/**
 * The Contract Market panel — an offer grid over the contract market.
 * Renders an empty state when the market has no offers this cycle
 * (design D7 — empty, not error).
 */
export function ContractMarketPanel({
  offers,
  campaign,
  onAccept,
  onDecline,
  onNegotiate,
  busyOfferId,
  blockedReason,
  marketOff,
  campaignHref,
}: ContractMarketPanelProps): React.ReactElement {
  if (offers.length === 0 && marketOff) {
    return (
      <EmptyState
        title="The Contract Market Is Off"
        message={
          <>
            No offers come while it is off.
            <HostOnly>
              {' '}
              Turn it on under Options, Contracts, and offers come on the first
              of the next month.
            </HostOnly>
          </>
        }
        action={
          campaignHref && (
            <HostOnly>
              <Link
                prefetch={false}
                href={`${campaignHref}/options`}
                className={buttonClasses('primary')}
              >
                Open Options
              </Link>
            </HostOnly>
          )
        }
        data-testid="command-empty"
      />
    );
  }
  if (offers.length === 0) {
    return (
      <EmptyState
        title="No Contracts on the Market"
        message={
          <>
            New offers come each month.
            <HostOnly> Advance the campaign to the next month.</HostOnly>
          </>
        }
        action={
          campaignHref && (
            <HostOnly>
              <Link
                prefetch={false}
                href={campaignHref}
                className={buttonClasses('primary')}
              >
                Go to the Dashboard
              </Link>
            </HostOnly>
          )
        }
        data-testid="command-empty"
      />
    );
  }

  return (
    <ul className="space-y-2" data-testid="contract-market-grid">
      {offers.map((offer) => (
        <OfferCard
          key={offer.id}
          offer={offer}
          campaign={campaign}
          onAccept={onAccept}
          onDecline={onDecline}
          onNegotiate={onNegotiate}
          isBusy={!!busyOfferId}
          blockedReason={blockedReason}
        />
      ))}
    </ul>
  );
}
