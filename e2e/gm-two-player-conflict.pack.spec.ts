/**
 * Conflict-message pack - E2E-77 (umbrella 22.3), roadmap unit U1d.
 *
 * E2E-77: WHEN a command rejects for stale revision, stale branch,
 * authorization, integrity, or rebuild THEN the UI SHALL identify the
 * actor-safe conflict class, base revision or branch, and recovery
 * action without leaking private data.
 *
 * ONE ROW, the reachable integrity class. Per variant the player-visible
 * IntentErrorToast (NetworkedGameSurface.overlays.tsx:230-253) is
 * asserted for the class code, the verbatim named recovery the product
 * actually renders (the toast reason — refuse() attaches recoveryAction
 * only on the STALE_BRANCH arm, so tactical-branch-recovery-action stays
 * absent), and leak safety against the live peer playerId, wire token
 * and session token. The harness COLLIDES and RESENDS real frames; it
 * never invents a refusal code.
 *
 * sequence-collision: collideNextDelivery forwards a real Event and a
 * twin at the same delivery sequence with a different event.id, the
 * condition client.ts:379-383 emits PROTOCOL_VIOLATION / sequence-collision.
 * retry: one accepted GoProne is resent unchanged. The journal keeps its
 * receipt, so the server only confirms it (matchIntentIdentity.ts),
 * writes no further event and shows no refusal.
 * intent-identity-conflict: the same intentId on a different order answers
 * INVALID_INTENT.
 *
 * NON-CLAIMS, measured, not faked. stale-branch: STALE_BRANCH is
 * unreachable for match streams (PK-rewind-branch-reader); this header,
 * the 22.3 PROGRESS note and the receipt say so. authorization / GM_ONLY:
 * AdvancePhaseIntentSchema (Protocol.ts:225-227) strips targetRevision
 * at the socket door (z.object default, documented at :383-384), so
 * namesRewindCut never sees a rewind-cut on the wire; RewindRequest is
 * the player-safe request and answers INVALID_INTENT /
 * accepted-for-gm-review, not GM_ONLY. rebuild / campaign stale head:
 * commands.ts:139-148 never forwards expectedRevision, so the HTTP
 * STALE_REVISION 409 cannot be produced; wire CAMPAIGN_STALE_HEAD is a
 * lost-race behind CampaignMatchHost.runExclusive with no in-paths
 * store interloper. PROJECTION_REBUILDING: no in-paths lever acquires a
 * correction lease.
 *
 * FINDING carried from U1c, reported not fixed: a launched match leaves
 * both surfaces at pending (SetReady answered by LobbyUpdated). This
 * row reloads once after launch.
 *
 * @tags @conflict-pack @E2E-77
 */

import { expect, test, type Page } from '@playwright/test';
import crypto from 'node:crypto';

import { openGmRewindControls } from './helpers/gmRewindControls';
import {
  advancePhase,
  deleteIdentities,
  launchOneVersusOne,
  openContextPage,
  pass,
  passActivation,
  passActivations,
} from './helpers/gmTwoPlayerMatchFlow';
import { unitIdOnSide } from './helpers/gmTwoPlayerRewind';
import { viewerHeadFromFrames } from './helpers/gmTwoPlayerViewerHead';
import { battleAdvance, openBattleDetails } from './helpers/sharedBattle';

const HOST_PASSWORD = 'ConflictPackHost123!';
const GUEST_PASSWORD = 'ConflictPackGuest123!';

const COLLISION_CODE = 'PROTOCOL_VIOLATION';
const COLLISION_WORDS =
  'The battle shown here no longer matches the server. Reload the page.';
const REUSED_ID_CODE = 'INVALID_INTENT';
const REUSED_ID_WORDS = 'That order is not possible now.';

type WireFrame = Record<string, unknown>;

interface IConflictIdentity {
  readonly matchId: string;
  readonly playerId: string;
  readonly token: string;
}

interface IConflictHarness {
  readonly identity: IConflictIdentity | null;
  /** Every frame the server sent on this page's match socket. */
  readonly received: readonly WireFrame[];
  send(frame: WireFrame): void;
  collideNextDelivery(): void;
}

