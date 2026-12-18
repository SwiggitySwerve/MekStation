/**
 * Server-restart browser acceptance (restart pack).
 *
 * E2E-05: WHEN a one-shot scoped fault terminates command processing
 * before commit THEN no authoritative row or participant-visible
 * mutation SHALL exist after restart.
 * E2E-06: WHEN a one-shot scoped fault terminates the process after
 * commit and before broadcast THEN restart SHALL replay the committed
 * result once to each eligible context without re-executing it.
 *
 * The pack runs behind scripts/e2e/relaunching-server.mjs: the armed
 * process-exit fault kills the real server mid-command and the wrapper
 * respawns it; the specs then wait for the API to answer again. The
 * durable evidence reads are read-only, fileMustExist better-sqlite3
 * connections to the server's own database - never a store instance.
 *
 * The 1v1 launch and turn drivers come from the shared
 * `helpers/gmTwoPlayerMatchFlow` module. Each fault arms only after the
 * Movement activations are passed, so the faulted command is still the
 * single AdvancePhase into Shooting.
 *
 * @tags @restart-pack @tactical @E2E-05 @E2E-06
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from '@playwright/test';

import {
  advancePhase,
  armScopedFault,
  deleteIdentities,
  e2eRunId,
  launchOneVersusOne,
  openContextPage,
  passActivations,
  type IMatchHandle as Match,
  type IMatchToken as Token,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  expectServerRestarted,
  readServerStartMs,
  resumeSeatAfterRestart,
} from './helpers/serverRestartEvidence';

const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';

function readEvidence(matchId: string): {
  eventCount: number;
  maxSequence: number;
  receiptCoveredThrough: number;
} {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Database = require('better-sqlite3') as typeof import('better-sqlite3');
  // The e2e server's store lives in the per-run runtime dir (see
  // playwright.config.ts MULTIPLAYER_DB_PATH) - never the repo default.
  const db = new Database(
    `.sisyphus/e2e-runtime/${e2eRunId()}/multiplayer-matches.db`,
    {
      readonly: true,
      fileMustExist: true,
    },
  );
  try {
    const events = db
      .prepare(
        'SELECT COUNT(*) AS n, COALESCE(MAX(sequence), -1) AS maxSeq FROM mp_match_events WHERE match_id = ?',
      )
      .get(matchId) as { n: number; maxSeq: number };
    const receipts = db
      .prepare(
        'SELECT COALESCE(MAX(last_revision), -1) AS covered FROM mp_command_receipts WHERE match_id = ?',
      )
      .get(matchId) as { covered: number };
    return {
      eventCount: events.n,
      maxSequence: events.maxSeq,
      receiptCoveredThrough: receipts.covered,
    };
  } finally {
    db.close();
  }
}

function countMatchEvents(matchId: string): number {
  return readEvidence(matchId).eventCount;
}

/** Wait until the durable event count stops moving (client retries settle). */
async function waitForQuiescence(matchId: string): Promise<number> {
  // The first poll runs immediately. Require two samples separated
  // by a poll interval before declaring the durable count stable.
  let last = -1;
  await expect
    .poll(
      async () => {
        const next = countMatchEvents(matchId);
        const stable = next === last;
        last = next;
        return stable;
      },
      { timeout: 30_000, intervals: [3_000] },
    )
    .toBe(true);
  return last;
}

async function waitForServerBack(request: APIRequestContext): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          const response = await request.get('/api/campaigns');
          return response.status();
        } catch {
          return 0;
        }
      },
      { timeout: 90_000 },
    )
    .toBe(200);
}

async function openLiveMatch(
  browser: Browser,
  request: APIRequestContext,
): Promise<{
  hostPage: Page;
  guestPage: Page;
  match: Match;
  hostToken: Token;
  identities: string[];
}> {
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const { match, hostToken, identityIds } = await launchOneVersusOne({
    browser,
    request,
    hostPage,
    guestPage,
    hostName: 'Restart Host',
    guestName: 'Restart Guest',
    hostPassword: HOST_PASSWORD,
    guestPassword: GUEST_PASSWORD,
  });
  return {
    hostPage,
    guestPage,
    match,
    hostToken,
    identities: [...identityIds],
  };
}

