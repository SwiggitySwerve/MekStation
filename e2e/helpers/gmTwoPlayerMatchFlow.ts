/**
 * The front-door 1v1 match flow the GM/two-player packs drive.
 *
 * Everything here goes through production surfaces: vault unlock, match
 * creation, room-code join, ready-up, launch, phase advance. No store
 * injection, no hand-seeded rows. The only test-only routes touched are
 * the run-token-guarded `/api/e2e/*` seams, which answer 404 unless the
 * dev server was launched by Playwright with a matching per-run token.
 */

import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
} from '@playwright/test';

import { createMatch } from './createMatch';
import {
  captureAuthToken,
  captureMatchCreation,
  type IMatchHandle,
  type IMatchToken,
} from './gmTwoPlayerMatchFlow.responses';

export {
  captureAuthToken,
  captureMatchCreation,
  type IMatchHandle,
  type IMatchToken,
} from './gmTwoPlayerMatchFlow.responses';

import { advanceToMovement } from './gmTwoPlayerTurns';

export {
  advancePhase,
  advanceToHeat,
  advanceToMovement,
  completePhase,
  defer,
  deferToOtherSeat,
  goFirst,
  pass,
  passActivation,
  passActivations,
} from './gmTwoPlayerTurns';

export const RUN_ID_HEADER = 'x-playwright-e2e-run-id';

export interface IMatchIdentity {
  readonly id: string;
  readonly displayName: string;
}

/** The per-run Playwright token, or a loud failure naming the gap. */
export function e2eRunId(): string {
  const value = process.env.PLAYWRIGHT_E2E_RUN_ID;
  if (!value) {
    throw new Error('PLAYWRIGHT_E2E_RUN_ID missing from Playwright config');
  }
  return value;
}

