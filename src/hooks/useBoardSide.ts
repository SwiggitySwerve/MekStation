import { useMemo, useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  activeSideFromSession,
  localSidesFromSeats,
} from '@/lib/multiplayer/turnOwnership';
import { GameSide } from '@/types/gameplay';
import { sidesStanding } from '@/utils/gameplay/battleSides';

/** The board and its notices follow the last local side to take a turn. */
export function useBoardSide(
  session: IGameSession | null,
  seats: readonly IMatchSeat[],
  playerId: string | null | undefined,
): {
  readonly heldSides: readonly GameSide[];
  readonly turnOf: GameSide | null;
  readonly side: GameSide;
} {
  const heldSides = useMemo(
    () => localSidesFromSeats(seats, playerId),
    [seats, playerId],
  );
  const [first] = heldSides;
  const several = heldSides.length > 1;
  const turnOf = several ? activeSideFromSession(session) : null;
  const [lastSide, setLastSide] = useState<GameSide | null>(null);
  // Between turns the board stays where it was, unless that side is out.
  const side = useMemo(() => {
    if (!several) return first ?? GameSide.Player;
    const standing = session ? sidesStanding(session.currentState) : [];
    const fighting = heldSides.filter((held) => standing.includes(held));
    return (
      [turnOf, lastSide].find((s) => s !== null && fighting.includes(s)) ??
      fighting[0] ??
      lastSide ??
      first ??
      GameSide.Player
    );
  }, [session, heldSides, turnOf, lastSide, first, several]);
  if (several && lastSide !== side) setLastSide(side);

  return { heldSides, turnOf, side };
}
