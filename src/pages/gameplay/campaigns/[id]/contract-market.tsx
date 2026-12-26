/**
 * Campaign Contract Market Page
 *
 * Lists the current contract-market offers with accept / decline actions.
 * The page seeds an initial market from the existing AtB contract engine when
 * a campaign has no market state yet.
 */

import React, { useEffect, useMemo, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { ContractMarketPanel } from '@/components/campaign/command/ContractMarketPanel';
import { NegotiateDialog } from '@/components/campaign/command/NegotiateDialog';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Notice } from '@/components/ui';
import { selectVisibleContractOffers } from '@/lib/campaign/campaignCommandSelectors';
import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import { loadCompanyBattleValues } from '@/lib/campaign/contracts/companyScale';
import { campaignDay } from '@/lib/campaign/contracts/contractBattles';
import { contractUnderOptions } from '@/lib/campaign/contracts/contractTerms';
import {
  coopAcceptRefusalMessage,
  sendCoopAcceptContract,
} from '@/lib/campaign/coop/coopMarketCommands';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import {
  coopMarketActionRefusal,
  localMarketRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  acceptContractOffer,
  declineContractOffer,
} from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { withStarMap } from '@/stores/campaign/withStarMap';
import { usePilotStore } from '@/stores/usePilotStore';
import { plural } from '@/utils/formatting/plural';

const CONTRACT_MARKET_LOADING = {
  title: 'Contract Market',
  subtitle: 'Loading contract market...',
} as const;

export default function ContractMarketPage(): React.ReactElement {
  const shell = useCampaignPageShell('Contract Market');
  const { campaign: shellCampaign, store, isClient } = shell;
  const dayAdvanceInFlight = useDayAdvanceInFlight();
  const blockedReason = shellCampaign
    ? coopMarketActionRefusal(shellCampaign, dayAdvanceInFlight)
    : undefined;
  // New offers are drawn from the map; saved ones show without it.
  const { map } = useStarMap(
    shellCampaign !== null &&
      (shellCampaign as ICampaignWithCommand).contractMarket === undefined,
  );
  const loadStatus = useCampaignLoadStatus();
  const [busyOfferId, setBusyOfferId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Goes up once the Battle Values new offers pay journeys by are there.
  const [valuesRead, setValuesRead] = useState(0);
  const [negotiatingId, setNegotiatingId] = useState<string | null>(null);

  useEffect(() => {
    if (
      !isClient ||
      !shellCampaign ||
      typeof map === 'string' ||
      localMarketRefusal(shellCampaign, store.getState().dayAdvanceInFlight)
    )
      return;
    const extended = shellCampaign as ICampaignWithCommand;
    if (
      extended.contractMarket !== undefined ||
      shellCampaign.options.contractMarketMethod === 'none'
    )
      return;
    const values = loadCompanyBattleValues(
      shellCampaign,
      useCampaignRosterStore.getState().units,
    );
    if (values) {
      let isCurrent = true;
      void values.then(() => isCurrent && setValuesRead((count) => count + 1));
      return () => {
        isCurrent = false;
      };
    }
    const offers = generateAtBContracts(
      shellCampaign,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        entries: useCampaignRosterStore.getState().pilots,
        pilots: buildPilotLookup(usePilotStore.getState().pilots),
      },
    );
    store.getState().updateCampaign({
      contractMarket: {
        offers,
        declinedOfferIds: [],
        drawnOn: campaignDay(shellCampaign.currentDate),
      },
    } as Partial<ICampaign>);
  }, [isClient, shellCampaign, store, dayAdvanceInFlight, map, valuesRead]);

  const offers = useMemo(
    () =>
      shellCampaign
        ? selectVisibleContractOffers(shellCampaign).map((offer) =>
            contractUnderOptions(shellCampaign.options, offer),
          )
        : [],
    [shellCampaign],
  );
  const pendingPage = renderPendingCampaignPage(shell, CONTRACT_MARKET_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const negotiating = offers.find(({ id }) => id === negotiatingId);
  const frame = {
    title: 'Contract Market',
    subtitle: `${plural(offers.length, 'contract')} on offer`,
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
    // The campaign host signs the offer it has stored, so agreed terms go first.
    const { dirty, saveCampaign } = useCampaignPersistenceStore.getState();
    if (dirty && (await saveCampaign()).status !== 'saved') {
      setActionError('The campaign could not be saved, so nothing was signed.');
      setBusyOfferId(null);
      return;
    }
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
  };

  const handleAccept = async (offerId: string): Promise<void> => {
    if (busyOfferId !== null) return;
    if (campaign.coopSession?.mode === 'host') {
      void handleCoopAccept(offerId);
      return;
    }
    setActionError(null);
    setBusyOfferId(offerId);
    // The contract starts when the company can be there, which the map tells.
    const result = await withStarMap(undefined, () =>
      acceptContractOffer(offerId),
    );
    setBusyOfferId(null);
    if (result && !result.applied)
      setActionError(result.reason ?? 'The contract is no longer available.');
  };

  const handleDecline = async (offerId: string): Promise<void> => {
    if (busyOfferId !== null) return;
    setActionError(null);
    setBusyOfferId(offerId);
    const result = declineContractOffer(offerId);
    // Saved before the next command, which the campaign host commits itself.
    if (result.applied && campaign.coopSession)
      await useCampaignPersistenceStore.getState().saveCampaign();
    setBusyOfferId(null);
    if (!result.applied) {
      setActionError(result.reason ?? 'The contract is no longer available.');
      return;
    }
  };

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      <div id="market-blocked-reason">
        <Notice tone="info" className="mb-3">
          {blockedReason}
        </Notice>
        <Notice tone="warning" className="mb-3">
          {map === 'failed' &&
          (campaign as ICampaignWithCommand).contractMarket === undefined
            ? 'The star map could not be loaded, so there are no new offers yet. Check the connection and reload.'
            : undefined}
        </Notice>
      </div>
      <CampaignCommandBody
        actionError={actionError}
        campaignId={campaign.id}
        loadStatus={loadStatus}
        onClearActionError={() => setActionError(null)}
      >
        <ContractMarketPanel
          offers={offers}
          campaign={campaign}
          onAccept={(offerId) => void handleAccept(offerId)}
          onDecline={(offerId) => void handleDecline(offerId)}
          onNegotiate={
            campaign.coopSession?.mode === 'guest'
              ? undefined
              : setNegotiatingId
          }
          busyOfferId={busyOfferId}
          blockedReason={blockedReason}
          marketOff={campaign.options.contractMarketMethod === 'none'}
          campaignHref={`/gameplay/campaigns/${campaign.id}`}
        />
      </CampaignCommandBody>
      {negotiating?.terms && (
        <NegotiateDialog
          // Haggling makes a new offer, so the moves start from it again.
          key={`${negotiating.id}-${negotiating.terms.haggle ? 'haggled' : 'new'}`}
          campaignId={campaign.id}
          campaign={campaign}
          offer={negotiating}
          terms={negotiating.terms}
          onClose={() => setNegotiatingId(null)}
        />
      )}
    </CampaignPageFrameFromShell>
  );
}
