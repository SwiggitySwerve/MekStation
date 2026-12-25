/**
 * Post-Battle Match Report Viewer
 *
 * Renders a stored IPostBattleReport fetched via GET /api/matches/[id].
 */

import dynamic from 'next/dynamic';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';

import type { DataColumn } from '@/components/ui/DataTable';

import { BattleSidesProvider } from '@/components/gameplay/battleSidesContext';
import { MvpDisplay } from '@/components/gameplay/MvpDisplay';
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
import { AppIcon } from '@/components/ui/AppIcon';
import { DataTable } from '@/components/ui/DataTable';
import { LoadingState } from '@/components/ui/LoadingState';
import { PageError } from '@/components/ui/PageLayout';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';
import { assertReadableBattleHistory } from '@/utils/gameplay/battleOpening';
import {
  battleEndLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

// The losses replay the battle and bring the rules with them, so the result shows first.
const BattleLosses = dynamic(
  () =>
    import('@/components/gameplay/post-battle/BattleLosses').then(
      (module) => module.BattleLosses,
    ),
  { loading: () => <LoadingState message="Counting the losses..." /> },
);

interface FetchState {
  readonly status: 'loading' | 'ok' | 'error';
  readonly report?: IPostBattleReport;
  readonly errorMessage?: string;
}

function MatchReportError({
  message,
}: {
  readonly message?: string;
}): React.ReactElement {
  return (
    <div data-testid="match-report-error">
      <PageError
        title="Could not load match report"
        message={message ?? 'unknown error'}
        backLink="/gameplay/encounters"
        backLabel="Back to Encounter Hub"
      />
    </div>
  );
}

function MatchReportHeader({
  report,
}: {
  readonly report: IPostBattleReport;
}): React.ReactElement {
  const outcome = battleResultBanner(report.winner);
  const winnerName = freeForAllWinner(report);

  return (
    <div className="mb-8 text-center">
      <h1
        className={`text-5xl font-black tracking-tight ${outcome.color}`}
        data-testid="match-report-outcome"
        data-outcome={report.winner}
      >
        {outcome.label}
      </h1>
      <p
        className="text-text-theme-secondary mt-3 text-lg"
        data-testid="match-report-reason"
      >
        {battleEndLabel(report, outcome.result)}
        {winnerName && <> &middot; {winnerName}</>}
      </p>
      <p
        className="text-text-theme-secondary mt-1 text-sm"
        data-testid="match-report-turn-count"
      >
        {report.turnCount} {report.turnCount === 1 ? 'turn' : 'turns'} played
      </p>
    </div>
  );
}

function MvpSection({
  report,
  isQuickGame,
}: {
  readonly report: IPostBattleReport;
  readonly isQuickGame: boolean;
}): React.ReactElement | null {
  if (!report.mvpUnitId) return null;

  // A Quick Game has no pilot roster: name the MVP by its unit.
  return (
    <div className="mb-8">
      <MvpDisplay report={report} />
    </div>
  );
}

function UnitSummaryTable({
  report,
  mvpIds,
}: {
  readonly report: IPostBattleReport;
  readonly mvpIds: ReadonlySet<string>;
}): React.ReactElement {
  const columns: DataColumn<IPostBattleReport['units'][number]>[] = [
    ...UNIT_RESULT_COLUMNS,
    {
      key: 'heat',
      header: 'Heat Problems',
      cell: (unit) => unit.heatProblems,
      numeric: true,
    },
    {
      key: 'physical',
      header: 'Physical Attacks',
      cell: (unit) => unit.physicalAttacks,
      numeric: true,
    },
  ];

  return (
    <div
      className="bg-surface-base border-border-theme-subtle overflow-hidden rounded-lg border"
      data-testid="match-report-units"
    >
      <DataTable
        label="Unit results"
        className={UNIT_RESULT_TABLE_CLASS}
        columns={columns}
        rows={report.units}
        rowKey={(unit) => unit.unitId}
        rowProps={(unit) => {
          const isMvp = mvpIds.has(unit.unitId);
          return {
            'data-testid': `match-report-row-${unit.unitId}`,
            'data-mvp': isMvp || undefined,
            className: isMvp ? 'bg-amber-500/10' : undefined,
          };
        }}
      />
    </div>
  );
}

function EventLogSection({
  report,
  eventLogOpen,
  onToggle,
}: {
  readonly report: IPostBattleReport;
  readonly eventLogOpen: boolean;
  readonly onToggle: () => void;
}): React.ReactElement {
  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={onToggle}
        className="hover:bg-surface-raised border-border-theme bg-surface-base text-text-theme-primary flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left text-sm font-medium"
        data-testid="match-report-log-toggle"
        aria-expanded={eventLogOpen}
      >
        <span>
          Event Log ({report.log.length}{' '}
          {report.log.length === 1 ? 'event' : 'events'})
        </span>
        <AppIcon
          name="chevron-down"
          size="inline"
          className={`transition-transform ${eventLogOpen ? 'rotate-180' : ''}`}
        />
      </button>
      {eventLogOpen ? (
        <div
          className="border-border-theme bg-surface-deep mt-2 max-h-[400px] overflow-y-auto rounded-lg border p-4 font-mono text-xs"
          data-testid="match-report-log"
        >
          <ul className="text-text-theme-secondary space-y-1">
            {report.log.map((event) => (
              <li key={event.id} data-testid={`match-report-log-${event.id}`}>
                <span className="text-text-theme-muted">
                  T{event.turn}/{event.phase}
                </span>{' '}
                <span className="text-amber-300">{event.type}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function MatchReportFooter({
  matchId,
  showQuickGameResults,
}: {
  readonly matchId: string;
  readonly showQuickGameResults: boolean;
}): React.ReactElement {
  return (
    <div className="mt-10 flex flex-col items-center justify-center gap-3">
      <Link
        href="/gameplay/encounters"
        className="bg-accent text-on-accent hover:bg-accent-hover inline-flex min-h-[44px] items-center rounded-lg px-6 py-3 text-base font-medium"
        data-testid="match-report-back"
      >
        Back to Encounter Hub
      </Link>
      <PostBattleResultLinks
        matchId={matchId}
        showQuickGameResults={showQuickGameResults}
        testIdPrefix="match-report"
      />
    </div>
  );
}

export default function MatchReportPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;
  const matchId = typeof id === 'string' ? id : '';

  const [state, setState] = useState<FetchState>({ status: 'loading' });
  const [eventLogOpen, setEventLogOpen] = useState(false);
  const isActiveQuickGameMatch = useIsActiveQuickGameMatch(matchId);

  useEffect(() => {
    if (!matchId) return;
    let cancelled = false;
    setState({ status: 'loading' });
    void fetch(`/api/matches/${matchId}?${REPLAY_FIDELITY_READER_MAX_QUERY}`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.ok) {
          const report = (await res.json()) as IPostBattleReport;
          if (cancelled) return;
          assertReadableBattleHistory(report.log);
          setState({ status: 'ok', report });
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setState({
          status: 'error',
          errorMessage:
            body.error ?? `request failed with status ${res.status}`,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  const mvpIds = useMemo(() => {
    if (!state.report?.mvpUnitId) return new Set<string>();
    return new Set([state.report.mvpUnitId]);
  }, [state.report?.mvpUnitId]);

  const report = useNamedReport(state.report);

  if (state.status === 'loading') {
    return (
      <LoadingState
        fullPage
        message="Loading post-battle report..."
        data-testid="match-report-loading"
      />
    );
  }

  if (state.status === 'error' || !report) {
    return <MatchReportError message={state.errorMessage} />;
  }

  return (
    <BattleSidesProvider units={report.units}>
      <>
        <Head>
          <title>Match Report - MekStation</title>
        </Head>
        <div
          className="bg-surface-deep min-h-screen px-2 py-10 sm:px-6"
          data-testid="match-report"
        >
          <div className="mx-auto max-w-5xl">
            <MatchReportHeader report={report} />
            <MvpSection report={report} isQuickGame={isActiveQuickGameMatch} />
            <UnitSummaryTable report={report} mvpIds={mvpIds} />
            <BattleLosses report={report} className="mt-6" />
            <EventLogSection
              report={report}
              eventLogOpen={eventLogOpen}
              onToggle={() => setEventLogOpen((open) => !open)}
            />
            <MatchReportFooter
              matchId={matchId}
              showQuickGameResults={isActiveQuickGameMatch}
            />
          </div>
        </div>
      </>
    </BattleSidesProvider>
  );
}
