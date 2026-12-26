/**
 * Match History: a player's finished battles, and deleting one.
 *
 * A battle is finished when its match is closed and its committed events hold a
 * `GameEnded`. A lobby closed without a battle and a co-op campaign session
 * are not battles. Finished battles stay until their host deletes them.
 */
import type {
  IMatchHistory,
  IMatchHistoryRow,
  MatchHistoryResult,
} from '@/lib/multiplayer/matchHistoryTypes';
import type { IGameEndedPayload, IGameEvent } from '@/types/gameplay';

import {
  oneSeatPerPlayer,
  playerLabel,
  seatPlayerLabel,
} from '@/lib/multiplayer/playerLabel';
import {
  isMatchNotFound,
  type IMatchMeta,
  type IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import {
  battleSidesOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
import { deleteReplay } from '@/lib/replay-library/deleteReplay';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import { GameEventType } from '@/types/gameplay';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';

import type { DurableMatchStore } from './DurableMatchStore';

import { readEffectiveCommittedEvents } from './matchCompletion';
import { isMatchParticipant } from './matchParticipant';

/** What a computer-played seat or force is called. */
const COMPUTER = 'Computer';

type MatchStore = IMatchStore &
  Partial<
    Pick<
      DurableMatchStore,
      | 'readGameEndedAt'
      | 'deleteFinishedMatch'
      | 'recheckMatchRecord'
      | 'checkMatchRecordAhead'
    >
  >;

/**
 * When the stored events say the battle ended, or null. The durable store
 * answers with one SQL query; the in-memory store has to read every event.
 */
async function storedEndTime(
  store: MatchStore,
  matchId: string,
): Promise<string | null> {
  if (store.readGameEndedAt) return store.readGameEndedAt(matchId);
  const events = await store.getEvents(matchId);
  return (
    events.find((event) => event.type === GameEventType.GameEnded)?.timestamp ??
    null
  );
}

/** What to call a player who has no seat, from the name the player store holds. */
async function playerName(playerId: string): Promise<string> {
  const profile = await getDefaultPlayerStore().getProfile(playerId);
  return playerLabel({ playerId, displayName: profile?.displayName });
}

interface ISide {
  /** The engine side these players fought on. */
  readonly battleSide: string | undefined;
  readonly players: readonly string[];
}

/**
 * The players of each side: from the lobby seats, or for a campaign mission
 * (which has none) its players against the computer.
 */
async function sidesOf(meta: IMatchMeta): Promise<readonly ISide[]> {
  if (!meta.seats) {
    const players = await Promise.all(
      meta.sideAssignments.map(({ playerId }) => playerName(playerId)),
    );
    return [
      { battleSide: 'player', players },
      { battleSide: 'opponent', players: [COMPUTER] },
    ];
  }
  const seats = meta.seats.filter(isPlayingSeat);
  const battleSides = battleSidesOfSeats(seats, meta.unitBootstrap);
  return Array.from(battleSides.keys(), (side) => ({
    battleSide: battleSides.get(side),
    players: oneSeatPerPlayer(seats).flatMap((seat) => {
      if (seat.side !== side) return [];
      if (seat.kind === 'ai') return [COMPUTER];
      return seat.occupant ? [seatPlayerLabel(seat, seats)] : [];
    }),
  }));
}

/** The result as `playerId` saw it, or the winners for one with no side or several. */
function resultFor(
  meta: IMatchMeta,
  playerId: string,
  winner: IGameEndedPayload['winner'],
  sides: readonly ISide[],
): MatchHistoryResult {
  if (winner === 'draw') return { kind: 'draw' };
  const [own, another] = sidesOfPlayer(meta.sideAssignments, playerId);
  if (own !== undefined && another === undefined)
    return { kind: own === winner ? 'won' : 'lost' };
  return {
    kind: 'winner',
    players: sides.flatMap((side) =>
      side.battleSide === winner ? side.players : [],
    ),
  };
}

/** Why this match may not be deleted, or null when its host may delete it. */
function keptBecause(meta: IMatchMeta): string | null {
  if (meta.coopCampaign)
    return 'A co-op campaign session is not a battle and cannot be deleted.';
  if (meta.status !== 'completed') return 'This battle has not finished yet.';
  if (meta.coopMission)
    return 'This was a campaign mission, and its campaign still needs it for corrections.';
  return null;
}

/**
 * The finished battles `playerId` hosted or played in, newest first, at most
 * `limit` of them.
 *
 * Cost: every closed match's details are read, then one SQL query per match of
 * this player finds its end. Only the matches returned have their whole event
 * list read. Their signed record is checked on the first visit after a start
 * and again only when something stored in it changed. Other requests get their
 * turn between two battles and while signatures are checked.
 */
export async function readMatchHistory(
  store: MatchStore,
  playerId: string,
  limit = Number.POSITIVE_INFINITY,
): Promise<IMatchHistory> {
  const ended: { meta: IMatchMeta; endedAt: string }[] = [];
  for (const meta of await store.listMatches({ status: 'completed' })) {
    if (meta.coopCampaign || !isMatchParticipant(meta, playerId)) continue;
    const endedAt = await storedEndTime(store, meta.matchId);
    if (endedAt !== null) ended.push({ meta, endedAt });
  }
  ended.sort((a, b) => b.endedAt.localeCompare(a.endedAt));

  const saved = new Set((await readReplayIndex()).map((entry) => entry.id));
  const matches: IMatchHistoryRow[] = [];
  let read = 0;
  for (const { meta } of ended) {
    if (matches.length >= limit) break;
    read += 1;
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The stored ending can be cut off by a rewind or sit in a damaged
    // record; only the committed history says the battle ended.
    let events;
    try {
      await store.checkMatchRecordAhead?.(meta.matchId);
      // `recheckMatchRecord` still gives the verdict, on what is stored now.
      events = await readEffectiveCommittedEvents(
        store,
        meta.matchId,
        store.recheckMatchRecord?.(meta.matchId),
      );
    } catch (error) {
      // Deleted while another battle was read.
      if (isMatchNotFound(error)) continue;
      throw error;
    }
    if (!events || !hasCommittedGameEnded(events)) continue;
    const end = events.find(
      (event): event is IGameEvent => event.type === GameEventType.GameEnded,
    );
    if (!end) continue;
    const sides = await sidesOf(meta);
    matches.push({
      matchId: meta.matchId,
      endedAt: end.timestamp,
      layout: meta.layout ?? null,
      sides: sides.map((side) => side.players),
      result: resultFor(
        meta,
        playerId,
        (end.payload as IGameEndedPayload).winner,
        sides,
      ),
      campaignMission: meta.coopMission !== undefined,
      replaySaved: saved.has(meta.matchId),
      canDelete:
        store.deleteFinishedMatch !== undefined &&
        meta.hostPlayerId === playerId &&
        keptBecause(meta) === null,
    });
  }
  return { matches, more: read < ended.length };
}

export type MatchDeletion =
  /** No such match, or the caller is not its host: told apart for nobody. */
  | { readonly kind: 'not-found' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'deleted' };

/**
 * Delete a finished battle for everyone: the saved replay first, so a failure
 * leaves the match listed and the delete can be asked again, then every row the
 * match store holds. `closeHost` disconnects whoever still has it open.
 */
export async function deleteHistoryMatch(
  store: MatchStore,
  matchId: string,
  playerId: string,
  closeHost: (matchId: string) => Promise<void>,
): Promise<MatchDeletion> {
  let meta: IMatchMeta;
  try {
    meta = await store.getMatchMeta(matchId);
  } catch (error) {
    if (isMatchNotFound(error)) return { kind: 'not-found' };
    throw error;
  }
  if (meta.hostPlayerId !== playerId) return { kind: 'not-found' };
  const reason = keptBecause(meta);
  if (reason !== null) return { kind: 'refused', reason };
  if (!store.deleteFinishedMatch) return { kind: 'unsupported' };
  await closeHost(matchId);
  await deleteReplay(matchId);
  store.deleteFinishedMatch(matchId);
  return { kind: 'deleted' };
}
