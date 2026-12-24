/**
 * Who took part in a stored match. The match's own details
 * (`GET /api/multiplayer/matches/:id`) and Match History ask this one rule.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

/**
 * True for the host and for a player in a human seat. A match without seats
 * (a co-op mission) asks its stored player ids. An invitee of an open lobby
 * and a watcher are neither.
 */
export function isMatchParticipant(
  meta: IMatchMeta,
  playerId: string,
): boolean {
  return (
    meta.hostPlayerId === playerId ||
    (meta.seats === undefined
      ? meta.playerIds.includes(playerId)
      : meta.seats.some(
          (seat) =>
            seat.kind === 'human' && seat.occupant?.playerId === playerId,
        ))
  );
}
