/**
 * Campaign Contract Market Page
 *
 * Lists the current contract-market offers with accept / decline actions.
 * The page seeds an initial market from the existing AtB contract engine when
 * a campaign has no market state yet.
 */

import React, { useEffect, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { ContractMarketPanel } from '@/components/campaign/command/ContractMarketPanel';
import { NegotiateDialog } from '@/components/campaign/command/NegotiateDialog';
import { selectVisibleContractOffers } from '@/lib/campaign/campaignCommandSelectors';
import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import {
  coopAcceptRefusalMessage,
  sendCoopAcceptContract,
} from '@/lib/campaign/coop/coopMarketCommands';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import {
  coopMarketActionRefusal,
  localMarketRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderCampaignCommandFeedback,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  acceptContractOffer,
  declineContractOffer,
} from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

const CONTRACT_MARKET_LOADING = {
  title: 'Contract Market',
  subtitle: 'Loading contract market...',
} as const;

export default function ContractMarketPage(): React.ReactElement {
  const shell = useCampaignPageShell('Contract Market');
  const { campaign: shellCampaign, store, isClient } = shell;
  const dayAdvanceInFlight = useDayAdvanceInFlight();
  const blockedReason = shellCampaign
    ? coopMarketActionRefusal(shellCampaign, 'accept', dayAdvanceInFlight)
    : undefined;
  // Decline has its own co-op reason: no host-authoritative decline exists.
  const declineBlockedReason = shellCampaign
    ? coopMarketActionRefusal(shellCampaign, 'decline', dayAdvanceInFlight)
    : undefined;
  const loadStatus = useCampaignLoadStatus();
  const [, setActionTick] = useState(0);
  const [busyOfferId, setBusyOfferId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [negotiatingId, setNegotiatingId] = useState<string | null>(null);

  useEffect(() => {
    if (
      !isClient ||
      !shellCampaign ||
      localMarketRefusal(shellCampaign, store.getState().dayAdvanceInFlight)
    )
      return;
    const extended = shellCampaign as ICampaignWithCommand;
    if (
      extended.contractMarket !== undefined ||
      shellCampaign.options.contractMarketMethod === 'none'
    )
      return;
    const offers = generateAtBContracts(shellCampaign);
    store.getState().updateCampaign({
      contractMarket: { offers, declinedOfferIds: [] },
    } as Partial<ICampaign>);
    setActionTick((tick) => tick + 1);
  }, [isClient, shellCampaign, store, dayAdvanceInFlight]);

  const pendingPage = renderPendingCampaignPage(shell, CONTRACT_MARKET_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const offers = selectVisibleContractOffers(campaign);
  const negotiating = offers.find(({ id }) => id === negotiatingId);
  const frame = {
    title: 'Contract Market',
    subtitle: `${campaign.name} - ${offers.length} contracts on offer`,
    currentPage: 'contract-market',
    coopRouteId: 'contract-market',
  } as const;

  /**
   * A co-op host's Accept goes to the campaign host as `AcceptContract`; the
   * acceptance reaches this page through the ledger, which hides the
   * consumed offer. Nothing is written locally, and the button stays held
   * until the host answers.
   */
  const handleCoopAccept = async (offerId: string): Promise<void> => {
    const offer = offers.find((one) => one.id === offerId);
    if (!offer) return;
    setActionError(null);
    setBusyOfferId(offerId);
    const refusal = await sendCoopAcceptContract(campaign, offer);
    if (refusal === null) {
      await useCampaignPersistenceStore
        .getState()
        .refreshAfterCommittedCommand({
          kind: 'committed',
          state: { campaignId: campaign.id },
        });
    } else {
      setActionError(coopAcceptRefusalMessage(refusal));
    }
    setBusyOfferId(null);
    setActionTick((tick) => tick + 1);
  };

  const handleAccept = (offerId: string): void => {
    if (busyOfferId !== null) return;
    if (campaign.coopSession?.mode === 'host') {
      void handleCoopAccept(offerId);
      return;
    }
    setActionError(null);
    setBusyOfferId(offerId);
    const result = acceptContractOffer(offerId);
    setBusyOfferId(null);
    if (!result.applied) {
      setActionError(result.reason ?? 'The contract is no longer available.');
      return;
    }
    setActionTick((tick) => tick + 1);
  };

  const handleDecline = (offerId: string): void => {
    setActionError(null);
    setBusyOfferId(offerId);
    const result = declineContractOffer(offerId);
    setBusyOfferId(null);
    if (!result.applied) {
      setActionError(result.reason ?? 'The contract is no longer available.');
      return;
    }
    setActionTick((tick) => tick + 1);
  };

  const feedback = renderCampaignCommandFeedback({
    actionError,
    campaignId: campaign.id,
    loadStatus,
    onClearActionError: () => setActionError(null),
  });

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      {blockedReason && <p role="status">{blockedReason}</p>}
      {declineBlockedReason && declineBlockedReason !== blockedReason && (
        <p role="status">{declineBlockedReason}</p>
      )}
      {feedback ?? (
        <ContractMarketPanel
          offers={offers}
          onAccept={handleAccept}
          onDecline={handleDecline}
          onNegotiate={campaign.coopSession ? undefined : setNegotiatingId}
          busyOfferId={busyOfferId}
          blockedReason={blockedReason}
          declineBlockedReason={declineBlockedReason}
          marketOff={campaign.options.contractMarketMethod === 'none'}
        />
      )}
      {negotiating?.terms && (
        <NegotiateDialog
          // Haggling makes a new offer, so the moves start from it again.
          key={`${negotiating.id}-${negotiating.terms.haggle ? 'haggled' : 'new'}`}
          campaignId={campaign.id}
          offer={negotiating}
          terms={negotiating.terms}
          onClose={() => setNegotiatingId(null)}
        />
      )}
    </CampaignPageFrameFromShell>
  );
}
