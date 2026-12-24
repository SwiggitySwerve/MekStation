/** The campaign's options: what the game charges, awards and checks. */
import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { CampaignOptionValue } from '@/types/campaign/options/workingOptions';

import { CampaignFactionField } from '@/components/campaign/CampaignFactionField';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignOptionsPanel } from '@/components/campaign/command/CampaignOptionsPanel';
import { CampaignPresetFileControls } from '@/components/campaign/command/CampaignPresetFileControls';
import {
  campaignFaction,
  campaignFactionChoices,
} from '@/lib/campaign/campaignFaction';
import { capturingForce } from '@/lib/campaign/prisoners/fate';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderCampaignCommandFeedback,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  changeCampaignFaction,
  changeCampaignOption,
  optionChangeRefusal,
  resetCampaignOptions,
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
  const kind = capturingForce(campaign);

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
      {loaded && campaignFactionChoices(kind).length > 0 && (
        <CampaignPanel title="Faction" className="mb-4">
          <CampaignFactionField
            type={kind}
            date={campaign.currentDate}
            value={campaignFaction({
              campaignType: kind,
              factionId: campaign.factionId,
            })}
            disabled={optionChangeRefusal(campaign) !== undefined}
            onChange={(faction) => report(changeCampaignFaction(faction))}
          />
        </CampaignPanel>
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
    </CampaignPageFrameFromShell>
  );
}
