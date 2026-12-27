/** The opening log and recovery session the restart recovery suites share. */
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { digestLockRoster } from './commandDigestLock.test-helpers';

export function sessionFrom(
  matchId: string,
  events: readonly IGameEvent[],
): InteractiveSession {
  return InteractiveSession.fromHydratedSession(
    hydrateGameSessionFromEvents(matchId, [...events]),
    { random: new SeededRandom(42) },
  );
}

/**
 * A real opening log (GameCreated + first phase), minted on a throwaway
 * in-memory store so the events are the host's own rather than a
 * hand-rolled shape hydration would reject.
 */
export async function openingEvents(meta: IMatchMeta): Promise<IGameEvent[]> {
  const scratch = new InMemoryMatchStore({ quiet: true });
  await scratch.createMatch(meta);
  const host = ServerMatchHost.create(meta.matchId, scratch, {
    // Production bootstraps carry the match's immutable identity.
    matchId: meta.matchId,
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    randomSeed: 42,
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: digestLockRoster(),
    diceSeed: 42,
  });
  await host.whenOpeningSaved();
  // The JSON round trip drops `undefined` members, which the journal
  // canonicalizer refuses in a committed batch.
  return JSON.parse(
    JSON.stringify(await scratch.getEvents(meta.matchId)),
  ) as IGameEvent[];
}
