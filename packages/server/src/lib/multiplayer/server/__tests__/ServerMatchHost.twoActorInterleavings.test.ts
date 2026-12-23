/**
 * Bounded exploration of two seats ordering on one journal-authoritative
 * history, with lost replies, a disconnected seat and duplicate or changed
 * retries.
 *
 * Both seats can advance the same completed phase under different intent
 * IDs. A retry of the winning ID must still find its receipt after the
 * view changes. A different envelope under that ID must be refused.
 *
 * - When both seats plan on the same view, does exactly one order win, and
 *   is the other refused before any mutation, even when both reach the
 *   serial queue together?
 * - When the second seat plans AFTER seeing the first order, is its legal
 *   move accepted rather than mistaken for a stale one?
 * - Does a lost reply, a reconnect or a pause caused by the other seat keep
 *   each order's effect exactly once, every acknowledgement private and
 *   both viewers convergent?
 *
 * Model. Two actors on the hosted duel of `registerViewerHeadMatch`: the
 * guest (Opponent side) and the GM seat (Player side). An actor plans the
 * next legal turn step it owns (`nextRecoveryTurnStep`; a plain advance is
 * anyone's) and quotes the head its own frames give it. Each schedule is
 * one arrival pattern crossed with one fault:
 *
 * | arrival           | none | lost reply | guest offline | concurrent |
 * | ----------------- | ---- | ---------- | ------------- | ---------- |
 * | gm after guest    |  x   |     x      |       x       |     -      |
 * | race, guest first |  x   |     x      |       x       |     x      |
 * | race, gm first    |  x   |     x      |       -       |     x      |
 *
 * A dash is pruned, not forgotten: a sequential arrival has no race for
 * concurrency to reorder, and with the gm first the guest's order is the
 * last step, so a disconnect after it interleaves with nothing. Schedules
 * that differ only in the order of two adjacent plans are the same
 * schedule (both read the same quiet view), and the schedule where the gm
 * moves first and the guest plans afterwards is excluded because the
 * guest then owns no legal step.
 *
 * Each new order is judged from what the submitting client can
 * observe, never from host internals: a quoted head different from the
 * head the viewer's frames now give is `STALE_BRANCH`; a `MatchPaused`
 * not yet followed by `MatchResumed` is `MATCH_PAUSED`; when both hold
 * either refusal is accepted, because the spec does not order them;
 * otherwise the order commits. Each schedule also lists its verdicts up
 * front, and the run must agree with both.
 *
 * After the schedule a refused seat resyncs and issues a new order if it
 * owns one, the guest rejoins if it is away, and the owner of the next
 * step commits one more order to demonstrate finite progress.
 *
 * - exactly once: each commit receipt is unchanged by every later retry,
 *   and the receipts' event counts account for every event the store
 *   gained; refused ids have no receipt;
 * - privacy: an `IntentAck` reaches only its author, once per exact
 *   retry; refusals reach only their submitter; neither carries an
 *   authority field;
 * - convergence: each viewer's applied stream (live frames and resumed
 *   replays in delivery order) equals a fresh full
 *   replay for that viewer, with no gap and no number reused for a
 *   different event.
 *
 * Bounds: two seats, at most one planned order each before recovery, one
 * reissue and one probe, one disconnect of the guest seat. Not covered
 * here: a GM-seat disconnect (host migration), fog, a rewind or restart
 * between the orders, and journal outages (see
 * `ServerMatchHost.journalPublicationRecovery`). There are no sleeps; a
 * disconnect waits for the host's own command queue.
 *
 * Requirements exercised: Combat Command Retry Is Idempotent, Combat
 * Orders Name the Viewer's Current History, Pause on Pending Human Seat
 * and Private intent refusals.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { GameSide } from '@/types/gameplay';

import type {
  IAdmittedViewer,
  IViewerHead,
  IViewerSocket,
  IWireFrame,
} from './viewerHead.test-helpers';

import { nextRecoveryTurnStep } from './interactiveRecoveryTurn.test-helpers';
import { errorsOf, intentAcks } from './viewerHead.test-helpers';
import {
  counts,
  current,
  expectCommitted,
  expectNoAckNoMutation,
  expectNoAuthorityFields,
  expectPrivateRetryAck,
  expectStaleBeforeMutation,
  MATCH_ID,
  registerViewerHeadMatch,
} from './viewerHeadMatch.test-helpers';
import { untilHostIdle } from './warmReconnectEnvironment.test-helpers';

registerViewerHeadMatch();

type Actor = 'guest' | 'gm';
type Verdict = 'commit' | 'stale' | 'paused' | 'ack' | 'invalid';
/** One verdict, or the set the oracle accepts when two refusals apply. */
type Expected = Verdict | readonly Verdict[];

