/**
 * The Faction Standing page. Standing moves when contracts end, so the page has
 * no controls of its own.
 */
import React from 'react';

import { FactionStandingPanel } from '@/components/campaign/command/FactionStandingPanel';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderCampaignCommandFeedback,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';

const STANDING_LOADING = {
  title: 'Faction Standing',
  subtitle: 'Loading standing...',
} as const;

export default function FactionStandingPage(): React.ReactElement {
  const shell = useCampaignPageShell('Faction Standing');
  const loadStatus = useCampaignLoadStatus();

  const pendingPage = renderPendingCampaignPage(shell, STANDING_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const feedback = renderCampaignCommandFeedback({
    campaignId: campaign.id,
    loadStatus,
    message: 'The campaign data failed to load.',
  });

  return (
    <CampaignPageFrameFromShell
      shell={shell}
      frame={{
        title: 'Faction Standing',
        subtitle: 'How each faction regards your company.',
        currentPage: 'standing',
      }}
    >
      {feedback ?? <FactionStandingPanel campaign={campaign} />}
    </CampaignPageFrameFromShell>
  );
}
