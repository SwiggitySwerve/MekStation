import React from 'react';

import {
  GmCampaignInterventionControlPlane,
  GmCampaignPlayerLedgerView,
} from '@/components/campaign/gm';
import { toast } from '@/components/shared/Toast';
import { canUseCampaignGmControls } from '@/lib/campaign/campaignAuthority';
import {
  coopCorrectionProblem,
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
import { UnansweredCorrections } from '@/pages-modules/gameplay/campaigns/UnansweredCorrections';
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

  const readAppliedCorrection = (): Promise<boolean> =>
    useCampaignPersistenceStore.getState().refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: campaign.id },
    });

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      {canUseGmControls ? (
        <UnansweredCorrections
          key={campaign.id}
          campaign={campaign}
          onApplied={readAppliedCorrection}
        />
      ) : null}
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
                await readAppliedCorrection();
              } else if (answer.kind === 'unconfirmed') {
                return { unconfirmed: coopCorrectionProblem(answer) };
              } else {
                refusal = coopCorrectionProblem(answer);
                toast({ message: refusal, variant: 'error', duration: 7000 });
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
