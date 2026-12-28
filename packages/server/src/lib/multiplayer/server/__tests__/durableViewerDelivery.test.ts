/**
 * A viewer's delivery numbers survive a restart on a store with the delivery
 * port; the in-memory store has none.
 */

import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { connect, type IClientWebSocket } from '@/lib/multiplayer/client';
import {
  hasViewerDeliveryStore,
  type IMatchStore,
  type IViewerDeliveryRecord,
} from '@/lib/multiplayer/server/IMatchStore';
import {
  addSpectatorSeat,
  findSpectatorSeat,
} from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  MAX_VIEWER_UNACKED,
  ViewerDeliveryCursors,
} from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import { viewerHeadFromFrames } from '../../../../../../../e2e/helpers/gmTwoPlayerViewerHead';
import { DurableMatchStore } from '../DurableMatchStore';
import { bindViewerDeliveryPersist } from '../DurableMatchStore.viewerDelivery';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { recoverActiveMatches } from '../MatchRecovery';
import { ServerMatchHost } from '../ServerMatchHost';
import { deliveredEvents, matchMeta } from './deliveryFixtures';
import { rewindMatch } from './gmRewind.test-helpers';
import {
  isolationAdaptedUnit as adapted,
  isolationGameUnit as gameUnit,
  isolationProbeSocket as makeSocket,
} from './matchIsolationFixtures';
import { errorCodes, playOn, walkOrder } from './sequencedHost.test-helpers';
import { headOf } from './viewerHead.test-helpers';

/** Connect seat `pB`: a seated player who is away would pause the battle. */
async function connectRival(host: ServerMatchHost): Promise<void> {
  expect(await host.admitSocket(makeSocket(), 'pB')).not.toBeNull();
}

async function seatedDurableHost(
  matchId: string,
  store: DurableMatchStore,
  turnLimit = 5,
  release: { sequencedTurns: boolean; journalAuthority?: boolean } = {
    sequencedTurns: true,
  },
) {
  const meta = matchMeta(matchId);
  await store.createMatch({ ...meta, config: { ...meta.config, turnLimit } });
  const host = ServerMatchHost.create(matchId, store, {
    // Production bootstraps carry the match's immutable identity.
    matchId,
    mapRadius: 6,
    turnLimit,
    random: new SeededRandom(9),
    grid: createMinimalGrid(6),
    playerUnits: [adapted('unit-A', GameSide.Player, { q: 0, r: 0 })],
    opponentUnits: [adapted('unit-foe', GameSide.Opponent, { q: 0, r: 3 })],
    gameUnits: [
      gameUnit('unit-A', GameSide.Player),
      gameUnit('unit-foe', GameSide.Opponent),
    ],
    diceSeed: 9,
    ...release,
  });
  await host.whenOpeningSaved();
  const sockA = makeSocket();
  expect(await host.admitSocket(sockA, 'pA')).not.toBeNull();
  await connectRival(host);
  return { host, sockA };
}

