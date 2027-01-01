import Link from 'next/link';
import React, { useEffect, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { HiringPanel } from '@/components/campaign/command/HiringPanel';
import { StarMapFailedNotice } from '@/components/campaign/StarMapFailedNotice';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Notice } from '@/components/ui';
import { selectPersonnelMarket } from '@/lib/campaign/campaignCommandSelectors';
import {
  coopHireProblem,
  sendCoopHireOffer,
} from '@/lib/campaign/coop/coopMarketCommands';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import { isInTransit } from '@/lib/campaign/isInTransit';
import {
  coopMarketActionRefusal,
  localMarketRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import {
  initializePersonnelMarket,
  isPersonnelMarketEnabled,
} from '@/lib/campaign/markets/personnelMarket';
import {
  recruitsAreRare,
  uncountedRecruitsLine,
} from '@/lib/campaign/markets/recruitShare';
import { peopleInWords } from '@/lib/starmap/planetFactLines';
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

interface IRecruitOrigin {
  readonly text: string;
  /** Fewer than half of the applicants stay, so a bigger world helps. */
  readonly isRare?: boolean;
  /** Nobody lives there, so only travel helps. */
  readonly isUninhabited?: boolean;
}

/**
 * Where applicants come from, when the campaign limits them by population.
 * Nothing with the option or the market off, or until the star map is there; a
 * journey needs no map.
 */
function recruitOrigin(
  campaign: ICampaign,
  map: ReturnType<typeof useStarMap>['map'],
): IRecruitOrigin | undefined {
  const { options, arrivesOn, currentDate, currentSystemId } = campaign;
  if (!options.populationLimitsRecruits || !isPersonnelMarketEnabled(campaign))
    return undefined;
  if (isInTransit(arrivesOn, currentDate))
    return { text: 'No new applicants while the company travels.' };
  if (typeof map === 'string') return undefined;
  const system = map.findSystem(currentSystemId ?? 'terra', currentDate);
  if (!system) return undefined;
  const { name, isAbandoned } = system;
  // Applicants come from the whole system.
  const population = map.systemPopulationOn(system.id, currentDate);
  if (!recruitsAreRare(population ?? 0, currentDate))
    return {
      text: `Applicants come from ${name}, ${peopleInWords(population ?? 0)} people.`,
    };
  const isUninhabited = isAbandoned || population === 0;
  const uncounted = uncountedRecruitsLine({ name, population, isAbandoned });
  if (uncounted) return { text: uncounted, isRare: true, isUninhabited };
  if (population === 0)
    return {
      text: `Nobody lives on ${name}, so hardly anyone applies.`,
      isRare: true,
      isUninhabited,
    };
  return {
    text: `Few people live on ${name} (${peopleInWords(population ?? 0)}), so applicants are rare.`,
    isRare: true,
  };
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

  const isLanded =
    !!shellCampaign?.options.populationLimitsRecruits &&
    !isInTransit(shellCampaign.arrivesOn, shellCampaign.currentDate);
  // A market opened on a recorded system counts its people, from the star map.
  const needsMap = isLanded && !!shellCampaign?.currentSystemId;
  // The line about where applicants come from reads it for Terra too.
  const { map, retry } = useStarMap(isLanded);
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
    // It stands on the page without a copy in the browser storage.
    writeIfRoom(() => store.getState().updateCampaign(initialized));
  }, [isClient, shellCampaign, store, dayAdvanceInFlight, isWaiting]);

  const pendingPage = renderPendingCampaignPage(shell, HIRING_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const candidates = selectPersonnelMarket(campaign);
  const origin = recruitOrigin(campaign, map);
  // Without the map nobody new can be counted in, so the page says it failed;
  // an empty market then is not said to be empty.
  const isMapMissing =
    needsMap && map === 'failed' && isPersonnelMarketEnabled(campaign);
  const toStarmap = origin?.isUninhabited && candidates.length === 0;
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
        {origin && (
          <p
            // 20 px to the first group: 8 padding and 12 margin.
            className="text-text-theme-secondary mb-3 pb-2 text-sm"
            data-testid="recruit-origin"
          >
            {origin.text}
            {origin.isRare && !toStarmap && (
              <>
                {' '}
                <Link
                  prefetch={false}
                  href={`/gameplay/campaigns/${campaign.id}/starmap`}
                  className="text-sky-400 hover:text-sky-200 pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                >
                  Travel to a bigger world to find more.
                </Link>
              </>
            )}
          </p>
        )}
        {isMapMissing && <StarMapFailedNotice onRetry={retry} />}
        {!(isMapMissing && candidates.length === 0) && (
          <HiringPanel
            candidates={candidates}
            onHire={(offerId) => void handleHire(offerId)}
            hiringOfferId={hiringOfferId}
            blockedReason={blockedReason}
            campaignHref={`/gameplay/campaigns/${campaign.id}`}
            // With the option off a journey does not stop applicants.
            isTravelling={
              !!campaign.options.populationLimitsRecruits &&
              isInTransit(campaign.arrivesOn, campaign.currentDate)
            }
            isRare={origin?.isRare}
            isUninhabited={origin?.isUninhabited}
          />
        )}
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
