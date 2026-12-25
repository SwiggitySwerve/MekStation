/**
 * The Unit Market: this month's offers, and the company's own units with what
 * each would sell for. A sale takes two steps, because the price is only known
 * once the unit has been valued and a sold unit is gone.
 */
import Link from 'next/link';
import React from 'react';

import type {
  IUnitDelivery,
  IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Button, buttonClasses, EmptyState } from '@/components/ui';
import { unitOfferPrice } from '@/lib/campaign/markets/unitMarket';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { formatCBills } from '@/types/campaign/Money';
import {
  getQualityDisplayName,
  type PartQuality,
} from '@/types/campaign/quality/PartQuality';

const SELLER: Readonly<Record<UnitMarketType, string>> = {
  [UnitMarketType.OPEN]: 'Open Market',
  [UnitMarketType.EMPLOYER]: 'Employer',
  [UnitMarketType.MERCENARY]: 'Mercenary Market',
  [UnitMarketType.FACTORY]: 'Factory',
  [UnitMarketType.BLACK_MARKET]: 'Black Market',
  [UnitMarketType.CIVILIAN]: 'Civilian Market',
};

const quality = (grade: string, reversed?: boolean): string =>
  getQualityDisplayName(grade as PartQuality, reversed);

/** A unit the player asked the price of. */
export interface IUnitSaleOffer {
  readonly unitId: string;
  readonly price: number;
  readonly newPrice: number;
  readonly quality: string;
  readonly damaged: boolean;
  readonly quirks: readonly string[];
  readonly unpriced: readonly string[];
}

export interface UnitMarketPanelProps {
  readonly offers: readonly IUnitMarketOffer[];
  /** What buying an offer charges; its listed price without this. */
  readonly priceOf?: (offer: IUnitMarketOffer) => number;
  /** The day an offer bought now would arrive; none when it joins at once. */
  readonly arrivalOf?: (offer: IUnitMarketOffer) => string | undefined;
  /** Bought units that have not arrived. */
  readonly onTheWay?: readonly IUnitDelivery[];
  /** False while the campaign's unit market is off. */
  readonly marketOpen: boolean;
  readonly balance: number;
  /** The campaign shows quality letters turned around. */
  readonly qualityNamesReversed?: boolean;
  readonly units: readonly IRosterUnitProjection[];
  readonly sale: IUnitSaleOffer | null;
  /** True while a purchase, a valuation or a sale runs. */
  readonly busy: boolean;
  readonly blockedReason?: string;
  /** Why this campaign sells no units. */
  readonly sellOffReason?: string;
  readonly onBuy: (offerId: string) => void;
  readonly onAskPrice: (unitId: string) => void;
  readonly onSell: (sale: IUnitSaleOffer) => void;
  readonly onKeep: () => void;
  /** Where days are advanced; without it the empty market has no link. */
  readonly campaignHref?: string;
}

const line = 'text-text-theme-secondary mt-1 text-xs';

/** The offers, each with its price and a Buy button. */
export function UnitOfferList({
  offers,
  priceOf = unitOfferPrice,
  arrivalOf,
  balance,
  held,
  blockedReason,
  blockedReasonId = 'market-blocked-reason',
  qualityNamesReversed,
  onBuy,
}: Pick<
  UnitMarketPanelProps,
  | 'offers'
  | 'priceOf'
  | 'arrivalOf'
  | 'balance'
  | 'blockedReason'
  | 'qualityNamesReversed'
  | 'onBuy'
> & {
  readonly held: boolean;
  /** The element that says why nothing can be bought now. */
  readonly blockedReasonId?: string;
}): React.ReactElement {
  return (
    <ul className="space-y-2">
      {offers.map((offer) => {
        const price = priceOf(offer);
        const short = price > 0 && price > balance;
        const arrives = arrivalOf?.(offer);
        const whyId = `buy-unit-why-${offer.id}`;
        return (
          <CampaignRow
            key={offer.id}
            title={offer.unitName}
            data-testid={`unit-offer-${offer.id}`}
            facts={
              <>
                <CampaignFact icon="players" word="Seller">
                  {SELLER[offer.marketType]}
                </CampaignFact>
                <span>
                  Quality: {quality(offer.quality, qualityNamesReversed)}
                </span>
                <CampaignFact icon="calendar" word="Until">
                  {offer.expirationDate}
                </CampaignFact>
                {arrives ? <span>Arrives: {arrives}</span> : null}
              </>
            }
            actions={
              <>
                <span className="text-right">
                  <span className="text-text-theme-primary block text-sm font-semibold tabular-nums">
                    {formatCBills(price)} ({offer.pricePercent}% of new)
                  </span>
                  {short && (
                    <span id={whyId} className="block text-xs text-red-400">
                      Not enough funds
                    </span>
                  )}
                </span>
                <Button
                  disabled={held || short}
                  title={blockedReason}
                  aria-describedby={
                    short ? whyId : blockedReason ? blockedReasonId : undefined
                  }
                  onClick={() => onBuy(offer.id)}
                  data-testid={`buy-unit-${offer.id}`}
                >
                  Buy
                </Button>
              </>
            }
          >
            {offer.marketType === UnitMarketType.BLACK_MARKET ? (
              <p className="mt-1 text-xs text-amber-400">
                Risk: the seller may cheat. One time in three no unit arrives,
                and all or half of the price is lost.
              </p>
            ) : null}
          </CampaignRow>
        );
      })}
    </ul>
  );
}

