/**
 * What the lobby says before the start about who leads, reveals and goes back.
 * Every answer comes from the check the battle itself makes, asked about the
 * match as it would start now. No rule is written down here a second time.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type { IMatchRoles } from '@/types/multiplayer/Protocol';

import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { getHomeDoor } from '@/lib/server/homeDoorRegistry';

import { leadsFoggedMatch } from '../fogFrames';
import { rewindHostRefusal } from '../history/CombatRewindBoundary';

/**
 * The seats the battle starts with. A host who took no side runs it: the
 * watcher's seat keeps them a member.
 */
export function seatsAtLaunch(
  seats: readonly IMatchSeat[],
  host: IPlayerRef,
): IMatchSeat[] {
  return seats.some(({ occupant }) => occupant?.playerId === host.playerId)
    ? seats.slice()
    : addSpectatorSeat(seats, host);
}

/** Who has joined through the home door from a MekStation of their own. */
function playersWithMekStation(): ReadonlySet<string> {
  const door = getHomeDoor()?.status();
  return new Set(
    door?.open
      ? door.guests.flatMap(({ ownMekStation, playerId }) =>
          ownMekStation ? [playerId] : [],
        )
      : [],
  );
}

/** Undefined for co-op play, which has no such lobby. */
export function matchRoles(
  meta: IMatchMeta,
  playerRefs: ReadonlyMap<string, IPlayerRef>,
): IMatchRoles | undefined {
  if (meta.coopCampaign || meta.coopMission) return undefined;
  const { hostPlayerId } = meta;
  const host = meta.seats?.find(
    ({ occupant }) => occupant?.playerId === hostPlayerId,
  )?.occupant ??
    playerRefs.get(hostPlayerId) ?? {
      playerId: hostPlayerId,
      displayName: hostPlayerId,
    };
  const started: IMatchMeta = {
    ...meta,
    status: 'active',
    seats: seatsAtLaunch(meta.seats ?? [], host),
  };
  const players = Array.from(
    new Map(
      [
        host,
        ...(started.seats ?? []).flatMap(({ occupant }) => occupant ?? []),
      ].map((player) => [player.playerId, player]),
    ).values(),
  );
  const goesBack = players.filter(
    ({ playerId }) => rewindHostRefusal(started, playerId) === null,
  );
  const withMekStation = playersWithMekStation();
  const friends = players.filter(({ playerId }) => playerId !== hostPlayerId);
  return {
    reveals: players.filter(({ playerId }) =>
      leadsFoggedMatch(started, playerId),
    ),
    goesBack,
    ...(meta.config.fogOfWar === true &&
      goesBack.length === 0 && {
        secrets: { computerOf: host },
      }),
    ...(meta.config.fogOfWar === true &&
      friends.length > 0 &&
      !friends.some(({ playerId }) => withMekStation.has(playerId)) && {
        onlyCopyOn: host,
      }),
  };
}
