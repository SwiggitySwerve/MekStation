/**
 * Players propose or declare a custom objective result and answer open
 * proposals. Offer only what `customVictory.ts` accepts in a running battle.
 */
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { ConfirmedOrder } from '@/components/multiplayer/NetworkedConfirmedOrder';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { Notice } from '@/components/ui/Notice';
import { GameSide, GameStatus } from '@/types/gameplay';
import {
  customResultEnds,
  customResultRefusal,
  type VictoryWinner,
} from '@/utils/gameplay/objectives/customVictory';

/**
 * Who is answering: one person alone, a player whose claim the other side
 * answers, or the game master.
 */
export type ResultAuthority = 'alone' | 'claim' | 'ruling';

export interface IDeclareResultControlProps {
  readonly session: IGameSession;
  /** The side "Your Side" means; a game master's choices name the sides. */
  readonly side: GameSide;
  readonly authority: ResultAuthority;
  readonly enabled?: boolean;
  /** Narrows the choices to those the host of the battle would accept. */
  readonly offers?: (winner: VictoryWinner) => boolean;
  readonly onDeclare: (winner: VictoryWinner) => void;
}

/** A line that opens to the three results; each asks once before it is sent. */
export function DeclareResultControl({
  session,
  side,
  authority,
  enabled = true,
  offers,
  onDeclare,
}: IDeclareResultControlProps): React.ReactElement | null {
  const guidanceId = React.useId();
  const state = session.currentState;
  if (!state.customVictory || state.status !== GameStatus.Active) return null;
  const ruling = authority === 'ruling';
  const by = authority === 'claim' ? side : undefined;
  const [own, enemy] =
    side === GameSide.Player
      ? ([GameSide.Player, GameSide.Opponent] as const)
      : ([GameSide.Opponent, GameSide.Player] as const);
  const choices: readonly (readonly [VictoryWinner, string])[] = [
    [own, ruling ? 'Player Side Won' : 'Your Side Won'],
    [enemy, ruling ? 'Opposing Side Won' : 'Enemy Won'],
    ['draw', 'Draw'],
  ];
  const open = choices
    .filter(
      ([winner]) =>
        !customResultRefusal(state, by, winner) && (offers?.(winner) ?? true),
    )
    .map(([winner, outcome]) => {
      const proposal = !customResultEnds(state, by, winner);
      const label = proposal
        ? winner === 'draw'
          ? 'Propose Draw'
          : 'Propose Win'
        : outcome;
      return { winner, label, proposal };
    });
  if (open.length === 0) return null;
  const proposing = open.some(({ proposal }) => proposal);
  const title = ruling
    ? 'Declare Result as Game Master'
    : proposing
      ? 'Propose Result'
      : 'Declare Result';
  return (
    <Disclosure
      title={title}
      className="border-border-theme-subtle [&>summary]:text-text-theme-primary w-full min-w-0 rounded border [&>summary]:min-h-11 [&>summary]:font-semibold"
      data-testid={ruling ? 'ruling' : 'declare-result'}
    >
      {state.customVictory.description && (
        <p className="mb-2 text-sm [overflow-wrap:anywhere]">
          {state.customVictory.description}
        </p>
      )}
      <p id={guidanceId} className="text-text-theme-secondary mb-2 text-sm">
        {ruling
          ? 'Your ruling ends the battle.'
          : proposing
            ? 'The other side must agree to a win or draw.'
            : by
              ? 'Confirming this result ends the battle.'
              : 'Record who met the objective. Concede ends the battle early.'}
      </p>
      <div
        role="group"
        aria-label="Objective Result"
        aria-describedby={guidanceId}
        className={
          open.length === 2
            ? 'grid grid-cols-2 gap-2 [&>[data-order-confirmation]]:col-span-full [&>[data-order-confirmation]]:row-start-2'
            : 'grid grid-cols-1 gap-2'
        }
      >
        {open.map(({ winner, label, proposal }) => (
          <ConfirmedOrder
            key={winner}
            testId={`${ruling ? 'ruling' : 'declare-result'}-${winner}`}
            label={label}
            triggerClassName={buttonClasses('secondary')}
            harmless={proposal}
            enabled={enabled}
            describedBy={proposal ? guidanceId : undefined}
            authorityKey={`${session.id}:${side}:${authority}`}
            title={`${label}?`}
            body={
              proposal
                ? 'The battle goes on until the other side agrees.'
                : 'The battle ends now with this result. This cannot be undone.'
            }
            confirmLabel={proposal ? 'Send Proposal' : 'Declare Result'}
            onConfirm={() => onDeclare(winner)}
          />
        ))}
      </div>
    </Disclosure>
  );
}

export interface IResultProposalNoticeProps {
  readonly session: IGameSession;
  /** The side this player answers for. */
  readonly side: GameSide;
  readonly enabled: boolean;
  /** A winner agrees to the claim; null refuses it or takes back one's own. */
  readonly onAnswer: (winner: VictoryWinner | null) => void;
}

/** The claimed result: Accept or Decline for the other side, Withdraw for its own. */
export function ResultProposalNotice({
  session,
  side,
  enabled,
  onAnswer,
}: IResultProposalNoticeProps): React.ReactElement | null {
  const { status, victoryProposal: claim } = session.currentState;
  if (!claim || status !== GameStatus.Active) return null;
  const own = claim.by === side;
  const draw = claim.winner === 'draw';
  const win = claim.winner === side;
  const outcome = draw ? 'Draw' : win ? 'Victory' : 'Defeat';
  const proposal = own
    ? draw
      ? 'You proposed a draw.'
      : 'You claimed victory.'
    : draw
      ? 'Your opponent proposes a draw.'
      : win
        ? 'Your opponent proposes that you win.'
        : 'Your opponent proposes that you lose.';
  return (
    <div className="bg-tactical-surface rounded-lg">
      <Notice
        tone="warning"
        data-testid="result-proposal"
        title={own ? 'Awaiting a Reply' : 'Proposed Result'}
      >
        {proposal}{' '}
        {own
          ? 'The battle continues until the other side agrees.'
          : 'Accepting ends the battle.'}
        <div className="bg-surface-deep mt-2 flex w-fit flex-wrap gap-2 rounded-md">
          <Button
            variant="secondary"
            data-testid="result-proposal-refuse"
            disabled={!enabled}
            onClick={() => onAnswer(null)}
          >
            {own ? 'Withdraw Proposal' : 'Decline'}
          </Button>
          {!own && (
            <Button
              variant={!draw && !win ? 'danger' : 'secondary'}
              data-testid="result-proposal-agree"
              disabled={!enabled}
              onClick={() => onAnswer(claim.winner)}
            >
              Accept {outcome}
            </Button>
          )}
        </div>
      </Notice>
    </div>
  );
}
