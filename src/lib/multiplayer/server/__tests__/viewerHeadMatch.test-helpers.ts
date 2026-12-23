/**
 * The hosted duel and the shared expectations of the viewer-head suites.
 * Not a test file.
 *
 * `registerViewerHeadMatch()` registers the per-test fixture: two real SQLite
 * files, journal authority on, a rewindable duel, fake timers, and the
 * guest and the GM each admitted and joined on one socket. Every other
 * export here reads that fixture, so both suites share one owner for the
 * refusal shape, the leak check, the counts and the commit and retry
 * expectations.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import type { IIntent } from '@/types/multiplayer/Protocol';

import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType } from '@/types/gameplay';

import type { DurableMatchStore } from '../DurableMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';

import {
  counts as readDuelHeads,
  type IHostCounts,
} from './recoveryDuel.test-helpers';
import {
  createAdmittedViewer,
  errorsOf,
  intentAcks,
  type IAdmittedViewer,
  type ISubmitResult,
  type IViewerHead,
  type IViewerSocket,
  type IWireFrame,
} from './viewerHead.test-helpers';
import {
  endWarmReconnectCase,
  installWarmReconnectEnvironment,
  installWarmReconnectTimers,
} from './warmReconnectEnvironment.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import {
  createWarmReconnectFiles,
  type IWarmReconnectFiles,
} from './warmReconnectStorage.test-helpers';

export const MATCH_ID = WARM_RECONNECT_MATCH_ID;

/** Everything a refusal may carry; anything else is a leak. */
const REFUSAL_KEYS = new Set([
  'kind',
  'matchId',
  'ts',
  'code',
  'reason',
  'intentId',
  'recoveryAction',
]);

/** Fields that would hand a viewer branch or authority facts. */
const AUTHORITY_KEYS = new Set([
  'branchId',
  'conflictHead',
  'activeHead',
  'revision',
  'effectiveGeneration',
  'sequence',
  'fromSeq',
  'toSeq',
  'eventRange',
  'range',
  'digest',
]);

export interface IViewerHeadFixture {
  readonly files: IWarmReconnectFiles;
  readonly store: DurableMatchStore;
  readonly host: ServerMatchHost;
  /** The rewind target `startRewindableDuel` prepared. */
  readonly targetRevision: number;
  readonly guest: IAdmittedViewer;
  readonly gm: IAdmittedViewer;
}

let fixture: IViewerHeadFixture | undefined;

export function current(): IViewerHeadFixture {
  if (!fixture) throw new Error('No fixture');
  return fixture;
}

/** Register the per-test duel. Call once at the top of a suite file. */
export function registerViewerHeadMatch(): void {
  installWarmReconnectEnvironment();
  let opened: IWarmReconnectFiles | undefined;
  beforeEach(async () => {
    const files = await createWarmReconnectFiles();
    opened = files;
    _setCombatJournalAuthorityModeForTests('enabled');
    const store = files.store();
    const { host, targetRevision } = await startRewindableDuel(store, true);
    installWarmReconnectTimers();
    const guest = createAdmittedViewer(host, {
      matchId: MATCH_ID,
      playerId: WARM_RECONNECT_GUEST,
    });
    const gm = createAdmittedViewer(host, {
      matchId: MATCH_ID,
      playerId: WARM_RECONNECT_GM,
    });
    fixture = { files, store, host, targetRevision, guest, gm };
    await guest.join();
    await gm.join();
  });

  afterEach(async () => {
    const done = fixture;
    fixture = undefined;
    try {
      if (done)
        for (const viewer of [done.guest, done.gm])
          for (const entry of viewer.sockets)
            done.host.detachSocket(entry.socket);
    } finally {
      const files = opened;
      opened = undefined;
      if (files) await endWarmReconnectCase(files);
    }
  });

  jest.setTimeout(30000);
}

export async function counts(): Promise<IHostCounts> {
  const { store, host } = current();
  return readDuelHeads(store, host);
}

export async function appendedSince(before: number): Promise<GameEventType[]> {
  return (await current().store.getEvents(MATCH_ID))
    .slice(before)
    .map((event) => event.type);
}

async function receiptOf(intentId: string): Promise<unknown> {
  return current().store.getCommandReceipt(MATCH_ID, intentId);
}

function intentIdOf(envelope: IIntent): string {
  if (envelope.intentId === undefined)
    throw new Error('The envelope has no intentId');
  return envelope.intentId;
}

/** Every key at any depth of a frame. */
function deepKeys(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) for (const item of value) deepKeys(item, into);
  else if (value && typeof value === 'object')
    for (const [key, child] of Object.entries(value)) {
      into.push(key);
      deepKeys(child, into);
    }
  return into;
}

export function expectNoAuthorityFields(frames: readonly IWireFrame[]): void {
  expect(deepKeys(frames).filter((key) => AUTHORITY_KEYS.has(key))).toEqual([]);
}

function eventFrames(frames: readonly IWireFrame[]): IWireFrame[] {
  return frames.filter((frame) => frame.kind === 'Event');
}

type ISocketMarks = ReadonlyMap<IViewerSocket, number>;

/** The current frame count of every socket either viewer has opened. */
function markAllSockets(): ISocketMarks {
  const { guest, gm } = current();
  const marks = new Map<IViewerSocket, number>();
  for (const viewer of [guest, gm])
    for (const entry of viewer.sockets) marks.set(entry, entry.frames.length);
  return marks;
}

