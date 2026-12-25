/**
 * The unit market on the solo desk. It lists the offers the server sent and
 * returns the id of the chosen one; price and design stay with the server.
 */
import type { ReactElement } from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { UnitDeliveryList } from '@/components/campaign/command/UnitMarketPanel';
import { UnitOfferList } from '@/components/campaign/command/UnitOfferList';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  unitArrivalDay,
  unitDeliveryDays,
} from '@/lib/campaign/markets/unitDelivery';
import { unitOfferCharge } from '@/lib/campaign/markets/unitMarket';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { formatCBills } from '@/types/campaign/Money';

const BUSY = 'Wait for the campaign to answer.';
const BUSY_ID = 'solo-unit-market-busy';

export function SoloUnitMarketPanel({
  desk,
  busy,
  onBuy,
}: {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onBuy: (offerId: string) => void;
}): ReactElement | null {
  const { unitMarket } = desk;
  if (!unitMarket) return null;
  const { offers, onTheWay, options } = unitMarket;
  // Says at once what came of a purchase; a swindler delivers nothing.
  const latest = desk.transactions.findLast(
    ({ type }) => type === TransactionType.UnitPurchase,
  );
  const boughtToday =
    latest?.date.slice(0, 10) === desk.currentDate.slice(0, 10)
      ? latest
      : undefined;
  return (
    <CampaignPanel
      title="Unit Market"
      note="A bought unit needs a pilot or crew. New offers arrive on the first day of each month."
      data-testid="solo-unit-market"
    >
      <p
        role="status"
        className="text-text-theme-primary mb-2 text-sm empty:mb-0"
      >
        {boughtToday &&
          `${boughtToday.description}. ${formatCBills(boughtToday.amount)} paid.`}
      </p>
      {offers.length === 0 ? (
        <p className="text-text-theme-secondary text-sm">Nothing for sale.</p>
      ) : (
        <Disclosure title={`Units For Sale (${offers.length})`}>
          {busy && (
            <p id={BUSY_ID} className="sr-only">
              {BUSY}
            </p>
          )}
          <UnitOfferList
            offers={offers}
            priceOf={(offer) => unitOfferCharge({ options }, offer)}
            arrivalOf={(offer) => {
              const days = unitDeliveryDays({ options }, offer);
              return days > 0
                ? unitArrivalDay(new Date(desk.currentDate), days)
                : undefined;
            }}
            balance={desk.balance}
            held={busy}
            blockedReason={busy ? BUSY : undefined}
            blockedReasonId={BUSY_ID}
            qualityNamesReversed={options.qualityNamesReversed}
            onBuy={onBuy}
          />
        </Disclosure>
      )}
      <UnitDeliveryList deliveries={onTheWay} level={3} />
    </CampaignPanel>
  );
}
