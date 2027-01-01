/**
 * What two battles are compared by: all that a page gets, as text. For tests in
 * which one player does something that the others must learn nothing of.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IHexGrid } from '@/types/gameplay';

import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';

import {
  CREW_MATCH,
  crewSocket,
  type CrewBattle,
} from './coopUnitControl.test-helpers';
import { quotingHead } from './viewerHead.test-helpers';

/**
 * The text without what differs between any two battles: random ids, numbered
 * as they first appear, and the time of day.
 */
export function comparable(value: unknown): string {
  const ids = new Map<string, number>();
  return JSON.stringify(value, null, 1)
    .replace(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/g, (id) => {
      if (!ids.has(id)) ids.set(id, ids.size);
      return `id-${ids.get(id)}`;
    })
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, 'time');
}

/** The seats with these players as watchers. */
export const watching = (
  seats: IMatchMeta['seats'],
  ...players: readonly string[]
): IMatchMeta['seats'] =>
  players.reduce(
    (all, playerId) =>
      addSpectatorSeat(all, { playerId, displayName: playerId }),
    seats ?? [],
  );

/** Opens the page of `playerId` anew, with the line on which orders are answered. */
export async function openPage(
  running: CrewBattle,
  playerId: string,
): Promise<void> {
  // A watcher gives up the seat with the page and asks for one again.
  if (playerId === 'eyes') {
    const { seats } = await running.store.getMatchMeta(CREW_MATCH);
    await running.store.updateMatchMeta(CREW_MATCH, {
      seats: watching(seats, playerId),
    });
  }
  const page = crewSocket();
  running.sockets.set(playerId, page);
  expect(
    await running.host.admitSocket(page, playerId, `${playerId}-connection`),
  ).not.toBeNull();
  await running.host.handleSessionJoin(
    page,
    playerId,
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
}

/** Orders name what their page has seen, as those of the real page do. */
export function quoteHeads({ host, sockets }: CrewBattle): void {
  const handle = host.handleIntent;
  jest
    .spyOn(host, 'handleIntent')
    .mockImplementation((order, key, playerId, source) =>
      handle(
        quotingHead(order, sockets.get(playerId ?? '')?.frames ?? []),
        key,
        playerId,
        source,
      ),
    );
}

/** A ridge between the two sides, higher than anything that stands. */
export const ridge = ({ hexes }: IHexGrid): void => {
  for (const [key, hex] of Array.from(hexes))
    if (hex.coord.r === 0) hexes.set(key, { ...hex, elevation: 9 });
};
