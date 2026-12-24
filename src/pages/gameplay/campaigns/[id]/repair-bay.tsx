/**
 * Campaign Repair Bay Page
 *
 * The repair-ticket queue grouped by unit, with a per-ticket
 * priority-reorder action (CP2a, design D3). Reorder writes a `priority`
 * ordinal onto the campaign's `repairQueue` via the persistence store.
 */

import React, { useState } from 'react';

import { RepairBay } from '@/components/campaign/bays/RepairBay';
import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { ticketsFilledFromStores } from '@/lib/campaign/repair/partsNeeded';
import * as CampaignShell from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { reorderRepairTicketPriority } from '@/stores/campaign/campaignBayActions';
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
  // Local re-render tick — bumped after a reorder so the page re-reads the
  // freshly re-projected inventory off the campaign store.
  const [, setReorderTick] = useState(0);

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

  /** Persist a priority reorder and re-render against the new projection. */
  const handleReorder = (orderedTicketIds: readonly string[]): void => {
    reorderRepairTicketPriority(orderedTicketIds);
    setReorderTick((tick) => tick + 1);
  };

  return (
    <CampaignShell.CampaignPageFrameFromShell shell={shell} frame={frame}>
      {saveError ?? (
        <RepairBay
          repairBay={repairBay}
          units={units}
          inStores={ticketsFilledFromStores(
            campaign.repairQueue,
            campaign.partsInventory,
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
          onReorder={handleReorder}
          campaignId={campaign.id}
          focusUnitId={focusUnitId}
        />
      )}
    </CampaignShell.CampaignPageFrameFromShell>
  );
}
