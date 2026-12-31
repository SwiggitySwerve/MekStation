import React, { useEffect, useMemo, useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { MaybePromise } from '@/stores/campaign/useCampaignStore.types';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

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
import { tellCampaignLeft, whileOpen } from '@/stores/campaign/campaignVisit';
import { saveBeforeTrade } from '@/stores/campaign/saveBeforeTrade';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { withStarMap } from '@/stores/campaign/withStarMap';
import { usePilotStore } from '@/stores/usePilotStore';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { plural } from '@/utils/formatting/plural';

const CONTRACT_MARKET_LOADING = {
  title: 'Contract Market',
  subtitle: 'Loading contract market...',
} as const;

/**
 * The player's last choice about an offer. It counts while `isHere`: a page of
 * another campaign, or of this one opened again, starts without one.
 */
type OfferChoice = { readonly isHere: () => boolean } & (
  | {
      readonly status: 'saving';
      readonly offerId: string;
      /** The offers it was made from, which stand until it is saved. */
      readonly offers: readonly IContract[];
    }
  | { readonly status: 'refused'; readonly reason: string }
);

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
  const [lastChoice, setChoice] = useState<OfferChoice | null>(null);
  const choice = lastChoice?.isHere() ? lastChoice : null;
  // Goes up once the Battle Values new offers pay journeys by are there.
  const [valuesRead, setValuesRead] = useState(0);
  const [negotiation, setNegotiation] = useState<{
    readonly offerId: string;
    readonly isHere: () => boolean;
  } | null>(null);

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
    // They stand on the page without a copy in the browser storage.
    writeIfRoom(() =>
      store.getState().updateCampaign({
        contractMarket: {
          offers,
          declinedOfferIds: [],
          drawnOn: campaignDay(shellCampaign.currentDate),
        },
      } as Partial<ICampaign>),
    );
  }, [isClient, shellCampaign, store, dayAdvanceInFlight, map, valuesRead]);

  const openOffers = useMemo(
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
  const saving = choice?.status === 'saving' ? choice : null;
  const offers = saving?.offers ?? openOffers;
  const refusal = choice?.status === 'refused' ? choice.reason : null;
  const negotiating = negotiation?.isHere()
    ? offers.find(({ id }) => id === negotiation.offerId)
    : undefined;
  const frame = {
    title: 'Contract Market',
    subtitle: `${plural(offers.length, 'contract')} on offer`,
    currentPage: 'contract-market',
    coopRouteId: 'contract-market',
  } as const;

  /**
   * Makes one choice about an offer and says whether it was saved. The offers
   * stay as they are, and closed to another choice, until it is answered.
   */
  const choose = async (
    offerId: string,
    make: (
      isHere: () => boolean,
    ) => MaybePromise<ICommandActionResult | undefined>,
  ): Promise<boolean> => {
    if (saving) return false;
    const isHere = whileOpen();
    const mine: OfferChoice = { status: 'saving', isHere, offerId, offers };
    setChoice(mine);
    let result: ICommandActionResult | undefined;
    try {
      result = await make(isHere);
    } catch (error) {
      result = {
        applied: false,
        reason: error instanceof Error ? error.message : undefined,
      };
    }
    const reason = result?.reason ?? 'The contract is no longer available.';
    // A choice made since, on a later visit, is not this one's to answer.
    setChoice((current) =>
      current !== mine
        ? current
        : result && !result.applied
          ? { status: 'refused', isHere, reason }
          : null,
    );
    return !!result?.applied && isHere();
  };

  /**
   * A co-op host's Accept goes to the campaign host as `AcceptContract`; the
   * acceptance reaches this page through the ledger, which hides the
   * consumed offer. Nothing is written locally.
   */
  const signWithHost = async (
    offer: IContract,
  ): Promise<ICommandActionResult> => {
    // The campaign host signs the offer it has stored, so agreed terms go first.
    const unsaved = await saveBeforeTrade();
    if (unsaved) return { applied: false, reason: unsaved };
    const answer = await sendCoopAcceptContract(campaign, offer);
    if (answer !== null)
      return { applied: false, reason: coopAcceptRefusalMessage(answer) };
    await useCampaignPersistenceStore.getState().refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: campaign.id },
    });
    return { applied: true };
  };

  const handleAccept = (offer: IContract): Promise<boolean> =>
    choose(offer.id, (isHere) =>
      campaign.coopSession?.mode === 'host'
        ? signWithHost(offer)
        : // The contract starts when the company can be there, which the map tells.
          withStarMap(undefined, () =>
            isHere()
              ? acceptContractOffer(offer.id)
              : { applied: false, reason: tellCampaignLeft() },
          ),
    );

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
        // The dialog says it itself.
        actionError={negotiating ? null : refusal}
        campaignId={campaign.id}
        loadStatus={loadStatus}
        onClearActionError={() => setChoice(null)}
      >
        <ContractMarketPanel
          offers={offers}
          campaign={campaign}
          onAccept={(offerId) => {
            const offer = offers.find(({ id }) => id === offerId);
            if (offer) void handleAccept(offer);
          }}
          onDecline={(offerId) =>
            void choose(offerId, () => declineContractOffer(offerId))
          }
          onNegotiate={
            campaign.coopSession?.mode === 'guest'
              ? undefined
              : (offerId) => {
                  setChoice(null);
                  setNegotiation({ offerId, isHere: whileOpen() });
                }
          }
          busyOfferId={saving?.offerId}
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
          isSaving={saving !== null}
          saveRefusal={refusal ?? undefined}
          onChoose={(make) => choose(negotiating.id, make)}
          onClose={() => {
            setChoice(null);
            setNegotiation(null);
          }}
        />
      )}
    </CampaignPageFrameFromShell>
  );
}
