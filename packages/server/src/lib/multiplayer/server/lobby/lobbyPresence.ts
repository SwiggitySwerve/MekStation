/**
 * Who in a match has lost their connection. It is read from the open sockets
 * whenever a lobby frame is sent, and is never stored: the seat stays as it is.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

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

/** Whether `disconnectedSlots` names the player when their connection is lost. */
export function holdsNamedSeat(meta: IMatchMeta, playerId: string): boolean {
  return disconnectedSlots(meta, (id) => id !== playerId).length > 0;
}

/**
 * The seats whose player has no connection, in a lobby and in the battle it
 * started. The players of a co-op campaign are connected to the campaign and
 * not to its match, so there nobody is named.
 */
export function disconnectedSlots(
  meta: IMatchMeta,
  isConnected: (playerId: string) => boolean,
): string[] {
  if (meta.status === 'completed' || meta.coopCampaign || meta.coopMission)
    return [];
  return (meta.seats ?? []).flatMap(({ kind, occupant, slotId }) =>
    kind === 'human' && occupant && !isConnected(occupant.playerId)
      ? [slotId]
      : [],
  );
}

/** What the host reads when a launch is refused for a player who is gone. */
export const LAUNCH_WAITS_FOR_DISCONNECTED =
  'A seated player has lost the connection. Wait for them to come back, or free the seat.';

/** What the host reads when the player of the seat they free is back. */
export const SEAT_PLAYER_IS_BACK =
  'The player is connected again, so they keep the seat.';
