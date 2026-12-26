/**
 * Warm reconnect across a GM rewind: the same client, with its applied
 * history and pending orders intact, rejoins a hosted match.
 *
 * The client, host, GM rewind commit and both SQLite files are real; only
 * the socket is in-process. Each case asserts the desired outcome:
 *
 * - an order never commits twice or on a superseded branch;
 * - every order the client sent settles, including a verified duplicate
 *   that has nothing left to publish;
 * - store, live host and journal agree, and on the four recovery rows
 *   they still agree after reopening both files and restart recovery;
 * - a client that missed a replacement holds the replacement, so a fresh
 *   roll by the other seat does not collide with its old history.
 *
 * Modes: `offline` drops the guest while the GM rewinds; `attached`
 * rewinds with the guest connected; `issued-after-push` rewinds first and
 * issues the order on the replacement; `no-rewind` and `unjournaled` keep
 * history, with journal authority enabled and on the older host without a
 * journal.
 * Commands: `Concede` and `AdvancePhase` lose the outgoing write;
 * `Delivered` commits AdvancePhase and loses every reply; `None` sends
 * nothing.
 *
 * Each case gathers its facts into one object and compares it with the
 * expected object, so a failure prints every diverging fact at once.
 */

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType } from '@/types/gameplay';
import {
  REPLAY_FIDELITY_READER_MAX_VERSION,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import type { DurableMatchStore } from '../DurableMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';

import { recoverActiveMatches } from '../MatchRecovery';
import { counts } from './recoveryDuel.test-helpers';
import {
  endWarmReconnectCase,
  installWarmReconnectEnvironment,
  untilHostIdle,
  installWarmReconnectTimers,
} from './warmReconnectEnvironment.test-helpers';
import {
  commitRewind,
  intentStampOf,
  startRewindableDuel,
  WARM_RECONNECT_AT,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
  seatHost,
} from './warmReconnectMatch.test-helpers';
import {
  createWarmReconnectFiles,
  journalRevision,
  type IWarmReconnectFiles,
} from './warmReconnectStorage.test-helpers';
import {
  createWarmReconnectWire,
  type ISentIntent,
  type IWarmReconnectWire,
} from './warmReconnectWire.test-helpers';

const MATCH_ID = WARM_RECONNECT_MATCH_ID;
/** Reconnects after the first rejoin in the lost-reply cases. */
const LATER_RECONNECTS = 2;
const FRESH_INTENT_ID = 'fresh-1';

type Command = 'Concede' | 'AdvancePhase' | 'Delivered' | 'None';
type Mode =
  | 'offline'
  | 'attached'
  | 'issued-after-push'
  | 'no-rewind'
  | 'unjournaled';

interface IWarmReconnectCase {
  readonly command: Command;
  readonly mode: Mode;
  /** Event types the server appends after the guest rejoins. */
  readonly appended: readonly GameEventType[];
  /** Reopen both files and run restart recovery after the retry. */
  readonly recovery: boolean;
}

const CASES: readonly IWarmReconnectCase[] = [
  { command: 'Concede', mode: 'offline', appended: [], recovery: false },
  { command: 'AdvancePhase', mode: 'offline', appended: [], recovery: true },
  { command: 'Delivered', mode: 'offline', appended: [], recovery: true },
  {
    command: 'None',
    mode: 'offline',
    appended: [GameEventType.InitiativeRolled],
    recovery: false,
  },
  { command: 'Delivered', mode: 'no-rewind', appended: [], recovery: true },
  { command: 'Concede', mode: 'attached', appended: [], recovery: false },
  { command: 'AdvancePhase', mode: 'attached', appended: [], recovery: true },
  {
    command: 'None',
    mode: 'attached',
    appended: [GameEventType.InitiativeRolled],
    recovery: false,
  },
  {
    command: 'Concede',
    mode: 'issued-after-push',
    appended: [GameEventType.GameEnded],
    recovery: false,
  },
  {
    command: 'AdvancePhase',
    mode: 'issued-after-push',
    appended: [GameEventType.InitiativeRolled],
    recovery: false,
  },
  {
    command: 'Concede',
    mode: 'no-rewind',
    appended: [GameEventType.GameEnded],
    recovery: false,
  },
  {
    command: 'AdvancePhase',
    mode: 'no-rewind',
    appended: [GameEventType.PhaseChanged],
    recovery: false,
  },
  {
    command: 'Concede',
    mode: 'unjournaled',
    appended: [GameEventType.GameEnded],
    recovery: false,
  },
  {
    command: 'AdvancePhase',
    mode: 'unjournaled',
    appended: [GameEventType.PhaseChanged],
    recovery: false,
  },
  { command: 'Delivered', mode: 'unjournaled', appended: [], recovery: false },
];

/** Orders issued on history the GM then superseded. */
const isStale = (mode: Mode): boolean =>
  mode === 'offline' || mode === 'attached';

/** A committed order whose reply was lost, on history that still stands. */
const isUnansweredDuplicate = ({ command, mode }: IWarmReconnectCase) =>
  command === 'Delivered' && !isStale(mode);

interface IReconnectFacts {
  readonly resends: number;
  readonly pending: number;
  readonly storeEvents: number;
}

interface IRecoveryFacts {
  readonly lastJournalRecovery: unknown;
  readonly reopened: { readonly store: number; readonly journal: number };
  readonly recovered: {
    readonly store: number;
    readonly host: number | undefined;
    readonly journal: number;
    readonly journalAuthority: boolean | undefined;
    readonly failed: number;
    readonly blocked: readonly string[];
  };
}

installWarmReconnectEnvironment();

function sendOrder(wire: IWarmReconnectWire, command: Command): void {
  if (command === 'Concede')
    wire.client.send({ kind: 'Concede', side: 'opponent' });
  if (command === 'AdvancePhase' || command === 'Delivered')
    wire.client.send({ kind: 'AdvancePhase' });
}

/** Commit the order on the server while every reply to the client is lost. */
async function commitWithLostReply(
  host: ServerMatchHost,
  store: DurableMatchStore,
  wire: IWarmReconnectWire,
  original: ISentIntent,
): Promise<void> {
  const before = (await store.getEvents(MATCH_ID)).length;
  await wire.withLostReplies(() =>
    host.handleIntent(
      original,
      wire.latest().connectionKey,
      WARM_RECONNECT_GUEST,
    ),
  );
  const committed = (await store.getEvents(MATCH_ID)).slice(before);
  expect(committed.map((event) => event.type)).toContain(
    GameEventType.PhaseChanged,
  );
  expect(
    committed.some((event) => intentStampOf(event) === original.intentId),
  ).toBe(true);
  expect(
    await store.getCommandReceipt(MATCH_ID, original.intentId),
  ).not.toBeNull();
  expect(wire.client.lifecycle().pendingIntentCount).toBe(1);
}

/** Deliver every intent the client wrote on the newest socket. */
async function deliverResends(
  host: ServerMatchHost,
  wire: IWarmReconnectWire,
  resends: readonly ISentIntent[],
  original: ISentIntent | undefined,
): Promise<IServerMessage[]> {
  const frames: IServerMessage[] = [];
  for (const retry of resends) {
    expect(retry).toEqual(original);
    frames.push(
      ...(await host.handleIntent(
        retry,
        wire.latest().connectionKey,
        WARM_RECONNECT_GUEST,
      )),
    );
  }
  return frames;
}

/** Drop and rejoin again, delivering any resend, and report the outcome. */
async function reconnectAgain(
  host: ServerMatchHost,
  store: DurableMatchStore,
  wire: IWarmReconnectWire,
  original: ISentIntent | undefined,
): Promise<IReconnectFacts> {
  wire.drop();
  await wire.resume();
  const resends = wire
    .latest()
    .writes.filter(
      (frame): frame is ISentIntent =>
        frame.kind === 'Intent' && !!frame.intentId,
    );
  await deliverResends(host, wire, resends, original);
  return {
    resends: resends.length,
    pending: wire.client.lifecycle().pendingIntentCount,
    storeEvents: (await store.getEvents(MATCH_ID)).length,
  };
}

/** Let the host finish queued work, then reopen both files and recover. */
async function reopenAndRecover(
  host: ServerMatchHost,
  files: IWarmReconnectFiles,
  lastJournalRecovery: unknown,
): Promise<IRecoveryFacts> {
  await untilHostIdle(host);
  jest.useRealTimers();
  const store = files.reopen();
  const reopened = {
    store: (await store.getEvents(MATCH_ID)).length,
    journal: journalRevision(MATCH_ID),
  };
  const recovery = await recoverActiveMatches(store);
  const replacement = recovery.hosts.get(MATCH_ID);
  if (replacement) seatHost(replacement);
  return {
    lastJournalRecovery,
    reopened,
    recovered: {
      store: (await store.getEvents(MATCH_ID)).length,
      host: replacement?.getSessionForTests().events.length,
      journal: journalRevision(MATCH_ID),
      journalAuthority: replacement?.isJournalAuthorityEnabled(),
      failed: recovery.failed.length,
      blocked: recovery.blocked.map((entry) => entry.reason),
    },
  };
}

jest.setTimeout(30000);

describe('ServerMatchHost warm reconnect across a GM rewind', () => {
  it.each(CASES)('$command order, $mode guest', async (testCase) => {
    const { command, mode } = testCase;
    const journalAuthority = mode !== 'unjournaled';
    const stale = isStale(mode);
    const files = await createWarmReconnectFiles();
    _setCombatJournalAuthorityModeForTests(
      journalAuthority ? 'enabled' : 'off',
    );
    let wire: IWarmReconnectWire | undefined;
    try {
      const store = files.store();
      const { host, targetRevision } = await startRewindableDuel(
        store,
        journalAuthority,
      );
      installWarmReconnectTimers();
      wire = createWarmReconnectWire(host, {
        matchId: MATCH_ID,
        playerId: WARM_RECONNECT_GUEST,
        token: 'test-guest-token',
      });
      await wire.join();

      // Arrange: issue the order, then interrupt as the mode says.
      if (mode === 'issued-after-push')
        await commitRewind(store, host, targetRevision);
      const issuedOn = host.servedBranchId();
      sendOrder(wire, command);
      const [original] = wire.sentIntents();
      expect(wire.sentIntents()).toHaveLength(command === 'None' ? 0 : 1);
      expect(wire.client.lifecycle().pendingIntentCount).toBe(
        command === 'None' ? 0 : 1,
      );
      if (command === 'Delivered')
        await commitWithLostReply(host, store, wire, original);
      // Who gives the fresh order below is here, or the battle waits for them.
      if (command === 'None')
        await host.handleSessionJoin(
          { readyState: 1, send: () => undefined, close: () => undefined },
          WARM_RECONNECT_GM,
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
      if (mode === 'attached') await commitRewind(store, host, targetRevision);
      else {
        wire.drop();
        if (mode === 'offline') await commitRewind(store, host, targetRevision);
        await wire.resume();
      }

      // Act: deliver what the client resent, or a fresh roll by the GM.
      const storeBefore = (await store.getEvents(MATCH_ID)).length;
      const appliedBeforeRetry = wire.applied.length;
      const replayedReceipt = wire
        .latest()
        .reads.some(
          (frame) =>
            frame.kind === 'ReplayChunk' &&
            frame.events.some(
              (event) =>
                !!original && intentStampOf(event) === original.intentId,
            ),
        );
      const resends = wire.sentIntents().slice(1);
      const frames = await deliverResends(host, wire, resends, original);
      if (command === 'None')
        frames.push(
          ...(await host.handleIntent(
            {
              kind: 'Intent',
              playerId: WARM_RECONNECT_GM,
              ts: WARM_RECONNECT_AT,
              matchId: MATCH_ID,
              intentId: FRESH_INTENT_ID,
              intent: { kind: 'AdvancePhase' },
            },
            'other-seat',
            WARM_RECONNECT_GM,
          )),
        );

      const events = await store.getEvents(MATCH_ID);
      const appended = events.slice(storeBefore);
      const storeEvents = events.length;
      const facts = {
        journalAuthority: host.isJournalAuthorityEnabled(),
        fidelityVersion: readReplayFidelityVersion(events[0].payload),
        issuedOnSupersededBranch: issuedOn !== host.servedBranchId(),
        replayStarts: wire.sockets
          .flatMap((socket) => socket.reads)
          .filter((frame) => frame.kind === 'ReplayStart').length,
        resends: resends.length,
        storeFailure: frames.some(
          (frame) => frame.kind === 'Error' && frame.code === 'STORE_FAILURE',
        ),
        replayedReceipt,
        appended: appended.map((event) => event.type),
        appendedCarriesStamp: appended.some(
          (event) =>
            intentStampOf(event) === (original?.intentId ?? FRESH_INTENT_ID),
        ),
        pending: wire.client.lifecycle().pendingIntentCount,
        originalReceiptActive: original
          ? (await store.getCommandReceipt(MATCH_ID, original.intentId)) !==
            null
          : null,
        counts: await counts(store, host, journalAuthority),
        client: {
          appliedBeforeRetry,
          appliedAfterRetry: wire.applied.length,
          blockedBySequenceCollision:
            wire.client.lifecycle().blockedBySequenceCollision,
        },
        laterReconnects: [] as IReconnectFacts[],
        recovery: undefined as IRecoveryFacts | undefined,
      };
      if (isUnansweredDuplicate(testCase))
        for (let i = 0; i < LATER_RECONNECTS; i++)
          facts.laterReconnects.push(
            await reconnectAgain(host, store, wire, original),
          );
      if (testCase.recovery) {
        const lastJournalRecovery = host.getLastJournalRecovery();
        wire.close();
        wire = undefined;
        facts.recovery = await reopenAndRecover(
          host,
          files,
          lastJournalRecovery,
        );
      }

      const settled = {
        resends: 0,
        pending: 0,
        storeEvents: storeBefore,
      };
      expect(facts).toEqual({
        journalAuthority,
        fidelityVersion: 4,
        issuedOnSupersededBranch: stale,
        replayStarts: mode === 'issued-after-push' ? 3 : 2,
        // A lost-reply duplicate may be answered at replay or on resend.
        resends: isUnansweredDuplicate(testCase)
          ? expect.any(Number)
          : stale || command === 'None'
            ? 0
            : 1,
        storeFailure: false,
        replayedReceipt: isUnansweredDuplicate(testCase)
          ? true
          : expect.any(Boolean),
        appended: testCase.appended,
        appendedCarriesStamp: testCase.appended.length > 0,
        pending: 0,
        originalReceiptActive: command === 'None' ? null : !stale,
        counts: {
          store: storeEvents,
          host: storeEvents,
          journal: journalAuthority ? storeEvents : null,
        },
        client: {
          appliedBeforeRetry: storeBefore,
          appliedAfterRetry: storeEvents,
          blockedBySequenceCollision: false,
        },
        laterReconnects: isUnansweredDuplicate(testCase)
          ? Array.from({ length: LATER_RECONNECTS }, () => settled)
          : [],
        recovery: testCase.recovery
          ? {
              lastJournalRecovery: null,
              reopened: { store: storeEvents, journal: storeEvents },
              recovered: {
                store: storeEvents,
                host: storeEvents,
                journal: storeEvents,
                journalAuthority: true,
                failed: 0,
                blocked: [],
              },
            }
          : undefined,
      });
    } finally {
      wire?.close();
      await endWarmReconnectCase(files);
    }
  });
});
