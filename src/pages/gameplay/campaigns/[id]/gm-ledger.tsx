import React from 'react';

import {
  GmCampaignInterventionControlPlane,
  GmCampaignPlayerLedgerView,
} from '@/components/campaign/gm';
import { toast } from '@/components/shared/Toast';
import { canUseCampaignGmControls } from '@/lib/campaign/campaignAuthority';
import {
  GM_CORRECTION_UNCONFIRMED,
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
 * The campaign GM ledger route. The live host commits a co-op funds correction,
 * and the page then re-reads the saved record.
 */
export default function GmLedgerPage(): React.ReactElement {
  const shell = useCampaignPageShell('GM Ledger');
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
              const answer = await sendCoopGmIntervention(campaign, intent);
              if (answer.kind === 'accepted') {
                await useCampaignPersistenceStore
                  .getState()
                  .refreshAfterCommittedCommand({
                    kind: 'committed',
                    state: { campaignId: campaign.id },
                  });
              } else if (answer.kind === 'unconfirmed') {
                // Not a refusal, which the ledger would show as not applied.
                throw new Error(GM_CORRECTION_UNCONFIRMED);
              } else {
                refusal = answer.reason;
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
            return refusal;
          }}
        />
      ) : (
        <GmCampaignPlayerLedgerView campaign={campaign} />
      )}
    </CampaignPageFrameFromShell>
  );
}
