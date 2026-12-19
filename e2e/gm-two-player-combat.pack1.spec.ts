/**
 * Combat pack 1 (E2E-31 / E2E-32 / E2E-34).
 *
 * Launch is `launchOneVersusOne` (vault, room-code join, ready, launch,
 * Movement). Required: `refuseForeignUnitCommand` returns null when
 * `meta.coopCampaign` is set, so the co-op fixture cannot prove ownership.
 *
 * GM-CONNECTION CAVEAT: the Strict Combat preamble asks for two tactical
 * seats plus a separate non-playing GM connection. `launchOneVersusOne`
 * seats the host as a player. These rows prove the three clauses between
 * the two players. The separate-GM-connection clause is named here and
 * is not exercised.
 *
 * `combat` stays reserved for E2E-31..45. This file is `combat-pack1`.
 *
 * Battle turn sequence v4 alternates activations: only the active unit
 * may act, and GoProne locks that unit's movement. Each row therefore
 * sends a unit command only while that unit holds the activation, so a
 * refusal can only come from the rule the row names.
 *
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/e2e-testing/spec.md (E2E-31, E2E-32, E2E-34)
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 *
 * @tags @combat-pack1 @E2E-31 @E2E-32 @E2E-34
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from '@playwright/test';
import path from 'node:path';

import { openSqliteEvidenceReader } from './fixtures/sqliteEvidenceReader';
import {
  advancePhase,
  advanceToHeat,
  deleteIdentities,
  e2eRunId,
  launchOneVersusOne,
  openContextPage,
  passActivations,
  tapErrorFrames,
} from './helpers/gmTwoPlayerMatchFlow';
import { battleAdvance } from './helpers/sharedBattle';

const HOST_PASSWORD = 'CombatPack1Host123!';
const GUEST_PASSWORD = 'CombatPack1Guest123!';
/** A roll no die in the game can produce: if it ever appears, the client chose it. */
const CLIENT_ROLL = 99;

type ISocketTap = ReturnType<typeof tapErrorFrames>;

interface IReceiptRow {
  readonly command_id: string;
  readonly first_revision: number;
  readonly last_revision: number;
}

interface IStoreSnapshot {
  readonly eventCount: number;
  readonly playerIds: readonly string[];
  readonly receipts: readonly IReceiptRow[];
  readonly sequences: readonly number[];
}

interface ILaunchedMatch {
  readonly matchId: string;
  readonly hostPlayerId: string;
  readonly guestPlayerId: string;
  readonly hostTap: ISocketTap;
  readonly guestTap: ISocketTap;
  readonly hostPage: Page;
  readonly guestPage: Page;
}

/** WHAT: read-only match journal. WHY: durable claims must not use a writable store. */
function readStore(matchId: string): IStoreSnapshot {
  const reader = openSqliteEvidenceReader(
    path.resolve('.sisyphus/e2e-runtime', e2eRunId(), 'multiplayer-matches.db'),
  );
  try {
    const match = reader.select<{ metaJson: string }>(
      'SELECT meta_json AS metaJson FROM mp_matches WHERE match_id = ?',
      [matchId],
    )[0];
    const parsed = match
      ? (JSON.parse(match.metaJson) as { playerIds?: unknown })
      : {};
    return {
      eventCount:
        reader.select<{ n: number }>(
          'SELECT COUNT(*) AS n FROM mp_match_events WHERE match_id = ?',
          [matchId],
        )[0]?.n ?? 0,
      playerIds: Array.isArray(parsed.playerIds)
        ? parsed.playerIds.filter(
            (value): value is string => typeof value === 'string',
          )
        : [],
      receipts: reader.select<IReceiptRow>(
        'SELECT command_id, first_revision, last_revision FROM mp_command_receipts WHERE match_id = ? ORDER BY first_revision',
        [matchId],
      ),
      sequences: reader
        .select<{ sequence: number }>(
          'SELECT sequence FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
          [matchId],
        )
        .map((row) => row.sequence),
    };
  } finally {
    reader.close();
  }
}

