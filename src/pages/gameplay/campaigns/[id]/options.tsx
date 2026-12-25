/** The campaign's options: what the game charges, awards and checks. */
import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { CampaignOptionValue } from '@/types/campaign/options/workingOptions';

import { CampaignBackupPanel } from '@/components/campaign/CampaignBackupNotice';
import { CampaignOptionsPanel } from '@/components/campaign/command/CampaignOptionsPanel';
import { CampaignPresetFileControls } from '@/components/campaign/command/CampaignPresetFileControls';
import { HomeFactionPanel } from '@/components/campaign/command/HomeFactionPanel';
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
  resetCampaignOptions,
  setHomeFaction,
} from '@/stores/campaign/campaignOptionActions';
import { changePriceCell } from '@/stores/campaign/priceGroupActions';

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
  const report = (result: ICommandActionResult): void =>
    setActionError(
      result.applied ? null : (result.reason ?? 'The option was not changed.'),
    );
  const handleChange = (fieldId: string, value: CampaignOptionValue): void =>
    report(changeCampaignOption(fieldId, value));
  const feedback = renderCampaignCommandFeedback({
    actionError,
    campaignId: campaign.id,
    loadStatus,
    onClearActionError: () => setActionError(null),
  });
  // A refused change is told above the options; a failed load replaces them.
  const loaded = !feedback || actionError !== null;

  return (
    <CampaignPageFrameFromShell
      shell={shell}
      frame={{
        title: 'Campaign Options',
        subtitle:
          'What the game charges, awards and checks. Changes are saved at once.',
        currentPage: 'options',
      }}
    >
      {feedback}
      {loaded && (
        <HomeFactionPanel
          campaign={campaign}
          locked={optionChangeRefusal(campaign) !== undefined}
          onSet={(faction) => void setHomeFaction(faction).then(report)}
        />
      )}
      {loaded && (
        <CampaignOptionsPanel
          options={campaign.options}
          lockedReason={optionChangeRefusal(campaign)}
          onChange={handleChange}
          onChangeCell={(group, tech, cell) =>
            report(changePriceCell(group, tech, cell))
          }
          onReset={(ids) => report(resetCampaignOptions(ids))}
        />
      )}
      {loaded && (
        // The presets box has its own narrower limit; here it is as wide as the options.
        <div className="[&>*]:!max-w-none">
          <CampaignPresetFileControls />
        </div>
      )}
      {/* The backup is the host's, and a guest may not ask for it. */}
      {loaded && campaign.coopSession?.mode !== 'guest' && (
        <CampaignBackupPanel campaignId={campaign.id} />
      )}
    </CampaignPageFrameFromShell>
  );
}
