/** @jest-environment-options {"customExportConditions":["node","node-addons"]} */
/**
 * Combat reconnect over a real loopback WebSocket, with journal authority
 * enabled.
 *
 * The model-checking probe that found the reconnect faults bypassed the WebSocket
 * upgrade and simulated sockets; here every frame crosses TCP between a
 * real `connect()` client and the production socket binder, the client
 * reconnects on its own timer, and a fault is only ever injected at the
 * server socket the binder sees. The host, GM rewind commit and both
 * SQLite files are the same real pieces the warm-reconnect suite uses.
 *
 * Contract under test (the approved protocol change):
 * - a journal-authority match stamps `ReplayStart.streamGeneration`, a
 *   viewer-specific 32-hex token, and the client echoes it on
 *   `SessionJoin`;
 * - every new Intent carries `expectedHead: { streamGeneration,
 *   deliveryCursor }`, the cursor `-1` before any numbered delivery;
 * - an Intent on a superseded head is refused `STALE_BRANCH` with a
 *   `recoveryAction`, changes no authority count, and the refusal leaks
 *   no authority count either;
 * - after a reply is lost, a private OrderStatus answers the inquiry
 *   without another Intent, even when nothing is left to publish.
 *
 * Waits are event-driven (see the harness); the only timer advanced is
 * the client's own reconnect delay, on Jest fake timers.
 */

import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

import type { DurableMatchStore } from '../DurableMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';

