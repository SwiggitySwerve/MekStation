/**
 * A spectator of an active fog-on match, through the production
 * `ServerMatchHost`, sees neither sealed orders nor designs.
 */

import type { IEventMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { getSpectatableMatches } from '@/lib/multiplayer/server/joinableLobbies';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats, type IMatchSeat } from '@/types/multiplayer/Lobby';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import {
  recordingSocket,
  recordOnHost,
  type IWireFrame,
} from './viewerHead.test-helpers';

function makeUnit(id: string, side: GameSide): IGameUnit {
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

describe('M3 integration — spectate a fog-on match (task 8.2)', () => {
  it('a spectator observes a fog-on match without its sealed orders or designs', async () => {
    const store = new InMemoryMatchStore({ quiet: true });

    // An active fog-on 1v1 with both human seats filled.
    let seats: IMatchSeat[] = defaultSeats('1v1').map((s, i) =>
      i === 0
        ? { ...s, occupant: { playerId: 'pid_host', displayName: 'Host' } }
        : { ...s, occupant: { playerId: 'pid_guest', displayName: 'Guest' } },
    );
    const now = new Date().toISOString();
    await store.createMatch({
      matchId: 'mm-spec',
      hostPlayerId: 'pid_host',
      playerIds: ['pid_host'],
      sideAssignments: [
        { playerId: 'pid_host', side: 'player' },
        { playerId: 'pid_guest', side: 'opponent' },
      ],
      status: 'active',
      createdAt: now,
      updatedAt: now,
      config: { mapRadius: 12, turnLimit: 5, fogOfWar: true },
      layout: '1v1',
      seats,
    });

    // The match shows up in the spectatable-match query.
    const spectatable = await getSpectatableMatches(store, {
      playerId: 'pid_watcher',
      isAttended: () => true,
    });
    expect(spectatable.map((s) => s.matchId)).toContain('mm-spec');

    // The spectator registers a seat (the spectate endpoint's mutation).
    seats = addSpectatorSeat(seats, {
      playerId: 'pid_watcher',
      displayName: 'Watcher',
    });
    await store.updateMatchMeta('mm-spec', { seats });

    // Boot the host and connect the spectator and one player.
    const host = ServerMatchHost.create('mm-spec', store, {
      mapRadius: 20,
      turnLimit: 5,
      random: new SeededRandom(3),
      grid: createMinimalGrid(20),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [
        makeUnit('player-1', GameSide.Player),
        ...Array.from({ length: 3 }, (_, i) =>
          makeUnit(`opp-${i}`, GameSide.Opponent),
        ),
      ],
    });
    await host.whenOpeningSaved();

    const watcherFrames: IWireFrame[] = [];
    const ownerFrames: IWireFrame[] = [];
    for (const [frames, playerId] of [
      [watcherFrames, 'pid_watcher'],
      [ownerFrames, 'pid_guest'],
    ] as const) {
      const sock = recordingSocket(frames);
      host.attachSocket(sock, playerId);
      await host.handleSessionJoin(
        sock,
        playerId,
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      expect(frames.some((s) => s.kind === 'ReplayEnd')).toBe(true);
    }
    const before = {
      watcher: watcherFrames.length,
      owner: ownerFrames.length,
    };

    // An opponent unit's order, sealed until both sides have ordered.
    const sealed: IGameEvent = {
      id: 'evt-hidden-1',
      gameId: 'mm-spec',
      sequence: host.highestSeq() + 1,
      timestamp: new Date().toISOString(),
      type: GameEventType.MovementDeclared,
      turn: 1,
      phase: GamePhase.Movement,
      actorId: 'opp-2',
      visibility: 'actor-only',
      payload: {
        unitId: 'opp-2',
        from: { q: 0, r: 0 },
        to: { q: 11, r: -4 },
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
      },
    };
    // A frame is folded from the store, so the order must be recorded.
    await store.appendEvent('mm-spec', sealed);
    recordOnHost(host, sealed);
    const broadcastEvent = (
      host as unknown as {
        broadcastEvent(message: IEventMessage): Promise<void>;
      }
    ).broadcastEvent.bind(host);
    await broadcastEvent({
      kind: 'Event',
      matchId: 'mm-spec',
      ts: new Date().toISOString(),
      event: sealed,
    });

    // The owner is told of the order; the spectator is sent nothing.
    expect(ownerFrames.length).toBeGreaterThan(before.owner);
    expect(watcherFrames).toHaveLength(before.watcher);
    // What the spectator did get names no design or pilot.
    expect(JSON.stringify(watcherFrames)).not.toMatch(
      /(opp-\d|player-1)-pilot|"(name|unitRef)":"(opp-|player-1)/,
    );
  });
});
