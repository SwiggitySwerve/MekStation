/**
 * Campaign Salvage Page
 *
 * The Salvage Acceptance panel - per-item accept / decline actions and a
 * running mercenary-share value total. Accept/decline flips the item `status`
 * on the campaign's `salvageAllocations` via the persistence store.
 */

import React, { useState } from 'react';

import { SalvageAcceptancePanel } from '@/components/campaign/bays/SalvageAcceptancePanel';
import { Notice } from '@/components/ui';
import { selectSalvageBay } from '@/lib/campaign/bays/campaignBaySelectors';
import * as CampaignShell from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  setSalvageItemStatus,
  type SalvageDecision,
} from '@/stores/campaign/campaignBayActions';
import { whileOpen } from '@/stores/campaign/campaignVisit';

const SALVAGE_LOADING = {
  title: 'Salvage',
  subtitle: 'Loading bay...',
  variant: 'bay',
} as const;

export default function SalvagePage(): React.ReactElement {
  const shell = CampaignShell.useCampaignPageShell('Salvage');
  const loadStatus = CampaignShell.useCampaignLoadStatus();
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);

  const pendingPage = CampaignShell.renderPendingCampaignPage(
    shell,
    SALVAGE_LOADING,
  );
  if (pendingPage) return pendingPage;

  const campaign = CampaignShell.getLoadedCampaign(shell);
  const salvageBay = selectSalvageBay(campaign);
  const frame = {
    title: 'Salvage',
    subtitle: salvageBay.length
      ? `${campaign.name} — ${salvageBay.length} salvage ${salvageBay.length === 1 ? 'candidate' : 'candidates'}`
      : campaign.name,
    currentPage: 'salvage',
    coopRouteId: 'salvage',
  } as const;
  const saveError = CampaignShell.renderCampaignBaySaveError(
    campaign.id,
    loadStatus,
  );

  const handleDecide = (partId: string, decision: SalvageDecision): void => {
    setDeciding(true);
    setDecisionError(null);
    const isHere = whileOpen();
    void Promise.resolve(setSalvageItemStatus(partId, decision))
      .then((result) => {
        // This page may show another campaign by now.
        if (!result.applied && isHere())
          setDecisionError(
            result.reason ?? 'The salvage decision could not be saved.',
          );
      })
      .catch((error: unknown) => {
        if (!isHere()) return;
        setDecisionError(
          error instanceof Error
            ? error.message
            : 'The salvage decision failed.',
        );
      })
      .finally(() => setDeciding(false));
  };

  return (
    <CampaignShell.CampaignPageFrameFromShell shell={shell} frame={frame}>
      <Notice>{decisionError}</Notice>
      {deciding && <p role="status">Saving salvage decision...</p>}
      {saveError ?? (
        <fieldset
          disabled={deciding}
          aria-label="Salvage decisions"
          className="min-w-0 border-0 p-0"
        >
          <SalvageAcceptancePanel
            salvageBay={salvageBay}
            onDecide={handleDecide}
            campaignId={campaign.id}
          />
        </fieldset>
      )}
    </CampaignShell.CampaignPageFrameFromShell>
  );
}