test('E2E-77 reachable conflict messages are actionable and leak-safe @conflict-pack @E2E-77', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const captured: string[] = [];
  let identityIds: readonly string[] = [];
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const harness = await installConflictHarness(guestPage);
  try {
    const live = await launchOneVersusOne({
      browser,
      request,
      hostPage,
      guestPage,
      hostName: 'Conflict Host',
      guestName: 'Conflict Guest',
      hostPassword: HOST_PASSWORD,
      guestPassword: GUEST_PASSWORD,
    });
    identityIds = live.identityIds;

    // FN-u1c-pending-intent-never-settles. Reloading clears the lobby
    // SetReady that never settles, so the refusal below is this row's
    // Intent rather than that defect. BOTH surfaces must be back before
    // the first GoProne: sending while the host is still reconnecting
    // answers MATCH_PAUSED.
    await Promise.all([guestPage.reload(), hostPage.reload()]);
    await expect(hostPage.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 30_000,
    });
    await expect(guestPage.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 30_000,
    });
    await expect(hostPage.getByTestId('phase-name')).toContainText(
      /Movement/i,
      {
        timeout: 30_000,
      },
    );
    await expect(guestPage.getByTestId('phase-name')).toContainText(
      /Movement/i,
      { timeout: 30_000 },
    );
    await expect
      .poll(() => harness.identity, { timeout: 30_000 })
      .not.toBeNull();

    const identity = requiredIdentity(harness);
    const secrets = [
      live.hostToken.playerId,
      live.hostToken.token,
      identity.playerId,
      identity.token,
    ].filter((value) => value.length > 0);

    // Turn sequence v4: launch puts the host's unit first in Movement and
    // assertActiveUnit (gameSessionActivation.ts:20-28) refuses any other
    // unit with INVALID_INTENT. Pass the host's activation through the real
    // control so the guest's own unit is the active one; the first GoProne
    // is then a valid own command and the resend a genuine retry.
    const unitId = await unitIdOnSide(guestPage, 'opponent');
    expect(await passActivation(hostPage, guestPage)).toBe(hostPage);
    await expect(pass(guestPage)).toBeEnabled({ timeout: 15_000 });
    await expect(pass(hostPage)).toHaveCount(0);

    const intentId = `conflict-dup-${crypto.randomUUID()}`;
    const order = goProne(harness, unitId, intentId);
    harness.send(order);
    // A movement lock is public to the opponent in this no-fog match.
    // Wait for the active seat to give way to the phase lock before resending.
    await expect(pass(guestPage)).toHaveCount(0);
    await expect(battleAdvance(guestPage)).toBeVisible();
    await expect(
      guestPage.getByTestId('tactical-lifecycle-state'),
    ).toHaveAttribute('data-state', 'live');
    // A fresh order is answered by its events; only a retry is confirmed.
    expect(acknowledgements(harness, intentId)).toBe(0);
    const headAfterOrder = viewerHeadFromFrames(harness.received);
    harness.send(order);
    await expect.poll(() => acknowledgements(harness, intentId)).toBe(1);
    expect(viewerHeadFromFrames(harness.received)).toEqual(headAfterOrder);
    await expect(guestPage.getByTestId('intent-error-toast')).toHaveCount(0);

    harness.send({
      ...order,
      intent: { kind: 'GoProne', unitId: `${unitId}-other` },
    });
    await captureConflict(
      guestPage,
      secrets,
      captured,
      'integrity-reused-id',
      REUSED_ID_CODE,
      REUSED_ID_WORDS,
    );
    expect(viewerHeadFromFrames(harness.received)).toEqual(headAfterOrder);

    // Passes complete BEFORE the arm, so the collided delivery is the
    // phase-close batch rather than a pass event.
    await passActivations(hostPage, guestPage);
    harness.collideNextDelivery();
    await advancePhase(hostPage, guestPage);
    await captureConflict(
      guestPage,
      secrets,
      captured,
      'integrity-collision',
      COLLISION_CODE,
      COLLISION_WORDS,
    );

    expect(captured).toEqual(['integrity-reused-id', 'integrity-collision']);
    console.log(`[conflict-pack] captured=${captured.join(',')}`);
  } finally {
    await deleteIdentities(request, identityIds);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});