/** Join as a client does, so its wire names the generation it resumes. */
async function join(
  host: ServerMatchHost,
  socket: ReturnType<typeof makeSocket>,
): Promise<void> {
  await host.handleSessionJoin(
    socket,
    'pA',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
}

const advance = (
  host: ServerMatchHost,
  matchId: string,
  n: number,
): Promise<void> => playOn(host, matchId, `adv-${matchId}-${n}`);

function persistThroughAssign(
  store: DurableMatchStore,
  matchId: string,
): ViewerDeliveryCursors {
  return new ViewerDeliveryCursors(
    (playerId, deliverySequence, authoritySequence) => {
      void store.appendViewerDeliveryRecord({
        matchId,
        playerId,
        deliverySequence,
        authoritySequence,
      });
    },
  );
}

describe('durable viewer delivery mapping', () => {
  let store: DurableMatchStore;

  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    store = new DurableMatchStore({ path: ':memory:' });
  });

  afterEach(() => {
    store.close();
    resetSQLiteService();
  });

  it.each(['pA', 'spectator'])(
    'restores %s acknowledgements before reconnect and the next live event after 64 frames',
    async (viewerId) => {
      const matchId = `m-acked-restart-${viewerId}`;
      const { host } = await seatedDurableHost(matchId, store, 0);
      const meta = await store.getMatchMeta(matchId);
      if (viewerId === 'spectator') {
        await store.updateMatchMeta(matchId, {
          seats: addSpectatorSeat(meta.seats ?? [], {
            playerId: viewerId,
            displayName: 'Watcher',
          }),
        });
      }
      const socket = makeSocket();
      expect(await host.admitSocket(socket, viewerId)).not.toBeNull();
      await host.handleSessionJoin(
        socket,
        viewerId,
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      let step = 0;
      const ack = (deliverySequence: number) =>
        host.handleDeliveryAck(
          viewerId,
          deliverySequence,
          headOf(socket.sent).streamGeneration,
        );
      while (host.viewerIssued(viewerId) <= MAX_VIEWER_UNACKED && step < 100) {
        await ack(host.viewerIssued(viewerId) - 1);
        await advance(host, matchId, step++);
      }
      const issued = host.viewerIssued(viewerId);
      expect(issued).toBeGreaterThan(MAX_VIEWER_UNACKED);
      const acked = issued - 2;
      await ack(acked);
      const expectedTail = deliveredEvents(socket).filter(
        (event) => (event.deliverySequence ?? -1) > acked,
      );

      const rebuilt = await recoverActiveMatches(store);
      const recovered = rebuilt.hosts.get(matchId);
      if (!recovered) throw new Error('active match was not recovered');
      await connectRival(recovered);
      // A watcher gives no orders, so `pA` has to be at the table as well.
      if (viewerId === 'spectator')
        expect(await recovered.admitSocket(makeSocket(), 'pA')).not.toBeNull();
      expect(recovered.viewerUnacked(viewerId)).toBe(1);
      if (viewerId === 'spectator') {
        // Boot recovery released the crash-leftover seat, so the viewer
        // registers again (REST spectate) and resumes the retained stream.
        expect(await recovered.admitSocket(makeSocket(), viewerId)).toBeNull();
        await store.updateMatchMeta(matchId, {
          seats: addSpectatorSeat(
            (await store.getMatchMeta(matchId)).seats ?? [],
            { playerId: viewerId, displayName: 'Watcher' },
          ),
        });
      }
      const resumed = makeSocket();
      expect(await recovered.admitSocket(resumed, viewerId)).not.toBeNull();
      await recovered.handleSessionJoin(
        resumed,
        viewerId,
        undefined,
        matchId,
        acked,
        REPLAY_FIDELITY_READER_MAX_VERSION,
        headOf(socket.sent).streamGeneration,
      );
      expect(deliveredEvents(resumed)).toEqual(expectedTail);
      const before = resumed.sent.length;
      await advance(recovered, matchId, step);
      expect(
        deliveredEvents({ sent: resumed.sent.slice(before) }).length,
      ).toBeGreaterThan(0);
      expect(recovered.viewerIsolated(viewerId)).toBe(false);
    },
  );

  it.each([
    'missing',
    'failed',
    'out-of-range',
    'negative',
    'fractional',
    'gapped',
    'no-port',
  ] as const)(
    'keeps %s acknowledgements conservative without blocking another viewer',
    async (scenario) => {
      const matchId = `m-ack-${scenario}`;
      const { host } = await seatedDurableHost(matchId, store);
      for (const playerId of ['pA', 'pB']) {
        for (let index = 0; index < 3; index += 1) {
          if (scenario === 'gapped' && playerId === 'pA' && index === 1)
            continue;
          await store.appendViewerDeliveryRecord({
            matchId,
            playerId,
            deliverySequence: index,
            authoritySequence: index + 2,
          });
        }
        if (scenario !== 'missing' || playerId !== 'pA') {
          await store.acknowledgeViewerDelivery({
            matchId,
            playerId,
            deliverySequence:
              scenario === 'out-of-range' && playerId === 'pA' ? 3 : 1,
          });
        }
      }
      const read = store.getViewerDeliveryAcknowledgement.bind(store);
      if (scenario === 'no-port') {
        Object.defineProperty(store, 'getViewerDeliveryAcknowledgement', {
          value: undefined,
        });
      } else {
        jest
          .spyOn(store, 'getViewerDeliveryAcknowledgement')
          .mockImplementation(async (id, playerId) => {
            if (playerId === 'pA') {
              if (scenario === 'failed') throw new Error('receipt unavailable');
              if (scenario === 'negative' || scenario === 'fractional')
                return {
                  matchId: id,
                  playerId,
                  deliverySequence: scenario === 'negative' ? -1 : 0.5,
                };
            }
            return read(id, playerId);
          });
      }
      await host.restorePersistedViewerDeliveries();
      expect(host.viewerIssued('pA')).toBe(scenario === 'gapped' ? 0 : 3);
      expect(host.viewerUnacked('pA')).toBe(scenario === 'gapped' ? 0 : 3);
      expect(host.viewerUnacked('pB')).toBe(scenario === 'no-port' ? 3 : 1);
    },
  );

  it('replays the first missed frame after a host rebuild, not from zero', async () => {
    const matchId = 'm-durable-resume';
    const otherId = 'm-durable-other';
    const { host, sockA } = await seatedDurableHost(matchId, store);
    await join(host, sockA);
    for (let n = 0; n < 3; n += 1) await advance(host, matchId, n);

    const live = deliveredEvents(sockA);
    expect(live.length).toBeGreaterThan(1);

    // Rows of another match with the same player id must not be read.
    const other = await seatedDurableHost(otherId, store);
    for (let n = 0; n < 5; n += 1) await advance(other.host, otherId, n);

    const rebuilt = await recoverActiveMatches(store);
    const recovered = rebuilt.hosts.get(matchId);
    expect(recovered).toBeDefined();

    const resumeSocket = makeSocket();
    expect(await recovered!.admitSocket(resumeSocket, 'pA')).not.toBeNull();
    await recovered!.handleSessionJoin(
      resumeSocket as never,
      'pA',
      undefined,
      matchId,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      headOf(sockA.sent).streamGeneration,
    );

    const replayed = deliveredEvents(resumeSocket);
    expect(replayed[0]?.id).toBe(live[1]?.id);
    expect(replayed[0]?.id).not.toBe(live[0]?.id);
    expect(replayed[0]?.sequence).toBe(live[1]?.sequence);
  });

  it('PROCESS RESTART: rebuilt host delivers the tail once to a reconnecting client; a later command is seen', async () => {
    const matchId = 'm-durable-restart-client';
    const { host, sockA } = await seatedDurableHost(matchId, store);
    await join(host, sockA);
    for (let n = 0; n < 3; n += 1) await advance(host, matchId, n);
    const live = deliveredEvents(sockA);
    expect(live.length).toBeGreaterThan(1);

    const rebuilt = await recoverActiveMatches(store);
    const recovered = rebuilt.hosts.get(matchId);
    expect(recovered).toBeDefined();

    const applied: { id?: string }[] = [];
    const joins: Array<() => Promise<void>> = [];
    const clientSide: IClientWebSocket = {
      send(data: string) {
        const message = JSON.parse(data) as {
          kind: string;
          lastSeq?: number;
          deliveryCursor?: number;
        };
        if (message.kind !== 'SessionJoin') return;
        joins.push(() =>
          recovered!.handleSessionJoin(
            serverSide,
            'pA',
            message.lastSeq,
            matchId,
            0,
            REPLAY_FIDELITY_READER_MAX_VERSION,
            headOf(sockA.sent).streamGeneration,
          ),
        );
      },
      close() {},
      readyState: 1,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
    };
    const serverSide = {
      send(data: string) {
        clientSide.onmessage?.({ data });
      },
      close() {
        clientSide.onclose?.({});
      },
      readyState: 1,
    };

    const client = connect(
      'ws://in-memory/x',
      matchId,
      { playerId: 'pA', token: 'tok' },
      { socketFactory: () => clientSide, reconnect: false },
    );
    client.on('event', (event) => applied.push(event as { id?: string }));
    await connectRival(recovered!);
    expect(await recovered!.admitSocket(serverSide, 'pA')).not.toBeNull();
    clientSide.onopen?.({});
    while (joins.length > 0) {
      const next = joins.shift();
      if (next !== undefined) await next();
    }

    const appliedIds = applied
      .map((event) => event.id)
      .filter((id): id is string => typeof id === 'string');
    expect(appliedIds.length).toBeGreaterThan(0);
    expect(new Set(appliedIds).size).toBe(appliedIds.length);
    expect(appliedIds[0]).toBe(live[1]?.id);
    expect(appliedIds[0]).not.toBe(live[0]?.id);

    const before = appliedIds.length;
    await advance(recovered!, matchId, 99);
    const afterIds = applied
      .map((event) => event.id)
      .filter((id): id is string => typeof id === 'string');
    expect(afterIds.length).toBeGreaterThan(before);
    expect(new Set(afterIds).size).toBe(afterIds.length);
    client.close();
  });

  it('still full-replays from 0 for a viewer with no persisted rows on a rebuilt host', async () => {
    const matchId = 'm-durable-fallback';
    const { host } = await seatedDurableHost(matchId, store);
    await advance(host, matchId, 0);

    const rebuilt = await recoverActiveMatches(store);
    const recovered = rebuilt.hosts.get(matchId);
    expect(recovered).toBeDefined();

    const cold = makeSocket();
    expect(await recovered!.admitSocket(cold, 'pB')).not.toBeNull();
    await recovered!.handleSessionJoin(
      cold as never,
      'pB',
      undefined,
      matchId,
      7,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );

    const seqs = deliveredEvents(cold).map((e) => e.deliverySequence ?? -1);
    expect(seqs.length).toBeGreaterThan(0);
    expect(Math.min(...seqs)).toBe(0);
  });

  it('persists the in-memory record exactly, including a send-failure slot', async () => {
    const matchId = 'm-durable-shape';
    await store.createMatch(matchMeta(matchId));
    expect(hasViewerDeliveryStore(store)).toBe(true);

    const cursors = persistThroughAssign(store, matchId);
    expect(cursors.assign('p1', 2)).toBe(0);
    expect(cursors.assign('p1', null)).toBe(1);
    expect(cursors.assign('p1', 7)).toBe(2);

    const rows = await store.listViewerDeliveryRecords(matchId);
    const expected: readonly IViewerDeliveryRecord[] = [
      {
        matchId,
        playerId: 'p1',
        deliverySequence: 0,
        authoritySequence: 2,
      },
      {
        matchId,
        playerId: 'p1',
        deliverySequence: 1,
        authoritySequence: -1,
      },
      {
        matchId,
        playerId: 'p1',
        deliverySequence: 2,
        authoritySequence: 7,
      },
    ];
    expect(rows).toEqual(expected);

    const reloaded = new ViewerDeliveryCursors();
    reloaded.loadFromRecords(rows);
    expect(reloaded.issued('p1')).toBe(3);
    expect(reloaded.firstMissedAuthoritySequence('p1', 1)).toBe(7);
  });

  it('reports no delivery port for the in-memory store', async () => {
    const memory = new InMemoryMatchStore({ quiet: true });
    expect(hasViewerDeliveryStore(memory)).toBe(false);
  });

  it('does not let a persist throw fail or reorder assign', () => {
    const cursors = new ViewerDeliveryCursors(() => {
      throw new Error('disk full');
    });
    expect(cursors.assign('p1', 2)).toBe(0);
    expect(cursors.assign('p1', null)).toBe(1);
    expect(cursors.assign('p1', 9)).toBe(2);
    expect(cursors.issued('p1')).toBe(3);
    expect(cursors.firstMissedAuthoritySequence('p1', 0)).toBe(9);
  });

  it.each([
    ['writes a lost row again before the next one', false, [2, 5, 9]],
    ['drops a lost row when a rewind starts the numbers again', true, [3, 9]],
  ])('%s', async (_, rewound, stored) => {
    const rows = new Map<number, number>();
    let failing = true;
    const append = async (records: readonly IViewerDeliveryRecord[]) => {
      if (failing) throw new Error('disk busy');
      for (const row of records)
        rows.set(row.deliverySequence, row.authoritySequence);
    };
    const cursors = new ViewerDeliveryCursors(
      bindViewerDeliveryPersist('m-lost-row', {
        appendViewerDeliveryRecord: async (row: IViewerDeliveryRecord) => {
          // As in the table: one row alone replaces none.
          if (rows.has(row.deliverySequence)) throw new Error('taken');
          await append([row]);
        },
        appendViewerDeliveryRecords: append,
        listViewerDeliveryRecords: async () => [],
      } as unknown as IMatchStore),
    );
    cursors.assign('p1', 2);
    cursors.assign('p1', 5);
    await new Promise((resolve) => setTimeout(resolve));
    failing = false;
    if (rewound) {
      cursors.discardAll();
      cursors.assign('p1', 3);
    }
    cursors.assign('p1', 9);
    await new Promise((resolve) => setTimeout(resolve));
    expect([...rows].sort(([a], [b]) => a - b)).toEqual(
      stored.map((authority, number) => [number, authority]),
    );
  });

  it('pins the delivery-record primary key and match isolation', async () => {
    const matchId = 'm-durable-pk';
    await store.createMatch(matchMeta(matchId));
    await store.createMatch(matchMeta('m-durable-pk-b', 'pA'));

    await store.appendViewerDeliveryRecord({
      matchId,
      playerId: 'p1',
      deliverySequence: 0,
      authoritySequence: 4,
    });
    expect(await store.listViewerDeliveryRecords(matchId)).toHaveLength(1);
    await expect(
      store.appendViewerDeliveryRecord({
        matchId,
        playerId: 'p1',
        deliverySequence: 0,
        authoritySequence: 99,
      }),
    ).rejects.toThrow();

    const rows = await store.listViewerDeliveryRecords(matchId);
    expect(rows).toEqual([
      {
        matchId,
        playerId: 'p1',
        deliverySequence: 0,
        authoritySequence: 4,
      },
    ]);
    expect(await store.listViewerDeliveryRecords('m-durable-pk-b')).toEqual([]);
  });
});

