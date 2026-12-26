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
import { localSidesFromSeats } from '@/lib/multiplayer/turnOwnership';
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
  /** Why this player cannot give up for the side; naming the enemy does. */
  readonly concedeRefusal: string | undefined;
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
  concedeRefusal,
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
  const answerAs = (speaker: typeof side) => (winner: VictoryWinner | null) =>
    onSend(
      declareResultIntent(playerId, {
        side: `${speaker}`,
        winner: winner === null ? null : `${winner}`,
      }),
    );
  const rivalAnswers =
    !mission &&
    seats.some(
      (seat) =>
        seat.kind === 'human' &&
        seat.occupant &&
        localSidesFromSeats(seats, seat.occupant.playerId).some(
          (other) => other !== side,
        ),
    );
  // A claim is answered at once by the friend at the same computer.
  const by = session.currentState.victoryProposal?.by;
  const other = side === GameSide.Player ? GameSide.Opponent : GameSide.Player;
  const answerer = by === side && heldSides.includes(other) ? other : side;
  return {
    claim: rivalAnswers && (
      <DeclareResultControl
        session={session}
        side={side}
        authority="claim"
        enabled={enabled}
        offers={(winner) =>
          (!session.config.fogOfWar && !concedeRefusal) ||
          winner === side ||
          winner === 'draw'
        }
        onDeclare={answerAs(side)}
      />
    ),
    notice: (
      <ResultProposalNotice
        session={session}
        side={answerer}
        enabled={enabled}
        onAnswer={answerAs(answerer)}
      />
    ),
    ruling: rivalAnswers || session.config.fogOfWar ? null : ruling,
  };
}
