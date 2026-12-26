/** The unit market's offers, and the question before a risky purchase. */
import React, { useState } from 'react';

import type { IUnitMarketOffer } from '@/types/campaign/markets/marketTypes';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, ConfirmDialog } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { unitOfferPrice } from '@/lib/campaign/markets/unitMarket';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { formatCBills } from '@/types/campaign/Money';
import {
  getQualityDisplayName,
  type PartQuality,
} from '@/types/campaign/quality/PartQuality';

import { isTooDear, SELLER, UnitOfferFilters } from './UnitOfferFilters';

export interface IUnitOffersProps {
  readonly offers: readonly IUnitMarketOffer[];
  /** What buying an offer charges; its listed price without this. */
  readonly priceOf?: (offer: IUnitMarketOffer) => number;
  /** The day an offer bought now would arrive; none when it joins at once. */
  readonly arrivalOf?: (offer: IUnitMarketOffer) => string | undefined;
  readonly balance: number;
  /** The campaign shows quality letters turned around. */
  readonly qualityNamesReversed?: boolean;
  readonly blockedReason?: string;
  readonly onBuy: (offerId: string) => void;
}

export const quality = (grade: string, reversed?: boolean): string =>
  getQualityDisplayName(grade as PartQuality, reversed);

/**
 * The offers, each with its price and a Buy button, under a search and filters.
 * The black market asks before it sells.
 */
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
}: IUnitOffersProps & {
  readonly held: boolean;
  /** The element that says why nothing can be bought now. */
  readonly blockedReasonId?: string;
}): React.ReactElement {
  const [risky, setRisky] = useState<IUnitMarketOffer | null>(null);
  const list = (shown: readonly IUnitMarketOffer[]) => (
    <ul className="space-y-2">
      {shown.map((offer) => {
        const price = priceOf(offer);
        const short = isTooDear(price, balance);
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
                <CampaignFact icon="calendar" word="Last day of the offer">
                  Offer Ends {formatCampaignDate(offer.expirationDate)}
                </CampaignFact>
                {arrives ? (
                  <span>Arrives {formatCampaignDate(arrives)}</span>
                ) : null}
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
                  onClick={() =>
                    offer.marketType === UnitMarketType.BLACK_MARKET
                      ? setRisky(offer)
                      : onBuy(offer.id)
                  }
                  data-testid={`buy-unit-${offer.id}`}
                >
                  Buy
                </Button>
              </>
            }
          >
            {offer.marketType === UnitMarketType.BLACK_MARKET ? (
              <p className="mt-1 text-xs text-amber-400">
                Risk: the seller may cheat and deliver nothing.
              </p>
            ) : null}
          </CampaignRow>
        );
      })}
    </ul>
  );
  return (
    <>
      <UnitOfferFilters offers={offers} priceOf={priceOf} balance={balance}>
        {list}
      </UnitOfferFilters>
      <ConfirmDialog
        isOpen={risky !== null}
        title="Buy on the Black Market?"
        confirmLabel="Buy and Take the Risk"
        confirmTestId="buy-black-market"
        confirmDisabled={held}
        onCancel={() => setRisky(null)}
        onConfirm={() => {
          if (risky) onBuy(risky.id);
          setRisky(null);
        }}
      >
        {risky && (
          <p>
            {priceOf(risky) > 0
              ? `${risky.unitName} costs ${formatCBills(priceOf(risky))}. One seller in three cheats: no unit arrives, and all or half of the price is lost.`
              : `${risky.unitName} costs nothing in this campaign. One seller in three cheats: no unit arrives.`}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
