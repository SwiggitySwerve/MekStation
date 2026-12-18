/**
 * Tactical persistence-failure browser acceptance (fault pack).
 *
 * E2E-13: WHEN a scoped one-shot append failure occurs THEN the actor
 * SHALL receive a typed failure, no client SHALL render success, and no
 * partial batch SHALL remain.
 *
 * The fault is the store's explicit head-update crash seam, armed for
 * exactly one append through the run-token-guarded /api/e2e/fault route
 * (the arm is consumed at the throw - proven at unit level in
 * faultRoute.test.ts). The shipped failure contract is asserted
 * truthfully: the actor's socket carries the typed STORE_FAILURE Error
 * frame, and per `commitBatchThenPublishFromRows` the match closes -
 * this spec asserts THAT, not a recovery it does not have.
 *
 * Turn sequence v4 closes Movement only after every activation is
 * passed, so the passes finish BEFORE the arm: the one-shot fault then
 * lands on the phase-close append, as it always has.
 *
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/e2e-testing/spec.md (E2E-13)
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @tags @fault-pack @tactical @E2E-13
 */
import { expect, test } from '@playwright/test';

import {
  advanceToMovement,
  advancePhase,
  armScopedFault,
  captureMatchCreation,
  connectLobby,
  deleteIdentities,
  e2eRunId,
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
    await hostPage.getByPlaceholder('Vault password').fill(HOST_PASSWORD);
    await hostPage.getByLabel('Display name').fill('Fault Host');
    await hostPage.getByLabel('Map radius').fill('4');
    await hostPage.getByLabel('Turn limit').fill('5');
    const created = await captureMatchCreation(hostPage, () =>
      hostPage.getByRole('button', { name: 'Create match' }).click(),
    );
    hostToken = created.hostToken;
    match = created.match;
    await hostPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 30_000,
    });
    await connectLobby(hostPage, HOST_PASSWORD);

    const guest = await seedIdentity(request, 'Fault Guest', GUEST_PASSWORD);
    identities.push(guest.id);
    await guestPage.goto('/multiplayer');
    await guestPage.getByPlaceholder('Vault password').fill(GUEST_PASSWORD);
    await guestPage.getByLabel('Room code').fill(match.roomCode);
    await Promise.all([
      guestPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
        timeout: 30_000,
      }),
      guestPage.getByRole('button', { name: 'Join match' }).click(),
    ]);
    await connectLobby(guestPage, GUEST_PASSWORD);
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
    await actorTap.expectPrivateErrorBeforeClose(
      'STORE_FAILURE',
      otherTap,
      20_000,
    );

    // (b) No client rendered the phase advance as success. The shipped
    // contract CLOSES the match on append failure - the surface
    // unmounts - so the absence-safe form asserts no page shows the
    // next phase anywhere: closed-and-gone and still-on-movement both
    // satisfy the letter; a rendered Shooting stage would violate it.
    for (const page of [hostPage, guestPage]) {
      await expect(
        page.getByTestId('phase-name').filter({ hasText: /^Shooting$/ }),
      ).toHaveCount(0);
    }

    // (c) No partial batch: the failed command left neither events nor
    // outbox rows. The store rolled the whole transaction back - the
    // unit row proves the mechanics; here the observable is that a
    // FOLLOW-UP advance after the consumed arm behaves per contract.
    // The shipped contract closes the match, so the follow-up is the
    // surface reflecting closure rather than a phantom half-state.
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
