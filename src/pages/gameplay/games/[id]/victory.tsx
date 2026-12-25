/**
 * Victory / Defeat Screen
 *
 * Wires the orphaned `derivePostBattleReport` engine helper into a
 * real route: shows VICTORY / DEFEAT / DRAW based on the report's
 * winner, the human-readable victory reason, the MVP card, and a
 * full per-unit summary table. Bottom CTA returns to the encounter
 * hub.
 *
 * Loads the session from the in-memory `useGameplayStore` (same
 * source the gameplay page wrote to) — mirrors `replay.tsx`'s
 * client-only hydration pattern so SSR builds cleanly.
 */

import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { DataColumn } from '@/components/ui/DataTable';
import type { IGameSession } from '@/types/gameplay';

import { SaveReplayButton } from '@/components/audit/replay/SaveReplayButton';
import { BattleSidesProvider } from '@/components/gameplay/battleSidesContext';
import { MvpDisplay } from '@/components/gameplay/MvpDisplay';
import { BattleLosses } from '@/components/gameplay/post-battle/BattleLosses';
import {
  battleResultBanner,
  freeForAllWinner,
} from '@/components/gameplay/post-battle/battleResultBanner';
import {
  PostBattleResultLinks,
  useIsActiveQuickGameMatch,
} from '@/components/gameplay/post-battle/PostBattleResultLinks';
import {
  UNIT_RESULT_COLUMNS,
  UNIT_RESULT_TABLE_CLASS,
} from '@/components/gameplay/post-battle/unitResultColumns';
import { useNamedReport } from '@/components/gameplay/post-battle/useNamedReport';
import {
  unitStatusKind,
  UNIT_STATUS_LABEL,
  UNIT_STATUS_TONE,
} from '@/components/gameplay/soloReview/unitStatusWording';
import { CompletedVolley } from '@/components/gameplay/turnSequence/LocalTurnBar';
import { Button, buttonClasses } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { LoadingState } from '@/components/ui/LoadingState';
import { PageError } from '@/components/ui/PageLayout';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';
import {
  derivePostBattleReport,
  battleEndLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

// =============================================================================
// Presentational Screen
// =============================================================================

export interface VictoryScreenProps {
  /** Completed game session — must contain a GameEnded event. */
  readonly session: IGameSession;
  /** Side this UI player controls (defaults to Player). */
  readonly playerSide?: GameSide;
  /** Pilot name lookup keyed by unit id. */
  readonly pilotNames?: Record<string, string>;
  /** Optional callback for the back button (defaults to a Link). */
  readonly onBack?: () => void;
  /**
   * Per `wire-encounter-to-campaign-round-trip` Wave 5 (task 4.1): when
   * the session is part of a campaign (config.contractId set), surface
   * a "Continue to Review" CTA that navigates to the post-battle
   * review screen. The Phase 1 victory screen stays available for
   * standalone matches via the existing "Back to Encounter Hub" CTA.
   */
  readonly reviewHref?: string | null;
  /**
   * Show "Quick Game Results" (back to `/gameplay/quick`). The page
   * wrapper sets it only when the persisted Quick Game's active tactical
   * session is this match.
   */
  readonly showQuickGameResults?: boolean;
}

/**
 * Renders the victory/defeat screen. Pure presentational: no store
 * or router access — the page wrapper handles those concerns. This
 * makes the smoke test render a synthetic session directly without
 * mocking Next's router.
 */
export function VictoryScreen({
  session,
  playerSide = GameSide.Player,
  pilotNames = {},
  onBack,
  reviewHref = null,
  showQuickGameResults = false,
}: VictoryScreenProps): React.ReactElement {
  const report = useNamedReport(
    useMemo(() => derivePostBattleReport(session), [session]),
  );

  const {
    result: outcome,
    label: outcomeLabel,
    color: outcomeColorClass,
  } = battleResultBanner(report.winner, playerSide);

  const reasonText = battleEndLabel(report, outcome);
  const winnerName = freeForAllWinner(report);

  const unitColumns: DataColumn<IPostBattleReport['units'][number]>[] = [
    ...UNIT_RESULT_COLUMNS,
    {
      key: 'status',
      header: 'Status',
      cell: (unit) => {
        const state = session.currentState.units[unit.unitId];
        const kind = state ? unitStatusKind(state) : 'operational';
        return (
          <span className={UNIT_STATUS_TONE[kind]}>
            {UNIT_STATUS_LABEL[kind]}
          </span>
        );
      },
      className: 'text-right font-medium',
    },
  ];

  return (
    <BattleSidesProvider units={session.units}>
      <div
        className="bg-surface-deep min-h-screen px-4 py-10 sm:px-6"
        data-testid="victory-screen"
      >
        <div className="mx-auto max-w-5xl">
          {/* Outcome banner */}
          <div className="mb-8 text-center">
            <h1
              className={`text-6xl font-black tracking-tight ${outcomeColorClass}`}
              data-testid="victory-outcome"
              data-outcome={outcome}
            >
              {outcomeLabel}
            </h1>
            <p
              className="text-text-theme-secondary mt-3 text-lg"
              data-testid="victory-reason"
            >
              {reasonText}
              {winnerName && <> &middot; {winnerName}</>}
            </p>
          </div>

          {session.currentState.sequencedTurns && (
            <div className="mb-4">
              <CompletedVolley session={session} viewer={playerSide} />
            </div>
          )}
          {/* MVP card */}
          <div className="mb-8">
            {/* A Quick Game has no pilot roster: name the MVP by its unit. */}
            <MvpDisplay
              report={report}
              pilotNames={showQuickGameResults ? undefined : pilotNames}
            />
          </div>

          {/* Per-unit summary table */}
          <div
            className="bg-surface-base border-border-theme-subtle overflow-hidden rounded-lg border"
            data-testid="victory-unit-summary"
          >
            <DataTable
              label="Unit results"
              className={UNIT_RESULT_TABLE_CLASS}
              columns={unitColumns}
              rows={report.units}
              rowKey={(unit) => unit.unitId}
              rowProps={(unit) => ({
                'data-testid': `victory-unit-row-${unit.unitId}`,
              })}
            />
          </div>

          <BattleLosses report={report} className="mt-6" />

          {/* Wave 5: when this match is part of a campaign, surface a
            primary "Continue to Review" CTA — the player flows into the
            post-battle review page where the outcome is applied to the
            campaign and the contract closes out. The encounter-hub link
            stays available as a secondary action. */}
          <div className="mt-10 flex flex-col items-center gap-3">
            {reviewHref ? (
              <Link
                prefetch={false}
                href={reviewHref}
                className={buttonClasses('primary')}
                data-testid="victory-continue-to-review"
              >
                Continue to Review
              </Link>
            ) : null}
            {onBack ? (
              <Button
                variant={reviewHref ? 'secondary' : 'primary'}
                onClick={onBack}
                data-testid="victory-back"
              >
                Back to Encounter Hub
              </Button>
            ) : (
              <Link
                prefetch={false}
                href="/gameplay/encounters"
                className={buttonClasses(reviewHref ? 'secondary' : 'primary')}
                data-testid="victory-back"
              >
                Back to Encounter Hub
              </Link>
            )}
            <SaveReplayButton gameId={session.id} events={session.events} />
            <PostBattleResultLinks
              matchId={session.id}
              showQuickGameResults={showQuickGameResults}
              testIdPrefix="victory"
            />
          </div>
        </div>
      </div>
    </BattleSidesProvider>
  );
}

// =============================================================================
// Page Wrapper
// =============================================================================

/**
 * V211-02: after a reload the in-memory session is gone, but completed
 * matches are persisted server-side. Probe `GET /api/matches/:id` (the
 * loader the reload-safe `/gameplay/matches/<id>` report uses) and hand
 * off to that route; only fall back to the no-session guidance when
 * nothing was persisted.
 */
function usePersistedReportRecovery(
  needsRecovery: boolean,
  matchId: string,
): 'idle' | 'probing' | 'missing' {
  const router = useRouter();
  const replaceRef = useRef(router.replace);
  replaceRef.current = router.replace;
  const [state, setState] = useState<'idle' | 'probing' | 'missing'>('idle');

  useEffect(() => {
    if (!needsRecovery) {
      setState('idle');
      return;
    }
    let cancelled = false;
    setState('probing');
    const reportRoute = `/gameplay/matches/${matchId}`;
    fetch(`/api/matches/${matchId}?${REPLAY_FIDELITY_READER_MAX_QUERY}`)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          void replaceRef.current(reportRoute);
          return;
        }
        setState('missing');
      })
      .catch(() => {
        if (!cancelled) setState('missing');
      });
    return () => {
      cancelled = true;
    };
  }, [needsRecovery, matchId]);

  // The first client render precedes the probe effect; never flash the
  // no-session guidance before the persisted copy has been checked.
  return needsRecovery && state === 'idle' ? 'probing' : state;
}

