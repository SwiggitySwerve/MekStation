/**
 * Who in a lobby has lost their connection. It is read from the open sockets
 * whenever a lobby frame is sent, and is never stored: the seat stays as it is.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

/** Whether the player sits in a seat of a match that is still in its lobby. */
export function holdsLobbySeat(meta: IMatchMeta, playerId: string): boolean {
  return (
    meta.status === 'lobby' &&
    (meta.seats ?? []).some(
      (seat) => seat.kind === 'human' && seat.occupant?.playerId === playerId,
    )
  );
}

/** A lobby frame that names the seats of players who are not connected. */
export function withLobbyPresence(
  message: IServerMessage,
  isConnected: (playerId: string) => boolean,
): IServerMessage {
  if (message.kind !== 'LobbyUpdated' || message.status !== 'lobby')
    return message;
  const disconnectedSlots = message.seats.flatMap(
    ({ kind, occupant, slotId }) =>
      kind === 'human' && occupant && !isConnected(occupant.playerId)
        ? [slotId]
        : [],
  );
  return disconnectedSlots.length > 0
    ? { ...message, disconnectedSlots }
    : message;
}