async function captureConflict(
  page: Page,
  secrets: readonly string[],
  captured: string[],
  className: string,
  code: string,
  words: string,
): Promise<void> {
  const toast = page.getByTestId('intent-error-toast');
  await expect(toast.locator(`[data-code="${code}"]`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(toast).toContainText(words);
  const text = (await toast.innerText()).trim();
  // Safety property, not a regex proxy (U1b M4).
  for (const secret of secrets) {
    expect(text.includes(secret)).toBe(false);
  }
  await expect(page.getByTestId('tactical-branch-recovery-action')).toHaveCount(
    0,
  );
  captured.push(className);
}

function requiredIdentity(harness: IConflictHarness): IConflictIdentity {
  if (harness.identity === null) {
    throw new Error('No envelope identity was observed on this page socket');
  }
  return harness.identity;
}

/** One order as the real client sends it, quoting the head it was given at. */
function goProne(
  harness: IConflictHarness,
  unitId: string,
  intentId: string,
): WireFrame {
  const identity = requiredIdentity(harness);
  return {
    kind: 'Intent',
    matchId: identity.matchId,
    ts: new Date().toISOString(),
    playerId: identity.playerId,
    intentId,
    expectedHead: viewerHeadFromFrames(harness.received),
    intent: { kind: 'GoProne', unitId },
  };
}

/** How often the server has confirmed a retry of one order on this socket. */
function acknowledgements(harness: IConflictHarness, intentId: string): number {
  return harness.received.filter(
    (frame) => frame.kind === 'IntentAck' && frame.intentId === intentId,
  ).length;
}

/**
 * Per-page transport harness. It RESENDS and COLLIDES real frames and
 * never invents a refusal code.
 */
async function installConflictHarness(page: Page): Promise<IConflictHarness> {
  let identity: IConflictIdentity | null = null;
  let sendToServer: ((text: string) => void) | null = null;
  let collide = false;
  let received: WireFrame[] = [];

  await page.routeWebSocket(
    (url) => url.pathname === '/api/multiplayer/socket',
    (route) => {
      const server = route.connectToServer();
      // A new socket numbers its deliveries afresh.
      received = [];
      sendToServer = (text) => server.send(text);
      route.onMessage((message) => {
        const frame = parseFrame(message);
        if (frame !== null && identity === null) {
          const matchId = stringField(frame, 'matchId');
          const playerId = stringField(frame, 'playerId');
          if (matchId !== null && playerId !== null) {
            identity = {
              matchId,
              playerId,
              token: stringField(frame, 'token') ?? '',
            };
          }
        }
        server.send(message);
      });
      server.onMessage((message) => {
        const frame = parseFrame(message);
        if (frame !== null) received.push(frame);
        if (
          collide &&
          frame !== null &&
          stringField(frame, 'kind') === 'Event'
        ) {
          collide = false;
          const twin = collidingFrame(frame);
          if (twin === null) {
            throw new Error('Delivered frame could not be collided');
          }
          route.send(message);
          route.send(twin);
          return;
        }
        route.send(message);
      });
    },
  );

  return {
    get identity() {
      return identity;
    },
    get received() {
      return received;
    },
    send: (frame) => {
      if (sendToServer === null) throw new Error('No server handle yet');
      sendToServer(JSON.stringify(frame));
    },
    collideNextDelivery: () => {
      collide = true;
    },
  };
}

function parseFrame(message: unknown): WireFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(message));
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as WireFrame)
    : null;
}

function collidingFrame(frame: WireFrame): string | null {
  const event = objectField(frame, 'event');
  const eventId = event === null ? null : stringField(event, 'id');
  return eventId === null
    ? null
    : JSON.stringify({
        ...frame,
        event: { ...event, id: `collision-${eventId}` },
      });
}