/** Bought units that have not arrived; nothing when there are none. */
export function UnitDeliveryList({
  deliveries,
  level,
}: {
  readonly deliveries: readonly IUnitDelivery[];
  readonly level?: 2 | 3;
}): React.ReactElement | null {
  if (deliveries.length === 0) return null;
  return (
    <CampaignPanel title="On The Way" level={level}>
      <ul className="space-y-2">
        {deliveries.map((delivery) => (
          <CampaignRow
            key={delivery.unitId}
            title={delivery.unitName}
            data-testid={`unit-delivery-${delivery.unitId}`}
            facts={
              <CampaignFact icon="calendar" word="Arrives">
                {delivery.arrivesOn}
              </CampaignFact>
            }
          />
        ))}
      </ul>
    </CampaignPanel>
  );
}

export function UnitMarketPanel({
  offers,
  priceOf = unitOfferPrice,
  arrivalOf,
  onTheWay = [],
  marketOpen,
  balance,
  units,
  sale,
  busy,
  blockedReason,
  sellOffReason,
  onBuy,
  onAskPrice,
  onSell,
  onKeep,
  campaignHref,
  qualityNamesReversed,
}: UnitMarketPanelProps): React.ReactElement {
  const held = busy || !!blockedReason;
  return (
    <div className="space-y-6">
      <CampaignPanel title="For Sale">
        {offers.length === 0 ? (
          <EmptyState
            title="Nothing For Sale"
            message={
              marketOpen ? (
                'New offers arrive on the first day of each month.'
              ) : (
                <>
                  The unit market is off.
                  <HostOnly> Turn it on in Options.</HostOnly>
                </>
              )
            }
            action={
              campaignHref && (
                <HostOnly>
                  <Link
                    prefetch={false}
                    href={marketOpen ? campaignHref : `${campaignHref}/options`}
                    className={buttonClasses('secondary')}
                  >
                    {marketOpen ? 'Go to the Dashboard' : 'Open Options'}
                  </Link>
                </HostOnly>
              )
            }
            data-testid="command-empty"
          />
        ) : (
          <UnitOfferList
            offers={offers}
            priceOf={priceOf}
            arrivalOf={arrivalOf}
            balance={balance}
            held={held}
            blockedReason={blockedReason}
            qualityNamesReversed={qualityNamesReversed}
            onBuy={onBuy}
          />
        )}
      </CampaignPanel>

      <UnitDeliveryList deliveries={onTheWay} />

      <CampaignPanel title="Your Units">
        {units.length === 0 ? (
          <EmptyState
            title="No Units"
            message="A unit you buy appears here and in the Mech Bay."
            data-testid="command-empty"
          />
        ) : (
          <ul className="space-y-2">
            {units.map((unit) => {
              const quote = sale?.unitId === unit.unitId ? sale : null;
              const offId = `sell-unit-why-${unit.unitId}`;
              const sellWhy = sellOffReason
                ? offId
                : blockedReason
                  ? 'market-blocked-reason'
                  : undefined;
              return (
                <CampaignRow
                  key={unit.unitId}
                  title={unit.unitName}
                  data-testid={`owned-unit-${unit.unitId}`}
                  facts={
                    unit.chassisVariant !== unit.unitName && (
                      <span>{unit.chassisVariant}</span>
                    )
                  }
                  actions={
                    <HostOnly>
                      {sellOffReason ? (
                        <>
                          <span
                            id={offId}
                            className="text-text-theme-secondary text-xs"
                          >
                            {sellOffReason}
                          </span>
                          <Button
                            variant="secondary"
                            disabled
                            aria-describedby={sellWhy}
                            data-testid={`price-unit-${unit.unitId}`}
                          >
                            Sell
                          </Button>
                        </>
                      ) : quote ? (
                        <>
                          <Button
                            variant="ghost"
                            disabled={busy}
                            onClick={onKeep}
                          >
                            Keep
                          </Button>
                          <Button
                            variant="danger"
                            disabled={held}
                            aria-describedby={sellWhy}
                            onClick={() => onSell(quote)}
                            data-testid={`sell-unit-${unit.unitId}`}
                          >
                            Sell For {formatCBills(quote.price)}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="secondary"
                          disabled={held}
                          title={blockedReason}
                          aria-describedby={sellWhy}
                          onClick={() => onAskPrice(unit.unitId)}
                          data-testid={`price-unit-${unit.unitId}`}
                        >
                          Get Price
                        </Button>
                      )}
                    </HostOnly>
                  }
                >
                  {quote ? (
                    <div data-testid={`unit-price-${unit.unitId}`}>
                      <p className={line}>
                        {formatCBills(quote.newPrice)} new | Quality:{' '}
                        {quality(quote.quality, qualityNamesReversed)}
                      </p>
                      {quote.quirks.length > 0 ? (
                        <p className={line}>
                          Quirks: {quote.quirks.join(', ')}.
                        </p>
                      ) : null}
                      {quote.damaged ? (
                        <p className="mt-1 text-xs text-amber-400">
                          Damaged. Repair it first to get the full used price.
                        </p>
                      ) : null}
                      {quote.unpriced.length > 0 ? (
                        <p className="mt-1 text-xs text-amber-400">
                          Nothing is paid for: {quote.unpriced.join(', ')}.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </CampaignRow>
              );
            })}
          </ul>
        )}
      </CampaignPanel>
    </div>
  );
}