/** Seed one vault identity through the guarded e2e route. */
export async function seedIdentity(
  request: APIRequestContext,
  displayName: string,
  password: string,
): Promise<IMatchIdentity> {
  const response = await request.post('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: e2eRunId() },
    data: { displayName, password },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as IMatchIdentity;
}

/** Remove seeded identities. A no-op on an empty list, never a 400. */
export async function deleteIdentities(
  request: APIRequestContext,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  const response = await request.delete('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: e2eRunId() },
    data: { ids },
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** A page in its own browser context, so storage never bleeds between roles. */
export async function openContextPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

/** Someone who opens the lobby's address: sign in there and wait for the token exchange. */
export async function connectLobby(
  page: Page,
  password: string,
): Promise<IMatchToken> {
  await expect(
    page.getByRole('button', { name: 'Connect to Lobby' }),
  ).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Vault Password').fill(password);
  const { token } = await captureAuthToken(page, () =>
    page.getByRole('button', { name: 'Connect to lobby' }).click(),
  );
  return token;
}

/** Ready one slot and wait for the row to reflect it. */
export async function markReady(page: Page, slotId: string): Promise<void> {
  const row = page.locator(`[data-slot-id="${slotId}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(row.getByText('Ready', { exact: true })).toBeVisible({
    timeout: 15_000,
  });
}

/** Ready both slots, launch, and wait for the battle on both pages. */
export async function launchHomeBattle(host: Page, game: Page) {
  await markReady(host, 'alpha-1');
  await markReady(game, 'bravo-1');
  await host.getByRole('button', { name: 'Launch match' }).click();
  for (const page of [host, game])
    await expect(page.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 60_000,
    });
}

/**
 * Drive a real 1v1 to the Movement phase and return the handles.
 *
 * The whole arc through production UI: host creates, guest joins by room
 * code, both ready, host launches, initiative is rolled and the winner
 * puts `first` (the host unless told otherwise) first, landing both sides
 * on Movement with that seat's activation live. Packs that need a live
 * match with a live socket start here.
 */
export async function launchOneVersusOne(input: {
  readonly request: APIRequestContext;
  readonly hostPage: Page;
  readonly guestPage: Page;
  readonly hostName: string;
  readonly guestName: string;
  readonly hostPassword: string;
  readonly guestPassword: string;
  /** Optional catalog choices by seat, as shown on the Create Match page. */
  readonly units?: Readonly<Record<string, string>>;
  /**
   * Create-form turn limit. Default 5 matches the other packs; E2E-14
   * passes 50 because a 5-turn match ends before unacked can reach 64.
   */
  readonly turnLimit?: string;
  /** The privacy suite also exercises movement beyond the default radius. */
  readonly mapRadius?: number;
  /**
   * The seat the initiative winner puts first. Default `host`, which every
   * existing caller relies on; `guest` lets a pack have the guest act while
   * the host's activation is still pending.
   */
  readonly first?: 'host' | 'guest';
}): Promise<{
  readonly match: IMatchHandle;
  readonly hostToken: IMatchToken;
  readonly guestToken: IMatchToken;
  readonly identityIds: readonly string[];
}> {
  const { request, hostPage, guestPage } = input;
  const identityIds: string[] = [];

  try {
    const host = await seedIdentity(
      request,
      input.hostName,
      input.hostPassword,
    );
    identityIds.push(host.id);
    await hostPage.goto('/multiplayer', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await hostPage.getByLabel('Vault Password').fill(input.hostPassword);
    await hostPage.getByLabel('Display name').fill(input.hostName);
    await hostPage.getByLabel('Map radius').fill(String(input.mapRadius ?? 4));
    await hostPage.getByLabel('Turn limit').fill(input.turnLimit ?? '5');
    const { hostToken, match } = await captureMatchCreation(hostPage, () =>
      createMatch(hostPage, input.units),
    );
    await hostPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 30_000,
    });

    const guest = await seedIdentity(
      request,
      input.guestName,
      input.guestPassword,
    );
    identityIds.push(guest.id);
    await guestPage.goto('/multiplayer', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await guestPage.getByLabel('Vault Password').fill(input.guestPassword);
    await guestPage.getByLabel('Room code').fill(match.roomCode);
    // Joining signs the guest in; the lobby does not ask again.
    const { token: guestToken } = await captureAuthToken(guestPage, () =>
      guestPage.getByRole('button', { name: 'Join match' }).click(),
    );
    await guestPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 30_000,
    });
    await launchHomeBattle(hostPage, guestPage);
    // `advanceToMovement` puts its FIRST page first and waits on its Pass.
    if (input.first === 'guest') await advanceToMovement(guestPage, hostPage);
    else await advanceToMovement(hostPage, guestPage);

    return { match, hostToken, guestToken, identityIds };
  } catch (error) {
    // A failed launch has no return value for the caller to clean up.
    await deleteIdentities(request, identityIds).catch(() => undefined);
    throw error;
  }
}

/**
 * Record frames in both directions without rewriting them. Tests can
 * explicitly inject a frame or disconnect the transport between actions.
 */
export function tapErrorFrames(page: Page): {
  readonly frames: readonly {
    code?: string;
    reason?: string;
    intentId?: string;
  }[];
  readonly sent: readonly string[];
  /** Every server->client frame, verbatim, for exactly-once counting. */
  readonly received: readonly string[];
  /** Terminal match Close observed, after any preceding Error on this socket. */
  readonly matchClosed: boolean;
  /** This player alone was told of the failure, and the battle is still open. */
  readonly expectPrivateError: (
    code: string,
    other: {
      readonly frames: readonly unknown[];
      readonly matchClosed: boolean;
    },
  ) => Promise<void>;
  readonly install: () => Promise<void>;
  /** Drop the socket and hold the client's next handshake until work finishes. */
  readonly withReconnectHeld: <T>(work: () => Promise<T>) => Promise<T>;
  /**
   * Send one raw client->server frame on the page's own socket.
   *
   * The injection happens HERE, in the route handler's Node context,
   * holding the same server handle the page's frames go through - not
   * from a script inside the page. A spec that opened its own socket
   * would be attacking a connection the product never made, and would
   * prove nothing about the client's.
   */
  readonly inject: (frame: unknown) => void;
} {
  const frames: { code?: string; reason?: string; intentId?: string }[] = [];
  const sent: string[] = [];
  const received: string[] = [];
  let matchClosed = false;
  let reconnectGate: { waiting: boolean; released: Promise<void> } | undefined;
  let dropSocket: (() => void) | undefined;
  let serverHandle: { send: (message: string) => void } | null = null;
  return {
    frames,
    sent,
    received,
    async withReconnectHeld(work) {
      if (dropSocket === undefined)
        throw new Error('No match socket to disconnect');
      if (reconnectGate) throw new Error('Reconnect already held');
      // Closing each new route would exhaust the lobby's two retries while
      // the GM is working. Hold one real connection in CONNECTING instead.
      const release = Promise.withResolvers<void>();
      const gate = { waiting: false, released: release.promise };
      reconnectGate = gate;
      try {
        dropSocket();
        await expect.poll(() => gate.waiting, { timeout: 30_000 }).toBe(true);
        return await work();
      } finally {
        reconnectGate = undefined;
        release.resolve();
      }
    },
    get matchClosed() {
      return matchClosed;
    },
    expectPrivateError: async (code, other) => {
      await expect.poll(() => frames.length, { timeout: 25_000 }).toBe(1);
      expect(frames).toEqual([
        expect.objectContaining({ code, intentId: expect.any(String) }),
      ]);
      expect(other.frames).toEqual([]);
      expect([matchClosed, other.matchClosed]).toEqual([false, false]);
    },
    inject: (frame: unknown) => {
      if (!serverHandle) {
        throw new Error('inject called before the socket route was taken');
      }
      serverHandle.send(JSON.stringify(frame));
    },
    install: () =>
      page.routeWebSocket(
        (url) => url.pathname === '/api/multiplayer/socket',
        async (route) => {
          if (reconnectGate) {
            reconnectGate.waiting = true;
            await reconnectGate.released;
          }
          const server = route.connectToServer();
          serverHandle = server;
          dropSocket = () => {
            void server.close();
          };
          route.onMessage((message) => {
            // Client->server frames are recorded verbatim so a replay
            // row can resend exactly what the product sent, rather than
            // a spec's reconstruction of it.
            sent.push(String(message));
            server.send(message);
          });
          server.onMessage((message) => {
            received.push(String(message));
            try {
              const frame = JSON.parse(String(message)) as {
                kind?: string;
                code?: string;
                reason?: string;
                intentId?: string;
              };
              if (frame.kind === 'Error') {
                frames.push({
                  code: frame.code,
                  reason: frame.reason,
                  intentId: frame.intentId,
                });
              }
              if (frame.kind === 'Close') matchClosed = true;
            } catch {
              // Non-JSON frames pass through unrecorded.
            }
            route.send(message);
          });
        },
      ),
  };
}

/** WHAT: token id on an absolute side. WHY: host force is player, guest is opponent. */
export async function unitIdOnSide(
  page: Page,
  side: 'player' | 'opponent',
  missingMessage = `No rendered token on side ${side}`,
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
    if (testId.startsWith('unit-token-')) {
      return testId.slice('unit-token-'.length);
    }
  }
  throw new Error(missingMessage);
}

/**
 * The host's own unit id on the rendered board.
 *
 * Ending a phase needs both players (finding #88), so a partition
 * scenario cannot AdvancePhase while the guest is offline. GoProne is
 * the unilateral command the host can still commit, and it needs this
 * id. `side player` is the viewer's own tokens — on the host page that
 * is the host-owned unit.
 */
export async function hostOwnedUnitId(page: Page): Promise<string> {
  return unitIdOnSide(page, 'player', 'No host-owned unit token on the board');
}

/** Make the server let go of a running match everybody has left. */
export async function releaseUnattendedMatch(
  request: APIRequestContext,
  matchId: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const response = await request.post(
        `/api/e2e/release-match?matchId=${matchId}`,
        { headers: { [RUN_ID_HEADER]: e2eRunId() } },
      );
      expect(response.status(), await response.text()).toBe(200);
      return ((await response.json()) as { inMemory: boolean }).inMemory;
    })
    .toBe(false);
}

/** Arm one scoped, one-shot fault through the guarded route. */
export async function armScopedFault(
  request: APIRequestContext,
  kind: string,
  matchId: string,
): Promise<void> {
  const armed = await request.post('/api/e2e/fault', {
    headers: { [RUN_ID_HEADER]: e2eRunId() },
    // `matchId` is REQUIRED since the lever gained session scope
    // (finding #72): an arm that names no session is refused 400.
    data: { kind, mode: 'once', matchId },
  });
  expect(armed.status(), await armed.text()).toBe(200);
}
