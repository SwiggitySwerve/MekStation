import React, { useEffect, useState } from 'react';

import { HiringPanel } from '@/components/campaign/command/HiringPanel';
import { Notice } from '@/components/ui';
import { selectPersonnelMarket } from '@/lib/campaign/campaignCommandSelectors';
import {
  coopHireProblem,
  sendCoopHireOffer,
} from '@/lib/campaign/coop/coopMarketCommands';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import {
  coopMarketActionRefusal,
  localMarketRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { saveBeforeCoopHire } from '@/stores/campaign/saveBeforeTrade';
import { hireFromMarket } from '@/stores/campaign/saveTrade';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { plural } from '@/utils/formatting/plural';

const HIRING_LOADING = {
  title: 'Personnel & Hiring',
  subtitle: 'Loading hiring market...',
} as const;

export default function HiringPage(): React.ReactElement {
  const shell = useCampaignPageShell('Personnel & Hiring');
  const { campaign: shellCampaign, store, isClient } = shell;
  const dayAdvanceInFlight = useDayAdvanceInFlight();
  // A co-op host hires through the campaign host; a guest cannot hire.
  const blockedReason = shellCampaign
    ? coopMarketActionRefusal(shellCampaign, dayAdvanceInFlight)
    : undefined;
  const loadStatus = useCampaignLoadStatus();
  const [hiringOfferId, setHiringOfferId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Local old saves may predate creation-time initialization. Co-op
  // continues reading its saved source market rather than this fallback.
  useEffect(() => {
    if (
      !isClient ||
      !shellCampaign ||
      localMarketRefusal(shellCampaign, store.getState().dayAdvanceInFlight)
    )
      return;
    const initialized = initializePersonnelMarket(shellCampaign);
    if (initialized === shellCampaign) return;
    // It stands on the page without a copy in the browser storage.
    writeIfRoom(() => store.getState().updateCampaign(initialized));
  }, [isClient, shellCampaign, store, dayAdvanceInFlight]);

  const pendingPage = renderPendingCampaignPage(shell, HIRING_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const candidates = selectPersonnelMarket(campaign);
  const frame = {
    title: 'Personnel & Hiring',
    subtitle: `${plural(candidates.length, 'candidate')}. Funds: ${campaign.finances.balance.format()}`,
    currentPage: 'hiring',
    coopRouteId: 'hiring',
  } as const;

  /**
   * A co-op host's Hire goes to the campaign host as `HireOffer`; the hire
   * reaches this page through the ledger, which hides the consumed offer.
   * Changes that are not saved yet go first. The hire writes nothing locally,
   * and the button stays held until the host answers.
   */
  const handleCoopHire = async (offerId: string): Promise<void> => {
    setActionError(null);
    setHiringOfferId(offerId);
    const unsaved = await saveBeforeCoopHire();
    if (unsaved) {
      setActionError(unsaved);
      setHiringOfferId(null);
      return;
    }
    const answer = await sendCoopHireOffer(campaign, offerId);
    if (answer.kind === 'accepted') {
      await useCampaignPersistenceStore
        .getState()
        .refreshAfterCommittedCommand({
          kind: 'committed',
          state: { campaignId: campaign.id },
        });
    } else {
      setActionError(coopHireProblem(answer));
    }
    setHiringOfferId(null);
  };

  /** Hire a candidate through the existing personnel-management logic. */
  const handleHire = async (offerId: string): Promise<void> => {
    if (hiringOfferId !== null) return;
    if (campaign.coopSession?.mode === 'host') {
      void handleCoopHire(offerId);
      return;
    }
    setActionError(null);
    setHiringOfferId(offerId);
    const result = await hireFromMarket(offerId);
    setHiringOfferId(null);
    if (!result.applied) {
      setActionError(result.reason ?? 'The candidate is no longer available.');
      return;
    }
  };

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      <div id="market-blocked-reason">
        <Notice tone="info" className="mb-3">
          {blockedReason}
        </Notice>
      </div>
      <CampaignCommandBody
        actionError={actionError}
        campaignId={campaign.id}
        loadStatus={loadStatus}
        onClearActionError={() => setActionError(null)}
      >
        <HiringPanel
          candidates={candidates}
          onHire={(offerId) => void handleHire(offerId)}
          hiringOfferId={hiringOfferId}
          blockedReason={blockedReason}
          campaignHref={`/gameplay/campaigns/${campaign.id}`}
        />
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
