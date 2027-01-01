/**
 * Campaign Repair Bay Page
 *
 * The repair-ticket queue grouped by unit, with a per-ticket
 * priority-reorder action (CP2a, design D3) and one order for all the parts a
 * unit lacks. Reorder writes a `priority`
 * ordinal onto the campaign's `repairQueue` via the persistence store.
 */

import React, { useEffect, useState } from 'react';

import { PlanetRepairNotice } from '@/components/campaign/bays/PlanetRepairNotice';
import {
  RepairBay,
  type IRefusedMove,
} from '@/components/campaign/bays/RepairBay';
import { usePlanetTimeFactor } from '@/components/campaign/bays/usePlanetTimeFactor';
import { Notice } from '@/components/ui';
import { ordersAsShown } from '@/lib/campaign/acquisition/heldDeliveries';
import { unitPartsOrder } from '@/lib/campaign/acquisition/unitPartsOrder';
import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { dayAdvanceRefusal } from '@/lib/campaign/dayAdvanceRefusal';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import {
  ticketsFilledFromStores,
  ticketsOnOrder,
} from '@/lib/campaign/repair/partsNeeded';
import * as CampaignShell from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { reorderRepairTicketPriority } from '@/stores/campaign/campaignBayActions';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import { orderUnitParts } from '@/stores/campaign/unitPartsOrderActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const REPAIR_BAY_LOADING = {
  title: 'Repair Bay',
  subtitle: 'Loading bay...',
  variant: 'bay',
} as const;

export default function RepairBayPage(): React.ReactElement {
  const shell = CampaignShell.useCampaignPageShell('Repair Bay');
  const { query } = shell;
  const { unit } = query;
  const loadStatus = CampaignShell.useCampaignLoadStatus();
  const units = useCampaignRosterStore((state) => state.units);
  const [isOrdering, setIsOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [refusedMove, setRefusedMove] = useState<IRefusedMove | null>(null);
  const dayAdvanceInFlight = useDayAdvanceInFlight();
  // What a running day refused can be done once it is over, so its reason goes.
  // Any other answer stays.
  useEffect(() => {
    const wait = dayAdvanceRefusal(true);
    setRefusedMove((move) => (move?.reason === wait ? null : move));
    setOrderError((reason) => (reason === wait ? null : reason));
  }, [dayAdvanceInFlight]);
  const timeFactorOf = usePlanetTimeFactor(shell.campaign);

  const pendingPage = CampaignShell.renderPendingCampaignPage(
    shell,
    REPAIR_BAY_LOADING,
  );
  if (pendingPage) return pendingPage;

  const campaign = CampaignShell.getLoadedCampaign(shell);
  const repairBay = selectRepairBay(campaign);
  const focusUnitId = typeof unit === 'string' ? unit : undefined;
  const frame = {
    title: 'Repair Bay',
    subtitle: repairBay.length
      ? `${campaign.name} — ${repairBay.length} repair ${repairBay.length === 1 ? 'ticket' : 'tickets'}`
      : campaign.name,
    currentPage: 'repair-bay',
    coopRouteId: 'repair-bay',
  } as const;
  const saveError = CampaignShell.renderCampaignBaySaveError(
    campaign.id,
    loadStatus,
  );

  const handleOrder = async (unitId: string): Promise<void> => {
    setOrderError(null);
    setIsOrdering(true);
    const result = await orderUnitParts(unitId);
    setIsOrdering(false);
    if (!result.applied)
      setOrderError(result.reason ?? 'The parts were not ordered.');
  };

  const handleReorder = async (
    ticketIds: readonly string[],
    at: string,
  ): Promise<void> => {
    const isHere = whileOpen();
    const { applied, reason } = await reorderRepairTicketPriority(ticketIds);
    // This page may show another campaign by now.
    if (!isHere()) return;
    setRefusedMove(
      applied
        ? null
        : { at, reason: reason ?? 'The repair order was not changed.' },
    );
  };

  return (
    <CampaignShell.CampaignPageFrameFromShell shell={shell} frame={frame}>
      <PlanetRepairNotice campaign={campaign} units={units} />
      <Notice className="mb-3">{orderError}</Notice>
      {saveError ?? (
        <RepairBay
          repairBay={repairBay}
          units={units}
          timeFactorOf={timeFactorOf}
          inStores={ticketsFilledFromStores(
            campaign.repairQueue,
            campaign.partsInventory,
            campaign.options.compatibleAmmunition,
          )}
          onOrder={ticketsOnOrder(
            campaign.repairQueue,
            campaign.partsInventory,
            ordersAsShown(campaign),
            campaign.options.compatibleAmmunition,
          )}
          hoursLeft={
            new Map(
              campaign.repairQueue?.map((ticket) => [
                ticket.ticketId,
                ticket.remainingHours ?? ticket.expectedHours,
              ]),
            )
          }
          orderFor={(unitId) => unitPartsOrder(campaign, unitId)}
          onOrderParts={(unitId) => void handleOrder(unitId)}
          isOrdering={isOrdering}
          funds={campaign.finances.balance.amount}
          onReorder={(ticketIds, at) => void handleReorder(ticketIds, at)}
          refusedMove={refusedMove}
          campaignId={campaign.id}
          focusUnitId={focusUnitId}
        />
      )}
    </CampaignShell.CampaignPageFrameFromShell>
  );
}
