/**
 * Who in a lobby has lost their connection. It is read from the open sockets
 * whenever a lobby frame is sent, and is never stored: the seat stays as it is.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

/**
 * Whether the match has a lobby whose host has not launched it. A co-op
 * campaign and a co-op mission have no such lobby.
 */
export function awaitsLaunch(meta: IMatchMeta): boolean {
  return (
    meta.status === 'lobby' &&
    (meta.seats ?? []).length > 0 &&
    !meta.coopCampaign &&
    !meta.coopMission
  );
}

/** Whether the player sits in a seat of a match that is still in its lobby. */
export function holdsLobbySeat(meta: IMatchMeta, playerId: string): boolean {
  return (
    meta.status === 'lobby' &&
    (meta.seats ?? []).some(
      (seat) => seat.kind === 'human' && seat.occupant?.playerId === playerId,
    )
  );
}

/** The seats whose player has no connection. */
export function disconnectedSlots(
  seats: readonly IMatchSeat[],
  isConnected: (playerId: string) => boolean,
): string[] {
  return seats.flatMap(({ kind, occupant, slotId }) =>
    kind === 'human' && occupant && !isConnected(occupant.playerId)
      ? [slotId]
      : [],
  );
}

/** A lobby frame that names the seats of players who are not connected. */
export function withLobbyPresence(
  message: IServerMessage,
  isConnected: (playerId: string) => boolean,
): IServerMessage {
  if (message.kind !== 'LobbyUpdated' || message.status !== 'lobby')
    return message;
  const slots = disconnectedSlots(message.seats, isConnected);
  return slots.length > 0 ? { ...message, disconnectedSlots: slots } : message;
}

/** What the host reads when a launch is refused for a player who is gone. */
export const LAUNCH_WAITS_FOR_DISCONNECTED =
  'A seated player has lost the connection. Wait for them to come back, or free the seat.';
