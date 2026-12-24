/**
 * Campaign Prestige & Morale Page
 *
 * The read-only Prestige & Morale command surface (CP3 -
 * `add-campaign-refit-and-prestige`, design D10). Shows the company's
 * current morale state, recent morale transitions, and per-unit prestige
 * scores. Morale and prestige change through day processors and the
 * post-battle prestige step - the page exposes no mutation controls.
 */

import React from 'react';

import { PrestigeMoralePanel } from '@/components/campaign/command/PrestigeMoralePanel';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderCampaignCommandFeedback,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { MORALE_DEFAULT } from '@/types/campaign/Prestige';

const PRESTIGE_MORALE_LOADING = {
  title: 'Prestige & Morale',
  subtitle: 'Loading company standing...',
} as const;

export default function PrestigeMoralePage(): React.ReactElement {
  const shell = useCampaignPageShell('Prestige & Morale');
  const loadStatus = useCampaignLoadStatus();
  const units = useCampaignRosterStore((state) => state.units);

  const pendingPage = renderPendingCampaignPage(shell, PRESTIGE_MORALE_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const frame = {
    title: 'Prestige & Morale',
    subtitle: 'How your company feels and how your units are regarded.',
    currentPage: 'prestige-morale',
  } as const;
  const feedback = renderCampaignCommandFeedback({
    campaignId: campaign.id,
    loadStatus,
    message: 'The campaign data failed to load.',
  });

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      {feedback ?? (
        <PrestigeMoralePanel
          moraleState={campaign.moraleState ?? MORALE_DEFAULT}
          moraleTransitions={campaign.moraleTransitions ?? []}
          unitPrestige={campaign.unitPrestige ?? []}
          unitNames={Object.fromEntries(
            units.map((unit) => [unit.unitId, unit.unitName]),
          )}
          campaignHref={`/gameplay/campaigns/${campaign.id}`}
        />
      )}
    </CampaignPageFrameFromShell>
  );
}
