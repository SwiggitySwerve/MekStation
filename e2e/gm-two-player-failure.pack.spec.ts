/**
 * GM + two-player FAILURE pack — the E2E-61..70 catalog (umbrella 22.2).
 *
 * Every row drives a real 1v1 match through production surfaces and then
 * attacks it: a malformed intent, a replayed command, a scoped store
 * fault at each of the three batch failure points, and a network
 * partition. Authority is asserted twice over, per design D9 — what the
 * browser rendered AND what the durable rows say — with durable reads on
 * a dedicated read-only connection (`readonly: true, fileMustExist: true`),
 * never a production store constructor.
 *
 * PROVEN HERE (letters quoted from
 * e2e/gm-two-player-acceptance-scenarios.md):
 *
 * E2E-61: "WHEN a context sends an unknown command kind or malformed
 *   payload THEN the server SHALL return a typed validation error with no
 *   journal or publication row."
 *
 * E2E-62: "WHEN an attacker reuses command or idempotency identity before
 *   or after reconnect THEN the authority SHALL return the existing
 *   receipt or an integrity conflict and SHALL not repeat effects."
 *
 * E2E-63: "WHEN a scoped fault fails a middle event, head update, or
 *   outbox insert THEN no part of the batch SHALL remain and no client
 *   SHALL see success." All THREE failure points are exercised — the two
 *   batch-loop points exist because finding #75 recorded that only the
 *   head update did, which would have let this scenario be claimed on a
 *   third of its own text. Each row faults the Heat close (heat
 *   dissipation per living unit plus phase_changed into End), because
 *   turn sequence v4 closes an empty Movement in one event and a fault at
 *   index 0 would only prove an empty transaction rolls back.
 *
 * E2E-66: "WHEN one player's network is partitioned while eligible
 *   events commit THEN reconnection SHALL apply every authorized event
 *   once from the durable viewer cursor." Carried as TWO rows because
 *   finding #90 measured two different delivery paths, not one. Reconnect
 *   IN PLACE (`context.setOffline(true)` then `false`) is the live
 *   outbox path: each authorized event of the committed batch once, as
 *   new `deliverySequence`s contiguous with the viewer's prior high-water
 *   and no more than the batch durably committed, and ZERO `ReplayChunk`
 *   frames. Reconnect
 *   BY RELOAD (`page.reload()`) delivers the missed event as a live
 *   `Event` AND THEN replays from zero (`ReplayStart`, `ReplayChunk`
 *   with a plural `deliverySequences` array covering 0..N, `ReplayEnd`).
 *   A session-wide "no delivery number repeats anywhere" claim is FALSE
 *   against that correct reload behaviour — the letter is APPLY-side,
 *   keyed on `deliverySequence` (finding #89: `event.sequence` is
 *   undefined on the player wire). The shared flattener below reads BOTH
 *   the singular live field and the plural ReplayChunk array; a counter
 *   that read only the singular field was blind to every replay chunk,
 *   which is how a `resumeFrom = afterLastHeld` mutant survived.
 *
 * E2E-70: "WHEN one socket send fails after commit THEN journal and
 *   outbox authority SHALL remain intact, healthy recipients SHALL
 *   continue, and the failed participant SHALL recover from its
 *   cursor." Mechanism proven: same-socket gap recovery (SessionJoin
 *   on the open socket; ReplayStart/ReplayChunk at the missed number).
 *   Victim is the tap whose live Event numbers contain a hole;
 *   per-viewer numbering makes cross-tap subtraction invalid under fog.
 *   `context.setOffline` is not used: Chromium does not close an
 *   established WebSocket on that toggle, and the product does not need
 *   a reconnect to resume.
 *
 * NOT CLAIMED HERE, and why:
 *
 * - E2E-64 (projection failure fails closed) has no seam. The lever's
 *   remaining kinds are batch-lifecycle and one per-viewer send; a
 *   projection fault is a separate decision.
 * - E2E-65 (GM loss pauses without migration) is a genuine ~75 s idle
 *   hold on HEARTBEAT_TIMEOUT_MS and belongs with the other long holds.
 * - E2E-67 (pre-rewind client cannot diverge) is double-gated: sections
 *   14/16 branch supersession is unbuilt, and finding #38 records that
 *   the combat wire carries no client-claimed expected head, so
 *   `admitStreamCommand`'s STALE_BRANCH arm is unreachable on the socket
 *   path without a new protocol field.
 * - E2E-68 (corruption quarantines one session) needs a WRITE-capable
 *   corruption fixture, which deliberately does not exist here — the
 *   evidence reader refuses anything but SELECT. Findings #83/#84 also
 *   predict it proves a GAP rather than a pass: the live server never
 *   populates a quarantine registry, and the WS upgrade path builds a
 *   fresh host for a blocked match without replaying the corrupt log.
 *   Carved out rather than faked.
 * - E2E-69 (large tail bounded) rides the performance fixture's
 *   1,000-event catch-up rather than a second implementation of it.
 *
 * THE FAULT LEVER carries an explicit session scope (finding #72): every
 * arm below names the match it belongs to, so these rows can arm several
 * faults across several tests without one landing on another's session.
 *
 * @tags @failure @E2E-61 @E2E-62 @E2E-63 @E2E-66 @E2E-70
 */

