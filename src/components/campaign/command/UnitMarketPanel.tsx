/**
 * The Unit Market: this month's offers, and the company's own units with what
 * each would sell for. A sale takes two steps, because the price is only known
 * once the unit has been valued and a sold unit is gone.
 */
import Link from 'next/link';
import React from 'react';

import type { IUnitSaleQuote } from '@/lib/finances/unitSaleValue';
import type { IUnitDelivery } from '@/types/campaign/markets/marketTypes';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Button, buttonClasses, EmptyState } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { unitOfferPrice } from '@/lib/campaign/markets/unitMarket';
import { formatCBills } from '@/types/campaign/Money';

import { type IUnitOffersProps, quality, UnitOfferList } from './UnitOfferList';

/** A unit the player asked the price of. */
export interface IUnitSaleOffer extends IUnitSaleQuote {
  readonly unitId: string;
}

export interface UnitMarketPanelProps extends IUnitOffersProps {
  /** Bought units that have not arrived. */
  readonly onTheWay?: readonly IUnitDelivery[];
  /** False while the campaign's unit market is off. */
  readonly marketOpen: boolean;
  readonly units: readonly IRosterUnitProjection[];
  readonly sale: IUnitSaleOffer | null;
  /** True while a purchase, a valuation or a sale runs. */
  readonly busy: boolean;
  /** Why this campaign sells no units. */
  readonly sellOffReason?: string;
  readonly onAskPrice: (unitId: string) => void;
  readonly onSell: (sale: IUnitSaleOffer) => void;
  readonly onKeep: () => void;
  /** Where days are advanced; without it the empty market has no link. */
  readonly campaignHref?: string;
}

const line = 'text-text-theme-secondary mt-1 text-xs';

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
                {formatCampaignDate(delivery.arrivesOn)}
              </CampaignFact>
            }
          />
        ))}
      </ul>
    </CampaignPanel>
  );
}

/** The company's units, each with its price once asked and then the sale. */
export function UnitSaleList({
  units,
  sale,
  busy,
  blockedReason,
  refusalOf,
  hostSells = false,
  qualityNamesReversed,
  onAskPrice,
  onSell,
  onKeep,
}: Pick<
  UnitMarketPanelProps,
  | 'sale'
  | 'busy'
  | 'blockedReason'
  | 'qualityNamesReversed'
  | 'onAskPrice'
  | 'onSell'
  | 'onKeep'
> & {
  readonly units: readonly Pick<
    IRosterUnitProjection,
    'unitId' | 'unitName' | 'chassisVariant'
  >[];
  /** Why this unit cannot be sold, if it cannot. */
  readonly refusalOf: (unitId: string) => string | undefined;
  /** In a shared campaign: a guest sees the units without the buttons. */
  readonly hostSells?: boolean;
}): React.ReactElement {
  const held = busy || !!blockedReason;
  return (
    <ul className="space-y-2">
      {units.map((unit) => {
        const refusal = refusalOf(unit.unitId);
        const quote = sale?.unitId === unit.unitId ? sale : null;
        const offId = `sell-unit-why-${unit.unitId}`;
        const sellWhy = refusal
          ? offId
          : blockedReason
            ? 'market-blocked-reason'
            : undefined;
        const buttons = refusal ? (
          <>
            <span id={offId} className="text-text-theme-secondary text-xs">
              {refusal}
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
            <Button variant="ghost" disabled={busy} onClick={onKeep}>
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
        );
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
            actions={hostSells ? <HostOnly>{buttons}</HostOnly> : buttons}
          >
            {quote ? (
              <div data-testid={`unit-price-${unit.unitId}`}>
                <p className={line}>
                  {formatCBills(quote.newPrice)} new | Quality:{' '}
                  {quality(quote.quality, qualityNamesReversed)}
                </p>
                {quote.quirks.length > 0 ? (
                  <p className={line}>Quirks: {quote.quirks.join(', ')}.</p>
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
          <UnitSaleList
            units={units}
            sale={sale}
            busy={busy}
            blockedReason={blockedReason}
            refusalOf={() => sellOffReason}
            hostSells
            qualityNamesReversed={qualityNamesReversed}
            onAskPrice={onAskPrice}
            onSell={onSell}
            onKeep={onKeep}
          />
        )}
      </CampaignPanel>
    </div>
  );
}