import {
  connectCombatClient,
  dispatchedIntents,
  framesOfKind,
  framesOn,
  startCombatSocketServer,
  untilJoined,
  type ICombatSocketClient,
  type ICombatSocketServer,
  type IRawFrame,
  type IServerConnection,
} from './combatReconnectSocket.test-helpers';
import {
  counts as readDuelHeads,
  agreeing as uniform,
  type IHostCounts,
} from './recoveryDuel.test-helpers';
import {
  endWarmReconnectCase,
  installWarmReconnectEnvironment,
  installWarmReconnectTimers,
} from './warmReconnectEnvironment.test-helpers';
import {
  commitRewind,
  intentStampOf,
  startRewindableDuel,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import {
  createWarmReconnectFiles,
  type IWarmReconnectFiles,
} from './warmReconnectStorage.test-helpers';

const MATCH_ID = WARM_RECONNECT_MATCH_ID;
const TOKENS = {
  [WARM_RECONNECT_GUEST]: Buffer.from('guest').toString('base64'),
  [WARM_RECONNECT_GM]: Buffer.from('host').toString('base64'),
};
const STREAM_GENERATION = /^[0-9a-f]{32}$/;
/** Every key a STALE_BRANCH refusal may carry: no revision, no count. */
const STALE_REFUSAL_KEYS = [
  'code',
  'intentId',
  'kind',
  'matchId',
  'reason',
  'recoveryAction',
  'ts',
];
const AUTHORITY_COUNT_FIELD =
  /"(revision|sequence|eventCount|headRevision|conflictHead|digest|branchId|deliverySequence)"/;

interface IMatchFixture {
  readonly files: IWarmReconnectFiles;
  readonly store: DurableMatchStore;
  readonly host: ServerMatchHost;
  readonly targetRevision: number;
  readonly server: ICombatSocketServer;
  readonly guest: ICombatSocketClient;
  readonly gm: ICombatSocketClient | undefined;
}

function counts(fixture: IMatchFixture): Promise<IHostCounts> {
  return readDuelHeads(fixture.store, fixture.host);
}

const pendingOf = (seat: ICombatSocketClient): number =>
  seat.client.lifecycle().pendingIntentCount;

function only<T>(items: readonly T[], label: string): T {
  if (items.length !== 1)
    throw new Error(`Expected one ${label}, saw ${items.length}`);
  return items[0];
}

function lastReplayStart(
  server: ICombatSocketServer,
  connection: IServerConnection,
): IRawFrame {
  const starts = framesOfKind(
    framesOn(server, connection.id, 'to-client'),
    'ReplayStart',
  );
  const start = starts.at(-1);
  if (!start) throw new Error(`No ReplayStart on #${connection.id}`);
  return start;
}

function sessionJoinOn(
  server: ICombatSocketServer,
  connection: IServerConnection,
): IRawFrame {
  return only(
    framesOfKind(framesOn(server, connection.id, 'to-server'), 'SessionJoin'),
    `SessionJoin on #${connection.id}`,
  );
}

/** Intent frames a seat wrote, across every connection, oldest first. */
function intentsFrom(
  server: ICombatSocketServer,
  playerId: string,
): IRawFrame[] {
  return server.frames
    .filter(
      (record) =>
        record.direction === 'to-server' &&
        record.playerId === playerId &&
        record.frame.kind === 'Intent',
    )
    .map((record) => record.frame);
}

/** The DeliveryAck cursor a seat had sent before `frame`, or -1. */
function deliveryCursorBefore(
  server: ICombatSocketServer,
  playerId: string,
  frame: IRawFrame,
): number {
  const index = server.frames.findIndex((record) => record.frame === frame);
  const acks = server.frames
    .slice(0, index)
    .filter(
      (record) =>
        record.direction === 'to-server' &&
        record.playerId === playerId &&
        record.frame.kind === 'DeliveryAck',
    );
  const last = acks.at(-1)?.frame.deliverySequence;
  return typeof last === 'number' ? last : -1;
}

/** Destroy a seat's connection and let its own timer reconnect it. */
async function reconnect(
  server: ICombatSocketServer,
  seat: ICombatSocketClient,
  connection: IServerConnection,
  between?: () => Promise<void>,
): Promise<IServerConnection> {
  server.dropConnection(connection.id);
  await server.until(`#${connection.id} lost`, () => {
    return connection.closed() && seat.client.lifecycle().reconnectScheduled;
  });
  if (between) await between();
  const count = server.connectionsOf(seat.playerId).length;
  // The longest wait: a second drop right after the first waits longer.
  jest.advanceTimersByTime(RECONNECT_MAX_MS);
  return untilJoined(server, seat, count + 1);
}

installWarmReconnectEnvironment();

jest.setTimeout(30000);

/** Seeded duel, journal authority on, loopback server, guest (and GM) joined. */
async function withMatch(
  withGm: boolean,
  run: (fixture: IMatchFixture) => Promise<void>,
): Promise<void> {
  const files = await createWarmReconnectFiles();
  _setCombatJournalAuthorityModeForTests('enabled');
  let server: ICombatSocketServer | undefined;
  const seats: ICombatSocketClient[] = [];
  try {
    const store = files.store();
    const { host, targetRevision } = await startRewindableDuel(store, true);
    installWarmReconnectTimers();
    server = await startCombatSocketServer({
      host,
      matchId: MATCH_ID,
      tokens: TOKENS,
    });
    const guest = connectCombatClient(server, {
      matchId: MATCH_ID,
      playerId: WARM_RECONNECT_GUEST,
      token: TOKENS[WARM_RECONNECT_GUEST],
    });
    seats.push(guest);
    await untilJoined(server, guest, 1);
    let gm: ICombatSocketClient | undefined;
    if (withGm) {
      gm = connectCombatClient(server, {
        matchId: MATCH_ID,
        playerId: WARM_RECONNECT_GM,
        token: TOKENS[WARM_RECONNECT_GM],
      });
      seats.push(gm);
      await untilJoined(server, gm, 1);
    }
    await run({ files, store, host, targetRevision, server, guest, gm });
    expect(server.binderProblems).toEqual([]);
  } finally {
    for (const seat of seats) seat.close();
    await server?.close();
    await endWarmReconnectCase(files);
  }
}

describe('combat reconnect over a loopback WebSocket', () => {
  it('answers a lost reply with a private OrderStatus', async () => {
    await withMatch(true, async (fixture) => {
      const { server, guest } = fixture;
      const [first] = server.connectionsOf(WARM_RECONNECT_GUEST);
      const generation = lastReplayStart(server, first).streamGeneration;
      expect(generation).toEqual(expect.stringMatching(STREAM_GENERATION));
      const before = await counts(fixture);
      expect(before).toEqual(uniform(before.store));

      // Arrange: the order commits, but every reply to the guest is lost.
      server.setOutbound(first.id, 'drop');
      guest.send({ kind: 'AdvancePhase' });
      await server.until('original order dispatched', () => {
        return dispatchedIntents(first) === 1;
      });
      const original = only(
        intentsFrom(server, WARM_RECONNECT_GUEST),
        'original order',
      );
      const intentId = original.intentId;
      expect(intentId).toEqual(expect.any(String));
      expect(original.expectedHead).toEqual({
        streamGeneration: generation,
        deliveryCursor: deliveryCursorBefore(
          server,
          WARM_RECONNECT_GUEST,
          original,
        ),
      });
      const committed = await counts(fixture);
      expect(committed.store).toBeGreaterThan(before.store);
      expect(committed).toEqual(uniform(committed.store));
      expect(
        await fixture.store.getCommandReceipt(MATCH_ID, String(intentId)),
      ).not.toBeNull();
      const lostReceipt = server.frames.some(
        (record) =>
          record.connection === first.id &&
          record.direction === 'to-client' &&
          record.fate === 'dropped' &&
          record.frame.kind === 'IntentAck' &&
          record.frame.intentId === intentId,
      );
      expect(lostReceipt).toBe(true);
      expect(pendingOf(guest)).toBe(1);

      // Act: the same warm client reconnects on its own timer.
      const second = await reconnect(server, guest, first);
      await server.until('inquiry answered', () => pendingOf(guest) === 0);

      const join = sessionJoinOn(server, second);
      const replay = lastReplayStart(server, second);
      const toGuest = framesOn(server, second.id, 'to-client');
      const acks = framesOfKind(toGuest, 'OrderStatus').filter(
        (frame) => frame.intentId === intentId,
      );
      expect(acks).toMatchObject([{ result: 'accepted' }]);
      expect(
        framesOfKind(framesOn(server, second.id, 'to-server'), 'OrderInquiry'),
      ).toMatchObject([{ intentId }]);
      const resends = framesOfKind(
        framesOn(server, second.id, 'to-server'),
        'Intent',
      );
      const ackElsewhere = server.frames.filter(
        (record) =>
          record.frame.kind === 'OrderStatus' &&
          record.fate !== 'dropped' &&
          record.connection !== second.id,
      );
      const gmFrames = server
        .connectionsOf(WARM_RECONNECT_GM)
        .flatMap((connection) => framesOn(server, connection.id, 'to-client'));
      const refusals = framesOfKind(toGuest, 'Error').filter(
        (frame) => frame.intentId === intentId,
      );

      expect({
        joinEchoesGeneration: join.streamGeneration,
        replayGeneration: replay.streamGeneration,
        replacesStream: replay.replacesStream === true,
        resendIds: resends.map((frame) => frame.intentId),
        ackCount: acks.length,
        ackKeys: acks.map((frame) => Object.keys(frame).sort()),
        ackMatch: acks.map((frame) => frame.matchId),
        ackElsewhere: ackElsewhere.length,
        gmSawAck: framesOfKind(gmFrames, 'OrderStatus').length,
        refusalCodes: refusals.map((frame) => frame.code),
        counts: await counts(fixture),
        replaced: guest.replaced.length,
        blocked: guest.client.lifecycle().blockedBySequenceCollision,
      }).toEqual({
        joinEchoesGeneration: generation,
        replayGeneration: generation,
        replacesStream: false,
        resendIds: [],
        ackCount: 1,
        ackKeys: [['intentId', 'kind', 'matchId', 'result', 'ts']],
        ackMatch: [MATCH_ID],
        ackElsewhere: 0,
        gmSawAck: 0,
        refusalCodes: [],
        counts: committed,
        replaced: 0,
        blocked: false,
      });

      // A further reconnect finds nothing left to resend.
      const third = await reconnect(server, guest, second);
      expect(
        framesOfKind(framesOn(server, third.id, 'to-server'), 'Intent'),
      ).toEqual([]);
      expect(pendingOf(guest)).toBe(0);
      expect(await counts(fixture)).toEqual(committed);
    });
  });

  it('replaces the stream of a guest who was offline during a rewind', async () => {
    await withMatch(false, async (fixture) => {
      const { server, guest, store, host, targetRevision } = fixture;
      const [first] = server.connectionsOf(WARM_RECONNECT_GUEST);
      const oldGeneration = lastReplayStart(server, first).streamGeneration;
      expect(oldGeneration).toEqual(expect.stringMatching(STREAM_GENERATION));

      // Arrange: the order never reaches the server, then the guest drops
      // and the GM rewinds while it is away.
      server.setInbound(first.id, 'drop');
      guest.send({ kind: 'AdvancePhase' });
      await server.until('outgoing order lost', () => {
        return server.frames.some(
          (record) =>
            record.connection === first.id &&
            record.frame.kind === 'Intent' &&
            record.fate === 'dropped',
        );
      });
      const stale = only(intentsFrom(server, WARM_RECONNECT_GUEST), 'order');
      expect(pendingOf(guest)).toBe(1);
      const second = await reconnect(server, guest, first, () =>
        commitRewind(store, host, targetRevision),
      );

      const join = sessionJoinOn(server, second);
      const replay = lastReplayStart(server, second);
      expect({
        joinEchoesGeneration: join.streamGeneration,
        replacesStream: replay.replacesStream,
        newGeneration: STREAM_GENERATION.test(String(replay.streamGeneration)),
        generationChanged: replay.streamGeneration !== oldGeneration,
        replaced: guest.replaced,
        pending: pendingOf(guest),
        staleWrites: intentsFrom(server, WARM_RECONNECT_GUEST).filter(
          (frame) => frame.intentId === stale.intentId,
        ).length,
        dispatched: dispatchedIntents(second),
        counts: await counts(fixture),
        applied: guest.applied.length,
        blocked: guest.client.lifecycle().blockedBySequenceCollision,
      }).toEqual({
        joinEchoesGeneration: oldGeneration,
        replacesStream: true,
        newGeneration: true,
        generationChanged: true,
        replaced: [
          {
            matchId: MATCH_ID,
            clearedPendingIntentCount: 1,
            // It hears of the rewind it missed.
            wentBackTo: {
              turn: 1,
              phase: GamePhase.Initiative,
              at: expect.any(String),
            },
          },
        ],
        pending: 0,
        // Only the original write: the cleared order is never resent.
        staleWrites: 1,
        dispatched: 0,
        counts: uniform(targetRevision),
        applied: targetRevision,
        blocked: false,
      });

      // Control: an order issued after seeing the replacement is accepted.
      guest.send({ kind: 'AdvancePhase' });
      await server.until('fresh order settled', () => {
        return dispatchedIntents(second) === 1 && pendingOf(guest) === 0;
      });
      const fresh = framesOfKind(
        framesOn(server, second.id, 'to-server'),
        'Intent',
      ).at(-1);
      expect(fresh?.expectedHead).toEqual({
        streamGeneration: replay.streamGeneration,
        deliveryCursor: fresh
          ? deliveryCursorBefore(server, WARM_RECONNECT_GUEST, fresh)
          : undefined,
      });
      const appended = (await store.getEvents(MATCH_ID)).slice(targetRevision);
      expect(appended.map((event) => event.type)).toContain(
        GameEventType.InitiativeRolled,
      );
      expect(
        appended.some((event) => intentStampOf(event) === fresh?.intentId),
      ).toBe(true);
      expect(await counts(fixture)).toEqual(
        uniform(targetRevision + appended.length),
      );
      expect(guest.client.lifecycle().blockedBySequenceCollision).toBe(false);
    });
  });

  it('refuses an in-flight order from the superseded head as STALE_BRANCH', async () => {
    await withMatch(true, async (fixture) => {
      const { server, guest, store, host, targetRevision } = fixture;
      const [first] = server.connectionsOf(WARM_RECONNECT_GUEST);
      const oldGeneration = lastReplayStart(server, first).streamGeneration;

      // Arrange: the order is on the wire while the GM rewinds.
      server.setInbound(first.id, 'hold');
      guest.send({ kind: 'AdvancePhase' });
      await server.until('order in flight', () => {
        return server.frames.some(
          (record) =>
            record.connection === first.id &&
            record.frame.kind === 'Intent' &&
            record.fate === 'held',
        );
      });
      const stale = only(intentsFrom(server, WARM_RECONNECT_GUEST), 'order');
      expect(stale.expectedHead).toEqual({
        streamGeneration: oldGeneration,
        deliveryCursor: deliveryCursorBefore(
          server,
          WARM_RECONNECT_GUEST,
          stale,
        ),
      });
      await commitRewind(store, host, targetRevision);
      await server.until('guest saw the replacement', () => {
        return guest.replaced.length === 1;
      });
      const newGeneration = lastReplayStart(server, first).streamGeneration;
      expect(newGeneration).toEqual(expect.stringMatching(STREAM_GENERATION));
      expect(newGeneration).not.toBe(oldGeneration);

      // Act: the old order arrives after the rewind.
      server.setInbound(first.id, 'deliver');
      server.releaseHeld(first.id);
      await server.until(
        'stale order answered and received by the guest',
        () => {
          return (
            dispatchedIntents(first) === 1 &&
            guest.errors.length > 0 &&
            framesOfKind(framesOn(server, first.id, 'to-client'), 'Error').some(
              (frame) => frame.intentId === stale.intentId,
            )
          );
        },
      );

      const refusal = only(
        framesOfKind(framesOn(server, first.id, 'to-client'), 'Error').filter(
          (frame) => frame.intentId === stale.intentId,
        ),
        'refusal',
      );
      const gmRefusals = server
        .connectionsOf(WARM_RECONNECT_GM)
        .flatMap((connection) => framesOn(server, connection.id, 'to-client'))
        .filter(
          (frame) =>
            frame.kind === 'Error' && frame.intentId === stale.intentId,
        );
      expect({
        code: refusal.code,
        recoveryAction: refusal.recoveryAction,
        keysAllowed: Object.keys(refusal).every((key) =>
          STALE_REFUSAL_KEYS.includes(key),
        ),
        leaksAuthorityCount: AUTHORITY_COUNT_FIELD.test(
          JSON.stringify(refusal),
        ),
        gmRefusals: gmRefusals.length,
        receipt: await store.getCommandReceipt(
          MATCH_ID,
          String(stale.intentId),
        ),
        counts: await counts(fixture),
        pending: pendingOf(guest),
        clientSawStale: guest.errors.some(
          (error) =>
            !!error &&
            typeof error === 'object' &&
            'code' in error &&
            error.code === 'STALE_BRANCH',
        ),
      }).toEqual({
        code: 'STALE_BRANCH',
        recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
        keysAllowed: true,
        leaksAuthorityCount: false,
        gmRefusals: 0,
        receipt: null,
        counts: uniform(targetRevision),
        pending: 0,
        clientSawStale: true,
      });
    });
  });
});