type Op =
  | { readonly op: 'plan'; readonly actor: Actor }
  | { readonly op: 'submit'; readonly actor: Actor }
  | { readonly op: 'submitTogether'; readonly first: Actor }
  | { readonly op: 'dropGuest' }
  | { readonly op: 'rejoinGuest' }
  | {
      readonly op: 'retry';
      readonly actor: Actor;
      /** exact or changed: the last committed order; refused: the last refused. */
      readonly form: 'exact' | 'changed' | 'refused';
    };

interface ISchedule {
  readonly name: string;
  readonly ops: readonly Op[];
  readonly expected: readonly Expected[];
}

const ALL_VERDICTS: readonly Verdict[] = [
  'commit',
  'stale',
  'paused',
  'ack',
  'invalid',
];

const other = (actor: Actor): Actor => (actor === 'guest' ? 'gm' : 'guest');
const plan = (actor: Actor): Op => ({ op: 'plan', actor });
const submit = (actor: Actor): Op => ({ op: 'submit', actor });
const retry = (actor: Actor, form: 'exact' | 'changed' | 'refused'): Op => ({
  op: 'retry',
  actor,
  form,
});

/** A lost reply: the author resends exactly, then a changed payload, then exactly again. */
const LOST_REPLY_RETRIES = (actor: Actor): readonly Op[] => [
  retry(actor, 'exact'),
  retry(actor, 'changed'),
  retry(actor, 'exact'),
];
const LOST_REPLY_VERDICTS: readonly Expected[] = ['ack', 'invalid', 'ack'];

function buildSchedules(): readonly ISchedule[] {
  const schedules: ISchedule[] = [];
  const raceFirsts: readonly Actor[] = ['guest', 'gm'];

  // The gm plans only after the guest's order reached it.
  const sequential = [plan('guest'), submit('guest'), plan('gm'), submit('gm')];
  schedules.push({
    name: 'gm after guest, no fault',
    ops: sequential,
    expected: ['commit', 'commit'],
  });
  schedules.push({
    name: 'gm after guest, both replies lost',
    ops: [...sequential, retry('gm', 'exact'), ...LOST_REPLY_RETRIES('guest')],
    expected: ['commit', 'commit', 'ack', ...LOST_REPLY_VERDICTS],
  });
  schedules.push({
    name: 'gm after guest, guest offline after its order',
    ops: [
      plan('guest'),
      submit('guest'),
      { op: 'dropGuest' },
      plan('gm'),
      submit('gm'),
      { op: 'rejoinGuest' },
      retry('guest', 'exact'),
      retry('guest', 'changed'),
    ],
    expected: ['commit', 'paused', 'ack', 'invalid'],
  });

  for (const first of raceFirsts) {
    const second = other(first);
    const race = [plan('guest'), plan('gm'), submit(first), submit(second)];
    schedules.push({
      name: `race, ${first} first, no fault`,
      ops: race,
      expected: ['commit', 'stale'],
    });
    schedules.push({
      name: `race, ${first} first, winner reply lost and loser resends`,
      ops: [...race, retry(second, 'refused'), ...LOST_REPLY_RETRIES(first)],
      expected: ['commit', 'stale', 'stale', ...LOST_REPLY_VERDICTS],
    });
    schedules.push({
      name: `race, ${first} first, both in the queue at once`,
      ops: [plan('guest'), plan('gm'), { op: 'submitTogether', first }],
      expected: ['commit', 'stale'],
    });
  }

  // With the guest first, its disconnect falls between the two arrivals.
  schedules.push({
    name: 'race, guest first, guest offline after its order',
    ops: [
      plan('guest'),
      plan('gm'),
      submit('guest'),
      { op: 'dropGuest' },
      submit('gm'),
      { op: 'rejoinGuest' },
      retry('guest', 'exact'),
      retry('guest', 'changed'),
    ],
    expected: ['commit', ['stale', 'paused'], 'ack', 'invalid'],
  });
  return schedules;
}

