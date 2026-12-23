/**
 * Review of a finished solo campaign battle: outcome, per-unit results,
 * the recorded rules, a read-only replay and the one-time apply step.
 * Presentational only; the caller owns every request and the receipt.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { useEffect, useMemo, useRef, type ReactElement } from 'react';

import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IGameSession, IGameState } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { MvpDisplay } from '@/components/gameplay/MvpDisplay';
import { BattleLosses } from '@/components/gameplay/post-battle/BattleLosses';
import { Button } from '@/components/ui/Button';
import { soloReplaySource } from '@/hooks/replay/soloReplayOpening';
import { GameStatus } from '@/types/gameplay';
import { victoryReasonLabel } from '@/utils/gameplay/postBattleReport';
import { scrollArrivalToTop } from '@/utils/scrollParent';

import { unitNames } from '../soloUnitDisplay';
import { VolleyReview } from '../turnSequence/TurnReadout';
import { SoloBattleReplay } from './SoloBattleReplay';
import {
  panelClass,
  SettlementReceiptPanel,
  UnitReportTable,
} from './SoloBattleReview.sections';
import { OUTCOME_LABEL, outcomeFor, winnerLabel } from './soloReviewModel';
import { readSoloReviewRules } from './soloReviewRules';

export interface ISoloBattleReviewProps {
  readonly session: IGameSession;
  readonly report: IPostBattleReport;
  readonly receipt?: SoloSettlementReceipt;
  readonly busy: boolean;
  readonly onApply: () => void;
  readonly onReturn: () => void;
  /**
   * The server's fold of the seeded opening, sent with a finished owner
   * session whose copy has no seed. Used only after it matches this
   * session's opening and reproduces its final state; never a seed.
   */
  readonly openingState?: IGameState;
}

const OUTCOME_TONE = {
  victory: 'text-emerald-400',
  defeat: 'text-red-400',
  draw: 'text-text-theme-secondary',
} as const;

export const BATTLE_RULES_TITLE = 'Rules used in this battle';

/**
 * The battle can end while the page is scrolled down to the orders, so the
 * review opens at the top of its scrolling page with the heading focused.
 * Runs once per arrival; scrubbing, refreshes and applying never move it.
 */
function useArrivalFocus() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const target = heading.current;
    if (!target) return;
    scrollArrivalToTop(target);
    target.focus({ preventScroll: true });
  }, []);
  return heading;
}

function RecordedBattleRules({
  session,
}: {
  readonly session: IGameSession;
}): ReactElement {
  const rules = useMemo(
    () => readSoloReviewRules(session.events),
    [session.events],
  );
  if (rules?.kind === 'unreadable')
    return (
      <section className={panelClass} data-testid="solo-review-rules">
        <h2 className="text-text-theme-primary text-sm font-semibold">
          {BATTLE_RULES_TITLE}
        </h2>
        <p role="alert" className="mt-2 text-sm text-red-400">
          The battle rules in this record could not be read. Nothing was assumed
          in their place.
        </p>
      </section>
    );
  return (
    <div data-testid="solo-review-rules">
      <BattleRulesSummary
        heading="h2"
        title={BATTLE_RULES_TITLE}
        rules={rules?.kind === 'recorded' ? rules.rules : undefined}
      />
    </div>
  );
}

export function SoloBattleReview({
  session,
  report,
  receipt,
  busy,
  onApply,
  onReturn,
  openingState,
}: ISoloBattleReviewProps): ReactElement {
  const outcome = outcomeFor(report.winner);
  const complete = session.currentState.status === GameStatus.Completed;
  const receiptMatches = !receipt || receipt.matchId === report.matchId;
  const canApply = complete && !receipt;
  const heading = useArrivalFocus();
  const source = useMemo(
    () => soloReplaySource(session, openingState),
    [session, openingState],
  );

  return (
    <div className="flex flex-col gap-4" data-testid="solo-battle-review">
      <header className={panelClass}>
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-text-theme-primary focus-visible:ring-text-theme-primary rounded text-xl font-bold focus-visible:ring-2 focus-visible:outline-none"
        >
          {complete ? 'Battle complete' : 'Battle not finished'}
        </h1>
        <p
          className={`mt-1 text-3xl font-black ${OUTCOME_TONE[outcome]}`}
          data-testid="solo-review-outcome"
          data-outcome={outcome}
        >
          {OUTCOME_LABEL[outcome]}
        </p>
        <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-3">
          <div>
            <dt className="text-text-theme-secondary text-xs">Winner</dt>
            <dd className="text-text-theme-primary text-sm font-medium">
              {winnerLabel(report.winner)}
            </dd>
          </div>
          <div>
            <dt className="text-text-theme-secondary text-xs">Reason</dt>
            <dd className="text-text-theme-primary text-sm font-medium">
              {victoryReasonLabel(
                report.reason,
                outcome === 'defeat' ? 'loser' : 'winner',
              )}
            </dd>
          </div>
          <div>
            <dt className="text-text-theme-secondary text-xs">
              {complete ? 'Ended on turn' : 'Current turn'}
            </dt>
            <dd
              className="text-text-theme-primary text-sm font-medium"
              data-testid="solo-review-turns"
            >
              {report.turnCount}
            </dd>
          </div>
        </dl>
        {!complete && (
          <p role="alert" className="mt-3 text-sm text-red-400">
            This battle has not finished, so its result cannot be applied.
          </p>
        )}
      </header>

      <VolleyReview
        state={session.currentState}
        events={session.events}
        names={unitNames(session)}
      />
      {receipt &&
        (receiptMatches ? (
          <SettlementReceiptPanel receipt={receipt} />
        ) : (
          <p role="alert" className={`${panelClass} text-sm text-red-400`}>
            The settlement receipt belongs to a different battle and is not
            shown.
          </p>
        ))}

      <div
        role="group"
        aria-label="Battle result actions"
        className="flex flex-wrap items-center gap-3"
      >
        {canApply && (
          <Button variant="primary" onClick={onApply} isLoading={busy}>
            Apply battle result
          </Button>
        )}
        <Button onClick={onReturn}>Return to campaign</Button>
        <p role="status" className="text-text-theme-secondary text-sm">
          {canApply && busy ? 'Applying battle result…' : ''}
        </p>
      </div>

      <MvpDisplay report={report} heading="h2" designationOnly />
      <UnitReportTable report={report} finalState={session.currentState} />
      <BattleLosses
        report={report}
        openingState={
          source.kind === 'verified-opening' ? source.openingState : undefined
        }
      />
      <RecordedBattleRules session={session} />
      <SoloBattleReplay session={session} openingState={openingState} />
    </div>
  );
}
