/**
 * Authority-order pack (E2E-04 / E2E-07).
 *
 * E2E-04 reads SQLite before any page is polled for the locked unit because
 * appendCommandBatch writes identity, events, outbox, receipt, and head
 * in one transaction. Events-then-receipt would leave sequences with no
 * covering receipt on that first read.
 *
 * E2E-07 sends two phase advances from Heat without waiting for a response.
 * intentChain serializes validate/reduce/batch/publish per match, so the
 * two first/last ranges cannot weave.
 *
 * E2E-04's door is the active host unit's real Hold position control: one
 * Stationary Move commits MovementDeclared + MovementLocked as one batch.
 * Closing Movement with AdvancePhase now commits a single event, so it can
 * no longer prove a multi-event batch.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/e2e-testing/spec.md
 * @tags @authority-order @E2E-04 @E2E-07
 */

import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

import { openSqliteEvidenceReader } from './fixtures/sqliteEvidenceReader';
import {
  advanceToHeat,
  deleteIdentities,
  e2eRunId,
  launchOneVersusOne,
  openContextPage,
  pass,
  seedIdentity,
  tapErrorFrames,
} from './helpers/gmTwoPlayerMatchFlow';
import { focusChip, holdPosition } from './helpers/gmTwoPlayerTurns';

const HOST_PASSWORD = 'AuthorityOrderHost123!';
const GUEST_PASSWORD = 'AuthorityOrderGuest123!';
const SPECTATOR_PASSWORD = 'AuthorityOrderSpec123!';

interface IReceiptRow {
  readonly command_id: string;
  readonly actor_id: string;
  readonly first_revision: number;
  readonly last_revision: number;
  readonly event_count: number;
}

interface IStoreSnapshot {
  readonly hash: string;
  readonly eventCount: number;
  readonly playerIds: readonly string[];
  readonly receipts: readonly IReceiptRow[];
  readonly sequences: readonly number[];
}