describe('a first join late in a long match', () => {
  const matchId = 'm-late-join';
  let dir: string;
  let store: DurableMatchStore;
  let disk: Database.Database;

  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    dir = mkdtempSync(path.join(tmpdir(), 'late-join-'));
    store = new DurableMatchStore({ path: path.join(dir, 'm.db') });
    // A second connection sees only what is committed.
    disk = new Database(path.join(dir, 'm.db'));
  });

  afterEach(() => {
    disk.close();
    store.close();
    resetSQLiteService();
    rmSync(dir, { recursive: true, force: true });
  });

  const storedRows = (playerId: string) =>
    disk
      .prepare(
        `SELECT delivery_sequence AS d, authority_sequence AS a
         FROM mp_viewer_delivery WHERE player_id = ? ORDER BY 1`,
      )
      .all(playerId) as { d: number; a: number }[];

  /** Pages written since `emptyLog`: each commit adds at least one. */
  const logPages = () =>
    (disk.pragma('wal_checkpoint(PASSIVE)') as { log: number }[])[0].log;
  const emptyLog = () => disk.pragma('wal_checkpoint(TRUNCATE)');

  /** Lets `watcher` watch; a server restart gives that seat up. */
  async function seatWatcher(): Promise<void> {
    const { seats } = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: addSpectatorSeat(seats ?? [], {
        playerId: 'watcher',
        displayName: 'Watcher',
      }),
    });
  }

  /** A match that `watcher` has not opened yet. */
  async function longMatch() {
    const { host } = await seatedDurableHost(matchId, store, 0);
    await seatWatcher();
    for (let step = 0; step < 30; step += 1) await advance(host, matchId, step);
    return host;
  }

  async function join(
    host: ServerMatchHost,
    cursor?: number,
    generation?: string,
    socket = makeSocket(),
  ) {
    expect(await host.admitSocket(socket, 'watcher')).not.toBeNull();
    await host.handleSessionJoin(
      socket,
      'watcher',
      undefined,
      matchId,
      cursor,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      generation,
    );
    return socket;
  }

  const numbers = (socket: { sent: unknown[] }) =>
    deliveredEvents(socket).map((event) => event.deliverySequence);
  const ids = (socket: { sent: unknown[] }) =>
    deliveredEvents(socket).map((event) => event.id);
  const generation = (socket: { sent: unknown[] }) =>
    headOf(socket.sent).streamGeneration;
  const upTo = (count: number) => Array.from({ length: count }, (_, i) => i);

  /** Refuse one row in the middle of the join, as a failing disk would. */
  const failRow = (sequence: number) =>
    disk.exec(
      `CREATE TRIGGER refuse_row BEFORE INSERT ON mp_viewer_delivery
       WHEN NEW.player_id = 'watcher' AND NEW.delivery_sequence = ${sequence}
       BEGIN SELECT RAISE(ABORT, 'disk failure'); END`,
    );

  it('stores every number in one commit, before the first frame is sent', async () => {
    const host = await longMatch();
    const total = (await store.getEvents(matchId)).length;
    expect(total).toBeGreaterThan(40);

    const plain = makeSocket();
    const storedAtSend: number[] = [];
    const socket = {
      ...plain,
      send(data: string) {
        storedAtSend.push(storedRows('watcher').length);
        plain.send(data);
      },
    };
    emptyLog();
    await join(host, undefined, undefined, socket);
    const pages = logPages();

    expect(numbers(socket)).toEqual(upTo(total));
    expect(storedRows('watcher')).toEqual(
      (await store.getEvents(matchId)).map((event, d) => ({
        d,
        a: event.sequence,
      })),
    );
    expect(storedAtSend[0]).toBe(total);
    // One commit per row would add at least one page per event.
    expect(pages).toBeGreaterThan(0);
    expect(pages).toBeLessThan(total / 2);

    // Live events are still stored one by one, as they are sent.
    await host.handleDeliveryAck('watcher', total - 1, generation(socket));
    await advance(host, matchId, 100);
    const after = numbers(socket);
    expect(after.length).toBeGreaterThan(total);
    expect(after).toEqual(upTo(after.length));
    expect(storedRows('watcher').map((row) => row.d)).toEqual(
      upTo(after.length),
    );
  });

  it('gives two sockets of one viewer the same numbers while the match goes on', async () => {
    const host = await longMatch();
    const [first, , second] = await Promise.all([
      join(host),
      advance(host, matchId, 100),
      join(host),
    ]);
    await host.handleDeliveryAck(
      'watcher',
      host.viewerIssued('watcher') - 1,
      generation(first),
    );
    await advance(host, matchId, 101);

    const total = (await store.getEvents(matchId)).length;
    const pairs = (socket: { sent: unknown[] }) =>
      new Map(deliveredEvents(socket).map((e) => [e.id, e.deliverySequence]));
    for (const socket of [first, second]) {
      expect(
        Array.from(pairs(socket).values()).sort((a, b) => a! - b!),
      ).toEqual(upTo(total));
    }
    expect(pairs(second)).toEqual(pairs(first));
    expect(storedRows('watcher').map((row) => row.d)).toEqual(upTo(total));
  });

  it('stores none of the join when one row fails, and a restart sends the whole match again', async () => {
    const host = await longMatch();
    const total = (await store.getEvents(matchId)).length;
    failRow(20);
    const socket = await join(host);
    expect(numbers(socket)).toEqual(upTo(total));
    expect(storedRows('watcher')).toEqual([]);

    // Live rows now start in the middle: no usable record.
    await host.handleDeliveryAck('watcher', total - 1, generation(socket));
    await advance(host, matchId, 100);
    const held = numbers(socket);
    expect(held).toEqual(upTo(held.length));
    expect(storedRows('watcher')[0].d).toBe(total);
    disk.exec('DROP TRIGGER refuse_row');
    // A leftover row may name another event than the new numbering does.
    disk
      .prepare(
        `UPDATE mp_viewer_delivery SET authority_sequence = 1
         WHERE player_id = 'watcher' AND delivery_sequence = ?`,
      )
      .run(total);

    const recovered = (await recoverActiveMatches(store)).hosts.get(matchId)!;
    await seatWatcher();
    expect(recovered.viewerIssued('watcher')).toBe(0);
    expect(await recovered.admitSocket(makeSocket(), 'pA')).not.toBeNull();
    await connectRival(recovered);
    const again = await join(recovered, held.length - 1, generation(socket));

    const all = (await store.getEvents(matchId)).map((event) => event.id);
    expect(ids(again)).toEqual(all);
    expect(numbers(again)).toEqual(upTo(all.length));
    await recovered.handleDeliveryAck(
      'watcher',
      all.length - 1,
      generation(again),
    );
    await advance(recovered, matchId, 101);
    expect(numbers(again).length).toBeGreaterThan(all.length);
    expect(numbers(again)).toEqual(upTo(numbers(again).length));
    expect(new Set(ids(again)).size).toBe(ids(again).length);
    // The leftover rows do not keep the new numbers from being stored.
    expect(storedRows('watcher')).toEqual(
      (await store.getEvents(matchId)).map((event, d) => ({
        d,
        a: event.sequence,
      })),
    );
  });

  it('numbers the match the same after a crash that stored nothing of the join', async () => {
    const host = await longMatch();
    const socket = await join(host);
    // The state a kill before the commit leaves behind.
    disk
      .prepare(`DELETE FROM mp_viewer_delivery WHERE player_id = 'watcher'`)
      .run();

    const recovered = (await recoverActiveMatches(store)).hosts.get(matchId)!;
    await seatWatcher();
    const again = await join(recovered);
    expect(deliveredEvents(again)).toEqual(deliveredEvents(socket));
    expect(storedRows('watcher').map((row) => row.d)).toEqual(
      upTo(numbers(again).length),
    );
  });

  it('answers a dropped join from the stored numbers without writing', async () => {
    const host = await longMatch();
    let left = 3;
    const cut = {
      ...makeSocket(),
      send() {
        left -= 1;
        if (left <= 0) throw new Error('connection dropped');
      },
    };
    await join(host, undefined, undefined, cut).catch(() => undefined);
    host.detachSocket(cut);
    // The drop gives the seat up, so a real client asks to watch again.
    while (
      findSpectatorSeat(
        (await store.getMatchMeta(matchId)).seats ?? [],
        'watcher',
      )
    )
      await new Promise((resolve) => setTimeout(resolve));
    await seatWatcher();
    const rows = storedRows('watcher');
    emptyLog();

    const again = await join(host);
    const total = (await store.getEvents(matchId)).length;
    expect(numbers(again)).toEqual(upTo(total));
    expect(rows).toHaveLength(total);
    expect(storedRows('watcher')).toEqual(rows);
    expect(logPages()).toBe(0);
  });
});

