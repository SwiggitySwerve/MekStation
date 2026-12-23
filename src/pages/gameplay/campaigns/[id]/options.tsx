/** The campaign's options: what the game charges, awards and checks. */
import React, { useState } from 'react';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { CampaignOptionValue } from '@/types/campaign/options/workingOptions';

import { CampaignOptionsPanel } from '@/components/campaign/command/CampaignOptionsPanel';
import { CampaignPresetFileControls } from '@/components/campaign/command/CampaignPresetFileControls';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderCampaignCommandFeedback,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  changeCampaignOption,
  optionChangeRefusal,
} from '@/stores/campaign/campaignOptionActions';

const OPTIONS_LOADING = {
  title: 'Campaign Options',
  subtitle: 'Loading options...',
} as const;

export default function CampaignOptionsPage(): React.ReactElement {
  const shell = useCampaignPageShell('Options');
  const loadStatus = useCampaignLoadStatus();
  const [actionError, setActionError] = useState<string | null>(null);

  const pendingPage = renderPendingCampaignPage(shell, OPTIONS_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const handleChange = (
    key: keyof ICampaignOptions,
    value: CampaignOptionValue,
  ): void => {
    const result = changeCampaignOption(key, value);
    setActionError(
      result.applied ? null : (result.reason ?? 'The option was not changed.'),
    );
  };
  const feedback = renderCampaignCommandFeedback({
    actionError,
    campaignId: campaign.id,
    loadStatus,
    onClearActionError: () => setActionError(null),
  });

  return (
    <CampaignPageFrameFromShell
      shell={shell}
      frame={{
        title: 'Campaign Options',
        subtitle: campaign.name,
        currentPage: 'options',
      }}
    >
      {feedback ?? (
        <CampaignOptionsPanel
          options={campaign.options}
          lockedReason={optionChangeRefusal(campaign)}
          onChange={handleChange}
        />
      )}
      {!feedback && <CampaignPresetFileControls />}
    </CampaignPageFrameFromShell>
  );
}
