import React, { useState } from 'react';

import {
  GmCampaignInterventionControlPlane,
  GmCampaignPlayerLedgerView,
} from '@/components/campaign/gm';
import { toast } from '@/components/shared/Toast';
import { canUseCampaignGmControls } from '@/lib/campaign/campaignAuthority';
import {
  gmFundsInterventionIntent,
  sendCoopGmIntervention,
} from '@/lib/campaign/coop/coopGmIntervention';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

const GM_LEDGER_LOADING = {
  title: 'GM Ledger',
  subtitle: 'Loading GM ledger...',
} as const;

/**
 * The campaign GM ledger route: the intervention control plane for a viewer
 * with GM controls, the player-visible ledger otherwise. An approved funds
 * correction on a co-op campaign is sent to the live host as
 * ApplyGmIntervention; once the host commits it the saved record is re-read
 * (the host wrote it, with the correction in its intervention history), and a
 * refusal is toasted with nothing written and handed back to the control
 * plane as its answer. A time jump is played by the campaign store like any
 * other days. Every other approval is written to the campaign store (marked
 * dirty on a solo campaign); a save the co-op server refuses is answered too.
 */
export default function GmLedgerPage(): React.ReactElement {
  const shell = useCampaignPageShell('GM Ledger');
  const [, setActionTick] = useState(0);
  const hostsSession = useHostsCoopSession(shell.campaign?.coopSession);
  const pendingPage = renderPendingCampaignPage(shell, GM_LEDGER_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const canUseGmControls = canUseCampaignGmControls(
    campaign.coopSession,
    hostsSession,
  );
  const frame = {
    title: 'GM Ledger',
    subtitle: canUseGmControls
      ? `${campaign.name} — correct funds, repairs, salvage, time or a battle`
      : `${campaign.name} — corrections the GM has made`,
    currentPage: 'gm-ledger',
    // The game master's own link is opened by the page frame.
    coopRouteId: canUseGmControls ? undefined : 'gm-ledger',
  } as const;

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      {canUseGmControls ? (
        <GmCampaignInterventionControlPlane
          campaign={campaign}
          onApplyCampaignUpdate={async (updates) => {
            const intent = campaign.coopSession
              ? gmFundsInterventionIntent(
                  campaign,
                  updates.gmInterventionEvents,
                )
              : null;
            let refusal: string | null = null;
            if (intent) {
              // The host's balance comes from the command, never from a
              // local write of `updates`.
              refusal = await sendCoopGmIntervention(campaign, intent);
              if (refusal === null) {
                await useCampaignPersistenceStore
                  .getState()
                  .refreshAfterCommittedCommand({
                    kind: 'committed',
                    state: { campaignId: campaign.id },
                  });
              } else {
                toast({
                  message: `GM correction was not applied by the co-op host: ${refusal}.`,
                  variant: 'error',
                  duration: 7000,
                });
              }
            } else {
              const saved = await shell.store
                .getState()
                .updateCampaign(updates);
              if (saved?.committed === false) {
                refusal = saved.reason ?? 'The correction was not saved.';
              }
              if (!campaign.coopSession) {
                useCampaignPersistenceStore.getState().markDirty();
              }
            }
            setActionTick((tick) => tick + 1);
            return refusal;
          }}
        />
      ) : (
        <GmCampaignPlayerLedgerView campaign={campaign} />
      )}
    </CampaignPageFrameFromShell>
  );
}
