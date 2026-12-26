/**
 * The hosted match's custom objective controls, as intents. Each part shows
 * nothing in a battle without the objective (`DeclareResultControl.tsx`).
 */
import React from 'react';

import type { IGameIntent, IGameSession } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { VictoryWinner } from '@/utils/gameplay/objectives/customVictory';

import {
  DeclareResultControl,
  ResultProposalNotice,
} from '@/components/gameplay/DeclareResultControl';
import { isExtraSide } from '@/components/gameplay/sideLook';
import { declareResultIntent } from '@/lib/multiplayer/gameIntentMap';
import {
  currentProposalNumber,
  hostedResultOptions,
} from '@/lib/multiplayer/hostedResult';
import { GameSide } from '@/types/gameplay';

export interface INetworkedResultInput {
  readonly session: IGameSession;
  readonly playerId: string;
  /** Null for somebody who plays no side. */
  readonly side: GameSide | null;
  /** Every side the player holds, when that is more than one. */
  readonly heldSides?: readonly GameSide[] | undefined;
  readonly seats: readonly IMatchSeat[];
  /** A co-op mission, whose other side is the computer. */
  readonly mission: boolean;
  readonly enabled: boolean;
  readonly onSend: (intent: IGameIntent) => void;
}

/**
 * The three hosted parts: a player's claim (only with a person to answer it),
 * the open claim's notice, and the host's ruling as game master.
 */
export function networkedResultControls({
  session,
  playerId,
  side,
  heldSides = [],
  seats,
  mission,
  enabled,
  onSend,
}: INetworkedResultInput): {
  readonly claim: React.ReactNode;
  readonly notice: React.ReactNode;
  readonly ruling: React.ReactNode;
} {
  const ruling = (
    <DeclareResultControl
      session={session}
      side={GameSide.Player}
      authority="ruling"
      enabled={enabled}
      onDeclare={(winner) =>
        onSend(declareResultIntent(playerId, { winner: `${winner}` }))
      }
    />
  );
  if (side === null || isExtraSide(side))
    return { claim: null, notice: null, ruling };
  const options = hostedResultOptions(playerId, {
    seats,
    mission,
    hidden: session.config.fogOfWar,
  });
  const declare =
    (speaker: typeof side, answer = false) =>
    (winner: VictoryWinner | null) =>
      onSend(
        declareResultIntent(playerId, {
          side: `${speaker}`,
          winner: winner === null ? null : `${winner}`,
          ...(!answer && winner === 'draw' && { answer: false }),
          ...(answer &&
            winner !== null && {
              answer: true as const,
              proposalNumber: currentProposalNumber(session),
            }),
        }),
      );
  const by = session.currentState.victoryProposal?.by;
  const other = side === GameSide.Player ? GameSide.Opponent : GameSide.Player;
  // The shared screen may have switched turns since the proposal arrived.
  const answerer =
    heldSides.includes(other) &&
    options.speaksFor(other) &&
    (by === side || !options.speaksFor(side))
      ? other
      : side;
  return {
    claim: options.both && options.speaksFor(side) && !by && (
      <DeclareResultControl
        session={session}
        side={side}
        authority="claim"
        enabled={enabled}
        offers={(winner) => winner === side || winner === 'draw'}
        onDeclare={declare(side)}
      />
    ),
    notice: options.speaksFor(answerer) && (
      <ResultProposalNotice
        session={session}
        side={answerer}
        enabled={enabled}
        onAnswer={declare(answerer, true)}
      />
    ),
    ruling: options.alone ? ruling : null,
  };
}
