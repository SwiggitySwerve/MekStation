/**
 * Harness for the U89 timing row (campaignHostIntentServerTime.test.ts;
 * U98 added the grant wake's adapter and sequence-assignment steps):
 * the production-bound sockets, the log seeding, the test-side step
 * wrappers and the per-command drive. Nothing here is product code; the
 * wrappers are installed with jest spies and instance reassignment only.
 */

import type Database from 'better-sqlite3';

import { generateKeyPairSync } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';

import type { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { UnsequencedCampaignEvent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';
import type { IVaultIdentity } from '@/types/vault';

import { callId } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { signCampaignGrantToken } from '@/lib/campaign/grants/campaignGrantToken';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { issuePlayerToken } from '@/lib/multiplayer/client/issuePlayerToken';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { createCampaignGrantChannelDepsFromSqlite } from '@/lib/multiplayer/server/campaignGrantChannelDeps';
import {
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import { nowIso } from '@/types/multiplayer/Protocol';

import { grantJoinEnvelope } from './campaignGrantChannel.test-helpers';

/**
 * The host's real identity. A live co-op campaign takes its host's saves
 * from the verified bearer alone, so `HOST` is the id derived from this key
 * and `hostPut` signs in as it.
 */
const hostKeys = generateKeyPairSync('ed25519');
const hostPublicKey = new Uint8Array(
  hostKeys.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32),
);
const HOST_IDENTITY: IVaultIdentity = {
  id: 'identity-u89-host',
  displayName: 'U89 host',
  publicKey: Buffer.from(hostPublicKey).toString('base64'),
  privateKey: hostKeys.privateKey
    .export({ type: 'pkcs8', format: 'der' })
    .toString('base64'),
  friendCode: 'AAAA-BBBB-CCCC-DDDD',
  createdAt: '2026-08-23T00:00:00.000Z',
};

export const MATCH_ID = 'match-u89';
export const HOST = derivePlayerId(hostPublicKey);
export const GUEST = 'pid_guest';
/** The holder of a campaign-scope grant that joins by its token. */
export const GRANTEE = 'pid_grantee';
export const ROOM = 'ABC234';
/** Discarded first, so JIT warm-up does not land on the short log. */
export const WARM_UP: readonly ('SpendFunds' | 'AdvanceDay')[] = [
  'SpendFunds',
  'AdvanceDay',
  'SpendFunds',
  'AdvanceDay',
];
export const MEASURED: readonly ('SpendFunds' | 'AdvanceDay')[] = Array.from(
  { length: 6 },
  () => ['SpendFunds', 'AdvanceDay'] as const,
).flat();
export const PUTS = 3;

// Functional callers keep the same scenario and ingest synchronization without
// reading the performance clock. Only the pinned perf lanes collect timings.
export const PERF_ASSERTIONS =
  process.env.SIMULATION_PERF_ASSERTIONS === 'true';

function clock(): number {
  return PERF_ASSERTIONS ? performance.now() : 0;
}

/**
 * Per step its database work under `<step>Work`: the statements run plus the
 * rows they returned, which do not depend on how busy the computer is. The
 * perf lanes add the milliseconds under `<step>`.
 */
export type Steps = Record<string, number>;

/** Statements run plus rows returned since `instrument` wrapped the database. */
let databaseWork = 0;

/** Where a step began: its time and the database work done before it. */
interface IStart {
  readonly at: number;
  readonly work: number;
}

/** The start of a step, for `add`. */
function begin(): IStart {
  return { at: clock(), work: databaseWork };
}

/** The command being measured; wrappers add into its steps. */
let current: { steps: Steps; intentStarted: boolean; lastEnd: number } | null =
  null;
const markers = { catchUp: false, intent: false, gate: false, adopt: false };
/** The last sequence the session heard that the guest applied. */
let guestApplied = -1;

/** Adds what happened since `start` to `step` of the command being measured, if any. */
function add(step: string, start: IStart): void {
  const end = clock();
  if (current === null) return;
  const { steps } = current;
  const work = `${step}Work`;
  steps[work] = (steps[work] ?? 0) + (databaseWork - start.work);
  if (PERF_ASSERTIONS) steps[step] = (steps[step] ?? 0) + (end - start.at);
  current.lastEnd = Math.max(current.lastEnd, end);
}

/** Counts every statement run on any connection and every row it returned. */
function countDatabaseWork(): void {
  type Statement = Database.Statement<unknown[]>;
  const statement = Object.getPrototypeOf(
    getSQLiteService().getDatabase().prepare('SELECT 1'),
  ) as Statement;
  const { run, get, all, iterate } = statement;
  jest.spyOn(statement, 'run').mockImplementation(function (
    this: Statement,
    ...args
  ) {
    databaseWork += 1;
    return run.apply(this, args);
  });
  jest.spyOn(statement, 'get').mockImplementation(function (
    this: Statement,
    ...args
  ) {
    const row = get.apply(this, args);
    databaseWork += row === undefined ? 1 : 2;
    return row;
  });
  jest.spyOn(statement, 'all').mockImplementation(function (
    this: Statement,
    ...args
  ) {
    const rows = all.apply(this, args);
    databaseWork += 1 + rows.length;
    return rows;
  });
  jest.spyOn(statement, 'iterate').mockImplementation(function* (
    this: Statement,
    ...args
  ) {
    databaseWork += 1;
    for (const row of iterate.apply(this, args)) {
      databaseWork += 1;
      yield row;
    }
  });
}

/** Times `work` under `step` (resolved when it settles). */
async function timed<T>(
  step: () => string,
  work: () => Promise<T>,
): Promise<T> {
  const start = begin();
  const label = step();
  try {
    return await work();
  } finally {
    add(label, start);
  }
}

/** Runs `work` with `marker` set, timing it under `step`. */
async function marked<T>(
  marker: keyof typeof markers,
  step: string,
  work: () => Promise<T>,
): Promise<T> {
  markers[marker] = true;
  try {
    return await timed(() => step, work);
  } finally {
    markers[marker] = false;
  }
}

/** A socket the binder writes JSON frames to; `sent` holds them with arrival times. */
class RowSocket extends EventEmitter {
  readonly sent: { frame: IServerMessage; at: number }[] = [];
  readyState = 1;
  send(data: string): void {
    this.sent.push({
      frame: JSON.parse(data) as IServerMessage,
      at: clock(),
    });
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close');
  }
  inbound(message: Record<string, unknown>): void {
    this.emit('message', JSON.stringify(message));
  }
}

/** Resolves once `ready()` holds, or after about 20 s of 2 ms timer turns. */
async function until(ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!ready() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

/** The CampaignEvent sequences `socket` received from index `from` on. */
function eventSequences(
  socket: RowSocket,
  from = 0,
): { sequence: number; at: number }[] {
  return socket.sent.slice(from).flatMap(({ frame, at }) => {
    if (frame.kind !== 'CampaignEvent') return [];
    return [
      {
        sequence: frame.event.sequence,
        at,
      },
    ];
  });
}

/**
 * Binds a socket for `playerId` as production does and sends its CampaignJoin.
 * A guest asks for one view at a time and confirms each as it comes, as its
 * page does once it has applied it; the next one waits for that.
 */
export async function joined(
  playerId: string,
  role: 'host' | 'guest',
): Promise<RowSocket> {
  const socket = new RowSocket();
  const capture = socket.send.bind(socket);
  socket.send = (data) => {
    capture(data);
    const frame = socket.sent.at(-1)?.frame;
    if (!frame || !('viewId' in frame)) return;
    // A reply never arrives while the frame is still being sent: the session
    // has not noted the delivery yet and would drop the confirmation.
    setTimeout(() =>
      socket.inbound({
        kind: 'CampaignViewApplied',
        matchId: MATCH_ID,
        ts: nowIso(),
        playerId,
        campaignId: getCampaignHostRegistry().get(MATCH_ID)?.campaignId,
        viewId: frame.viewId,
      }),
    );
  };
  await bindCampaignSyncConnection({
    socket,
    matchId: MATCH_ID,
    verifiedPlayerId: playerId,
    logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    membership: createCampaignSessionMembershipPort(),
  });
  socket.inbound({
    kind: 'CampaignJoin',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId,
    role,
    ...(role === 'guest' ? { roomCode: ROOM, guestViews: true } : {}),
  });
  await until(() =>
    socket.sent.some(({ frame }) => frame.kind === 'CampaignSnapshot'),
  );
  return socket;
}

/** How many grant delivery pages `socket` received. */
function grantDeliveries(socket: RowSocket): number {
  return socket.sent.filter(
    ({ frame }) => frame.kind === 'CampaignGrantDelivery',
  ).length;
}

/** Issues GRANTEE a campaign-scope grant and joins its live grant session. */
export async function joinedByGrant(
  campaignId: string,
): Promise<{ readonly socket: RowSocket; readonly grantId: string }> {
  const { grantStore } = createCampaignGrantChannelDepsFromSqlite({
    clock: nowIso,
  }).projectDeps;
  const grant = grantStore.issueGrant({
    campaignId,
    participantId: GRANTEE,
    issuerPublicKey: HOST_IDENTITY.publicKey,
    scopes: ['campaign'],
    issuedAt: nowIso(),
    expiresAt: '9999-12-31T00:00:00.000Z',
  });
  const token = await signCampaignGrantToken(grant, HOST_IDENTITY);
  const socket = new RowSocket();
  // This recorder consumes each grant page when it captures it. Acknowledge
  // that prefix through the same binder as a replica so the next wake can flow.
  const capture = socket.send.bind(socket);
  socket.send = (data) => {
    capture(data);
    const frame = socket.sent.at(-1)?.frame;
    if (frame?.kind !== 'CampaignGrantDelivery') return;
    const last = frame.items.at(-1);
    if (!last) return;
    socket.inbound({
      kind: 'CampaignGrantAck',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: GRANTEE,
      campaignId,
      grantId: grant.grantId,
      deliveryEpochId: frame.deliveryEpochId,
      ackedSequence: last.deliverySequence,
    });
  };
  await bindCampaignSyncConnection({
    socket,
    matchId: MATCH_ID,
    verifiedPlayerId: GRANTEE,
    logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    membership: createCampaignSessionMembershipPort(),
  });
  socket.inbound({
    ...grantJoinEnvelope({
      campaignId,
      grantId: grant.grantId,
      playerId: GRANTEE,
      token,
      cursor: null,
      matchId: MATCH_ID,
    }),
  });
  await until(() => grantDeliveries(socket) > 0);
  return { socket, grantId: grant.grantId };
}

/** Grows the campaign log to `size` events through the host's commit path. */
export async function seed(
  entry: ICampaignHostRegistryEntry,
  size: number,
): Promise<void> {
  let next = (await entry.host.getEventLog().getCampaignEvents(0)).length;
  let balance = entry.host.getState().balance;
  while (next < size) {
    const batch: UnsequencedCampaignEvent[] = [];
    for (; next < size && batch.length < 100; next += 1) {
      const delta = next % 2 === 0 ? 1 : -1;
      balance += delta;
      batch.push({
        type: 'FundsChanged',
        campaignId: entry.campaignId,
        authorPlayerId: HOST,
        ts: nowIso(),
        scope: 'campaign',
        payload: { delta, reason: 'u89 seed', balance },
      });
    }
    await entry.host._commitEventsForTests(batch);
  }
}

/** Installs the work counter and the step wrappers on the prototypes and on this entry's instances. */
export function instrument(entry: ICampaignHostRegistryEntry): void {
  // Its once-a-second look at the log is no work of a command.
  jest.spyOn(entry.host, 'followLog').mockResolvedValue();
  countDatabaseWork();
  const log = CampaignEventLog.prototype;
  const origRead = log.getCampaignEvents;
  const origNext = log.nextSequence;
  jest.spyOn(log, 'getCampaignEvents').mockImplementation(function (
    this: CampaignEventLog,
    ...range
  ) {
    // Before the command's intent: the heal read; inside an adoption: the adoption's own read.
    const label = (): string =>
      !current?.intentStarted && !markers.adopt
        ? 'healRead'
        : markers.adopt
          ? 'adoptTail'
          : 'otherRead';
    return timed(label, () => origRead.apply(this, range));
  });
  jest
    .spyOn(log, 'nextSequence')
    .mockImplementation(function (this: CampaignEventLog) {
      const label = (): string =>
        markers.gate
          ? 'gateHighestSequence'
          : markers.catchUp || markers.intent
            ? 'commitHighestSequence'
            : markers.adopt
              ? 'adoptHighestSequence'
              : 'otherHighestSequence';
      return timed(label, () => origNext.call(this));
    });
  const hostProto = CampaignMatchHost.prototype as unknown as {
    publish: (event: ICampaignEvent) => void;
  };
  const origPublish = hostProto.publish;
  jest.spyOn(hostProto, 'publish').mockImplementation(function (
    this: unknown,
    event: ICampaignEvent,
  ) {
    const start = begin();
    origPublish.call(this, event);
    add('publish', start);
  });
  // Every journal page read, the grant wake's included, and the delivery
  // epoch's sequence assignment the wake runs.
  const journal = SQLiteEventJournal.prototype;
  const origReadStream = journal.readStream;
  jest
    .spyOn(journal, 'readStream')
    .mockImplementation(function (this: SQLiteEventJournal<unknown>, query) {
      return timed(
        () => 'journalReadStream',
        () => origReadStream.call(this, query),
      );
    });
  const epochs = SQLiteDeliveryEpochStore.prototype;
  const origAssign = epochs.assignSequences;
  jest.spyOn(epochs, 'assignSequences').mockImplementation(function (
    this: SQLiteDeliveryEpochStore,
    ...args
  ) {
    const start = begin();
    try {
      return origAssign.apply(this, args);
    } finally {
      add('grantAssignSequences', start);
    }
  });

  const store = Reflect.get(
    entry.host,
    'eventStore',
  ) as JournalCampaignEventStore;
  const origAppend = store.appendCommandBatch;
  store.appendCommandBatch = (campaignId, input) =>
    timed(
      () => 'appendCommandBatch',
      () => origAppend(campaignId, input),
    );
  const origRewrite = store.rewriteRecordAfterCommand;
  if (origRewrite !== undefined) {
    store.rewriteRecordAfterCommand = (...args) => {
      const start = begin();
      origRewrite(...args);
      add('recordRewrite', start);
    };
  }
  const session = entry.syncSession;
  const origGate = session.evaluateScenarioLaunch;
  session.evaluateScenarioLaunch = () => marked('gate', 'gate', origGate);
  guestApplied = -1;
  const origApplied = session.noteGuestViewApplied;
  session.noteGuestViewApplied = (participantId, sequence) => {
    origApplied.call(session, participantId, sequence);
    guestApplied = sequence;
  };
  // The binder commits a command through the door the host hands it with its
  // lock, never through the host's own `applyHostIntent`. The host reads the
  // head for that commit before it hands over the door.
  const host = entry.host;
  const origBatch = host.runBatchExclusive;
  host.runBatchExclusive = (work) => {
    markers.catchUp = true;
    return origBatch((doors) => {
      markers.catchUp = false;
      return work({
        ...doors,
        applyHostIntent: (intent) => {
          if (current !== null) current.intentStarted = true;
          return marked('intent', 'applyHostIntent', () =>
            doors.applyHostIntent(intent),
          );
        },
      });
    });
  };
  const origAdopt = host.adoptSavedCheckpoint;
  host.adoptSavedCheckpoint = <T>(save: () => Promise<T>): Promise<T> =>
    marked('adopt', 'adoptSavedCheckpoint', () => origAdopt(save));
}

/**
 * Sends one GM command, then waits for the guest's and the grantee's frames
 * and until the guest's confirmation is applied.
 */
export async function command(
  entry: ICampaignHostRegistryEntry,
  gm: RowSocket,
  guest: RowSocket,
  grantee: RowSocket,
  kind: 'SpendFunds' | 'AdvanceDay',
  index: number,
): Promise<Steps> {
  const g0 = guest.sent.length;
  const gm0 = gm.sent.length;
  const granted0 = grantDeliveries(grantee);
  current = { steps: {}, intentStarted: false, lastEnd: 0 };
  const workBefore = databaseWork;
  const t0 = clock();
  gm.inbound({
    kind: 'CampaignHostIntent',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: HOST,
    intent: {
      kind,
      campaignId: entry.campaignId,
      intentId: `u89-${kind}-${index}`,
      payload:
        kind === 'SpendFunds' ? { amount: 1, reason: 'u89 measured' } : {},
    },
  });
  await until(
    () =>
      grantDeliveries(grantee) > granted0 &&
      guestApplied >= (eventSequences(guest, g0).at(-1)?.sequence ?? Infinity),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  const delivered = eventSequences(guest, g0);
  const refused = gm.sent
    .slice(gm0)
    .some(({ frame }) => frame.kind === 'Error');
  const steps: Steps = {
    refused: refused ? 1 : 0,
    deliveredEvents: delivered.length,
    ...current.steps,
    outsideAppendWork:
      databaseWork - workBefore - (current.steps.appendCommandBatchWork ?? 0),
    ...(PERF_ASSERTIONS
      ? {
          appendWithoutRecordRewrite:
            (current.steps.appendCommandBatch ?? Number.NaN) -
            (current.steps.recordRewrite ?? 0),
          deliverToGuest: (delivered[0]?.at ?? Number.NaN) - t0,
          serverTotal: current.lastEnd - t0,
          serverTotalWithoutRecordRewrite:
            current.lastEnd - t0 - (current.steps.recordRewrite ?? 0),
        }
      : {}),
  };
  current = null;
  return steps;
}

/** A host PUT of the stored record at its own version, adopted by the live host. */
export async function hostPut(campaignId: string): Promise<Steps> {
  const read = readCampaign(campaignId);
  if (read.kind !== 'ok') throw new Error(read.kind);
  const record = read.record;
  current = { steps: {}, intentStarted: false, lastEnd: 0 };
  const t0 = clock();
  const wire = encodeTokenForWire(await issuePlayerToken(HOST_IDENTITY));
  const put = await callId(
    'PUT',
    campaignId,
    {
      envelope: {
        ...record,
        version: record.version + 1,
        body: {
          ...record.body,
          coopSession: { mode: 'host', roomCode: ROOM, matchId: MATCH_ID },
        },
      },
      baseVersion: record.version,
    },
    wire,
  );
  const steps: Steps = {
    putStatus: put.status,
    ...current.steps,
    ...(PERF_ASSERTIONS ? { putRoute: clock() - t0 } : {}),
  };
  current = null;
  await new Promise((resolve) => setTimeout(resolve, 50));
  return steps;
}

/** Median of the finite values of `step` across `samples`. */
function median(samples: readonly Steps[], step: string): number | null {
  const values = samples
    .map((sample) => sample[step])
    .filter((value): value is number => Number.isFinite(value))
    .sort((a, b) => a - b);
  if (values.length === 0) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 === 1
    ? values[mid]
    : (values[mid - 1] + values[mid]) / 2;
}

/** Per-step medians over `samples`. */
export function medians(
  samples: readonly Steps[],
): Record<string, number | null> {
  const steps = new Set(samples.flatMap((sample) => Object.keys(sample)));
  return Object.fromEntries(
    Array.from(steps)
      .sort()
      .map((step) => [step, median(samples, step)]),
  );
}

/** Forgets the command being measured (between rows). */
export function clearMeasurement(): void {
  current = null;
}
