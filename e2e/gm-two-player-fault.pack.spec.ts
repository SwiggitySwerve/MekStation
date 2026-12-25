/**
 * Tactical persistence-failure browser acceptance (fault pack).
 *
 * E2E-13: WHEN a scoped one-shot append failure occurs THEN the actor
 * SHALL receive a typed failure and no client SHALL render success.
 * This spec reads no durable rows: that no partial batch remains is
 * checked by E2E-63 in gm-two-player-failure.pack.spec.ts, which arms
 * the same `append-head-update` fault and compares event and outbox
 * rows.
 *
 * The fault is the store's explicit head-update crash seam, armed for
 * exactly one append through the run-token-guarded /api/e2e/fault route
 * (the arm is consumed at the throw - proven at unit level in
 * faultRoute.test.ts). The actor's socket carries the typed
 * STORE_FAILURE Error frame, the peer's does not, and the same order
 * given again then moves both players to the next phase.
 *
 * Turn sequence v4 closes Movement only after every activation is
 * passed, so the passes finish BEFORE the arm: the one-shot fault then
 * lands on the phase-close append, as it always has.
 *
 * @tags @fault-pack @tactical @E2E-13
 */
import { expect, test } from '@playwright/test';

import { createMatch } from './helpers/createMatch';
import {
  advanceToMovement,
  advancePhase,
  armScopedFault,
  captureMatchCreation,
  deleteIdentities,
  markReady,
  openContextPage,
  passActivations,
  seedIdentity,
  tapErrorFrames,
  type IMatchHandle,
  type IMatchToken,
} from './helpers/gmTwoPlayerMatchFlow';

const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';
type Match = IMatchHandle;
type Token = IMatchToken;

test('E2E-13 a one-shot append failure is truthful end to end @E2E-13', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const identities: string[] = [];
  let match: Match | null = null;
  let hostToken: Token | null = null;
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);

  // Either player may own the next phase control. Observe both sockets
  // so the refusal can be checked on the actual sender's connection.
  const hostTap = tapErrorFrames(hostPage);
  const guestTap = tapErrorFrames(guestPage);
  await hostTap.install();
  await guestTap.install();

  try {
    const host = await seedIdentity(request, 'Fault Host', HOST_PASSWORD);
    identities.push(host.id);
    await hostPage.goto('/multiplayer');
    await hostPage.getByLabel('Vault Password').fill(HOST_PASSWORD);
    await hostPage.getByLabel('Display name').fill('Fault Host');
    await hostPage.getByLabel('Map radius').fill('4');
    await hostPage.getByLabel('Turn limit').fill('5');
    const created = await captureMatchCreation(hostPage, () =>
      createMatch(hostPage),
    );
    hostToken = created.hostToken;
    match = created.match;
    await hostPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 30_000,
    });

    const guest = await seedIdentity(request, 'Fault Guest', GUEST_PASSWORD);
    identities.push(guest.id);
    await guestPage.goto('/multiplayer');
    await guestPage.getByLabel('Vault Password').fill(GUEST_PASSWORD);
    await guestPage.getByLabel('Room code').fill(match.roomCode);
    await Promise.all([
      guestPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
        timeout: 30_000,
      }),
      guestPage.getByRole('button', { name: 'Join match' }).click(),
    ]);
    await markReady(hostPage, 'alpha-1');
    await markReady(guestPage, 'bravo-1');
    await hostPage.getByRole('button', { name: 'Launch match' }).click();
    await expect(hostPage.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 30_000,
    });
    await expect(guestPage.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 30_000,
    });
    await advanceToMovement(hostPage, guestPage);
    await passActivations(hostPage, guestPage);

    // Arm exactly ONE append failure through the guarded route.
    await armScopedFault(request, 'append-head-update', match.matchId);

    // The actor locks Movement; that phase-close append dies in the store.
    const actorPage = await advancePhase(hostPage, guestPage);
    const actorTap = actorPage === hostPage ? hostTap : guestTap;
    const otherTap = actorPage === hostPage ? guestTap : hostTap;

    // (a) The actor received a typed failure; (a') the peer received none.
    await actorTap.expectPrivateError('STORE_FAILURE', otherTap);

    // (b) No client rendered the phase advance as success.
    for (const page of [hostPage, guestPage]) {
      await expect(page.getByTestId('phase-name')).toHaveText('Movement');
    }

    // (c) The battle goes on: the same order given again takes both players
    // to the next phase, and the peer never heard of the failure.
    await advancePhase(hostPage, guestPage);
    for (const page of [hostPage, guestPage]) {
      await expect(page.getByTestId('phase-name')).toHaveText('Shooting', {
        timeout: 20_000,
      });
    }
    await actorTap.expectPrivateError('STORE_FAILURE', otherTap);
  } finally {
    if (match && hostToken) {
      await request.delete(`/api/multiplayer/matches/${match.matchId}`, {
        headers: { Authorization: `Bearer ${hostToken.token}` },
      });
    }
    await deleteIdentities(request, identities);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});
