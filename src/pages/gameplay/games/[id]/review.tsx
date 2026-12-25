/**
 * Post-Battle Review Page
 *
 * Rich review surface bridging the tactical session and the campaign
 * queue. Renders the six post-battle panels (header, casualty, pilot
 * XP, salvage, contract, repair preview) and provides a single
 * "Apply Outcome" CTA that drains the matching outcome from the
 * campaign store via `applyPostBattle`.
 *
 * Pages Router (this project does NOT use the App Router). Layout
 * mirrors the Phase 1 victory screen so the two pages feel like
 * siblings.
 */

import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useId, useMemo, useState } from 'react';

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageReport } from '@/types/campaign/Salvage';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import {
  CasualtyPanel,
  ContractPanel,
  PilotXpPanel,
  PostBattleHeader,
  RepairPreviewPanel,
  SalvagePanel,
} from '@/components/gameplay/post-battle';
import { useReviewedCrews } from '@/components/gameplay/post-battle/useReviewedCrews';
import { Button, buttonClasses } from '@/components/ui/Button';
import { LoadingState } from '@/components/ui/LoadingState';
import { Notice } from '@/components/ui/Notice';
import { PageError } from '@/components/ui/PageLayout';
import { destroyedAllies } from '@/lib/campaign/contracts/contractBattles';
import {
  reviewedUnitNames,
  type IReviewedCrew,
} from '@/lib/campaign/processors/crewResults';
import { writesPilotVault } from '@/lib/campaign/processors/pilotVaultReadiness';
import { previewBattleSettlement } from '@/lib/campaign/processors/previewBattleSettlement';
import { withDriversRolled } from '@/lib/campaign/processors/vehicleCrewFate';
import { salvageReport } from '@/lib/campaign/salvage/storedSalvage';
import { loadWreckDesigns } from '@/lib/campaign/salvage/wreckDesigns';
import { encounterHome } from '@/lib/encounters/encounterRouteIdentity';
import { isOutcomeApplied } from '@/stores/campaign/campaignBattleOutcomeState';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { openCampaignFromServer } from '@/stores/campaign/campaignResultKeeping';
import { isPromiseLike } from '@/stores/campaign/maybePromise';
import {
  applyReviewedOutcome,
  findOutcome,
  type ReviewedApplyResult,
} from '@/stores/campaign/reviewedOutcome';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { hasContractLifecycleRule } from '@/types/campaign/ContractLifecycleRules';
import { type IMission, isContract } from '@/types/campaign/Mission';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

// =============================================================================
// Presentational Screen
// =============================================================================

export interface PostBattleReviewScreenProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** The campaign the result is part of, which the page leads back to. */
  readonly campaignId?: string;
  /** The salvage report, recorded or previewed; null when there is none. */
  readonly salvageReport?: ISalvageReport | null;
  /** This battle's repair tickets; null when they could not be worked out. */
  readonly repairTickets?: readonly IRepairTicket[] | null;
  /** Shown above the panels while their figures are a preview. */
  readonly previewNote?: string | null;
  /** Resolved contract metadata for the contract panel. */
  readonly contractName?: string | null;
  readonly contractStatus?: MissionStatus | null;
  readonly alliesLost?: readonly string[];
  /** The roster's unit names, keyed by unit id. */
  readonly unitNames?: Readonly<Record<string, string>>;
  /** Pilot name lookup keyed by unit id. */
  readonly pilotNames?: Readonly<Record<string, string>>;
  /** Career kills before this battle, keyed by unit id. */
  readonly careerKills?: Readonly<Record<string, number>>;
  /** The crews of several people, keyed by unit id. */
  readonly crews?: Readonly<Record<string, IReviewedCrew>>;
  /** Side this UI player controls. Defaults to Player. */
  readonly playerSide?: GameSide;
  /** The campaign's options, which the XP preview reads. */
  readonly campaignOptions?: ICampaignOptions;
  /** Click handler for "Apply Outcome" CTA. */
  readonly onApply?: () => void;
  /** True while the apply action is in flight. */
  readonly isApplying?: boolean;
  /** Disables the apply button (e.g., outcome already applied). */
  readonly applyDisabled?: boolean;
  /**
   * Per `wire-encounter-to-campaign-round-trip` Wave 5 §11.2: error
   * message recorded by the post-battle processor on its last try to
   * apply this outcome. When set, the screen renders an inline error
   * panel + a "Try Again" button.
   */
  readonly applyError?: string | null;
  /** Click handler for the "Try Again" button (Wave 5 §11.3). */
  readonly onRetry?: () => void;
  /** True while the retry action is in flight. */
  readonly isRetrying?: boolean;
}