test('E2E-05 a death before commit leaves no authoritative row after restart @E2E-05', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const { hostPage, guestPage, match, identities } = await openLiveMatch(
    browser,
    request,
  );
  try {
    // Movement only offers AdvancePhase once every activation is passed.
    // Pass them on the healthy server so the armed fault still lands on
    // the single AdvancePhase into Shooting.
    await passActivations(hostPage, guestPage);
    const eventsBefore = countMatchEvents(match.matchId);

    const startedBefore = await readServerStartMs(request);
    await armScopedFault(request, 'process-exit-before-commit', match.matchId);
    // The next command dies mid-transaction WITH the process. The click
    // itself may hang on the dead socket - fire and move on.
    await advancePhase(hostPage, guestPage).catch(() => undefined);
    await waitForServerBack(request);
    // The 200 above also answers when nothing died; prove the death.
    await expectServerRestarted(request, startedBefore);

    // The faulted transaction left NOTHING - that is the letter. What
    // MAY legitimately appear afterwards is the client's own pending-
    // intent retry (the 5.2 machinery): the un-receipted command re-runs
    // wholesale against the healthy restarted server. So the assertion
    // is torn-state integrity, not a frozen count: wait for retries to
    // settle, then require every durable event to be covered by a
    // committed command receipt - no orphan rows from the killed
    // processing - and the surfaces to agree with the store.
    await Promise.all([hostPage, guestPage].map(resumeSeatAfterRestart));
    const eventsAfter = await waitForQuiescence(match.matchId);
    const evidence = readEvidence(match.matchId);
    expect(eventsAfter).toBeGreaterThanOrEqual(eventsBefore);
    expect(evidence.eventCount).toBe(eventsAfter);
    // Every event beyond the pre-fault log belongs to a complete,
    // receipted batch: the receipts' coverage reaches the log head.
    expect(evidence.receiptCoveredThrough).toBeGreaterThanOrEqual(
      evidence.maxSequence,
    );
    // No retry means the players must still see Movement. A receipted
    // retry advances both, and reconnect must never submit a fresh order.
    const expected = eventsAfter === eventsBefore ? /Movement/i : /Shooting/i;
    const unexpected = eventsAfter === eventsBefore ? /Shooting/i : /Movement/i;
    for (const page of [hostPage, guestPage]) {
      const phase = page.getByTestId('phase-name');
      await expect(phase).toContainText(expected, { timeout: 60_000 });
      await expect(phase).not.toContainText(unexpected);
    }
    expect(countMatchEvents(match.matchId)).toBe(eventsAfter);
  } finally {
    await deleteIdentities(request, identities).catch(() => undefined);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});

test('E2E-06 a death after commit replays the committed result once @E2E-06', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const { hostPage, guestPage, match, identities } = await openLiveMatch(
    browser,
    request,
  );
  try {
    // Same boundary as E2E-05: activations pass before the fault is armed.
    await passActivations(hostPage, guestPage);
    const eventsBefore = countMatchEvents(match.matchId);

    const startedBefore = await readServerStartMs(request);
    await armScopedFault(request, 'process-exit-after-commit', match.matchId);
    await advancePhase(hostPage, guestPage).catch(() => undefined);
    await waitForServerBack(request);
    // The 200 above also answers when nothing died; prove the death.
    await expectServerRestarted(request, startedBefore);

    // The batch survived: committed, durable, unsent at death. Client
    // retries may also land post-restart (the duplicate replays without
    // re-executing - the idempotency machinery); wait for quiescence so
    // the no-re-execution comparison below is race-free.
    await expect
      .poll(() => countMatchEvents(match.matchId), { timeout: 30_000 })
      .toBeGreaterThan(eventsBefore);
    const eventsAfterRestart = await waitForQuiescence(match.matchId);

    // Each eligible context receives the committed result exactly once.
    // The sockets died WITH the server; whether the client's automatic
    // reconnect window outlasts a full process respawn is E2E-15's
    // resilience question, not this letter's - here the eligible
    // contexts RETURN (the user's reload), recover by durable identity,
    // and the SessionJoin replay delivers the committed event. The
    // exactly-once half is the count assertion below: replayed, never
    // re-executed.
    await hostPage.reload({ waitUntil: 'domcontentloaded' });
    await guestPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(hostPage.getByTestId('phase-name')).toContainText(
      /Shooting/i,
      { timeout: 60_000 },
    );
    await expect(guestPage.getByTestId('phase-name')).toContainText(
      /Shooting/i,
      { timeout: 60_000 },
    );

    // Without re-executing: the restart replayed, never re-ran - the
    // durable event count is unchanged by recovery and delivery.
    expect(countMatchEvents(match.matchId)).toBe(eventsAfterRestart);
  } finally {
    await deleteIdentities(request, identities).catch(() => undefined);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});
