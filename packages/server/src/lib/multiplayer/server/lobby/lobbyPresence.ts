/**
 * Who in a lobby has lost their connection. It is read from the open sockets
 * whenever a lobby frame is sent, and is never stored: the seat stays as it is.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { nowIso, type ILobbyUpdated } from '@/types/multiplayer/Protocol';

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

/** Whether the player sits in a seat of a lobby that waits for its launch. */
export function holdsLobbySeat(meta: IMatchMeta, playerId: string): boolean {
  return (
    awaitsLaunch(meta) &&
    (meta.seats ?? []).some(
      (seat) => seat.kind === 'human' && seat.occupant?.playerId === playerId,
    )
  );
}

/**
 * The seats whose player has no connection, while the lobby waits for its
 * launch. The players of a co-op campaign are connected to the campaign and
 * not to its match, so there nobody is named.
 */
export function disconnectedSlots(
  meta: IMatchMeta,
  isConnected: (playerId: string) => boolean,
): string[] {
  if (!awaitsLaunch(meta)) return [];
  return (meta.seats ?? []).flatMap(({ kind, occupant, slotId }) =>
    kind === 'human' && occupant && !isConnected(occupant.playerId)
      ? [slotId]
      : [],
  );
}

/** The lobby as it is now, naming the seats that lost their connection. */
export function lobbyFrame(
  meta: IMatchMeta,
  isConnected: (playerId: string) => boolean,
): ILobbyUpdated {
  const slots = disconnectedSlots(meta, isConnected);
  return {
    kind: 'LobbyUpdated',
    matchId: meta.matchId,
    ts: nowIso(),
    seats: [...(meta.seats ?? [])],
    status: meta.status,
    hostPlayerId: meta.hostPlayerId,
    ...(slots.length > 0 ? { disconnectedSlots: slots } : {}),
  };
}

/** What the host reads when a launch is refused for a player who is gone. */
export const LAUNCH_WAITS_FOR_DISCONNECTED =
  'A seated player has lost the connection. Wait for them to come back, or free the seat.';