/**
 * Pure presentational shell. Test wrapper renders this directly with
 * synthetic data so we don't need to mock the router or stores.
 */
export function PostBattleReviewScreen({
  outcome,
  campaignId,
  salvageReport = null,
  repairTickets = null,
  previewNote = null,
  contractName = null,
  contractStatus = null,
  alliesLost,
  unitNames,
  pilotNames = {},
  careerKills,
  crews,
  playerSide = GameSide.Player,
  campaignOptions,
  onApply,
  isApplying = false,
  applyDisabled = false,
  applyError = null,
  onRetry,
  isRetrying = false,
}: PostBattleReviewScreenProps): React.ReactElement {
  const appliedNoteId = useId();
  const home = encounterHome(campaignId);
  return (
    <div
      className="bg-surface-deep min-h-screen px-4 py-10 sm:px-6"
      data-testid="post-battle-review-screen"
    >
      <div className="mx-auto max-w-6xl">
        <PostBattleHeader
          outcome={outcome}
          playerSide={playerSide}
          contractName={contractName}
        />

        {previewNote && (
          <p
            className="text-text-theme-secondary mb-4 text-sm"
            data-testid="settlement-preview-note"
          >
            {previewNote}
          </p>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <CasualtyPanel
            outcome={outcome}
            playerSide={playerSide}
            unitNames={unitNames}
            pilotNames={pilotNames}
          />
          <PilotXpPanel
            outcome={outcome}
            playerSide={playerSide}
            pilotNames={pilotNames}
            careerKills={careerKills}
            crews={crews}
            options={campaignOptions}
          />
          <SalvagePanel report={salvageReport} />
          <ContractPanel
            outcome={outcome}
            contractStatus={contractStatus}
            contractName={contractName}
            alliesLost={alliesLost}
          />
          <div className="lg:col-span-2">
            <RepairPreviewPanel tickets={repairTickets} />
          </div>
        </div>

        {applyError && (
          <Notice
            title="The outcome could not be applied."
            className="mt-8"
            data-testid="apply-error-panel"
            action={
              onRetry && (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={onRetry}
                  disabled={isRetrying}
                  data-testid="retry-application-cta"
                >
                  {isRetrying ? 'Trying Again…' : 'Try Again'}
                </Button>
              )
            }
          >
            <p data-testid="apply-error-message">{applyError}</p>
          </Notice>
        )}

        <div className="mt-10 flex flex-col items-center gap-3">
          <Button
            variant="primary"
            size="lg"
            onClick={onApply}
            disabled={applyDisabled || isApplying || !onApply}
            aria-describedby={applyDisabled ? appliedNoteId : undefined}
            data-testid="apply-outcome-cta"
          >
            {isApplying ? 'Applying…' : 'Apply Outcome'}
          </Button>
          {applyDisabled && (
            <p id={appliedNoteId} className="text-text-theme-secondary text-sm">
              This outcome is already part of the campaign.
            </p>
          )}
          <Link
            prefetch={false}
            href={home.backLink}
            className={buttonClasses('ghost')}
            data-testid="review-back-link"
          >
            {home.backLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Page Wrapper
// =============================================================================

/** The roster's name for each unit's pilot; units without one are left out. */
function rosterPilotNames(outcome: ICombatOutcome): Record<string, string> {
  const { pilots } = useCampaignRosterStore.getState();
  const names: Record<string, string> = {};
  for (const { unitId, pilotRef } of outcome.unitDeltas) {
    const pilot = pilots.find((p) => p.pilotId === (pilotRef ?? unitId));
    if (pilot) names[unitId] = pilot.pilotName;
  }
  return names;
}

/** The employer's units the battle cost a contract that keeps a score. */
function alliesLostBy(
  outcome: ICombatOutcome,
  mission: IMission | undefined,
): readonly string[] {
  const scored =
    mission &&
    isContract(mission) &&
    hasContractLifecycleRule(mission, 'stagedCompletion');
  if (!scored) return [];
  const { units } = outcome.report;
  return destroyedAllies(outcome).map(
    ({ unitId, unitRef }) =>
      units.find((unit) => unit.unitId === unitId)?.designation ??
      unitRef ??
      unitId,
  );
}

/** Each unit's pilot's kills before this battle, which counts once applied. */
function rosterCareerKills(
  outcome: ICombatOutcome,
  applied: boolean,
): Record<string, number> {
  const { pilots } = useCampaignRosterStore.getState();
  const kills: Record<string, number> = {};
  for (const { unitId, pilotRef } of outcome.unitDeltas) {
    const pilot = pilots.find((p) => p.pilotId === (pilotRef ?? unitId));
    if (!pilot) continue;
    const now = outcome.report.units.find((u) => u.unitId === unitId)?.kills;
    kills[unitId] = pilot.campaignKills - (applied ? (now ?? 0) : 0);
  }
  return kills;
}

export default function PostBattleReviewPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;
  const matchId = typeof id === 'string' ? id : '';

  const store = useCampaignStore();

  // Hydration guard — store reads happen client-side only so SSR
  // never renders a half-formed page.
  const [isClient, setIsClient] = useState(false);
  useEffect(() => {
    setIsClient(true);
  }, []);

  // Whether the server was asked for a result this browser does not have.
  const [asked, setAsked] = useState(false);

  // Snapshot of this match's outcome. Re-derived when matchId changes; we
  // don't subscribe to the full queue because we only care about this one
  // match's outcome existing.
  const outcome = useMemo<ICombatOutcome | null>(() => {
    // Read once more when the server's campaign is open.
    if (!isClient && !asked) return null;
    return findOutcome(store, matchId);
  }, [isClient, store, matchId, asked]);

  const crews = useReviewedCrews(outcome);

  const missing = isClient && matchId !== '' && !outcome;
  useEffect(() => {
    if (!missing) return;
    const opening = openCampaignFromServer();
    if (opening) void opening.then(() => setAsked(true));
    else setAsked(true);
  }, [missing]);

  // Salvage names and prices wrecks from designs that load asynchronously, so
  // its preview waits for them, as the day advance does.
  const [designsReadyFor, setDesignsReadyFor] = useState<string | null>(null);
  useEffect(() => {
    if (!outcome) return;
    const ready = () => setDesignsReadyFor(outcome.matchId);
    const load = loadWreckDesigns([
      outcome,
      ...store.getState().getPendingOutcomes(),
    ]);
    if (load) void load.then(ready);
    else ready();
  }, [outcome, store]);

  const [isApplying, setIsApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryFailureMessage, setRetryFailureMessage] = useState<string | null>(
    null,
  );

  if (!isClient || (missing && !asked)) {
    return (
      <LoadingState
        fullPage
        message="Loading post-battle review…"
        data-testid="review-loading"
      />
    );
  }

  if (!outcome) {
    return (
      <div data-testid="review-no-outcome">
        <PageError
          title="Nothing to Review"
          message="No battle result is waiting here. It may already be part of the campaign."
          {...encounterHome(store.getState().campaign?.id)}
        />
      </div>
    );
  }

  const handleApply = (): void => {
    setIsApplying(true);
    const result = applyReviewedOutcome(store, outcome);
    if (isPromiseLike(result)) void result.then(settleApply);
    else settleApply(result);
  };

  const settleApply = (result: ReviewedApplyResult): void => {
    setIsApplying(false);
    if ('failure' in result) {
      setRetryFailureMessage(result.failure);
      return;
    }
    setApplied(true);
    if (result.applied) returnToCampaign();
  };

  /**
   * Per `wire-encounter-to-campaign-round-trip` Wave 5 (task 4.3): the
   * dashboard highlights the just-applied outcome named in `pendingBattle`.
   */
  const returnToCampaign = (): void => {
    const campaign = store.getState().campaign;
    if (!campaign) return;
    void router.push(
      `/gameplay/campaigns/${campaign.id}?pendingBattle=${outcome.matchId}`,
    );
  };

  /**
   * Per `wire-encounter-to-campaign-round-trip` Wave 5 §11.3: manual
   * retry path for an outcome the day pipeline failed to apply. Calls
   * the store's `retryOutcomeApplication` which mirrors the post-battle
   * processor's apply logic and clears the recorded error on success.
   */
  const handleRetry = (): void => {
    setIsRetrying(true);
    setRetryFailureMessage(null);
    // A pilot vault that never loaded loads first (the store's retry).
    const retried = store.getState().retryOutcomeApplication(outcome.matchId);
    if (typeof retried === 'boolean') {
      settleRetry(retried);
      return;
    }
    void retried.then(settleRetry);
  };

  const settleRetry = (ok: boolean): void => {
    try {
      if (ok) {
        setApplied(true);
        returnToCampaign();
      } else {
        // The store stamps the latest error onto outcomeApplyErrors;
        // we surface a generic "still failing" hint here. The detailed
        // message is available via the live store snapshot used in
        // `applyError` below.
        setRetryFailureMessage(
          'The outcome still could not be applied. Try again.',
        );
      }
    } finally {
      setIsRetrying(false);
    }
  };

  // Live error message for this specific match (if any).
  const applyError =
    store.getState().getOutcomeApplyErrors()[outcome.matchId] ??
    retryFailureMessage ??
    null;
  const outcomeApplied = isOutcomeApplied(
    store.getState(),
    store.getState().campaign,
    outcome.matchId,
  );

  // What the campaign has recorded for this battle wins; until it has any, the
  // day's own steps are previewed on the campaign as it is.
  const campaign = store.getState().campaign;
  const recordedReport = campaign && salvageReport(campaign, outcome.matchId);
  const recordedTickets =
    campaign?.repairQueue?.filter(
      (ticket) => ticket.matchId === outcome.matchId,
    ) ?? [];
  const recorded = recordedReport !== undefined || recordedTickets.length > 0;
  const preview =
    campaign && !recorded
      ? previewBattleSettlement({
          campaign,
          outcome,
          roster: useCampaignRosterStore.getState().pilots,
          pilots: campaignDayStores.vault.getState().pilots,
          nowIso: new Date().toISOString(),
          writesVault: writesPilotVault(campaign),
        })
      : null;
  const previewReport =
    designsReadyFor === outcome.matchId ? preview?.salvageReport : null;
  const previewNote =
    campaign?.coopSession?.mode === 'guest'
      ? "This is a preview: the host's campaign decides the final salvage and repairs."
      : 'This is a preview: salvage and repairs can still change before the campaign day advances.';

  return (
    <>
      <Head>
        <title>Post-Battle Review — MekStation</title>
      </Head>
      <PostBattleReviewScreen
        outcome={campaign ? withDriversRolled(campaign, outcome) : outcome}
        campaignId={campaign?.id}
        playerSide={GameSide.Player}
        salvageReport={recordedReport ?? previewReport}
        repairTickets={
          recorded ? recordedTickets : (preview?.repairTickets ?? null)
        }
        previewNote={preview ? previewNote : null}
        contractName={
          outcome.contractId
            ? campaign?.missions.get(outcome.contractId)?.name
            : null
        }
        // Once recorded the campaign has it; until then the preview does.
        contractStatus={
          recorded
            ? campaign?.missions.get(outcome.contractId ?? '')?.status
            : preview?.contractStatus
        }
        alliesLost={alliesLostBy(
          outcome,
          campaign?.missions.get(outcome.contractId ?? ''),
        )}
        unitNames={
          campaign
            ? reviewedUnitNames(
                campaign,
                outcome,
                useCampaignRosterStore.getState().units,
              )
            : undefined
        }
        pilotNames={rosterPilotNames(outcome)}
        careerKills={rosterCareerKills(outcome, outcomeApplied)}
        crews={crews}
        campaignOptions={campaign?.options}
        onApply={handleApply}
        isApplying={isApplying}
        applyDisabled={applied || outcomeApplied}
        applyError={applyError}
        onRetry={outcomeApplied ? undefined : handleRetry}
        isRetrying={isRetrying}
      />
    </>
  );
}