const SCHEDULES = buildSchedules();

// ---------------------------------------------------------------------------
// Observable state

const viewerOf = (actor: Actor): IAdmittedViewer =>
  actor === 'guest' ? current().guest : current().gm;

const actorOfSide = (side: GameSide): Actor =>
  side === GameSide.Opponent ? 'guest' : 'gm';

/** The next legal step if `actor` may send it; a plain advance is anyone's. */
function legalStepFor(actor: Actor): IIntent['intent'] | null {
  const { side, intent } = nextRecoveryTurnStep(
    current().host.getSessionForTests(),
  );
  return side === null || actorOfSide(side) === actor ? intent : null;
}

/** Who sends the next step; a plain advance goes to the guest. */
function ownerOfNextStep(): Actor {
  const { side } = nextRecoveryTurnStep(current().host.getSessionForTests());
  return side === null ? 'guest' : actorOfSide(side);
}

function sameHead(quoted: IViewerHead | undefined, now: IViewerHead): boolean {
  return (
    quoted?.streamGeneration === now.streamGeneration &&
    quoted?.deliveryCursor === now.deliveryCursor
  );
}

/** Whether this viewer's frames leave the match paused. */
function pausedAsSeenBy(viewer: IAdmittedViewer): boolean {
  let paused = false;
  for (const frame of viewer.allFrames()) {
    if (frame.kind === 'MatchPaused') paused = true;
    else if (frame.kind === 'MatchResumed') paused = false;
  }
  return paused;
}

function intentIdOf(envelope: IIntent): string {
  if (envelope.intentId === undefined) throw new Error('Order has no id');
  return envelope.intentId;
}

/** The refusal or commit a client can predict from its own frames. */
function predict(actor: Actor, envelope: IIntent): readonly Verdict[] {
  const viewer = viewerOf(actor);
  const stale = !sameHead(envelope.expectedHead, viewer.head());
  const paused = pausedAsSeenBy(viewer);
  expect(current().host.isPausedForReconnect()).toBe(paused);
  if (stale && paused) return ['stale', 'paused'];
  if (stale) return ['stale'];
  if (paused) return ['paused'];
  return ['commit'];
}

const REFUSAL_CODE: Readonly<Record<'stale' | 'paused', string>> = {
  stale: 'STALE_BRANCH',
  paused: 'MATCH_PAUSED',
};

// ---------------------------------------------------------------------------
// One run

interface IOrder {
  readonly actor: Actor;
  readonly envelope: IIntent;
}

interface IRun {
  readonly baseline: number;
  readonly planned: Map<Actor, IOrder>;
  readonly lastCommitted: Map<Actor, IOrder>;
  readonly lastRefused: Map<Actor, IOrder>;
  /** Receipts as first committed, by intent id. */
  readonly receipts: Map<string, IMatchCommandReceipt>;
  readonly authors: Map<string, Actor>;
  readonly refusedIds: Set<string>;
  readonly exactRetries: Map<string, number>;
  /** Seats whose refused order the client retired and must reissue. */
  readonly retired: Set<Actor>;
  readonly verdicts: Verdict[];
  sequence: number;
  guestOnline: boolean;
}

function planOrder(run: IRun, actor: Actor): IOrder {
  const intent = legalStepFor(actor);
  if (intent === null) throw new Error(`${actor} owns no legal step`);
  const viewer = viewerOf(actor);
  run.sequence += 1;
  const id = `${actor}-order-${run.sequence}`;
  const order = { actor, envelope: viewer.envelope(id, intent, viewer.head()) };
  run.authors.set(id, actor);
  return order;
}

