/** The engine-built match log the two checkpoint door suites recover. */
import type {
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  lockMovement,
  startGame,
} from '@/utils/gameplay/gameSession';

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

function buildLog(matchId: string, createdAt: string): readonly IGameEvent[] {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 5,
      victoryConditions: [],
      optionalRules: [],
      fogOfWar: true,
    },
    [unit('u-p1', GameSide.Player), unit('u-p2', GameSide.Opponent)],
    { id: matchId, createdAt },
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  session = lockMovement(session, 'u-p1');
  session = lockMovement(session, 'u-p2');
  session = advancePhase(session);
  return session.events;
}

/** The log with its head revision and the digest of its full fold. */
export function doorLog(matchId: string, createdAt: string) {
  // The canonicalizer refuses `undefined`, and the store only ever hands
  // back parsed JSON, so the fixture holds the round-tripped shape.
  const events: readonly IGameEvent[] = JSON.parse(
    JSON.stringify(buildLog(matchId, createdAt)),
  ) as readonly IGameEvent[];
  return {
    events,
    headRevision: revisionForMatchSequence(events[events.length - 1]!.sequence),
    digest: digestReplayCheckpointState(foldMatchSession(matchId, events)),
  };
}
