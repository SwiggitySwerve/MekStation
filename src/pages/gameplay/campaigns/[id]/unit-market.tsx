/**
 * Unit Market page: buy an offered unit, or sell one of your own.
 */
import React, { useState } from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import {
  UnitMarketPanel,
  type IUnitSaleOffer,
} from '@/components/campaign/command/UnitMarketPanel';
import { Notice } from '@/components/ui';
import { shownArrival } from '@/lib/campaign/acquisition/heldDeliveries';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import { unitTradeRefusal } from '@/lib/campaign/markets/offerLifecycle';
import {
  unitArrivalDay,
  unitDeliveryDays,
} from '@/lib/campaign/markets/unitDelivery';
import { unitOfferCharge } from '@/lib/campaign/markets/unitMarket';
import { SELL_UNITS_OFF } from '@/lib/campaign/markets/unitSale';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  buyUnit,
  quoteUnitSale,
  sellUnit,
} from '@/stores/campaign/unitMarketActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const LOADING = {
  title: 'Unit Market',
  subtitle: 'Loading the unit market...',
} as const;

export default function UnitMarketPage(): React.ReactElement {
  const shell = useCampaignPageShell('Unit Market');
  const dayAdvanceInFlight = useDayAdvanceInFlight();
  const loadStatus = useCampaignLoadStatus();
  const units = useCampaignRosterStore((state) => state.units);
  const [sale, setSale] = useState<IUnitSaleOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [swindle, setSwindle] = useState<string | null>(null);

  const pendingPage = renderPendingCampaignPage(shell, LOADING);
  if (pendingPage) return pendingPage;

  const campaign: ICampaignWithCommand = getLoadedCampaign(shell);
  const offers = campaign.unitMarket ?? [];
  const blockedReason = unitTradeRefusal(campaign, dayAdvanceInFlight);
  const frame = {
    title: 'Unit Market',
    subtitle: `${campaign.finances.balance.format()} available`,
    currentPage: 'unit-market',
    coopRouteId: 'unit-market',
  } as const;

  /** One trade at a time; its refusal is shown and nothing else changes. */
  const run = async (trade: () => Promise<string | undefined>) => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    setSwindle(null);
    try {
      setActionError((await trade()) ?? null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      <div id="market-blocked-reason">
        <Notice tone="info" className="mb-3">
          {blockedReason}
        </Notice>
      </div>
      <Notice tone="warning" className="mb-3" data-testid="unit-swindle">
        {swindle}
      </Notice>
      <CampaignCommandBody
        actionError={actionError}
        campaignId={campaign.id}
        loadStatus={loadStatus}
        onClearActionError={() => setActionError(null)}
      >
        <UnitMarketPanel
          offers={offers}
          priceOf={(offer) => unitOfferCharge(campaign, offer)}
          arrivalOf={(offer) => {
            const days = unitDeliveryDays(campaign, offer);
            return days > 0
              ? shownArrival(
                  campaign,
                  unitArrivalDay(campaign.currentDate, days),
                )
              : undefined;
          }}
          onTheWay={campaign.unitDeliveries?.map((delivery) => ({
            ...delivery,
            arrivesOn: shownArrival(campaign, delivery.arrivesOn),
          }))}
          marketOpen={(campaign.options.unitMarketMethod ?? 'none') !== 'none'}
          balance={campaign.finances.balance.amount}
          units={units}
          qualityNamesReversed={campaign.options.qualityNamesReversed}
          sale={sale}
          busy={busy}
          blockedReason={blockedReason}
          sellOffReason={
            campaign.options.sellUnits === false ? SELL_UNITS_OFF : undefined
          }
          onBuy={(offerId) =>
            void run(async () => {
              const result = await buyUnit(offerId);
              if (!result.applied) return result.reason;
              setSwindle(result.swindle ?? null);
              return undefined;
            })
          }
          onAskPrice={(unitId) =>
            void run(async () => {
              const quote = await quoteUnitSale(unitId);
              if (quote.kind === 'refused') return quote.reason;
              setSale({ unitId, ...quote });
              return undefined;
            })
          }
          onSell={({ unitId, price }) =>
            void run(async () => {
              setSale(null);
              const result = await sellUnit(unitId, price);
              return result.applied ? undefined : result.reason;
            })
          }
          onKeep={() => setSale(null)}
          campaignHref={`/gameplay/campaigns/${campaign.id}`}
        />
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