/** WHAT: token id on an absolute side. WHY: host force is `player`, guest is `opponent`. */
async function unitIdOnSide(
  page: Page,
  side: 'player' | 'opponent',
): Promise<string> {
  const tokens = page.locator('[data-testid^="unit-token-"]');
  await expect
    .poll(() => tokens.count(), { timeout: 30_000 })
    .toBeGreaterThan(0);
  const total = await tokens.count();
  for (let index = 0; index < total; index += 1) {
    const token = tokens.nth(index);
    const label = (await token.getAttribute('aria-label')) ?? '';
    if (!label.includes(`side ${side}`)) continue;
    const testId = (await token.getAttribute('data-testid')) ?? '';
    if (testId.startsWith('unit-token-'))
      return testId.slice('unit-token-'.length);
  }
  throw new Error(`No rendered token on side ${side}`);
}

/** WHAT: a raw Intent envelope. WHY: inject must match the product socket, not a second connection. */
function intentFrame(
  matchId: string,
  playerId: string,
  intentId: string,
  intent: Record<string, unknown>,
): Record<string, unknown> {
  return {
    kind: 'Intent',
    matchId,
    ts: new Date().toISOString(),
    playerId,
    intentId,
    intent,
  };
}

/** WHAT: parse one tap frame. WHY: delivery and roll live on Event, refusals on Error. */
function parseFrame(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** WHAT: true when the sender received the fixed INVALID_INTENT refusal for this id. WHY: foreign units and client rolls share the privacy-safe response. */
function sawInvalidIntentRefusal(tap: ISocketTap, intentId: string): boolean {
  return tap.frames.some(
    (frame) =>
      frame.code === 'INVALID_INTENT' &&
      frame.reason === 'Intent could not be applied.' &&
      frame.intentId === intentId,
  );
}

/** WHAT: Event delivery numbers after a watermark. WHY: both viewers must see one order. */
function newEventDeliveries(
  tap: ISocketTap,
  afterCount: number,
): readonly number[] {
  const numbers: number[] = [];
  for (const raw of tap.received.slice(afterCount)) {
    const frame = parseFrame(raw);
    if (frame?.kind === 'Event' && typeof frame.deliverySequence === 'number') {
      numbers.push(frame.deliverySequence);
    }
  }
  return numbers;
}

/**
 * WHAT: the initiative rolls (player then opponent) from initiative_rolled
 * events received after a watermark.
 * WHY: initiative is the random resolution this pack proves; the pair is
 * what both viewers must observe identically.
 */
function initiativeRollsSince(
  tap: ISocketTap,
  afterCount: number,
): readonly number[] {
  const rolls: number[] = [];
  for (const raw of tap.received.slice(afterCount)) {
    const frame = parseFrame(raw);
    if (frame?.kind !== 'Event') continue;
    const event =
      typeof frame.event === 'object' && frame.event !== null
        ? (frame.event as Record<string, unknown>)
        : null;
    if (event?.type !== 'initiative_rolled') continue;
    const payload =
      typeof event.payload === 'object' && event.payload !== null
        ? (event.payload as Record<string, unknown>)
        : null;
    if (typeof payload?.playerRoll === 'number') rolls.push(payload.playerRoll);
    if (typeof payload?.opponentRoll === 'number')
      rolls.push(payload.opponentRoll);
  }
  return rolls;
}

/** WHAT: true once the journal holds this command's receipt. WHY: a commit is proven durably, not by a frame. */
function hasReceipt(matchId: string, commandId: string): boolean {
  return readStore(matchId).receipts.some(
    (row) => row.command_id === commandId,
  );
}

/** WHAT: 1v1 with both sockets tapped. WHY: inject and observe must share the product sockets. */
async function launchTappedMatch(
  browser: Browser,
  request: APIRequestContext,
  hostPage: Page,
  guestPage: Page,
): Promise<{ launched: ILaunchedMatch; identityIds: readonly string[] }> {
  const hostTap = tapErrorFrames(hostPage);
  const guestTap = tapErrorFrames(guestPage);
  await hostTap.install();
  await guestTap.install();
  const opened = await launchOneVersusOne({
    browser,
    request,
    hostPage,
    guestPage,
    hostName: 'Combat Pack1 Host',
    guestName: 'Combat Pack1 Guest',
    hostPassword: HOST_PASSWORD,
    guestPassword: GUEST_PASSWORD,
  });
  const guestPlayerId = readStore(opened.match.matchId).playerIds.find(
    (id) => id !== opened.hostToken.playerId,
  );
  if (!guestPlayerId) throw new Error('Match meta lacked the guest player id');
  return {
    identityIds: opened.identityIds,
    launched: {
      matchId: opened.match.matchId,
      hostPlayerId: opened.hostToken.playerId,
      guestPlayerId,
      hostTap,
      guestTap,
      hostPage,
      guestPage,
    },
  };
}

async function withMatch(
  browser: Browser,
  request: APIRequestContext,
  body: (match: ILaunchedMatch) => Promise<void>,
): Promise<void> {
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  let identityIds: readonly string[] = [];
  try {
    const opened = await launchTappedMatch(
      browser,
      request,
      hostPage,
      guestPage,
    );
    identityIds = opened.identityIds;
    await body(opened.launched);
  } finally {
    await deleteIdentities(request, identityIds).catch(() => undefined);
    await hostPage.context().close();
    await guestPage.context().close();
  }
}

test('E2E-31 a foreign-unit command is refused typed and an owned command commits @combat-pack1 @E2E-31', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  await withMatch(browser, request, async (match) => {
    const hostUnitId = await unitIdOnSide(match.hostPage, 'player');
    const guestUnitId = await unitIdOnSide(match.hostPage, 'opponent');
    // The launch leaves the host's unit active. Its owned GoProne commits
    // and locks that unit, which hands the activation to the guest's unit.
    const hostOwnedId = `combat-e2e31-host-owned-${crypto.randomUUID()}`;
    match.hostTap.inject(
      intentFrame(match.matchId, match.hostPlayerId, hostOwnedId, {
        kind: 'GoProne',
        unitId: hostUnitId,
      }),
    );
    await expect
      .poll(() => hasReceipt(match.matchId, hostOwnedId), { timeout: 20_000 })
      .toBe(true);
    // The guest's unit is now the active unit, so the host's command on it
    // is refused for ownership alone, before any append.
    const before = readStore(match.matchId);
    const foreignIntentId = `combat-e2e31-foreign-${crypto.randomUUID()}`;
    match.hostTap.inject(
      intentFrame(match.matchId, match.hostPlayerId, foreignIntentId, {
        kind: 'GoProne',
        unitId: guestUnitId,
      }),
    );
    await expect
      .poll(() => sawInvalidIntentRefusal(match.hostTap, foreignIntentId), {
        timeout: 20_000,
      })
      .toBe(true);
    const afterForeign = readStore(match.matchId);
    expect(afterForeign.eventCount).toBe(before.eventCount);
    expect(afterForeign.receipts).toEqual(before.receipts);
    // The same command from the owner commits, which also proves the
    // guest's unit held the activation when the foreign command was refused.
    const guestOwnedId = `combat-e2e31-guest-owned-${crypto.randomUUID()}`;
    match.guestTap.inject(
      intentFrame(match.matchId, match.guestPlayerId, guestOwnedId, {
        kind: 'GoProne',
        unitId: guestUnitId,
      }),
    );
    await expect
      .poll(() => hasReceipt(match.matchId, guestOwnedId), { timeout: 20_000 })
      .toBe(true);
    expect(sawInvalidIntentRefusal(match.guestTap, guestOwnedId)).toBe(false);
    expect(readStore(match.matchId).eventCount).toBeGreaterThan(
      before.eventCount,
    );
  });
});