async function recordCommit(run: IRun, order: IOrder): Promise<void> {
  const id = intentIdOf(order.envelope);
  const receipt = await current().store.getCommandReceipt(MATCH_ID, id);
  if (!receipt) throw new Error(`No receipt for ${id}`);
  run.receipts.set(id, receipt);
  run.lastCommitted.set(order.actor, order);
  run.verdicts.push('commit');
}

function recordRefusal(run: IRun, order: IOrder, verdict: Verdict): void {
  run.refusedIds.add(intentIdOf(order.envelope));
  run.lastRefused.set(order.actor, order);
  run.retired.add(order.actor);
  run.verdicts.push(verdict);
}

/** Frame counts of every socket except the submitter's newest. */
function bystanderMarks(
  submitter: IAdmittedViewer,
): Map<IViewerSocket, number> {
  const { guest, gm } = current();
  const submitting = submitter.latest();
  const marks = new Map<IViewerSocket, number>();
  for (const viewer of [guest, gm])
    for (const entry of viewer.sockets)
      if (entry !== submitting) marks.set(entry, entry.frames.length);
  return marks;
}

function framesAfter(marks: Map<IViewerSocket, number>): IWireFrame[] {
  return [...marks].flatMap(([entry, mark]) => entry.frames.slice(mark));
}

/** A refusal with any of `codes`, to the submitter alone, with no mutation. */
async function expectRefusalAmong(
  order: IOrder,
  codes: readonly string[],
): Promise<string> {
  const viewer = viewerOf(order.actor);
  const before = await counts();
  const marks = bystanderMarks(viewer);
  const result = await viewer.submit(order.envelope);
  const refusals = errorsOf(result.all);
  expect(refusals.length).toBeGreaterThan(0);
  const seen = [...new Set(refusals.map((frame) => String(frame.code)))];
  expect(seen).toHaveLength(1);
  expect(codes).toContain(seen[0]);
  expect(intentAcks(result.all)).toEqual([]);
  expect(
    framesAfter(marks).filter((frame) =>
      ['Error', 'IntentAck', 'Event'].includes(frame.kind),
    ),
  ).toEqual([]);
  expectNoAuthorityFields(refusals);
  expect(await counts()).toEqual(before);
  expect(
    await current().store.getCommandReceipt(
      MATCH_ID,
      intentIdOf(order.envelope),
    ),
  ).toBeNull();
  return seen[0];
}

/** Submit one order alone and check it against the oracle. */
async function submitOrder(run: IRun, order: IOrder): Promise<void> {
  const allowed = predict(order.actor, order.envelope);
  const viewer = viewerOf(order.actor);
  if (allowed.length === 1 && allowed[0] === 'commit') {
    await expectCommitted(viewer, order.envelope);
    await recordCommit(run, order);
  } else if (allowed.length === 1 && allowed[0] === 'stale') {
    await expectStaleBeforeMutation(viewer, order.envelope);
    recordRefusal(run, order, 'stale');
  } else if (allowed.length === 1 && allowed[0] === 'paused') {
    await expectNoAckNoMutation(viewer, order.envelope, 'MATCH_PAUSED');
    recordRefusal(run, order, 'paused');
  } else {
    const codes = allowed.map(
      (verdict) => REFUSAL_CODE[verdict as 'stale' | 'paused'],
    );
    const code = await expectRefusalAmong(order, codes);
    recordRefusal(run, order, code === 'STALE_BRANCH' ? 'stale' : 'paused');
  }
}

/**
 * Both orders enter the serial queue before either runs. Admission must
 * read the head inside the queue: the first commits, the second is
 * judged against the view the first produced.
 */