import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

import { openSqliteEvidenceReader } from './fixtures/sqliteEvidenceReader';
import {
  advancePhase,
  advanceToHeat,
  armScopedFault,
  deleteIdentities,
  e2eRunId,
  hostOwnedUnitId,
  launchOneVersusOne,
  openContextPage,
  passActivations,
  tapErrorFrames,
} from './helpers/gmTwoPlayerMatchFlow';
import { sendOrder } from './helpers/gmTwoPlayerOrders';

const HOST_PASSWORD = 'FailureHost123!';
const GUEST_PASSWORD = 'FailureGuest123!';

/** This run's multiplayer database — the same file the server writes. */
function multiplayerDbPath(): string {
  return path.resolve(
    '.sisyphus/e2e-runtime',
    e2eRunId(),
    'multiplayer-matches.db',
  );
}

interface IDurableCounts {
  readonly events: number;
  readonly outbox: number;
  readonly receipts: number;
}

/**
 * The three durable counts for ONE match, on a read-only connection.
 *
 * Scoped to the match deliberately: a global count drifts with any other
 * activity on the shared per-run database, which would turn every
 * "unchanged" assertion here into a coin flip.
 */
function durableCounts(matchId: string): IDurableCounts {
  const reader = openSqliteEvidenceReader(multiplayerDbPath());
  try {
    const one = (table: string): number =>
      (
        reader.select<{ n: number }>(
          `SELECT COUNT(*) AS n FROM ${table} WHERE match_id = ?`,
          [matchId],
        )[0] ?? { n: 0 }
      ).n;
    return {
      events: one('mp_match_events'),
      outbox: one('mp_match_outbox'),
      receipts: one('mp_command_receipts'),
    };
  } finally {
    reader.close();
  }
}

/** Every durable event sequence for a match, ascending. */
function durableSequences(matchId: string): readonly number[] {
  const reader = openSqliteEvidenceReader(multiplayerDbPath());
  try {
    return reader
      .select<{ sequence: number }>(
        `SELECT sequence FROM mp_match_events WHERE match_id = ? ORDER BY sequence ASC`,
        [matchId],
      )
      .map((row) => row.sequence);
  } finally {
    reader.close();
  }
}

interface IJournalOutboxCensus {
  readonly events: readonly {
    readonly sequence: number;
    readonly eventJson: string;
  }[];
  readonly outbox: readonly {
    readonly sequence: number;
    readonly commandId: string;
    readonly eventJson: string;
    readonly createdAt: string;
    readonly publishedAt: string | null;
  }[];
}

/**
 * WHAT: byte-stable journal and outbox rows for one match.
 * WHY: a failed post-commit send must leave those rows identical, not
 * merely the same counts.
 */
function journalOutboxCensus(matchId: string): IJournalOutboxCensus {
  const reader = openSqliteEvidenceReader(multiplayerDbPath());
  try {
    return {
      events: reader.select<{ sequence: number; eventJson: string }>(
        `SELECT sequence, event_json AS eventJson
           FROM mp_match_events WHERE match_id = ? ORDER BY sequence ASC`,
        [matchId],
      ),
      outbox: reader.select<{
        sequence: number;
        commandId: string;
        eventJson: string;
        createdAt: string;
        publishedAt: string | null;
      }>(
        `SELECT sequence, command_id AS commandId, event_json AS eventJson,
                created_at AS createdAt, published_at AS publishedAt
           FROM mp_match_outbox WHERE match_id = ? ORDER BY sequence ASC`,
        [matchId],
      ),
    };
  } finally {
    reader.close();
  }
}

/**
 * WHAT: last contiguous delivery number from zero.
 * WHY: a later frame after a hole is not the cursor a resume may quote.
 */
function contiguousHead(numbers: readonly number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  let head = -1;
  for (const value of sorted) {
    if (value === head + 1) {
      head = value;
      continue;
    }
    break;
  }
  return head;
}