test('E2E-32 two back-to-back intents resolve in one server order on both taps @combat-pack1 @E2E-32', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  await withMatch(browser, request, async (match) => {
    await advanceToHeat(match.hostPage, match.guestPage);
    const hostWatermark = match.hostTap.received.length;
    const guestWatermark = match.guestTap.received.length;
    const hostCommandId = `combat-e2e32-p1-${crypto.randomUUID()}`;
    const guestCommandId = `combat-e2e32-p2-${crypto.randomUUID()}`;
    match.hostTap.inject(
      intentFrame(match.matchId, match.hostPlayerId, hostCommandId, {
        kind: 'AdvancePhase',
      }),
    );
    match.guestTap.inject(
      intentFrame(match.matchId, match.guestPlayerId, guestCommandId, {
        kind: 'AdvancePhase',
      }),
    );
    await expect
      .poll(
        () => {
          const ids = new Set(
            readStore(match.matchId).receipts.map((row) => row.command_id),
          );
          return ids.has(hostCommandId) && ids.has(guestCommandId);
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    const after = readStore(match.matchId);
    const batchA = after.receipts.find(
      (row) => row.command_id === hostCommandId,
    );
    const batchB = after.receipts.find(
      (row) => row.command_id === guestCommandId,
    );
    if (!batchA || !batchB) throw new Error('Missing back-to-back receipts');
    const [first, second] = [batchA, batchB].sort(
      (a, b) => a.first_revision - b.first_revision,
    );
    expect(first.last_revision + 1).toBe(second.first_revision);
    const count = second.last_revision - first.first_revision + 1;
    expect(count).toBeGreaterThan(2);
    const journal = after.sequences.filter(
      (sequence) =>
        sequence >= first.first_revision && sequence <= second.last_revision,
    );
    expect(journal).toEqual(
      Array.from({ length: count }, (_, i) => first.first_revision + i),
    );
    // These two public batches must arrive in full. A two-frame prefix is
    // too short when the heat batch contains multiple cooling events.
    for (const page of [match.hostPage, match.guestPage]) {
      await expect(page.getByTestId('phase-name')).toHaveText('Initiative');
    }
    const hostPair = newEventDeliveries(match.hostTap, hostWatermark);
    const guestPair = newEventDeliveries(match.guestTap, guestWatermark);
    expect(hostPair).toHaveLength(count);
    expect(hostPair).toEqual(
      Array.from({ length: count }, (_, i) => hostPair[0] + i),
    );
    expect(hostPair).toEqual(guestPair);
  });
});

test('E2E-34 a client-supplied roll cannot influence the result and viewers see one server roll @combat-pack1 @E2E-34', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await withMatch(browser, request, async (match) => {
    const hostUnitId = await unitIdOnSide(match.hostPage, 'player');
    const before = readStore(match.matchId);
    const goProneIntentId = `combat-e2e34-client-roll-${crypto.randomUUID()}`;
    match.hostTap.inject(
      intentFrame(match.matchId, match.hostPlayerId, goProneIntentId, {
        kind: 'GoProne',
        unitId: hostUnitId,
        roll: CLIENT_ROLL,
      }),
    );
    // Refusal is enforced at the socket door on the raw envelope.
    await expect
      .poll(() => sawInvalidIntentRefusal(match.hostTap, goProneIntentId), {
        timeout: 20_000,
      })
      .toBe(true);
    expect(readStore(match.matchId).eventCount).toBe(before.eventCount);
    // Initiative is the random resolution this row proves. Each phase
    // first passes its remaining activations through the UI; a host-held
    // AdvancePhase injection carrying a forbidden dice key must then be
    // refused at the door before the real phase control is clicked.
    const hostWatermark = match.hostTap.received.length;
    const guestWatermark = match.guestTap.received.length;
    let hostInitiative: readonly number[] = [];
    let guestInitiative: readonly number[] = [];
    let refusedAdvances = 0;
    for (let step = 0; step < 10; step += 1) {
      const phase = await match.hostPage.getByTestId('phase-name').innerText();
      await passActivations(match.hostPage, match.guestPage);
      const hostControl = battleAdvance(match.hostPage);
      if (
        (await hostControl.count()) === 1 &&
        (await hostControl.isEnabled())
      ) {
        const advanceIntentId = `combat-e2e34-advance-${crypto.randomUUID()}`;
        match.hostTap.inject(
          intentFrame(match.matchId, match.hostPlayerId, advanceIntentId, {
            kind: 'AdvancePhase',
            rolls: [CLIENT_ROLL, CLIENT_ROLL, CLIENT_ROLL, CLIENT_ROLL],
          }),
        );
        await expect
          .poll(() => sawInvalidIntentRefusal(match.hostTap, advanceIntentId), {
            timeout: 20_000,
          })
          .toBe(true);
        refusedAdvances += 1;
      }
      await advancePhase(match.guestPage, match.hostPage);
      if (phase === 'Initiative') break;
      for (const page of [match.hostPage, match.guestPage]) {
        await expect(page.getByTestId('phase-name')).not.toHaveText(phase);
      }
    }
    await expect
      .poll(
        () => {
          hostInitiative = initiativeRollsSince(match.hostTap, hostWatermark);
          guestInitiative = initiativeRollsSince(
            match.guestTap,
            guestWatermark,
          );
          return hostInitiative.length > 0 && guestInitiative.length > 0;
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    // The host held the shared advance control at least once, so the
    // forbidden-dice injection was really refused rather than skipped.
    expect(refusedAdvances).toBeGreaterThan(0);
    // One server roll, identical for both viewers, and never the client's.
    expect(hostInitiative).toEqual(guestInitiative);
    expect(hostInitiative).not.toContain(CLIENT_ROLL);
    expect(guestInitiative).not.toContain(CLIENT_ROLL);
    expect(readStore(match.matchId).eventCount).toBeGreaterThan(
      before.eventCount,
    );
  });
});