async function submitTogether(run: IRun, first: Actor): Promise<void> {
  const leading = run.planned.get(first);
  const trailing = run.planned.get(other(first));
  if (!leading || !trailing) throw new Error('Both seats must plan first');
  run.planned.delete(first);
  run.planned.delete(other(first));
  expect(predict(leading.actor, leading.envelope)).toEqual(['commit']);
  expect(predict(trailing.actor, trailing.envelope)).toEqual(['commit']);

  const before = await counts();
  const [led, trailed] = await Promise.all([
    viewerOf(leading.actor).submit(leading.envelope),
    viewerOf(trailing.actor).submit(trailing.envelope),
  ]);

  expect(errorsOf(led.all)).toEqual([]);
  await recordCommit(run, leading);
  const won = run.receipts.get(intentIdOf(leading.envelope));
  const after = await counts();
  expect(after.store - before.store).toBe(won?.eventCount);
  expect(after.host).toBe(after.store);
  expect(after.journal).toBe(after.store);

  // Judged after the fact, from the trailing seat's own frames.
  expect(predict(trailing.actor, trailing.envelope)).toEqual(['stale']);
  // The host returns the same refusal it sends on the submitting socket.
  // Count wire deliveries separately so a second send cannot go unnoticed.
  const sent = errorsOf(trailed.sent);
  expect(sent).toEqual([
    expect.objectContaining({
      code: 'STALE_BRANCH',
      intentId: intentIdOf(trailing.envelope),
    }),
  ]);
  expect(errorsOf(trailed.returned)).toEqual(sent);
  expect(intentAcks([...led.all, ...trailed.all])).toEqual([]);
  // The trailing socket also carries the winner's live events; only the
  // refusal is checked for authority fields.
  expectNoAuthorityFields(errorsOf(trailed.all));
  expect(
    await current().store.getCommandReceipt(
      MATCH_ID,
      intentIdOf(trailing.envelope),
    ),
  ).toBeNull();
  recordRefusal(run, trailing, 'stale');
}

function dropGuest(): void {
  const { guest, host } = current();
  for (const entry of guest.sockets) {
    host.detachSocket(entry.socket);
    entry.socket.close();
  }
}

async function runOp(run: IRun, op: Op): Promise<void> {
  const { host } = current();
  switch (op.op) {
    case 'plan':
      run.planned.set(op.actor, planOrder(run, op.actor));
      return;
    case 'submit': {
      const order = run.planned.get(op.actor);
      if (!order) throw new Error(`${op.actor} has no planned order`);
      run.planned.delete(op.actor);
      await submitOrder(run, order);
      return;
    }
    case 'submitTogether':
      await submitTogether(run, op.first);
      return;
    case 'dropGuest':
      dropGuest();
      // The last socket's drop handling runs on the command queue.
      await untilHostIdle(host);
      run.guestOnline = false;
      expect(pausedAsSeenBy(current().gm)).toBe(true);
      expect(host.isPausedForReconnect()).toBe(true);
      return;
    case 'rejoinGuest':
      await current().guest.join(true);
      await untilHostIdle(host);
      run.guestOnline = true;
      expect(pausedAsSeenBy(current().gm)).toBe(false);
      expect(host.isPausedForReconnect()).toBe(false);
      return;
    case 'retry': {
      const viewer = viewerOf(op.actor);
      if (op.form === 'refused') {
        const order = run.lastRefused.get(op.actor);
        if (!order) throw new Error(`${op.actor} has no refused order`);
        await submitOrder(run, order);
        return;
      }
      const order = run.lastCommitted.get(op.actor);
      if (!order) throw new Error(`${op.actor} has no committed order`);
      const id = intentIdOf(order.envelope);
      if (op.form === 'exact') {
        await expectPrivateRetryAck(viewer, order.envelope);
        run.exactRetries.set(id, (run.exactRetries.get(id) ?? 0) + 1);
        run.verdicts.push('ack');
        return;
      }
      await expectNoAckNoMutation(
        viewer,
        {
          ...order.envelope,
          intent: {
            kind: 'Concede',
            side: op.actor === 'guest' ? 'opponent' : 'player',
          },
        },
        'INVALID_INTENT',
      );
      run.verdicts.push('invalid');
      return;
    }
  }
}

