/**
 * What the lobby says before the start about who leads, reveals and goes back.
 * Every answer comes from the check the battle itself makes, asked about the
 * match as it would start now. No rule is written down here a second time.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type { IMatchRoles } from '@/types/multiplayer/Protocol';

import {
  hostedResultOptions,
  needsGameMaster,
} from '@/lib/multiplayer/hostedResult';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';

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

/** The chosen lobby name follows the host out of their seat and back. */
export function lobbyPlayer(
  meta: IMatchMeta,
  playerRefs: ReadonlyMap<string, IPlayerRef>,
  playerId: string,
): IPlayerRef {
  return (
    meta.seats?.find(({ occupant }) => occupant?.playerId === playerId)
      ?.occupant ??
    (meta.lobbyHost?.playerId === playerId ? meta.lobbyHost : undefined) ??
    playerRefs.get(playerId) ?? { playerId, displayName: playerId }
  );
}

/** A computer cannot agree, and a playing host cannot rule under fog. */
function resultAtLaunch({
  config,
  hostPlayerId,
  seats = [],
}: IMatchMeta): Pick<IMatchRoles, 'result' | 'launchRefusal'> {
  if (seats.some((seat) => seat.kind === 'human' && !seat.occupant)) return {};
  if (config.customObjective === undefined) return { result: 'rules' };
  const hostPlays = seats.some(
    (seat) => seat.kind === 'human' && seat.occupant?.playerId === hostPlayerId,
  );
  const { both, alone } = hostedResultOptions(hostPlayerId, {
    seats,
    hidden: config.fogOfWar,
  });
  if (needsGameMaster(config, hostPlays, both))
    return {
      launchRefusal:
        'A custom objective needs a player on each side to agree. Remove AI to invite an opponent, or leave your seat to become game master.',
    };
  return { result: !hostPlays || alone ? 'host' : 'agreement' };
}

export function resultLaunchRefusal(meta: IMatchMeta): string | undefined {
  return resultAtLaunch(meta).launchRefusal;
}

/** Undefined for co-op play, which has no such lobby. */
export function matchRoles(
  meta: IMatchMeta,
  playerRefs: ReadonlyMap<string, IPlayerRef>,
): IMatchRoles | undefined {
  if (meta.coopCampaign || meta.coopMission) return undefined;
  const { hostPlayerId } = meta;
  const host = lobbyPlayer(meta, playerRefs, hostPlayerId);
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
  const friends = players.filter(({ playerId }) => playerId !== hostPlayerId);
  return {
    reveals: players.filter(({ playerId }) =>
      leadsFoggedMatch(started, playerId),
    ),
    goesBack,
    ...resultAtLaunch(meta),
    ...(meta.config.fogOfWar === true &&
      goesBack.length === 0 && {
        secrets: { computerOf: host },
      }),
    ...(meta.config.fogOfWar === true &&
      friends.length > 0 && {
        onlyCopyOn: host,
      }),
  };
}
