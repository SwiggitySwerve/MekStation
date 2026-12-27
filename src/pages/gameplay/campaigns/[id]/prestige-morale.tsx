import React from 'react';

import { PrestigeMoralePanel } from '@/components/campaign/command/PrestigeMoralePanel';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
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

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      <CampaignCommandBody
        campaignId={campaign.id}
        loadStatus={loadStatus}
        message="The campaign data failed to load."
      >
        <PrestigeMoralePanel
          moraleState={campaign.moraleState ?? MORALE_DEFAULT}
          moraleTransitions={campaign.moraleTransitions ?? []}
          unitPrestige={campaign.unitPrestige ?? []}
          unitNames={Object.fromEntries(
            units.map((unit) => [unit.unitId, unit.unitName]),
          )}
          campaignHref={`/gameplay/campaigns/${campaign.id}`}
        />
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