export default function VictoryPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;
  const sessionId = typeof id === 'string' ? id : '';

  // Hydration guard — store reads happen client-side only so SSR
  // never renders a half-formed report.
  const [isClient, setIsClient] = useState(false);
  useEffect(() => {
    setIsClient(true);
  }, []);

  const session = useGameplayStore((s) => s.session);
  const pilotNames = useGameplayStore((s) => s.pilotNames);
  const isActiveQuickGameMatch = useIsActiveQuickGameMatch(sessionId);
  const recovery = usePersistedReportRecovery(
    isClient && Boolean(sessionId) && (!session || session.id !== sessionId),
    sessionId,
  );

  if (!isClient || recovery === 'probing') {
    return (
      <LoadingState
        fullPage
        message="Loading post-battle report..."
        data-testid="victory-loading"
      />
    );
  }

  // No session in the store → the user navigated here directly.
  // Bounce them back to the game session page so the engine can
  // re-hydrate the in-memory session.
  if (!session || (sessionId && session.id !== sessionId)) {
    return (
      <div data-testid="victory-no-session">
        <PageError
          title="No Open Battle"
          message="The report needs the battle that was open in this tab. Open the battle again and end it from there."
          backLink={
            sessionId ? `/gameplay/games/${sessionId}` : '/gameplay/encounters'
          }
          backLabel={sessionId ? 'Back to Game' : 'Back to Encounters'}
        />
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Post-Battle Report - MekStation</title>
      </Head>
      <VictoryScreen
        session={session}
        playerSide={GameSide.Player}
        pilotNames={pilotNames}
        reviewHref={
          // Wave 5: campaign-bound matches show the "Continue to Review"
          // CTA. Standalone encounters keep the legacy hub-only layout.
          session.config.contractId
            ? `/gameplay/games/${session.id}/review`
            : null
        }
        showQuickGameResults={isActiveQuickGameMatch}
      />
    </>
  );
}
