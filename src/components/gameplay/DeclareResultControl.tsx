/**
 * Players propose or declare a custom objective result and answer open
 * proposals. Offer only what `customVictory.ts` accepts in a running battle.
 */
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { ConfirmedOrder } from '@/components/multiplayer/NetworkedConfirmedOrder';
import { GameSide, GameStatus } from '@/types/gameplay';
import {
  customResultEnds,
  customResultRefusal,
  type VictoryWinner,
} from '@/utils/gameplay/objectives/customVictory';

import { BattleAction, BattleMessage } from './compactBattle/BattleWindow';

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

const proposalEffect = 'The battle ends if one opponent accepts.';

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
    <details data-testid={ruling ? 'ruling' : 'declare-result'}>
      <summary>{title}</summary>
      {state.customVictory.description && (
        <p className="mb-2 text-sm [overflow-wrap:anywhere]">
          {state.customVictory.description}
        </p>
      )}
      <p id={guidanceId} className="text-text-theme-secondary mb-2 text-sm">
        {ruling
          ? 'Your ruling ends the battle.'
          : proposing
            ? `You can propose on your own. ${proposalEffect}`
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
            icon={
              winner === 'draw' ? 'draw' : winner === own ? 'trophy' : 'concede'
            }
            harmless={proposal}
            enabled={enabled}
            describedBy={proposal ? guidanceId : undefined}
            authorityKey={`${session.id}:${side}:${authority}`}
            title={`${label}?`}
            body={
              proposal
                ? proposalEffect
                : 'The battle ends now with this result. This cannot be undone.'
            }
            confirmLabel={proposal ? 'Send Proposal' : 'Declare Result'}
            onConfirm={() => onDeclare(winner)}
          />
        ))}
      </div>
    </details>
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
      ? 'Your side proposed a draw.'
      : 'Your side claimed victory.'
    : draw
      ? 'Your opponent proposes a draw.'
      : win
        ? 'Your opponent proposes that you win.'
        : 'Your opponent proposes that you lose.';
  return (
    <BattleMessage
      data-testid="result-proposal"
      priority={own ? 'waiting' : 'blocked'}
      className="flex-wrap"
    >
      <span>
        <strong>{own ? 'Awaiting a Reply' : 'Proposed Result'}</strong>{' '}
        {proposal} {own ? proposalEffect : 'Accepting ends the battle.'}
      </span>
      <BattleAction
        icon={own ? 'undo' : 'close'}
        label={own ? 'Withdraw Proposal' : 'Decline'}
        data-testid="result-proposal-refuse"
        disabled={!enabled}
        onClick={() => onAnswer(null)}
      />
      {!own && (
        <BattleAction
          icon="check"
          tone={!draw && !win ? 'danger' : 'primary'}
          label={'Accept ' + outcome}
          data-testid="result-proposal-agree"
          disabled={!enabled}
          onClick={() => onAnswer(claim.winner)}
        />
      )}
    </BattleMessage>
  );
}
