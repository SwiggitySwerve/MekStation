import React, { useMemo, useState } from 'react';

import { AcquisitionsPanel } from '@/components/campaign/command/AcquisitionsPanel';
import { PartsStoresPanel } from '@/components/campaign/command/PartsStoresPanel';
import { useDayWarningGate } from '@/components/campaign/useDayWarningGate';
import { useStarMap } from '@/components/campaign/useStarMap';
import { deliveryEstimate } from '@/lib/campaign/acquisition/deliveryEstimate';
import { shownArrival } from '@/lib/campaign/acquisition/heldDeliveries';
import { orderableParts } from '@/lib/campaign/acquisition/orderableParts';
import { searchOdds } from '@/lib/campaign/acquisition/searchOdds';
import { nextSearchDate } from '@/lib/campaign/acquisition/shoppingList';
import {
  companyPartPrice,
  repairSupportShare,
} from '@/lib/campaign/contracts/employerSupport';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import {
  partSalePrice,
  partSaleRefusal,
  storedParts,
} from '@/lib/campaign/markets/partSale';
import { daysAwaitPilotVault } from '@/lib/campaign/processors/pilotVaultReadiness';
import { orderRating } from '@/lib/campaign/repair/orderedKind';
import { orderRefund } from '@/lib/campaign/repair/orderPayment';
import { partsNeeded } from '@/lib/campaign/repair/partsNeeded';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
  type IAddAcquisitionRequestParams,
} from '@/stores/campaign/campaignCommandActions';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { sellParts } from '@/stores/campaign/partSaleActions';
import { saveTrade } from '@/stores/campaign/saveTrade';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const ACQUISITIONS_LOADING = {
  title: 'Acquisitions',
  subtitle: 'Loading acquisitions...',
} as const;

export default function AcquisitionsPage(): React.ReactElement {
  const shell = useCampaignPageShell('Acquisitions');
  const loadStatus = useCampaignLoadStatus();
  const [actionError, setActionError] = useState<string | null>(null);
  const isAdvancing = useDayAdvanceInFlight();
  const dayWarnings = useDayWarningGate();
  // Only then does the roll to find a part look at the planet.
  const needsStarMap = shell.campaign?.options.planetAffectsParts === true;
  const { map } = useStarMap(needsStarMap);
  const canRate = !needsStarMap || typeof map !== 'string';

  const loaded = shell.campaign;
  const parts = useMemo(() => (loaded ? orderableParts(loaded) : []), [loaded]);
  const roster = useCampaignRosterStore((state) => state.pilots);
  const odds = useMemo(
    () =>
      loaded?.options.useAcquisitionSystem && canRate
        ? searchOdds(loaded, roster)
        : undefined,
    [loaded, canRate, roster],
  );

  const pendingPage = renderPendingCampaignPage(shell, ACQUISITIONS_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const shoppingList = campaign.shoppingList ?? { items: [] };
  const partsInventory = campaign.partsInventory ?? [];
  const frame = {
    title: 'Acquisitions',
    subtitle: 'Order parts and see when they arrive.',
    currentPage: 'acquisitions',
    coopRouteId: 'acquisitions',
  } as const;

  const handleAddRequest = async (
    params: IAddAcquisitionRequestParams,
  ): Promise<void> => {
    setActionError(null);
    const result = await saveTrade(() => addAcquisitionRequest(params));
    if (!result.applied) {
      setActionError(result.reason ?? 'The acquisition request was rejected.');
      return;
    }
  };

  const handleRemoveRequest = async (requestId: string): Promise<void> => {
    setActionError(null);
    const result = await saveTrade(() => removeAcquisitionRequest(requestId));
    if (!result.applied) {
      setActionError(
        result.reason ?? 'The acquisition request was not removed.',
      );
      return;
    }
  };

  const handleSell = async (
    partId: string,
    quantity: number,
  ): Promise<void> => {
    const result = await sellParts(partId, quantity);
    setActionError(
      result.applied ? null : (result.reason ?? 'The parts were not sold.'),
    );
  };

  // A co-op advance answers with a Promise, which is truthy whether or not the
  // day was saved: await it, then judge the report.
  const handleAdvanceDay = async (withoutPilots: boolean): Promise<boolean> => {
    setActionError(null);
    const report = await shell.store.getState().advanceDay(withoutPilots);
    // Pilots that did not load have their own question.
    if (!report && !daysAwaitPilotVault(campaign, campaignDayStores))
      setActionError('The acquisition processor could not advance the day.');
    return report !== null;
  };

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      <CampaignCommandBody
        actionError={actionError}
        campaignId={campaign.id}
        loadStatus={loadStatus}
        onClearActionError={() => setActionError(null)}
      >
        <AcquisitionsPanel
          parts={parts}
          availabilityOf={(partId) =>
            orderRating(campaign, partId).availability
          }
          shoppingList={{
            items: shoppingList.items.map((item) =>
              item.status === 'in_transit' && item.deliveryDate
                ? {
                    ...item,
                    deliveryDate: shownArrival(campaign, item.deliveryDate),
                  }
                : item,
            ),
          }}
          partsInventory={partsInventory}
          repairNeeds={partsNeeded(
            campaign.repairQueue,
            partsInventory,
            shoppingList,
            [],
            campaign.options.compatibleAmmunition,
          )}
          currentDate={campaign.currentDate}
          priceOf={(part, quantity) =>
            companyPartPrice(campaign, part, quantity)
          }
          employerShare={repairSupportShare(campaign)}
          funds={campaign.finances.balance.amount}
          refundOf={(paid) => orderRefund(campaign, paid)}
          odds={odds}
          onAddRequest={(params) => void handleAddRequest(params)}
          onRemoveRequest={(id) => void handleRemoveRequest(id)}
          onAdvanceDay={() => dayWarnings.guard(1, handleAdvanceDay)}
          isAdvancing={isAdvancing}
          arrivalOf={
            canRate
              ? (availability) => deliveryEstimate(campaign, availability)
              : undefined
          }
          nextSearchOf={(request) =>
            campaign.options.useAcquisitionSystem
              ? nextSearchDate(
                  request,
                  campaign.currentDate,
                  campaign.options.partSearchWaitDays,
                )
              : undefined
          }
        />
        <PartsStoresPanel
          parts={storedParts(campaign)}
          priceOf={(partId, quantity) =>
            partSalePrice(campaign, partId, quantity)
          }
          refusalFor={(partId, quantity) =>
            partSaleRefusal(campaign, partId, quantity, isAdvancing)
          }
          onSell={(partId, quantity) => void handleSell(partId, quantity)}
        />
      </CampaignCommandBody>
      {dayWarnings.dialog}
    </CampaignPageFrameFromShell>
  );
}
