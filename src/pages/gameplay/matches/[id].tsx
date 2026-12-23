/**
 * Post-Battle Match Report Viewer
 *
 * Renders a stored IPostBattleReport fetched via GET /api/matches/[id].
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */

import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';

import { MvpDisplay } from '@/components/gameplay/MvpDisplay';
import { BattleLosses } from '@/components/gameplay/post-battle/BattleLosses';
import { battleResultBanner } from '@/components/gameplay/post-battle/battleResultBanner';
import {
  PostBattleResultLinks,
  useIsActiveQuickGameMatch,
} from '@/components/gameplay/post-battle/PostBattleResultLinks';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';
import { assertReadableBattleHistory } from '@/utils/gameplay/battleOpening';
import {
  battleEndLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

interface FetchState {
  readonly status: 'loading' | 'ok' | 'error';
  readonly report?: IPostBattleReport;
  readonly errorMessage?: string;
}

function MatchReportLoading(): React.ReactElement {
  return (
    <div
      className="bg-surface-deep flex h-screen items-center justify-center"
      data-testid="match-report-loading"
    >
      <p className="text-text-theme-secondary">Loading post-battle report...</p>
    </div>
  );
}

function MatchReportError({
  message,
}: {
  readonly message?: string;
}): React.ReactElement {
  return (
    <div
      className="bg-surface-deep flex h-screen flex-col items-center justify-center gap-4 px-6 text-center"
      data-testid="match-report-error"
    >
      <h2 className="text-xl font-semibold text-white">
        Could not load match report
      </h2>
      <p className="text-text-theme-secondary text-sm">
        {message ?? 'unknown error'}
      </p>
      <Link
        href="/gameplay/encounters"
        className="bg-accent text-on-accent hover:bg-accent-hover inline-flex min-h-[44px] items-center rounded-lg px-5 py-3 text-sm font-medium"
      >
        Back to Encounter Hub
      </Link>
    </div>
  );
}

function MatchReportHeader({
  report,
}: {
  readonly report: IPostBattleReport;
}): React.ReactElement {
  const outcome = battleResultBanner(report.winner);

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
        {battleEndLabel(
          report,
          outcome.result === 'defeat' ? 'loser' : 'winner',
        )}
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
      <MvpDisplay report={report} designationOnly={isQuickGame} />
    </div>
  );
}

function UnitSummaryTable({
  report,
  mvpIds,
  showXp,
}: {
  readonly report: IPostBattleReport;
  readonly mvpIds: ReadonlySet<string>;
  /** False for a Quick Game, which never awards campaign XP. */
  readonly showXp: boolean;
}): React.ReactElement {
  return (
    <div
      className="border-border-theme bg-surface-base overflow-x-auto rounded-lg border"
      data-testid="match-report-units"
    >
      <table className="w-full text-sm">
        <thead className="bg-surface-deep text-text-theme-secondary text-xs tracking-wider uppercase">
          <tr>
            <th className="px-4 py-3 text-left">Unit</th>
            <th className="px-4 py-3 text-left">Side</th>
            <th className="px-4 py-3 text-right">Damage Dealt</th>
            <th className="px-4 py-3 text-right">Damage Taken</th>
            <th className="px-4 py-3 text-right">Kills</th>
            <th className="px-4 py-3 text-right">Heat Problems</th>
            <th className="px-4 py-3 text-right">Physical Attacks</th>
            {showXp ? <th className="px-4 py-3 text-right">XP</th> : null}
          </tr>
        </thead>
        <tbody className="text-text-theme-primary">
          {report.units.map((unit) => {
            const isMvp = mvpIds.has(unit.unitId);
            return (
              <tr
                key={unit.unitId}
                className={
                  isMvp
                    ? 'border-t border-amber-500/40 bg-amber-500/10'
                    : 'border-border-theme border-t'
                }
                data-testid={`match-report-row-${unit.unitId}`}
                data-mvp={isMvp || undefined}
              >
                <td className="px-4 py-3 font-medium">{unit.designation}</td>
                <td className="px-4 py-3 capitalize">{unit.side}</td>
                <td className="px-4 py-3 text-right">{unit.damageDealt}</td>
                <td className="px-4 py-3 text-right">{unit.damageReceived}</td>
                <td className="px-4 py-3 text-right">{unit.kills}</td>
                <td className="px-4 py-3 text-right">{unit.heatProblems}</td>
                <td className="px-4 py-3 text-right">{unit.physicalAttacks}</td>
                {showXp ? (
                  <td
                    className="text-text-theme-secondary px-4 py-3 text-right text-xs italic"
                    data-testid={`match-report-xp-${unit.unitId}`}
                  >
                    pending campaign integration
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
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
        <span aria-hidden="true">{eventLogOpen ? 'v' : '>'}</span>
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

  if (state.status === 'loading') {
    return <MatchReportLoading />;
  }

  if (state.status === 'error' || !state.report) {
    return <MatchReportError message={state.errorMessage} />;
  }

  const report = state.report;

  return (
    <>
      <Head>
        <title>Match Report - MekStation</title>
      </Head>
      <div
        className="bg-surface-deep min-h-screen px-6 py-10"
        data-testid="match-report"
      >
        <div className="mx-auto max-w-5xl">
          <MatchReportHeader report={report} />
          <MvpSection report={report} isQuickGame={isActiveQuickGameMatch} />
          <UnitSummaryTable
            report={report}
            mvpIds={mvpIds}
            showXp={!isActiveQuickGameMatch}
          />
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
  );
}