/** Launch a 1v1 with a tapped host socket, ready for attack. */
async function launchTappedMatch(input: {
  readonly browser: Parameters<typeof openContextPage>[0];
  readonly request: Parameters<typeof deleteIdentities>[0];
  readonly hostPage: Page;
  readonly guestPage: Page;
}) {
  const tap = tapErrorFrames(input.hostPage);
  await tap.install();
  const launched = await launchOneVersusOne({
    browser: input.browser,
    request: input.request,
    hostPage: input.hostPage,
    guestPage: input.guestPage,
    hostName: 'Failure Host',
    guestName: 'Failure Guest',
    hostPassword: HOST_PASSWORD,
    guestPassword: GUEST_PASSWORD,
  });
  return { ...launched, tap };
}

type ISocketTap = ReturnType<typeof tapErrorFrames>;

interface IWireFrame {
  readonly kind?: string;
  readonly deliverySequence?: number;
  readonly deliverySequences?: readonly number[];
  readonly fromDeliverySequence?: number;
}

function parseWireFrame(raw: string): IWireFrame | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    const kind = record.kind;
    const deliverySequence = record.deliverySequence;
    const deliverySequences = record.deliverySequences;
    const fromDeliverySequence = record.fromDeliverySequence;
    return {
      kind: typeof kind === 'string' ? kind : undefined,
      deliverySequence:
        typeof deliverySequence === 'number' ? deliverySequence : undefined,
      deliverySequences: Array.isArray(deliverySequences)
        ? deliverySequences.filter(
            (value): value is number => typeof value === 'number',
          )
        : undefined,
      fromDeliverySequence:
        typeof fromDeliverySequence === 'number'
          ? fromDeliverySequence
          : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Flatten BOTH the singular `deliverySequence` of live `Event` frames
 * and the plural `deliverySequences` of `ReplayChunk` frames into one
 * ordered number list.
 *
 * Finding #90: a counter that read only the singular field was blind to
 * every replay chunk. ReplayChunk never carries a top-level
 * `deliverySequence`; the numbers live in `deliverySequences[]`. That
 * blindness is how `resumeFrom = afterLastHeld` survived an orchestrator
 * live mutant — the row could not see the replayed copy at all.
 */
function flattenDeliveryNumbers(rawFrames: readonly string[]): number[] {
  const numbers: number[] = [];
  for (const raw of rawFrames) {
    const frame = parseWireFrame(raw);
    if (frame === null) continue;
    if (frame.kind === 'Event' && frame.deliverySequence !== undefined) {
      numbers.push(frame.deliverySequence);
    }
    if (frame.kind === 'ReplayChunk' && frame.deliverySequences !== undefined) {
      numbers.push(...frame.deliverySequences);
    }
  }
  return numbers;
}

function rawFramesOfKind(
  rawFrames: readonly string[],
  kind: string,
): readonly string[] {
  return rawFrames.filter((raw) => parseWireFrame(raw)?.kind === kind);
}

/**
 * WHAT: the delivery number a mid-match resume started from, or null.
 * WHY: every viewer's first numbers arrive in the join's own ReplayChunk
 * (from zero), so a live-Event-only hole scan misreads that prefix as a
 * hole on both taps. The victim is the tap the server RESUMED: a
 * ReplayStart whose fromDeliverySequence is above zero is the client's
 * same-socket gap recovery being answered, and the healthy viewer never
 * receives one. Delivery numbers are per viewer and fog withholds per
 * viewer, so subtracting one tap's numbers from the other's names the
 * wrong victim.
 */
function resumeStart(tap: ISocketTap): number | null {
  for (const raw of rawFramesOfKind(tap.received, 'ReplayStart')) {
    const from = parseWireFrame(raw)?.fromDeliverySequence;
    if (typeof from === 'number' && from > 0) return from;
  }
  return null;
}

/** WHAT: live Event delivery numbers only. WHY: a hole is a live gap. */
function liveEventNumbers(tap: ISocketTap): number[] {
  return flattenDeliveryNumbers(rawFramesOfKind(tap.received, 'Event'));
}

function highWater(numbers: readonly number[]): number {
  if (numbers.length === 0) return -1;
  return Math.max(...numbers);
}

/**
 * Same 1v1 as the 61-63 rows, plus a guest tap installed before the
 * socket exists. The host tap stays launchTappedMatch's; this does not
 * fork that helper.
 */
async function launchBothTapped(input: {
  readonly browser: Parameters<typeof openContextPage>[0];
  readonly request: Parameters<typeof deleteIdentities>[0];
  readonly hostPage: Page;
  readonly guestPage: Page;
}): Promise<
  Awaited<ReturnType<typeof launchTappedMatch>> & {
    readonly guestTap: ISocketTap;
  }
> {
  const guestTap = tapErrorFrames(input.guestPage);
  await guestTap.install();
  const launched = await launchTappedMatch(input);
  return { ...launched, guestTap };
}

/**
 * Partition the guest, then commit a host-owned GoProne. Ending a phase
 * needs both players, so AdvancePhase cannot be the partitioned commit
 * (finding #88). Returns the guest's held delivery high-water so catch-up
 * rows can key on deliverySequence, never on the durable log.
 */
async function partitionThenCommitGoProne(input: {
  readonly matchId: string;
  readonly hostPage: Page;
  readonly guestPage: Page;
  readonly hostTap: ISocketTap;
  readonly guestTap: ISocketTap;
  readonly hostPlayerId: string;
}): Promise<{
  readonly heldReceived: number;
  readonly heldNumbers: readonly number[];
  readonly priorHighWater: number;
  /** Durable events the one GoProne batch committed (atomic, so final). */
  readonly committedEvents: number;
  /** MAX(mp_match_events.sequence) just before the GoProne injection. */
  readonly authorityBefore: number;
  /** MAX(mp_match_events.sequence) once the GoProne batch committed. */
  readonly authorityCommitted: number;
}> {
  const unitId = await hostOwnedUnitId(input.hostPage);
  await input.guestPage.context().setOffline(true);
  // In-flight frames can still land as the socket FINs. Snapshot AFTER
  // that settles so "guest received nothing meanwhile" is about the
  // commit, not the disconnect itself.
  await input.guestPage.waitForTimeout(1_000);
  const heldNumbers = flattenDeliveryNumbers(input.guestTap.received);
  const heldReceived = input.guestTap.received.length;
  const priorHighWater = highWater(heldNumbers);
  const eventsBefore = durableCounts(input.matchId).events;
  const authorityBefore = highWater(durableSequences(input.matchId));

  sendOrder(
    {
      tap: input.hostTap,
      matchId: input.matchId,
      playerId: input.hostPlayerId,
    },
    `failure-e2e66-${crypto.randomUUID()}`,
    { kind: 'GoProne', unitId },
  );

  await expect
    .poll(() => durableCounts(input.matchId).events, { timeout: 20_000 })
    .toBeGreaterThan(eventsBefore);

  // Heartbeats may still move the raw frame count if the TCP session
  // has not FINed; the letter keys on delivery numbers.
  expect(flattenDeliveryNumbers(input.guestTap.received)).toEqual([
    ...heldNumbers,
  ]);

  const committedEvents = durableCounts(input.matchId).events - eventsBefore;
  const authorityCommitted = highWater(durableSequences(input.matchId));
  return {
    heldReceived,
    heldNumbers,
    priorHighWater,
    committedEvents,
    authorityBefore,
    authorityCommitted,
  };
}

interface IViewerDeliveryRow {
  readonly deliverySequence: number;
  readonly authoritySequence: number;
}

/**
 * WHAT: one viewer's durable delivery rows for authority sequences in
 * (afterAuthority, throughAuthority], ordered by delivery number.
 * WHY: the newcomer count must equal what the server durably issued to
 * this viewer for the batch, not merely stay under the batch size.
 */
function viewerDeliveryRows(input: {
  readonly matchId: string;
  readonly playerId: string;
  readonly afterAuthority: number;
  readonly throughAuthority: number;
}): readonly IViewerDeliveryRow[] {
  const reader = openSqliteEvidenceReader(multiplayerDbPath());
  try {
    return reader.select<IViewerDeliveryRow>(
      `SELECT delivery_sequence AS deliverySequence,
              authority_sequence AS authoritySequence
         FROM mp_viewer_delivery
        WHERE match_id = ? AND player_id = ?
          AND authority_sequence > ? AND authority_sequence <= ?
        ORDER BY delivery_sequence ASC`,
      [
        input.matchId,
        input.playerId,
        input.afterAuthority,
        input.throughAuthority,
      ],
    );
  } finally {
    reader.close();
  }
}

/**
 * WHAT: (deliverySequence, authority sequence if the wire carries one)
 * for live Event frames.
 * WHY: player projections normally strip the authority sequence; when one
 * is present it must still name the persisted row.
 */
function liveEventPairs(
  rawFrames: readonly string[],
): { deliverySequence: number; authoritySequence: number | null }[] {
  const pairs: {
    deliverySequence: number;
    authoritySequence: number | null;
  }[] = [];
  for (const raw of rawFramesOfKind(rawFrames, 'Event')) {
    const frame = parseWireFrame(raw);
    if (frame?.deliverySequence === undefined) continue;
    let authoritySequence: number | null = null;
    try {
      const event = (JSON.parse(raw) as { event?: unknown }).event;
      if (typeof event === 'object' && event !== null) {
        const sequence = (event as Record<string, unknown>).sequence;
        if (typeof sequence === 'number') authoritySequence = sequence;
      }
    } catch {
      // parseWireFrame already accepted the frame; leave authority null.
    }
    pairs.push({ deliverySequence: frame.deliverySequence, authoritySequence });
  }
  return pairs;
}

test.describe('GM two-player failure pack', () => {
  test('E2E-61 a malformed intent is refused and writes nothing @failure @E2E-61', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);
    let identityIds: readonly string[] = [];

    try {
      const {
        match,
        tap,
        identityIds: launched,
      } = await launchTappedMatch({
        browser,
        request,
        hostPage,
        guestPage,
      });

      identityIds = launched;

      const before = durableCounts(match.matchId);
      const errorsBefore = tap.frames.length;

      // The letter names BOTH shapes, so both are sent: an unknown
      // command kind, and a structurally malformed payload.
      tap.inject({
        kind: 'ThisCommandKindDoesNotExist',
        matchId: match.matchId,
      });
      tap.inject({ kind: 'Intent', payload: 42 });

      // (a) A TYPED refusal came back — not silence, not a crash.
      await expect
        .poll(() => tap.frames.length, { timeout: 20_000 })
        .toBeGreaterThan(errorsBefore);
      for (const frame of tap.frames.slice(errorsBefore)) {
        expect(
          frame.code,
          `untyped refusal: ${JSON.stringify(frame)}`,
        ).toBeTruthy();
      }

      // (b) Nothing durable moved. This is the half a typed error does
      // NOT prove: a server can answer politely and still have written
      // the row, which is exactly the failure the letter forbids.
      expect(durableCounts(match.matchId)).toEqual(before);
    } finally {
      await deleteIdentities(request, identityIds);
      await hostPage.context().close();
      await guestPage.context().close();
    }
  });

  test('E2E-62 a replayed command cannot duplicate an effect @failure @E2E-62', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);
    let identityIds: readonly string[] = [];

    try {
      const {
        match,
        tap,
        identityIds: launched,
      } = await launchTappedMatch({
        browser,
        request,
        hostPage,
        guestPage,
      });

      identityIds = launched;

      // Drive one real command so there is a genuine committed frame to
      // replay — a spec-authored frame would test the spec's idea of the
      // protocol rather than the protocol. Launch already committed
      // receipts, so wait for THIS command's own receipt, not any receipt.
      // Pending activations pass first so the phase can lock and the
      // advance below is a committed command rather than a refused one.
      await passActivations(hostPage, guestPage);
      const receiptsBefore = durableCounts(match.matchId).receipts;
      await advancePhase(hostPage, guestPage);
      await expect
        .poll(() => durableCounts(match.matchId).receipts, { timeout: 20_000 })
        .toBeGreaterThan(receiptsBefore);

      const committed = durableCounts(match.matchId);
      const sequencesBefore = durableSequences(match.matchId);
      const replayable = tap.sent.filter((frame) => frame.includes('Intent'));
      expect(
        replayable.length,
        'no client Intent frame was recorded to replay',
      ).toBeGreaterThan(0);

      // The attack: resend the LAST real intent verbatim, twice.
      const attack = replayable[replayable.length - 1] as string;
      tap.inject(JSON.parse(attack));
      tap.inject(JSON.parse(attack));

      // Give the server room to have got it wrong before asserting it
      // did not — an immediate read would pass on latency alone.
      await hostPage.waitForTimeout(3_000);

      // Effects did not repeat: same events, same outbox rows, same
      // receipts, and the same sequence set (not merely the same count,
      // which a delete-plus-insert would also satisfy).
      expect(durableCounts(match.matchId)).toEqual(committed);
      expect(durableSequences(match.matchId)).toEqual(sequencesBefore);
    } finally {
      await deleteIdentities(request, identityIds);
      await hostPage.context().close();
      await guestPage.context().close();
    }
  });

  // E2E-63's three failure points, one row each. The `middle event` and
  // `outbox insert` arms exist only because finding #75 added them; the
  // scenario could previously be claimed on the head update alone.
  for (const kind of [
    'append-event-insert',
    'append-outbox-insert',
    'append-head-update',
  ] as const) {
    test(`E2E-63 a scoped fault at ${kind} leaves no partial batch @failure @E2E-63`, async ({
      browser,
      request,
    }) => {
      test.setTimeout(180_000);
      const hostPage = await openContextPage(browser);
      const guestPage = await openContextPage(browser);
      let identityIds: readonly string[] = [];

      try {
        const {
          match,
          tap,
          guestTap,
          identityIds: launched,
        } = await launchBothTapped({
          browser,
          request,
          hostPage,
          guestPage,
        });

        identityIds = launched;

        // Turn sequence v4 closes an empty Movement in ONE event, so the
        // store's middle index is 0 and both batch-loop arms would throw
        // before any write: an empty transaction rolling back, not the
        // partial batch the letter names. Closing Heat instead commits one
        // heat-dissipation event per living unit plus phase_changed into
        // End (the authority-order pack asserts that batch shape), so the
        // middle index is at least 1 and a real prefix is written first.
        // Both seats drive, because Heat accepts either seat's advance.
        await advanceToHeat(hostPage, guestPage);
        for (const page of [hostPage, guestPage]) {
          await expect(page.getByTestId('phase-name')).toHaveText('Heat');
        }
        // Each side still has its living unit on the board, which is what
        // makes the Heat close a multi-event batch.
        await expect(
          hostPage.locator(
            '[data-testid^="unit-token-"][aria-label*="side player"]',
          ),
        ).not.toHaveCount(0);
        await expect(
          guestPage.locator(
            '[data-testid^="unit-token-"][aria-label*="side player"]',
          ),
        ).not.toHaveCount(0);

        // The pre-fault snapshot must be quiescent: nothing still landing
        // from the Melee close may be folded into "before". Two reads a
        // second apart must agree byte for byte.
        const before = durableCounts(match.matchId);
        const sequencesBefore = durableSequences(match.matchId);
        const censusBefore = journalOutboxCensus(match.matchId);
        await hostPage.waitForTimeout(1_000);
        expect(durableCounts(match.matchId)).toEqual(before);
        expect(journalOutboxCensus(match.matchId)).toEqual(censusBefore);

        // Scoped to THIS match (finding #72). An unscoped arm would be
        // refused 400 by the route.
        await armScopedFault(request, kind, match.matchId);

        // The next real command, the Heat close, dies at the armed point.
        const actorPage = await advancePhase(hostPage, guestPage);
        const actorTap = actorPage === hostPage ? tap : guestTap;
        const otherTap = actorPage === hostPage ? guestTap : tap;

        // (a) The actor received a typed failure; (a') the peer received none.
        await actorTap.expectPrivateError('STORE_FAILURE', otherTap);

        // (b) No part of the batch remains. Sequence and row equality, not
        // count equality: a rolled-back-then-retried batch that landed
        // DIFFERENT sequences or rows would keep the counts and still
        // violate the letter.
        expect(durableCounts(match.matchId)).toEqual(before);
        expect(durableSequences(match.matchId)).toEqual(sequencesBefore);
        expect(journalOutboxCensus(match.matchId)).toEqual(censusBefore);

        // (c) No client saw success: both still show Heat.
        for (const page of [hostPage, guestPage]) {
          await expect(page.getByTestId('phase-name')).toHaveText('Heat');
        }

        // (d) The battle goes on. The same order given again commits whole,
        // and the other player never heard of the failure.
        await advancePhase(hostPage, guestPage);
        for (const page of [hostPage, guestPage]) {
          await expect(page.getByTestId('phase-name')).not.toHaveText('Heat', {
            timeout: 20_000,
          });
        }
        expect(durableCounts(match.matchId).receipts).toBe(before.receipts + 1);
        await actorTap.expectPrivateError('STORE_FAILURE', otherTap);
      } finally {
        await deleteIdentities(request, identityIds);
        await hostPage.context().close();
        await guestPage.context().close();
      }
    });
  }

  test('R66a a partitioned player catches up in place, exactly once @failure @E2E-66', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);
    let identityIds: readonly string[] = [];

    try {
      const {
        match,
        tap,
        guestTap,
        hostToken,
        guestToken,
        identityIds: launched,
      } = await launchBothTapped({
        browser,
        request,
        hostPage,
        guestPage,
      });
      identityIds = launched;

      const {
        heldReceived,
        priorHighWater,
        committedEvents,
        authorityBefore,
        authorityCommitted,
      } = await partitionThenCommitGoProne({
        matchId: match.matchId,
        hostPage,
        guestPage,
        hostTap: tap,
        guestTap,
        hostPlayerId: hostToken.playerId,
      });

      await guestPage.context().setOffline(false);

      await expect
        .poll(
          () =>
            flattenDeliveryNumbers(
              guestTap.received.slice(heldReceived),
            ).filter((value) => value > priorHighWater).length,
          { timeout: 30_000 },
        )
        .toBeGreaterThan(0);

      // A late ReplayChunk is exactly the path this row excludes, so
      // wait past the first poll success before asserting absence.
      await guestPage.waitForTimeout(2_500);

      const catchup = guestTap.received.slice(heldReceived);
      const newcomers = flattenDeliveryNumbers(catchup).filter(
        (value) => value > priorHighWater,
      );
      // Under turn sequence v4 one GoProne batch may commit more than one
      // event, and fog may withhold some from the guest, so the expected
      // frame count is "every authorized event once", not a literal one:
      // contiguous from the held high-water, no repeats, and never more
      // than the batch durably committed.
      expect(committedEvents).toBeGreaterThan(0);
      expect(authorityCommitted).toBeGreaterThan(authorityBefore);
      expect(newcomers.length).toBeLessThanOrEqual(committedEvents);
      expect(newcomers).toEqual(
        newcomers.map((_, index) => priorHighWater + 1 + index),
      );

      // Exact, not bounded: the guest's durable mp_viewer_delivery rows
      // for the GoProne batch name precisely the newcomers. A dropped or
      // duplicated authorized event changes one side and not the other.
      const persisted = viewerDeliveryRows({
        matchId: match.matchId,
        playerId: guestToken.playerId,
        afterAuthority: authorityBefore,
        throughAuthority: authorityCommitted,
      });
      expect(persisted.length).toBeGreaterThan(0);
      expect(persisted.length).toBeLessThanOrEqual(committedEvents);
      expect(persisted.map((row) => row.deliverySequence)).toEqual(
        persisted.map((_, index) => priorHighWater + 1 + index),
      );
      // Delivery order follows authority order, and every authority
      // number is one the batch durably committed.
      const batchSequences = new Set(
        durableSequences(match.matchId).filter(
          (value) => value > authorityBefore && value <= authorityCommitted,
        ),
      );
      const persistedAuthority = persisted.map((row) => row.authoritySequence);
      expect(persistedAuthority).toEqual(
        [...persistedAuthority].sort((a, b) => a - b),
      );
      expect(new Set(persistedAuthority).size).toBe(persistedAuthority.length);
      for (const value of persistedAuthority) {
        expect(batchSequences.has(value)).toBe(true);
      }
      expect(newcomers).toEqual(persisted.map((row) => row.deliverySequence));
      const authorityByDelivery = new Map(
        persisted.map((row) => [row.deliverySequence, row.authoritySequence]),
      );
      for (const pair of liveEventPairs(catchup)) {
        if (pair.deliverySequence <= priorHighWater) continue;
        expect(authorityByDelivery.has(pair.deliverySequence)).toBe(true);
        if (pair.authoritySequence !== null) {
          expect(pair.authoritySequence).toBe(
            authorityByDelivery.get(pair.deliverySequence),
          );
        }
      }
      expect(rawFramesOfKind(catchup, 'ReplayChunk')).toHaveLength(0);
      expect(rawFramesOfKind(catchup, 'Event').length).toBeGreaterThan(0);
    } finally {
      await deleteIdentities(request, identityIds);
      await hostPage.context().close();
      await guestPage.context().close();
    }
  });

  test('R66b a reloaded player rebuilds from zero and still applies the missed event once @failure @E2E-66', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);
    let identityIds: readonly string[] = [];

    try {
      const {
        match,
        tap,
        guestTap,
        hostToken,
        identityIds: launched,
      } = await launchBothTapped({
        browser,
        request,
        hostPage,
        guestPage,
      });
      identityIds = launched;

      const { heldReceived, priorHighWater } = await partitionThenCommitGoProne(
        {
          matchId: match.matchId,
          hostPage,
          guestPage,
          hostTap: tap,
          guestTap,
          hostPlayerId: hostToken.playerId,
        },
      );

      // Online first so the document can load; reload immediately so
      // this row takes the from-zero path rather than the in-place
      // outbox drain R66a already covers.
      await guestPage.context().setOffline(false);
      await guestPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(guestPage.getByTestId('networked-game-surface')).toBeVisible(
        {
          timeout: 60_000,
        },
      );
      // MatchResumed only fires if the disconnect paused the match.
      // A partition that leaves the server socket up (the case that lets
      // the unilateral GoProne commit) still replays from zero on reload,
      // and ReplayEnd is that path's measured resume signal.
      await expect
        .poll(
          () => {
            const slice = guestTap.received.slice(heldReceived);
            return (
              rawFramesOfKind(slice, 'MatchResumed').length +
              rawFramesOfKind(slice, 'ReplayEnd').length
            );
          },
          { timeout: 60_000 },
        )
        .toBeGreaterThan(0);
      await guestPage.waitForTimeout(2_500);

      const catchup = guestTap.received.slice(heldReceived);
      const replayRaw = rawFramesOfKind(catchup, 'ReplayChunk');
      expect(
        replayRaw.length,
        'reload path entered no replay code',
      ).toBeGreaterThan(0);

      // Through the flattener on ReplayChunk frames only, so a counter
      // that read the singular field again would see an empty list.
      const replayNumbers = flattenDeliveryNumbers(replayRaw);
      expect(new Set(replayNumbers).size).toBe(replayNumbers.length);
      expect(replayNumbers).toEqual(replayNumbers.map((_, index) => index));
      expect(replayNumbers[0]).toBe(0);

      const missed = priorHighWater + 1;
      expect(replayNumbers).toContain(missed);
      // The old socket hands over the event too when it outlived the outage.
      // When the outage closed it, the replay is the only copy.
      const live = flattenDeliveryNumbers(rawFramesOfKind(catchup, 'Event'));
      expect(
        live.filter((value) => value === missed).length,
      ).toBeLessThanOrEqual(1);
    } finally {
      await deleteIdentities(request, identityIds);
      await hostPage.context().close();
      await guestPage.context().close();
    }
  });

  test('E2E-70 a post-commit send fault leaves authority intact and the victim resumes the missed delivery @failure @E2E-70', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);
    let identityIds: readonly string[] = [];

    try {
      const {
        match,
        tap,
        guestTap,
        hostToken,
        identityIds: launched,
      } = await launchBothTapped({
        browser,
        request,
        hostPage,
        guestPage,
      });
      identityIds = launched;

      const eventsBefore = durableCounts(match.matchId).events;

      await armScopedFault(request, 'post-commit-send', match.matchId);

      const unitId = await hostOwnedUnitId(hostPage);
      sendOrder(
        { tap, matchId: match.matchId, playerId: hostToken.playerId },
        `failure-e2e70-${crypto.randomUUID()}`,
        { kind: 'GoProne', unitId },
      );

      await expect
        .poll(() => durableCounts(match.matchId).events, { timeout: 20_000 })
        .toBeGreaterThan(eventsBefore);

      const censusAfterSend = journalOutboxCensus(match.matchId);
      await hostPage.waitForTimeout(1_000);
      expect(journalOutboxCensus(match.matchId)).toEqual(censusAfterSend);

      await expect
        .poll(
          () => {
            const hostResumed = resumeStart(tap) !== null;
            const guestResumed = resumeStart(guestTap) !== null;
            return Number(hostResumed) + Number(guestResumed);
          },
          { timeout: 30_000 },
        )
        .toBe(1);

      const hostResume = resumeStart(tap);
      const guestResume = resumeStart(guestTap);
      const victimTap = hostResume !== null ? tap : guestTap;
      const healthyTap = hostResume !== null ? guestTap : tap;
      const missed = hostResume ?? guestResume;
      expect(resumeStart(healthyTap)).toBeNull();
      if (missed === null) {
        throw new Error('victim tap exposed no resume after poll');
      }
      // The hole the resume answered: the victim's LIVE stream skipped
      // `missed` and carried the next number, which is what made its
      // client ask; the healthy viewer's live stream has no such gap.
      const victimLive = liveEventNumbers(victimTap);
      expect(victimLive).not.toContain(missed);
      expect(victimLive).toContain(missed + 1);

      await expect
        .poll(
          () => {
            const hasStart = victimTap.received
              .map((raw) => parseWireFrame(raw))
              .some(
                (frame) =>
                  frame?.kind === 'ReplayStart' &&
                  frame.fromDeliverySequence === missed,
              );
            const chunkNumbers = flattenDeliveryNumbers(
              rawFramesOfKind(victimTap.received, 'ReplayChunk'),
            );
            return hasStart && chunkNumbers.includes(missed);
          },
          { timeout: 30_000 },
        )
        .toBe(true);

      const victimNumbers = Array.from(
        new Set(flattenDeliveryNumbers(victimTap.received)),
      ).sort((left, right) => left - right);
      expect(contiguousHead(victimNumbers)).toBeGreaterThanOrEqual(missed + 1);

      const healthyNumbers = Array.from(
        new Set(flattenDeliveryNumbers(healthyTap.received)),
      ).sort((left, right) => left - right);
      expect(contiguousHead(healthyNumbers)).toBe(
        healthyNumbers[healthyNumbers.length - 1] ?? -1,
      );

      expect(journalOutboxCensus(match.matchId)).toEqual(censusAfterSend);
    } finally {
      await deleteIdentities(request, identityIds);
      await hostPage.context().close();
      await guestPage.context().close();
    }
  });
});