/** Frames sent since `marks` on every marked socket except `excluded`. */
function framesSince(
  marks: ISocketMarks,
  excluded?: IViewerSocket,
): IWireFrame[] {
  return [...marks]
    .filter(([entry]) => entry !== excluded)
    .flatMap(([entry, mark]) => entry.frames.slice(mark));
}

/** Each STALE_BRANCH refusal names the resync action and nothing else. */
function expectStaleRefusals(frames: readonly IWireFrame[]): void {
  const refusals = errorsOf(frames, 'STALE_BRANCH');
  expect(refusals.length).toBeGreaterThan(0);
  for (const refusal of refusals) {
    expect(refusal).toMatchObject({
      kind: 'Error',
      matchId: MATCH_ID,
      code: 'STALE_BRANCH',
      recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
    });
    expect(
      Object.keys(refusal).filter((key) => !REFUSAL_KEYS.has(key)),
    ).toEqual([]);
  }
}

/**
 * A refusal before mutation: STALE_BRANCH with the resync action to the
 * submitter alone, no acknowledgement or event anywhere, unchanged counts
 * and no receipt. `inspect` checks the refusal frames for leaks.
 */
export async function expectStaleBeforeMutation(
  viewer: IAdmittedViewer,
  envelope: IIntent,
  inspect: (frames: readonly IWireFrame[]) => void = expectNoAuthorityFields,
): Promise<ISubmitResult> {
  const intentId = intentIdOf(envelope);
  const before = await counts();
  const marks = markAllSockets();
  const submitting = viewer.latest();
  const result = await viewer.submit(envelope);

  expectStaleRefusals(result.all);
  inspect(result.all);
  expect(intentAcks([...result.all, ...framesSince(marks)])).toEqual([]);
  expect(errorsOf(framesSince(marks, submitting))).toEqual([]);
  expect(eventFrames(result.all)).toEqual([]);
  expect(await counts()).toEqual(before);
  expect(await receiptOf(intentId)).toBeNull();
  return result;
}

/** No acknowledgement anywhere, an Error to the submitter alone, no mutation. */
export async function expectNoAckNoMutation(
  viewer: IAdmittedViewer,
  envelope: IIntent,
  expectedCode?: string,
): Promise<void> {
  const before = await counts();
  const marks = markAllSockets();
  const submitting = viewer.latest();
  const result = await viewer.submit(envelope);

  expect(intentAcks([...result.all, ...framesSince(marks)])).toEqual([]);
  expect(errorsOf(result.all, expectedCode).length).toBeGreaterThan(0);
  expect(errorsOf(framesSince(marks, submitting))).toEqual([]);
  expect(eventFrames(result.all)).toEqual([]);
  expectNoAuthorityFields(errorsOf(result.all));
  expect(await counts()).toEqual(before);
}

/**
 * Submit a fresh order and expect it committed: no error, the store grew
 * (by `appended` when given), a receipt exists, and the host session and
 * journal agree with the store.
 */
export async function expectCommitted(
  viewer: IAdmittedViewer,
  envelope: IIntent,
  appended?: GameEventType,
): Promise<ISubmitResult> {
  const before = await counts();
  const result = await viewer.submit(envelope);
  expect(errorsOf(result.all)).toEqual([]);
  const after = await counts();
  expect(after.store).toBeGreaterThan(before.store);
  if (appended !== undefined)
    expect(await appendedSince(before.store)).toContain(appended);
  expect(await receiptOf(intentIdOf(envelope))).not.toBeNull();
  expect(after.host).toBe(after.store);
  expect(after.journal).toBe(after.store);
  return result;
}

/**
 * An exact retry of a committed order: one private `IntentAck` on the
 * submitting socket and on no other socket, no error, no event, no
 * authority field, unchanged counts, and the receipt still present.
 */
export async function expectPrivateRetryAck(
  viewer: IAdmittedViewer,
  original: IIntent,
): Promise<ISubmitResult> {
  const intentId = intentIdOf(original);
  const before = await counts();
  const marks = markAllSockets();
  const result = await viewer.submit(original);

  const ack = {
    kind: 'IntentAck',
    matchId: MATCH_ID,
    ts: expect.any(String),
    intentId,
  };
  expect(intentAcks(result.sent)).toEqual([ack]);
  expect(intentAcks(framesSince(marks))).toEqual([ack]);
  expect(errorsOf(result.all)).toEqual([]);
  expect(eventFrames(result.all)).toEqual([]);
  expectNoAuthorityFields(result.all);
  expect(await counts()).toEqual(before);
  expect(await receiptOf(intentId)).not.toBeNull();
  return result;
}

const ADVANCE: IIntent['intent'] = { kind: 'AdvancePhase' };

/** Commit the guest's AdvancePhase on its current head; return what it sent. */
export async function commitGuestAdvance(
  intentId: string,
  appended: GameEventType = GameEventType.PhaseChanged,
): Promise<IIntent> {
  const { guest } = current();
  const envelope = guest.envelope(intentId, ADVANCE, guest.head());
  await expectCommitted(guest, envelope, appended);
  return envelope;
}

/** The guest's AdvancePhase envelope; `expectedHead` omitted when undefined. */
export function guestAdvance(
  intentId: string,
  expectedHead?: IViewerHead,
): IIntent {
  return current().guest.envelope(intentId, ADVANCE, expectedHead);
}