function stringField(frame: WireFrame, key: string): string | null {
  const value = frame[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function objectField(frame: WireFrame, key: string): WireFrame | null {
  const value = frame[key];
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as WireFrame)
    : null;
}

/**
 * Row 2, U7: E2E-77 authorization through the existing rewind-commit route.
 * The seated non-host uses its own credentials from the production login.
 * GM_ONLY's UI clause is NOT claimed: NetworkedGameSurface.tsx mounts the
 * rewind controls only for viewerRole === 'host-gm' and !spectator, and
 * NetworkedGameSurface.gmRewind.tsx mounts the dialog only while open.
 * The phrasing table's "Only the game master for this match can preview a
 * rewind." therefore has no non-host surface here. Assert the actual route
 * body, absent guest controls/dialog, and rendered guest text for leaks.
 * The row-1 header's wire GM_ONLY non-claim remains specific to that row;
 * this row sends no synthetic socket refusal and claims no other class.
 * No correction lease is acquired: exact body and forbidden-field checks
 * cover lease disclosure, but comparison against a live lease is not claimed.
 */
test('E2E-77 seated non-host rewind commit is refused and leak-safe @conflict-pack @E2E-77', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  let identityIds: readonly string[] = [];
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const hostHarness = await installConflictHarness(hostPage);
  // Observer only: collision and send levers remain disarmed in this row.
  const harness = await installConflictHarness(guestPage);
  const guestTokenResponse = guestPage.waitForResponse(
    (response) =>
      response.url().includes('/api/multiplayer/auth/token') &&
      response.request().method() === 'POST' &&
      response.status() === 200,
    { timeout: 30_000 },
  );
  try {
    const live = await launchOneVersusOne({
      browser,
      request,
      hostPage,
      guestPage,
      hostName: 'Authorization Host',
      guestName: 'Authorization Guest',
      hostPassword: HOST_PASSWORD,
      guestPassword: GUEST_PASSWORD,
    });
    identityIds = live.identityIds;
    const guestToken = (await (await guestTokenResponse).json()) as {
      readonly playerId: string;
      readonly token: string;
    };
    await expect.poll(() => harness.identity).not.toBeNull();
    const identity = requiredIdentity(harness);
    expect(identity.matchId).toBe(live.match.matchId);
    expect(guestToken.playerId).toBe(identity.playerId);
    expect(guestToken.playerId).not.toBe(live.hostToken.playerId);
    expect(guestToken.token.length).toBeGreaterThan(0);
    await openGmRewindControls(hostPage);
    await openBattleDetails(guestPage, 'Match Details');
    await expect(guestPage.getByTestId('networked-surface-side')).toBeVisible();
    await expect(
      hostPage.getByTestId('networked-gm-rewind-controls'),
    ).toBeVisible();
    await expect(
      guestPage.getByTestId('networked-gm-rewind-controls'),
    ).toHaveCount(0);

    const response = await guestPage
      .context()
      .request.post(`/api/matches/${live.match.matchId}/rewind-commit`, {
        headers: { Authorization: `Bearer ${guestToken.token}` },
        // Same baseline binding shape as useGmRewindProducers; authority
        // must refuse before validating the historical head or taking a lease.
        data: {
          targetRevision: 0,
          expectedBranchId: 'root',
          expectedRevision: 0,
          expectedDigest: '',
          expectedGeneration: 1,
        },
      });
    expect(response.status()).toBe(403);
    const body = await response.text();
    const answer = JSON.parse(body) as Record<string, unknown>;
    expect(answer.kind).toBe('refused');
    expect(answer.reason).toBe('gm-role-required');
    await expect(guestPage.getByTestId('gm-rewind-preview-dialog')).toHaveCount(
      0,
    );
    await expect(guestPage.getByTestId('gm-rewind-refusal')).toHaveCount(0);
    const rendered = await guestPage.locator('body').innerText();
    const cookies = [
      ...(await hostPage.context().cookies()),
      ...(await guestPage.context().cookies()),
    ];
    const secrets = [
      live.hostToken.playerId,
      live.hostToken.token,
      requiredIdentity(hostHarness).token,
      guestToken.playerId,
      guestToken.token,
      identity.token,
      ...cookies.map((cookie) => cookie.value),
    ].filter((value) => value.length > 0);
    for (const text of [body, rendered]) {
      for (const secret of secrets) {
        // Boolean assertion keeps any offending credential out of the report.
        expect(text.includes(secret)).toBe(false);
      }
      expect(
        /playerId|wireToken|sessionToken|leaseId|lease_id/i.test(text),
      ).toBe(false);
    }
    expect(answer).toEqual({
      kind: 'refused',
      reason: 'gm-role-required',
      detail: 'Only the owning GM can request GM intervention previews.',
    });
    console.log('[conflict-pack] captured=authorization-gm-role-required');
  } finally {
    await deleteIdentities(request, identityIds);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});
