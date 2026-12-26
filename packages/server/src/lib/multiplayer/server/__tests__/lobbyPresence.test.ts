/**
 * A player who loses connection in the lobby is announced to the others,
 * and announced again when they are back.
 */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameUnit } from '@/types/gameplay/GameSessionInterfaces';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  nowIso,
  ServerMessageSchema,
  type ILobbyUpdated,
} from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import {
  LAUNCH_WAITS_FOR_DISCONNECTED,
  SEAT_PLAYER_IS_BACK,
} from '../lobby/lobbyPresence';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

const MATCH_ID = 'match-lobby-presence';

/** Keeps the frames as a client reads them: parsed by the wire schema. */
function makeSocket() {
  const frames: ILobbyUpdated[] = [];
  const socket: IMatchSocket = {
    send(data: string) {
      const frame = ServerMessageSchema.parse(JSON.parse(data));
      if (frame.kind === 'LobbyUpdated') frames.push(frame);
    },
    close() {},
    readyState: 1,
  };
  return Object.assign(socket, { frames });
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 64; tick++) await Promise.resolve();
}

async function open(more: Partial<IMatchMeta> = {}) {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = nowIso();
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_friend'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_friend', side: 'opponent' },
    ],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      const playerId = seat.slotId === 'alpha-1' ? 'pid_host' : 'pid_friend';
      return { ...seat, occupant: { playerId, displayName: playerId } };
    }),
    ...more,
  });
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(1),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [] as readonly IGameUnit[],
  });
  await host.whenOpeningSaved();
  const join = async (playerId: string) => {
    const socket = makeSocket();
    host.attachSocket(socket, playerId);
    await host.handleSessionJoin(
      socket,
      playerId,
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await flush();
    return socket;
  };
  const drop = async (socket: IMatchSocket) => {
    host.detachSocket(socket);
    await flush();
  };
  const hostSocket = await join('pid_host');
  const friendSocket = await join('pid_friend');
  hostSocket.frames.length = 0;
  return { host, store, join, drop, hostSocket, friendSocket };
}

/** Which seats the latest lobby frame shows as disconnected. */
function gone(frames: readonly ILobbyUpdated[]): string[] | undefined {
  const last = frames.at(-1);
  return last && (last.disconnectedSlots ?? []);
}