/** A refused seat resyncs and reissues; then the next step's owner moves. */
async function recover(run: IRun): Promise<void> {
  if (!run.guestOnline) await runOp(run, { op: 'rejoinGuest' });
  for (const actor of ['guest', 'gm'] as const) {
    if (!run.retired.has(actor)) continue;
    run.retired.delete(actor);
    await viewerOf(actor).join(true);
    if (legalStepFor(actor) === null) continue;
    const order = planOrder(run, actor);
    expect(predict(actor, order.envelope)).toEqual(['commit']);
    await expectCommitted(viewerOf(actor), order.envelope);
    await recordCommit(run, order);
  }
  const probe = planOrder(run, ownerOfNextStep());
  expect(predict(probe.actor, probe.envelope)).toEqual(['commit']);
  await expectCommitted(viewerOf(probe.actor), probe.envelope);
  await recordCommit(run, probe);
}

// ---------------------------------------------------------------------------
// Final properties

/**
 * This fixture stays on one branch. Count each delivery once and require
 * every redelivery to contain exactly the same viewer-visible event.
 */
function appliedStream(frames: readonly IWireFrame[]): unknown[] {
  const held = new Map<number, unknown>();
  const hold = (sequence: unknown, event: unknown): void => {
    if (
      typeof sequence !== 'number' ||
      !Number.isSafeInteger(sequence) ||
      sequence < 0
    )
      throw new Error(`Missing or invalid delivery number ${String(sequence)}`);
    if (typeof event !== 'object' || event === null)
      throw new Error(`Missing event at delivery ${sequence}`);
    if (held.has(sequence)) expect(event).toStrictEqual(held.get(sequence));
    else held.set(sequence, event);
  };
  for (const frame of frames) {
    if (frame.kind === 'Event') {
      hold(frame.deliverySequence, frame.event);
    } else if (frame.kind === 'ReplayChunk') {
      if (
        !Array.isArray(frame.events) ||
        !Array.isArray(frame.deliverySequences)
      )
        throw new Error('Unnumbered replay chunk');
      expect(frame.deliverySequences).toHaveLength(frame.events.length);
      const numbers: readonly unknown[] = frame.deliverySequences;
      frame.events.forEach((event: unknown, index: number) =>
        hold(numbers[index], event),
      );
    }
  }
  return Array.from({ length: held.size }, (_, index) => {
    if (!held.has(index)) throw new Error(`Gap at delivery ${index}`);
    return held.get(index);
  });
}

/** A fresh full replay for this viewer, in stream order. */
async function scratchReplay(viewer: IAdmittedViewer): Promise<unknown[]> {
  const { socket, frames } = viewer.latest();
  const mark = frames.length;
  await current().host.sendReplay(socket, 0, viewer.playerId);
  const replay = frames.slice(mark);
  expect(replay[0]?.kind).toBe('ReplayStart');
  expect(replay.at(-1)?.kind).toBe('ReplayEnd');
  return appliedStream(replay);
}

async function expectExactlyOnce(run: IRun): Promise<void> {
  const { store } = current();
  const committed = [...run.receipts.values()];
  for (const [id, receipt] of run.receipts) {
    expect(await store.getCommandReceipt(MATCH_ID, id)).toEqual(receipt);
    const author = run.authors.get(id);
    if (author === undefined) throw new Error(`No author for ${id}`);
    expect([id, receipt.actorId]).toEqual([id, viewerOf(author).playerId]);
  }
  for (const id of run.refusedIds)
    expect(await store.getCommandReceipt(MATCH_ID, id)).toBeNull();

  const ordered = [...committed].sort(
    (a, b) => a.firstRevision - b.firstRevision,
  );
  for (const [index, receipt] of ordered.entries()) {
    expect(receipt.lastRevision - receipt.firstRevision + 1).toBe(
      receipt.eventCount,
    );
    if (index > 0)
      expect(receipt.firstRevision).toBe(ordered[index - 1].lastRevision + 1);
  }
  const total = committed.reduce((sum, receipt) => sum + receipt.eventCount, 0);
  const now = await counts();
  expect(now.store - run.baseline).toBe(total);
  expect(now.host).toBe(now.store);
  expect(now.journal).toBe(now.store);
}

