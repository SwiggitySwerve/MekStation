/**
 * A networked match runs end-to-end over the authoritative server
 * WebSocket transport: the durable store and `ServerMatchHost` exercised
 * here import nothing from the y-webrtc code in `src/lib/p2p/`.
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  nowIso,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import { DurableMatchStore } from '../DurableMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

interface IRecordedSend {
  parsed: IServerMessage;
}

function makeSocket(): IMatchSocket & { sent: IRecordedSend[] } {
  const sent: IRecordedSend[] = [];
  return {
    send(data: string) {
      sent.push({ parsed: JSON.parse(data) as IServerMessage });
    },
    close() {},
    get readyState() {
      return 1;
    },
    sent,
  } as IMatchSocket & { sent: IRecordedSend[] };
}

async function makeActiveHost(store: DurableMatchStore, matchId: string) {
  const now = new Date().toISOString();
  const seats = defaultSeats('1v1').map((s) => {
    if (s.slotId === 'alpha-1') {
      return {
        ...s,
        occupant: { playerId: 'pid_host', displayName: 'Host' },
        ready: true,
      };
    }
    if (s.slotId === 'bravo-1') {
      return {
        ...s,
        occupant: { playerId: 'pid_opp', displayName: 'Opp' },
        ready: true,
      };
    }
    return s;
  });
  await store.createMatch({
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_opp'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_opp', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats,
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(1),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [] as readonly IGameUnit[],
  });
  await Promise.resolve();
  await Promise.resolve();
  return host;
}

describe('M2 — Transport Consolidation (DP1)', () => {
  // A journaled battle keeps its event journal beside the match store.
  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => resetSQLiteService());

  it('runs a networked match over the server WebSocket with no y-webrtc dependency', async () => {
    const store = new DurableMatchStore({ path: ':memory:' });
    const matchId = 'dp1-server-transport';
    const host = await makeActiveHost(store, matchId);

    const hostSock = makeSocket();
    const oppSock = makeSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');

    // Both clients join and replay over the server WebSocket transport.
    await host.handleSessionJoin(
      hostSock,
      'pid_host',
      undefined,
      matchId,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await host.handleSessionJoin(
      oppSock,
      'pid_opp',
      undefined,
      matchId,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await Promise.resolve();

    // An intent flows over the server transport and produces events
    // broadcast to BOTH sockets — no peer connection involved.
    const intent: IIntent = {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'AdvancePhase' },
      intentId: 'dp1-intent-1',
    };
    const broadcasts = await host.handleIntent(intent, 'conn-host');
    const events = broadcasts.filter((b) => b.kind === 'Event');
    expect(events.length).toBeGreaterThan(0);

    // The event reached both clients via the server broadcast.
    const hostEvent = hostSock.sent.find((s) => s.parsed.kind === 'Event');
    const oppEvent = oppSock.sent.find((s) => s.parsed.kind === 'Event');
    expect(hostEvent).toBeDefined();
    expect(oppEvent).toBeDefined();

    // The match's canonical log lives in the authoritative durable
    // store — correctness does not depend on a y-webrtc peer link.
    const persisted = await store.getEvents(matchId);
    expect(persisted.length).toBeGreaterThan(0);
    store.close();
  });
});
