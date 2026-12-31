import React, { useEffect, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { HiringPanel } from '@/components/campaign/command/HiringPanel';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Notice } from '@/components/ui';
import { selectPersonnelMarket } from '@/lib/campaign/campaignCommandSelectors';
import {
  coopHireRefusalMessage,
  sendCoopHireOffer,
} from '@/lib/campaign/coop/coopMarketCommands';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import { isInTransit } from '@/lib/campaign/isInTransit';
import {
  coopMarketActionRefusal,
  localMarketRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import { FULL_RECRUITMENT_POPULATION } from '@/lib/campaign/markets/recruitShare';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { hireFromMarket } from '@/stores/campaign/saveTrade';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { plural } from '@/utils/formatting/plural';

const HIRING_LOADING = {
  title: 'Personnel & Hiring',
  subtitle: 'Loading hiring market...',
} as const;

/** A world's people in words: 5,700, 7.3 million, 8.9 billion. */
const people = (count: number): string =>
  new Intl.NumberFormat(
    'en-US',
    count < 1_000_000 ? {} : { notation: 'compact', compactDisplay: 'long' },
  ).format(count);

/**
 * The line that says where applicants come from, when the campaign limits them
 * by population. Nothing with the option or the market off, or until the star
 * map is there; a journey needs no map.
 */
function useRecruitOrigin(campaign: ICampaign | null): string | undefined {
  const isLimited =
    !!campaign?.options.populationLimitsRecruits &&
    (campaign.options.personnelMarketStyle ?? PersonnelMarketStyle.DISABLED) !==
      PersonnelMarketStyle.DISABLED;
  const isTravelling =
    !!campaign && isInTransit(campaign.arrivesOn, campaign.currentDate);
  const { map } = useStarMap(isLimited && !isTravelling);
  if (!campaign || !isLimited) return undefined;
  if (isTravelling) return 'Nobody applies while the company travels.';
  if (typeof map === 'string') return undefined;
  const system = map.findSystem(
    campaign.currentSystemId ?? 'terra',
    campaign.currentDate,
  );
  if (!system) return undefined;
  const { name, population = 0 } = system;
  if (population >= FULL_RECRUITMENT_POPULATION)
    return `Applicants come from ${name}, ${people(population)} people.`;
  const count = population > 0 ? ` (${people(population)})` : '';
  return `Few people live on ${name}${count}, so applicants are rare.`;
}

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

  const origin = useRecruitOrigin(shellCampaign);
  // A market opened on a recorded system counts its people, from the star map.
  const needsMap =
    !!shellCampaign?.options.populationLimitsRecruits &&
    !!shellCampaign.currentSystemId &&
    !isInTransit(shellCampaign.arrivesOn, shellCampaign.currentDate);
  const { map } = useStarMap(needsMap);
  const isWaiting = needsMap && typeof map === 'string';

  // Local old saves may predate creation-time initialization. Co-op
  // continues reading its saved source market rather than this fallback.
  useEffect(() => {
    if (
      !isClient ||
      !shellCampaign ||
      isWaiting ||
      localMarketRefusal(shellCampaign, store.getState().dayAdvanceInFlight)
    )
      return;
    const initialized = initializePersonnelMarket(shellCampaign);
    if (initialized === shellCampaign) return;
    store.getState().updateCampaign(initialized);
  }, [isClient, shellCampaign, store, dayAdvanceInFlight, isWaiting]);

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
   * Nothing is written locally, and the button stays held until the host
   * answers.
   */
  const handleCoopHire = async (offerId: string): Promise<void> => {
    setActionError(null);
    setHiringOfferId(offerId);
    const refusal = await sendCoopHireOffer(campaign, offerId);
    if (refusal === null) {
      await useCampaignPersistenceStore
        .getState()
        .refreshAfterCommittedCommand({
          kind: 'committed',
          state: { campaignId: campaign.id },
        });
    } else {
      setActionError(coopHireRefusalMessage(refusal));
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
        {origin && (
          <p className="text-text-theme-secondary mb-3 text-sm">{origin}</p>
        )}
        <HiringPanel
          candidates={candidates}
          onHire={(offerId) => void handleHire(offerId)}
          hiringOfferId={hiringOfferId}
          blockedReason={blockedReason}
          campaignHref={`/gameplay/campaigns/${campaign.id}`}
          isTravelling={isInTransit(campaign.arrivesOn, campaign.currentDate)}
        />
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