function expectPrivateFrames(run: IRun): void {
  for (const actor of ['guest', 'gm'] as const) {
    const frames = viewerOf(actor).allFrames();
    expectNoAuthorityFields(
      frames.filter(
        (frame) => frame.kind === 'Error' || frame.kind === 'IntentAck',
      ),
    );
    for (const frame of [...errorsOf(frames), ...intentAcks(frames)]) {
      if (typeof frame.intentId !== 'string') continue;
      expect([frame.intentId, run.authors.get(frame.intentId)]).toEqual([
        frame.intentId,
        actor,
      ]);
    }
    for (const id of run.authors.keys()) {
      const acks = intentAcks(frames).filter((ack) => ack.intentId === id);
      const expected =
        run.authors.get(id) === actor ? (run.exactRetries.get(id) ?? 0) : 0;
      expect([id, acks.length]).toEqual([id, expected]);
    }
  }
}

async function expectConverged(): Promise<void> {
  const stored = await current().store.getEvents(MATCH_ID);
  for (const viewer of [current().guest, current().gm]) {
    const frames = viewer.allFrames();
    const head = viewer.head();
    for (const start of frames.filter(
      (frame) => frame.kind === 'ReplayStart',
    )) {
      expect(start.streamGeneration).toBe(head.streamGeneration);
      expect(start.replacesStream).not.toBe(true);
    }
    const applied = appliedStream(frames);
    expect(applied).toHaveLength(head.deliveryCursor + 1);
    // In this fog-free fixture, compare with storage as well. A projector
    // could otherwise drop the same event from live delivery and replay.
    expect(applied.map((event) => (event as { id: string }).id)).toEqual(
      stored.map((event) => event.id),
    );
    if (viewer === current().guest)
      for (const event of applied) expect(event).not.toHaveProperty('sequence');
    const replay = await scratchReplay(viewer);
    expect(replay).toHaveLength(applied.length);
    for (const [index, event] of applied.entries())
      expect({ index, event: replay[index] }).toStrictEqual({ index, event });
  }
}

function matches(expected: Expected, verdict: Verdict): boolean {
  return typeof expected === 'string'
    ? expected === verdict
    : expected.includes(verdict);
}

async function explore(schedule: ISchedule): Promise<void> {
  const run: IRun = {
    baseline: (await counts()).store,
    planned: new Map(),
    lastCommitted: new Map(),
    lastRefused: new Map(),
    receipts: new Map(),
    authors: new Map(),
    refusedIds: new Set(),
    exactRetries: new Map(),
    retired: new Set(),
    verdicts: [],
    sequence: 0,
    guestOnline: true,
  };
  for (const op of schedule.ops) await runOp(run, op);
  expect(run.planned.size).toBe(0);

  const verdicts = [...run.verdicts];
  expect(verdicts).toHaveLength(schedule.expected.length);
  expect(
    verdicts.map((verdict, index) => [
      verdict,
      matches(schedule.expected[index], verdict),
    ]),
  ).toEqual(verdicts.map((verdict) => [verdict, true]));

  await recover(run);
  await expectExactlyOnce(run);
  expectPrivateFrames(run);
  await expectConverged();
}

describe('ServerMatchHost: two seats on one history', () => {
  it('explores the bounded schedule table and reaches every verdict', () => {
    expect(SCHEDULES.map((schedule) => schedule.name)).toEqual([
      'gm after guest, no fault',
      'gm after guest, both replies lost',
      'gm after guest, guest offline after its order',
      'race, guest first, no fault',
      'race, guest first, winner reply lost and loser resends',
      'race, guest first, both in the queue at once',
      'race, gm first, no fault',
      'race, gm first, winner reply lost and loser resends',
      'race, gm first, both in the queue at once',
      'race, guest first, guest offline after its order',
    ]);
    const reached = new Set(
      SCHEDULES.flatMap((schedule) => schedule.expected.flat()),
    );
    expect([...reached].sort()).toEqual([...ALL_VERDICTS].sort());
  });

  it.each(SCHEDULES.map((schedule) => [schedule.name, schedule] as const))(
    '%s',
    async (_name, schedule) => {
      await explore(schedule);
    },
  );
});
