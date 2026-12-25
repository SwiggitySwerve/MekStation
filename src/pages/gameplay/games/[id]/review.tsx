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
import { Button, buttonClasses } from '@/components/ui/Button';
import { LoadingState } from '@/components/ui/LoadingState';
import { Notice } from '@/components/ui/Notice';
import { PageError } from '@/components/ui/PageLayout';
import {
  loadPilotVaultFor,
  writesPilotVault,
} from '@/lib/campaign/processors/pilotVaultReadiness';
import { applyPostBattle } from '@/lib/campaign/processors/postBattleProcessor';
import { previewBattleSettlement } from '@/lib/campaign/processors/previewBattleSettlement';
import { loadWreckDesigns } from '@/lib/campaign/salvage/wreckDesigns';
import { isOutcomeApplied } from '@/stores/campaign/campaignBattleOutcomeState';
import { emitBattleActivityEntries } from '@/stores/campaign/campaignDayActivity';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { announceAwardGrants } from '@/stores/campaign/useAwardNoticeStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

// =============================================================================
// Presentational Screen
// =============================================================================

export interface PostBattleReviewScreenProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** The salvage report, recorded or previewed; null when there is none. */
  readonly salvageReport?: ISalvageReport | null;
  /** This battle's repair tickets; null when they could not be worked out. */
  readonly repairTickets?: readonly IRepairTicket[] | null;
  /** Shown above the panels while their figures are a preview. */
  readonly previewNote?: string | null;
  /** Resolved contract metadata for the contract panel. */
  readonly contractName?: string | null;
  readonly contractStatus?: MissionStatus | null;
  /** Pilot name lookup keyed by unit id. */
  readonly pilotNames?: Readonly<Record<string, string>>;
  /** Career kills before this battle, keyed by unit id. */
  readonly careerKills?: Readonly<Record<string, number>>;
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
  salvageReport = null,
  repairTickets = null,
  previewNote = null,
  contractName = null,
  contractStatus = null,
  pilotNames = {},
  careerKills,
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
          <CasualtyPanel outcome={outcome} playerSide={playerSide} />
          <PilotXpPanel
            outcome={outcome}
            playerSide={playerSide}
            pilotNames={pilotNames}
            careerKills={careerKills}
            options={campaignOptions}
          />
          <SalvagePanel report={salvageReport} />
          <ContractPanel
            outcome={outcome}
            contractStatus={contractStatus}
            contractName={contractName}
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
            href="/gameplay/encounters"
            className={buttonClasses('ghost')}
            data-testid="review-back-link"
          >
            Back to Encounters
          </Link>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Page Wrapper
// =============================================================================

/**
 * The battle's result: waiting to be applied, or kept by the campaign since
 * it was. Null when neither has it — caller renders the empty state.
 */
function findOutcome(
  store: ReturnType<typeof useCampaignStore>,
  matchId: string,
): ICombatOutcome | null {
  if (!matchId) return null;
  const { campaign, getPendingOutcomes } = store.getState();
  return (
    [
      ...getPendingOutcomes(),
      ...(campaign?.recentlyAppliedOutcomes ?? []),
    ].find((one) => one.matchId === matchId) ?? null
  );
}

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

  // Snapshot of this match's outcome. Re-derived when matchId changes; we
  // don't subscribe to the full queue because we only care about this one
  // match's outcome existing.
  const outcome = useMemo<ICombatOutcome | null>(() => {
    if (!isClient) return null;
    return findOutcome(store, matchId);
  }, [isClient, store, matchId]);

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

  if (!isClient) {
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
          backLink="/gameplay/encounters"
          backLabel="Back to Encounters"
        />
      </div>
    );
  }

  /**
   * Apply the outcome to the campaign and mark it reviewed. Uses the
   * processor's `applyPostBattle` so the same idempotency / status
   * mapping logic the day pipeline runs is exercised here too.
   * `markBattleReviewed` stamps the reviewed-at timestamp AND drains
   * the pending queue so the dashboard banner stops surfacing it.
   * A pilot vault that never loaded loads first (loadPilotVaultFor); if
   * it fails, the apply below is refused like any other failed apply.
   */
  const handleApply = (): void => {
    const campaign = store.getState().campaign;
    const vaultLoad = campaign
      ? loadPilotVaultFor(campaign, [outcome], campaignDayStores)
      : null;
    if (!vaultLoad) {
      applyOutcomeNow();
      return;
    }
    setIsApplying(true);
    void vaultLoad.then(applyOutcomeNow);
  };

  const applyOutcomeNow = (): void => {
    setIsApplying(true);
    try {
      const state = store.getState();
      const campaign = state.campaign;
      if (!campaign) {
        // No campaign loaded — fall back to just marking reviewed so
        // the user isn't stuck. Real-world this branch is unreachable
        // because the outcome could only have been enqueued against
        // a loaded campaign.
        state.markBattleReviewed(outcome.matchId);
        setApplied(true);
        return;
      }
      if (isOutcomeApplied(state, campaign, outcome.matchId)) return;
      let result: ReturnType<typeof applyPostBattle>;
      try {
        result = applyPostBattle(outcome, campaign, campaignDayStores);
      } catch (err) {
        // T3: a failed apply commits nothing and leaves the outcome queued,
        // so record the error and offer the retry instead of reviewing it.
        const error = err instanceof Error ? err.message : String(err);
        store.setState({
          outcomeApplyErrors: {
            ...store.getState().outcomeApplyErrors,
            [outcome.matchId]: error,
          },
        });
        setRetryFailureMessage(error);
        return;
      }
      // The roster change has already updated the forces; keep those.
      const { forces: _before, ...settled } = result.campaign;
      state.updateCampaign(settled);
      announceAwardGrants(result.events);
      emitBattleActivityEntries(
        state.appendActivityLogEntry,
        result.campaign,
        result.events,
      );
      state.markBattleReviewed(outcome.matchId);
      if (result.summary.errors.length > 0) {
        const error = result.summary.errors.join('; ');
        store.setState({
          outcomeApplyErrors: {
            ...store.getState().outcomeApplyErrors,
            [outcome.matchId]: error,
          },
        });
        setRetryFailureMessage(error);
        return;
      }
      setApplied(true);
      // Per `wire-encounter-to-campaign-round-trip` Wave 5 (task 4.3):
      // navigate to the campaign dashboard with `?pendingBattle=<matchId>`
      // so the dashboard can highlight the just-applied outcome. The
      // campaign id comes from the live store; falls back to the
      // campaigns index when somehow the campaign disappeared mid-flow.
      const target = `/gameplay/campaigns/${campaign.id}?pendingBattle=${outcome.matchId}`;
      void router.push(target);
    } finally {
      setIsApplying(false);
    }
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
        const campaign = store.getState().campaign;
        if (campaign) {
          const target = `/gameplay/campaigns/${campaign.id}?pendingBattle=${outcome.matchId}`;
          void router.push(target);
        }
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
  const recordedReport = campaign?.salvageReports?.[outcome.matchId];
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
        outcome={outcome}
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
        pilotNames={rosterPilotNames(outcome)}
        careerKills={rosterCareerKills(outcome, outcomeApplied)}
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
