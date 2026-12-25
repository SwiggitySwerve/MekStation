/**
 * Review of a finished solo campaign battle: outcome, per-unit results,
 * the recorded rules, a read-only replay and the one-time apply step.
 * Presentational only; the caller owns every request and the receipt.
 */
import { useEffect, useMemo, useRef, type ReactElement } from 'react';

import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IGameSession, IGameState } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { MvpDisplay } from '@/components/gameplay/MvpDisplay';
import { BattleLosses } from '@/components/gameplay/post-battle/BattleLosses';
import { useNamedReport } from '@/components/gameplay/post-battle/useNamedReport';
import { Button, Notice } from '@/components/ui';
import { soloReplaySource } from '@/hooks/replay/soloReplayOpening';
import { GameStatus } from '@/types/gameplay';
import {
  BATTLE_RESULT_LABEL,
  battleResultForSide,
} from '@/types/gameplay/BattleResult';
import { battleEndLabel } from '@/utils/gameplay/postBattleReport';
import { scrollArrivalToTop } from '@/utils/scrollParent';

import { panelClass, unitNames } from '../soloUnitDisplay';
import { VolleyReview } from '../turnSequence/TurnReadout';
import { SoloBattleReplay } from './SoloBattleReplay';
import {
  SettlementReceiptPanel,
  UnitReportTable,
} from './SoloBattleReview.sections';
import { winnerLabel } from './soloReviewModel';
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

const BATTLE_RULES_TITLE = 'Rules Used in This Battle';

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
        <Notice className="mt-2">
          The battle rules in this record could not be read. Nothing was assumed
          in their place.
        </Notice>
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
  const named = useNamedReport(report);
  const outcome = battleResultForSide(report.winner);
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
          {complete ? 'Battle Complete' : 'Battle Not Finished'}
        </h1>
        <p
          className={`mt-1 text-3xl font-black ${OUTCOME_TONE[outcome]}`}
          data-testid="solo-review-outcome"
          data-outcome={outcome}
        >
          {BATTLE_RESULT_LABEL[outcome]}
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
              {battleEndLabel(report, battleResultForSide(report.winner))}
            </dd>
          </div>
          <div>
            <dt className="text-text-theme-secondary text-xs">
              {complete ? 'Ended on Turn' : 'Current Turn'}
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
          <Notice className="mt-3">
            This battle has not finished, so its result cannot be applied.
          </Notice>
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
          <Notice>
            The settlement receipt belongs to a different battle and is not
            shown.
          </Notice>
        ))}

      <div
        role="group"
        aria-label="Battle Result Actions"
        className="flex flex-wrap items-center gap-3"
      >
        {canApply && (
          <Button variant="primary" onClick={onApply} isLoading={busy}>
            Apply Battle Result
          </Button>
        )}
        <Button onClick={onReturn}>Return to Campaign</Button>
        <p role="status" className="text-text-theme-secondary text-sm">
          {canApply && busy ? 'Applying battle result…' : ''}
        </p>
      </div>

      <MvpDisplay report={named} heading="h2" />
      <UnitReportTable report={named} finalState={session.currentState} />
      <BattleLosses
        report={named}
        openingState={
          source.kind === 'verified-opening' ? source.openingState : undefined
        }
      />
      <RecordedBattleRules session={session} />
      <SoloBattleReplay session={session} openingState={openingState} />
    </div>
  );
}