// Release v2.1.3 kept no journal unless told to.
describe.each([false, true])(
  'a battle from release v2.1.3 after a restart (journal %s)',
  (journalAuthority) => {
    let matchId: string;
    let store: DurableMatchStore;

    beforeEach(() => {
      resetSQLiteService();
      const journal = getSQLiteService({ path: ':memory:' });
      // Not open yet: nothing of the battle gets into it.
      if (journalAuthority) journal.initialize();
      store = new DurableMatchStore({ path: ':memory:' });
    });

    afterEach(() => {
      store.close();
      resetSQLiteService();
    });

    /**
     * Two tabs of `pA` in a battle without turns. With `refusedMove`, `pB` has
     * tried a move that was refused, and `pA`'s stored numbers count it, as
     * v2.1.3 did.
     */
    async function oldBattle(refusedMove: boolean) {
      matchId = `m-from-2-1-3-${refusedMove}`;
      const { host, sockA } = await seatedDurableHost(matchId, store, 5, {
        sequencedTurns: false,
        journalAuthority,
      });
      await join(host, sockA);
      for (let n = 0; n < 2; n += 1) await advance(host, matchId, n);
      if (refusedMove)
        await host.handleIntent(
          {
            kind: 'Intent',
            matchId,
            ts: nowIso(),
            playerId: 'pB',
            intentId: 'too-far',
            intent: {
              kind: 'Move',
              unitId: 'unit-foe',
              to: { q: 0, r: -6 },
              facing: Facing.North,
              movementType: 'walk',
            },
          } as IIntent,
          'conn-b',
          'pB',
        );
      await advance(host, matchId, 2);
      const log = await store.getEvents(matchId);
      const refused = log.filter(
        (event) => event.type === GameEventType.MovementInvalid,
      );
      expect(refused).toHaveLength(refusedMove ? 1 : 0);
      const live = deliveredEvents(sockA);
      expect(live.map((event) => event.id)).not.toContain(refused[0]?.id);
      const held = viewerHeadFromFrames(sockA.sent)?.streamGeneration;
      expect(held !== undefined).toBe(journalAuthority);
      if (refusedMove)
        jest.spyOn(store, 'listViewerDeliveryRecords').mockResolvedValue(
          log.map((event, deliverySequence) => ({
            matchId,
            playerId: 'pA',
            deliverySequence,
            authoritySequence: event.sequence,
          })),
        );
      return { live, held };
    }

    async function restart(): Promise<ServerMatchHost> {
      getSQLiteService().initialize();
      const { hosts } = await recoverActiveMatches(store);
      await connectRival(hosts.get(matchId)!);
      return hosts.get(matchId)!;
    }

    async function openTab(
      host: ServerMatchHost,
      cursor?: number,
      generation?: string,
    ) {
      const socket = makeSocket();
      expect(await host.admitSocket(socket, 'pA')).not.toBeNull();
      await host.handleSessionJoin(
        socket,
        'pA',
        undefined,
        matchId,
        cursor,
        REPLAY_FIDELITY_READER_MAX_VERSION,
        generation,
      );
      return socket;
    }

    const numbered = (socket: { sent: unknown[] }) =>
      deliveredEvents(socket).map((event) => [
        event.id,
        event.deliverySequence,
      ]);

    it('sends every tab the whole battle once, and again after the next restart', async () => {
      const { live, held } = await oldBattle(true);
      const whole = live.map((event, index) => [event.id, index]);

      const first = await restart();
      const tab = await openTab(first, live.length, held);
      const other = await openTab(first, 1, held);
      for (const socket of [tab, other]) {
        expect(numbered(socket)).toEqual(whole);
        expect(socket.sent).toContainEqual(
          expect.objectContaining({
            kind: 'ReplayStart',
            replacesStream: true,
          }),
        );
      }
      // From then on both count alike, and a dropped tab goes on where it was.
      await advance(first, matchId, 3);
      const now = numbered(tab);
      expect(now.length).toBeGreaterThan(whole.length);
      expect(now.map(([, number]) => number)).toEqual(now.map((_, i) => i));
      expect(numbered(other)).toEqual(now);
      const generation = headOf(tab.sent).streamGeneration;
      expect(
        numbered(await openTab(first, whole.length - 1, generation)),
      ).toEqual(now.slice(whole.length));

      const second = await restart();
      const again = await openTab(second, now.length - 1, generation);
      expect(numbered(again)).toEqual(now);
      expect(headOf(again.sent).streamGeneration).not.toBe(generation);
      // The battle itself goes on too.
      await advance(second, matchId, 4);
      expect(numbered(again).length).toBeGreaterThan(now.length);
    });

    // Only a battle with a journal can be rewound.
    if (journalAuthority)
      it('sends every tab the whole battle after a rewind and a restart', async () => {
        matchId = 'm-rewound-2-1-3';
        const { host, sockA } = await seatedDurableHost(matchId, store, 5, {
          sequencedTurns: false,
          journalAuthority,
        });
        await join(host, sockA);
        await advance(host, matchId, 0);
        const { length: targetRevision } = await store.getEvents(matchId);
        await advance(host, matchId, 1);
        await rewindMatch({ store, host, matchId, targetRevision, nowIso });
        // The rewind drops a connection that never joined.
        await connectRival(host);

        // `pA` is told of this move once the phase ends, so after its lock.
        // The battle's own log has it before.
        const answer = await host.handleIntent(
          {
            kind: 'Intent',
            matchId,
            ts: nowIso(),
            playerId: 'pB',
            intentId: 'hidden',
            intent: walkOrder(host, 'unit-foe'),
          } as IIntent,
          'conn-b',
          'pB',
        );
        expect(errorCodes(answer)).toEqual([]);
        await advance(host, matchId, 2);
        const log = await store.getEvents(matchId);
        const live = numbered(sockA).slice(-log.length);
        expect(live.map(([id]) => id)).not.toEqual(log.map(({ id }) => id));
        const held = headOf(sockA.sent).streamGeneration;

        const again = await restart();
        const whole = log.map(({ id }, index) => [id, index]);
        for (const cursor of [live.length - 1, targetRevision])
          expect(numbered(await openTab(again, cursor, held))).toEqual(whole);
      });

    it('tells nobody that the enemy tried a move', async () => {
      /** What tells one answer from another, without ids and the time. */
      const told = async (refusedMove: boolean) => {
        const { live, held } = await oldBattle(refusedMove);
        const host = await restart();
        const answers = [
          await openTab(host),
          await openTab(host, live.length - 1, held),
        ].map(({ sent }) =>
          (sent as Record<string, unknown>[]).map((frame) => ({
            frame: Object.keys(frame).sort(),
            kind: frame.kind,
            replacesStream: frame.replacesStream,
            numbers: frame.deliverySequences ?? frame.deliverySequence,
            total: frame.totalEvents,
          })),
        );
        jest.restoreAllMocks();
        return answers;
      };
      expect(await told(true)).toEqual(await told(false));
    });
  },
);