/** Resilience-pack SELECT shape, opened read-only like the failure pack. */
function readStore(matchId: string): IStoreSnapshot {
  const reader = openSqliteEvidenceReader(
    path.resolve('.sisyphus/e2e-runtime', e2eRunId(), 'multiplayer-matches.db'),
  );
  try {
    const match = reader.select<{ metaJson: string }>(
      'SELECT status, room_code AS roomCode, meta_json AS metaJson FROM mp_matches WHERE match_id = ?',
      [matchId],
    )[0];
    const events = reader.select<{ n: number }>(
      'SELECT COUNT(*) AS n, COALESCE(MAX(sequence), -1) AS maxSeq FROM mp_match_events WHERE match_id = ?',
      [matchId],
    )[0];
    const receipts = reader.select<IReceiptRow>(
      'SELECT command_id, actor_id, first_revision, last_revision, event_count FROM mp_command_receipts WHERE match_id = ? ORDER BY first_revision',
      [matchId],
    );
    reader.select(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN published_at IS NULL THEN 1 ELSE 0 END) AS pending FROM mp_match_outbox WHERE match_id = ?`,
      [matchId],
    );
    reader.select(
      'SELECT player_id AS playerId, MAX(delivery_sequence) AS cursor FROM mp_viewer_delivery WHERE match_id = ? GROUP BY player_id',
      [matchId],
    );
    reader.select(
      'SELECT player_id AS playerId, MAX(delivery_sequence) AS cursor FROM mp_viewer_delivery_ack WHERE match_id = ? GROUP BY player_id',
      [matchId],
    );
    const parsed = match
      ? (JSON.parse(match.metaJson) as { playerIds?: unknown })
      : {};
    return {
      hash: reader.fileHash(),
      eventCount: events?.n ?? 0,
      playerIds: Array.isArray(parsed.playerIds)
        ? parsed.playerIds.filter(
            (value): value is string => typeof value === 'string',
          )
        : [],
      receipts,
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

interface IBatchEvent {
  readonly type: string;
  readonly payload?: { readonly unitId?: unknown };
}

/** The committed events a receipt covers, parsed from event_json. */
function readBatchEvents(
  matchId: string,
  receipt: IReceiptRow,
): readonly IBatchEvent[] {
  const reader = openSqliteEvidenceReader(
    path.resolve('.sisyphus/e2e-runtime', e2eRunId(), 'multiplayer-matches.db'),
  );
  try {
    return reader
      .select<{ eventJson: string }>(
        'SELECT event_json AS eventJson FROM mp_match_events WHERE match_id = ? AND sequence BETWEEN ? AND ? ORDER BY sequence',
        [matchId, receipt.first_revision, receipt.last_revision],
      )
      .map((row) => JSON.parse(row.eventJson) as IBatchEvent);
  } finally {
    reader.close();
  }
}

function assertContiguousBatch(
  receipt: IReceiptRow,
  sequences: readonly number[],
): void {
  const inRange = sequences.filter(
    (sequence) =>
      sequence >= receipt.first_revision && sequence <= receipt.last_revision,
  );
  // Hardcoded event_count=1 fails here while first/last still span the batch.
  expect(receipt.last_revision).toBe(
    receipt.first_revision + receipt.event_count - 1,
  );
  expect(receipt.event_count).toBe(inRange.length);
  expect(receipt.event_count).toBeGreaterThan(1);
}

/** Sides are absolute: host force is `player`, guest force is `opponent`. */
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

test('E2E-04 a multi-event combat batch is committed before any context renders it @authority-order @E2E-04', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  let identityIds: readonly string[] = [];
  try {
    const launched = await launchOneVersusOne({
      browser,
      request,
      hostPage,
      guestPage,
      hostName: 'Authority Order Host',
      guestName: 'Authority Order Guest',
      hostPassword: HOST_PASSWORD,
      guestPassword: GUEST_PASSWORD,
    });
    identityIds = launched.identityIds;
    // launchOneVersusOne returns with Movement shown and the host's Pass
    // enabled, so the host's unit is the active activation.
    const hostUnitId = await unitIdOnSide(hostPage, 'player');
    const hostToken = (page: Page) =>
      page.getByTestId(`unit-token-${hostUnitId}`);
    const startLabel =
      (await hostToken(hostPage).getAttribute('aria-label')) ?? '';
    // The actor row and Pass control identify the active side. The map
    // token's accessible label describes position and facing only.
    await expect(pass(hostPage)).toBeEnabled();
    await expect(pass(guestPage)).toHaveCount(0);
    await expect(focusChip(hostPage)).toHaveAccessibleName(/Atlas/);
    const startPosition = /position [^;]+/.exec(startLabel)?.[0];
    if (!startPosition) throw new Error('Host token label lacks a position');
    const hold = await holdPosition(hostPage);
    const before = readStore(launched.match.matchId);
    // One real Stationary Move: MovementDeclared + MovementLocked in one batch.
    await hold.click();
    await expect
      .poll(() => readStore(launched.match.matchId).eventCount, {
        timeout: 20_000,
      })
      .toBeGreaterThan(before.eventCount);
    const first = readStore(launched.match.matchId);
    const created = first.receipts.filter(
      (row) =>
        !before.receipts.some((prior) => prior.command_id === row.command_id),
    );
    expect(created).toHaveLength(1);
    const receipt = created[0];
    if (!receipt) throw new Error('Hold wrote events without a receipt');
    expect(receipt.actor_id).toBe(launched.hostToken.playerId);
    expect(
      first.receipts.filter((row) => row.command_id === receipt.command_id),
    ).toHaveLength(1);
    assertContiguousBatch(receipt, first.sequences);
    const batchEvents = readBatchEvents(launched.match.matchId, receipt);
    expect(batchEvents.map((event) => event.type)).toEqual(
      expect.arrayContaining(['movement_declared', 'movement_locked']),
    );
    for (const event of batchEvents.filter((row) =>
      row.type.startsWith('movement_'),
    )) {
      expect(event.payload?.unitId).toBe(hostUnitId);
    }
    const second = readStore(launched.match.matchId);
    expect(second.hash).toBe(first.hash);
    expect(
      second.receipts.find((row) => row.command_id === receipt.command_id),
    ).toEqual(receipt);
    // Rendered follow-up on both contexts: the held unit stays on its hex,
    // its activation is locked, and the guest seat now holds Pass.
    for (const page of [hostPage, guestPage]) {
      await expect(page.getByTestId('phase-name')).toHaveText('Movement');
      await expect(hostToken(page)).toHaveCount(1);
      await expect(hostToken(page)).toHaveAttribute(
        'aria-label',
        new RegExp(
          startPosition.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(;|$)',
        ),
      );
    }
    await expect(pass(hostPage)).toHaveCount(0);
    await expect(pass(guestPage)).toBeEnabled({ timeout: 30_000 });
    await expect(focusChip(guestPage)).toHaveAccessibleName(/Marauder/);
    await expect(hostPage.getByTestId('movement-lock-in-btn')).toHaveCount(0);
  } finally {
    await deleteIdentities(request, identityIds).catch(() => undefined);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});

test('E2E-07 concurrent owned commands serialize into two non-interleaved batches @authority-order @E2E-07', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const spectatorPage = await openContextPage(browser);
  const hostTap = tapErrorFrames(hostPage);
  const guestTap = tapErrorFrames(guestPage);
  await hostTap.install();
  await guestTap.install();
  let identityIds: string[] = [];
  try {
    const launched = await launchOneVersusOne({
      browser,
      request,
      hostPage,
      guestPage,
      hostName: 'Authority Order P1',
      guestName: 'Authority Order P2',
      hostPassword: HOST_PASSWORD,
      guestPassword: GUEST_PASSWORD,
    });
    identityIds = [...launched.identityIds];
    // Seed last so mintToken on the spectate page unlocks this vault.
    const spectator = await seedIdentity(
      request,
      'Authority Order Spectator',
      SPECTATOR_PASSWORD,
    );
    identityIds.push(spectator.id);
    await spectatorPage.goto(`/multiplayer/spectate/${launched.match.matchId}`);
    await spectatorPage
      .getByPlaceholder('Vault password')
      .fill(SPECTATOR_PASSWORD);
    await spectatorPage.getByRole('button', { name: 'Watch match' }).click();
    await expect(
      spectatorPage.getByTestId('networked-game-surface'),
    ).toBeVisible({
      timeout: 30_000,
    });
    const guestPlayerId = readStore(launched.match.matchId).playerIds.find(
      (id) => id !== launched.hostToken.playerId,
    );
    if (!guestPlayerId)
      throw new Error('Match meta lacked the guest player id');
    const hostUnitId = await unitIdOnSide(hostPage, 'player');
    const guestUnitId = await unitIdOnSide(guestPage, 'opponent');
    await advanceToHeat(hostPage, guestPage);
    await expect(spectatorPage.getByTestId('phase-name')).toHaveText('Heat');
    const before = readStore(launched.match.matchId);
    const hostCommandId = `authority-order-p1-${crypto.randomUUID()}`;
    const guestCommandId = `authority-order-p2-${crypto.randomUUID()}`;
    const advance = (playerId: string, intentId: string) => ({
      kind: 'Intent',
      matchId: launched.match.matchId,
      ts: new Date().toISOString(),
      playerId,
      intentId,
      intent: { kind: 'AdvancePhase' },
    });
    hostTap.inject(advance(launched.hostToken.playerId, hostCommandId));
    guestTap.inject(advance(guestPlayerId, guestCommandId));
    await expect
      .poll(
        () => {
          const ids = new Set(
            readStore(launched.match.matchId).receipts.map(
              (row) => row.command_id,
            ),
          );
          return ids.has(hostCommandId) && ids.has(guestCommandId);
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    const after = readStore(launched.match.matchId);
    const batchA = after.receipts.find(
      (row) => row.command_id === hostCommandId,
    );
    const batchB = after.receipts.find(
      (row) => row.command_id === guestCommandId,
    );
    if (!batchA || !batchB) throw new Error('Missing concurrent receipts');
    expect(after.receipts).toHaveLength(before.receipts.length + 2);
    expect(batchA.actor_id).toBe(launched.hostToken.playerId);
    expect(batchB.actor_id).toBe(guestPlayerId);
    expect(batchA.actor_id).not.toBe(batchB.actor_id);
    const [heat, end] = [batchA, batchB].sort(
      (a, b) => a.first_revision - b.first_revision,
    );
    assertContiguousBatch(heat, after.sequences);
    expect(heat.last_revision + 1).toBe(end.first_revision);
    expect(end.event_count).toBeGreaterThan(0);
    expect(end.last_revision - end.first_revision + 1).toBe(end.event_count);
    expect(after.eventCount - before.eventCount).toBe(
      heat.event_count + end.event_count,
    );
    const committed = (row: IReceiptRow) =>
      readBatchEvents(launched.match.matchId, row).map((event) => event.type);
    expect(committed(heat)).toEqual(
      expect.arrayContaining(['heat_dissipated', 'phase_changed']),
    );
    expect(committed(end)).toContain('phase_changed');
    for (const page of [hostPage, guestPage, spectatorPage]) {
      await expect(page.getByTestId('phase-name')).toHaveText('Initiative', {
        timeout: 30_000,
      });
      await expect(page.getByTestId(`unit-token-${hostUnitId}`)).toHaveCount(1);
      await expect(page.getByTestId(`unit-token-${guestUnitId}`)).toHaveCount(
        1,
      );
    }
  } finally {
    await deleteIdentities(request, identityIds).catch(() => undefined);
    await hostPage.context().close();
    await guestPage.context().close();
    await spectatorPage.context().close();
  }
});
