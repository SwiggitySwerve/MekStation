/**
 * The Unit Market: this month's offers, and the company's own units with what
 * each would sell for. A sale takes two steps, because the price is only known
 * once the unit has been valued and a sold unit is gone.
 */
import React from 'react';

import type { IUnitMarketOffer } from '@/types/campaign/markets/marketTypes';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignListCard } from '@/components/campaign/CampaignListCard';
import { Button, EmptyState } from '@/components/ui';
import { unitOfferPrice } from '@/lib/campaign/markets/unitMarket';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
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

const cbills = (amount: number): string => new Money(amount).format();
const quality = (grade: string): string =>
  getQualityDisplayName(grade as PartQuality);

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
  /** False while the campaign's unit market is off. */
  readonly marketOpen: boolean;
  readonly balance: number;
  readonly units: readonly IRosterUnitProjection[];
  readonly sale: IUnitSaleOffer | null;
  /** True while a purchase, a valuation or a sale runs. */
  readonly busy: boolean;
  readonly blockedReason?: string;
  readonly onBuy: (offerId: string) => void;
  readonly onAskPrice: (unitId: string) => void;
  readonly onSell: (sale: IUnitSaleOffer) => void;
  readonly onKeep: () => void;
}

const line = 'text-text-theme-secondary mt-1 text-xs';
const heading = 'text-text-theme-primary text-lg font-semibold';
const name = 'text-text-theme-primary truncate text-base font-semibold';

export function UnitMarketPanel({
  offers,
  marketOpen,
  balance,
  units,
  sale,
  busy,
  blockedReason,
  onBuy,
  onAskPrice,
  onSell,
  onKeep,
}: UnitMarketPanelProps): React.ReactElement {
  const held = busy || !!blockedReason;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="unit-market-offers">
        <h2 id="unit-market-offers" className={heading}>
          For Sale
        </h2>
        {offers.length === 0 ? (
          <EmptyState
            title="Nothing For Sale"
            message={
              marketOpen
                ? 'New offers arrive on the first day of each month.'
                : 'The unit market is off. Turn it on on the Options page.'
            }
            data-testid="command-empty"
          />
        ) : (
          offers.map((offer) => {
            const price = unitOfferPrice(offer);
            const short = price > balance;
            return (
              <CampaignListCard
                key={offer.id}
                testId={`unit-offer-${offer.id}`}
                left={
                  <>
                    <h3 className={name}>{offer.unitName}</h3>
                    <p className={line}>
                      {SELLER[offer.marketType]} | Quality:{' '}
                      {quality(offer.quality)}
                    </p>
                    <p className={line}>
                      {cbills(price)} ({offer.pricePercent}% of new) | Until{' '}
                      {offer.expirationDate}
                    </p>
                  </>
                }
                right={
                  <Button
                    size="sm"
                    disabled={held || short}
                    title={blockedReason}
                    onClick={() => onBuy(offer.id)}
                    data-testid={`buy-unit-${offer.id}`}
                  >
                    {short ? 'Too Expensive' : 'Buy'}
                  </Button>
                }
              />
            );
          })
        )}
      </section>

      <section className="space-y-3" aria-labelledby="unit-market-owned">
        <h2 id="unit-market-owned" className={heading}>
          Your Units
        </h2>
        {units.length === 0 ? (
          <EmptyState
            title="No Units"
            message="A unit you buy appears here and in the Mech Bay."
            data-testid="command-empty"
          />
        ) : (
          units.map((unit) => {
            const quote = sale?.unitId === unit.unitId ? sale : null;
            return (
              <CampaignListCard
                key={unit.unitId}
                testId={`owned-unit-${unit.unitId}`}
                left={
                  <>
                    <h3 className={name}>{unit.unitName}</h3>
                    <p className={line}>{unit.chassisVariant}</p>
                    {quote ? (
                      <div data-testid={`unit-price-${unit.unitId}`}>
                        <p className={line}>
                          {cbills(quote.newPrice)} new | Quality:{' '}
                          {quality(quote.quality)}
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
                  </>
                }
                right={
                  quote ? (
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={onKeep}
                      >
                        Keep
                      </Button>
                      <Button
                        size="sm"
                        disabled={held}
                        onClick={() => onSell(quote)}
                        data-testid={`sell-unit-${unit.unitId}`}
                      >
                        Sell For {cbills(quote.price)}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={held}
                      title={blockedReason}
                      onClick={() => onAskPrice(unit.unitId)}
                      data-testid={`price-unit-${unit.unitId}`}
                    >
                      Get Price
                    </Button>
                  )
                }
              />
            );
          })
        )}
      </section>
    </div>
  );
}