describe('lobby presence', () => {
  it('announces a lost connection and the return, storing neither', async () => {
    const lobby = await open();
    const before = (await lobby.store.getMatchMeta(MATCH_ID)).seats;

    await lobby.drop(lobby.friendSocket);
    expect(lobby.hostSocket.frames).toHaveLength(1);
    expect(gone(lobby.hostSocket.frames)).toEqual(['bravo-1']);
    expect((await lobby.store.getMatchMeta(MATCH_ID)).seats).toEqual(before);

    const back = await lobby.join('pid_friend');
    expect(gone(lobby.hostSocket.frames)).toEqual([]);
    expect(back.frames.length).toBeGreaterThan(0);
    for (const frame of back.frames) expect(gone([frame])).toEqual([]);
    await lobby.host.closeMatch();
  });

  it('keeps the mark on later lobby changes and for a later joiner', async () => {
    const lobby = await open();
    await lobby.drop(lobby.friendSocket);
    await lobby.host.handleIntent({
      kind: 'Intent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'SetReady', slotId: 'alpha-1', ready: true },
    });
    expect(gone(lobby.hostSocket.frames)).toEqual(['bravo-1']);
    const reloaded = await lobby.join('pid_host');
    expect(gone(reloaded.frames)).toEqual(['bravo-1']);
    await lobby.host.closeMatch();
  });

  it('takes no battle order before the launch', async () => {
    const lobby = await open();
    const events = (await lobby.store.getEvents(MATCH_ID)).length;
    const replies = await lobby.host.handleIntent(
      {
        kind: 'Intent',
        matchId: MATCH_ID,
        ts: nowIso(),
        playerId: 'pid_friend',
        intent: { kind: 'AdvancePhase' },
      },
      'connection-friend',
      'pid_friend',
    );
    expect(replies).toEqual([
      expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
    ]);
    expect(await lobby.store.getEvents(MATCH_ID)).toHaveLength(events);
    await lobby.host.closeMatch();
  });

  it('names nobody in a co-op campaign, whose players connect elsewhere', async () => {
    const lobby = await open({
      coopCampaign: {
        campaignId: 'campaign-1',
        state: {
          campaignId: 'campaign-1',
          day: 0,
          balance: 0,
          rosterUnits: {},
          forceUnits: {},
          pilots: {},
          contracts: {},
          factionStanding: {},
          salvagePool: 0,
        },
      },
    });
    await lobby.drop(lobby.friendSocket);
    expect(lobby.hostSocket.frames).toEqual([]);
    const reloaded = await lobby.join('pid_host');
    expect(gone(reloaded.frames)).toEqual([]);
    const seats = (await lobby.store.getMatchMeta(MATCH_ID)).seats ?? [];
    await lobby.store.updateMatchMeta(MATCH_ID, {
      seats: seats.map((seat) => ({ ...seat, ready: true })),
    });
    await lobby.host.handleIntent({
      kind: 'Intent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'LaunchMatch' },
    });
    expect((await lobby.store.getMatchMeta(MATCH_ID)).status).toBe('active');
    await lobby.host.closeMatch();
  });

  it('refuses to launch for a player who is gone, says why, and launches when they are back', async () => {
    const lobby = await open();
    const seats = (await lobby.store.getMatchMeta(MATCH_ID)).seats ?? [];
    await lobby.store.updateMatchMeta(MATCH_ID, {
      seats: seats.map((seat) => ({ ...seat, ready: true })),
    });
    const launch = () =>
      lobby.host.handleIntent({
        kind: 'Intent',
        matchId: MATCH_ID,
        ts: nowIso(),
        playerId: 'pid_host',
        intent: { kind: 'LaunchMatch' },
      });
    const status = async () =>
      (await lobby.store.getMatchMeta(MATCH_ID)).status;

    await lobby.drop(lobby.friendSocket);
    expect(await launch()).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INVALID_INTENT',
        reason: LAUNCH_WAITS_FOR_DISCONNECTED,
      }),
    ]);
    expect(await status()).toBe('lobby');

    await lobby.join('pid_friend');
    await launch();
    expect(await status()).toBe('active');
    await lobby.host.closeMatch();
  });

  it('frees the seat of a player who is gone, but not of one who just came back', async () => {
    const lobby = await open();
    const free = () =>
      lobby.host.handleIntent({
        kind: 'Intent',
        matchId: MATCH_ID,
        ts: nowIso(),
        playerId: 'pid_host',
        intent: { kind: 'SetHumanSlot', slotId: 'bravo-1' },
      });
    const seat = async () =>
      (await lobby.store.getMatchMeta(MATCH_ID)).seats?.find(
        ({ slotId }) => slotId === 'bravo-1',
      );
    await lobby.drop(lobby.friendSocket);
    // The host pressed Free Seat while the page still said Disconnected.
    const back = await lobby.join('pid_friend');
    expect(await free()).toEqual([
      expect.objectContaining({ kind: 'Error', reason: SEAT_PLAYER_IS_BACK }),
    ]);
    expect((await seat())?.occupant?.playerId).toBe('pid_friend');

    await lobby.drop(back);
    await free();
    expect(await seat()).toMatchObject({
      kind: 'human',
      occupant: null,
      ready: false,
    });
    await lobby.host.closeMatch();
  });

  it('says nothing while the player still has a connection', async () => {
    const lobby = await open();
    await lobby.join('pid_friend');
    await lobby.drop(lobby.friendSocket);
    expect(lobby.hostSocket.frames).toEqual([]);
    await lobby.host.closeMatch();
  });
});
