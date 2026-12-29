/**
 * Rewind pack (E2E-40 / 41 / 42 / 43 / 44 / 76).
 *
 * Matches are recorded in the combat journal, so every rewind assertion
 * must pass.
 *
 * Turn sequence v4: launch leaves the host's unit active in Movement, so
 * host commands are legal own commands and a refusal is attributable to
 * the branch check alone. Launch's latest receipt covers both the order
 * and Movement phases, so head−1 would slice a batch: every commit here
 * targets an explicit command boundary (the recorded Movement checkpoint
 * before a real host Hold Position, or E2E-43's pre-walk checkpoint), and
 * the restored head hands the Movement activation back to the host. Movement is plotted and declared through the
 * real map, and the GM control is reached through the collapsed battle
 * menu.
 *
 * @tags @rewind-pack @E2E-40 @E2E-41 @E2E-42 @E2E-43 @E2E-44 @E2E-76
 */

import { expect, test } from '@playwright/test';

import { openGmRewindControls } from './helpers/gmRewindControls';
import {
  captureAuthToken,
  deleteIdentities,
  launchOneVersusOne,
  openContextPage,
  pass,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  REWIND_GUEST_PASSWORD,
  REWIND_HOST_PASSWORD,
  RESYNC_ACTION,
  holdAfterMovementCheckpoint,
  intentFrame,
  parseError,
  postRewind,
  previewThenCommit,
  readLineage,
  requireRewindHead,
  rewindCas,
  storeCensus,
  tokenProjection,
  unitIdOnSide,
  withRewindMatch,
} from './helpers/gmTwoPlayerRewind';
import { viewerHeadFromFrames } from './helpers/gmTwoPlayerViewerHead';
import { plotHostedWalk } from './helpers/hostedMovementBudget';
import {
  battleAdvance,
  openBattleDetails,
  showEventLogToggle,
} from './helpers/sharedBattle';

const SPECTATOR_PASSWORD = 'RewindPackSpec123!';

/** The host marks the opening replay with the viewer's stream generation and
 * delivery cursor. */
function expectOpeningViewerHead(
  head: ReturnType<typeof viewerHeadFromFrames>,
) {
  expect(head).toEqual({
    streamGeneration: expect.stringMatching(/^[0-9a-f]{32}$/),
    deliveryCursor: expect.any(Number),
  });
}

test('E2E-40 combat rewind creates replacement branch @rewind-pack @E2E-40', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    // The host always moves first. Only a guest who won initiative sent
    // the End Phase order choosing that seat before the checkpoint.
    const guestChoseOrder = match.guestTap.sent.some((raw) => {
      const frame = JSON.parse(raw) as {
        kind: string;
        intent?: { kind: string; firstMover?: string };
      };
      return (
        frame.kind === 'Intent' &&
        frame.intent?.kind === 'AdvancePhase' &&
        frame.intent.firstMover === 'player'
      );
    });
    const checkpoint = await holdAfterMovementCheckpoint(
      match.hostPage,
      match.guestPage,
      match.matchId,
    );
    const committed = await previewThenCommit(
      request,
      match.matchId,
      match.hostToken.token,
      checkpoint,
    );
    const lineage = await readLineage(
      request,
      match.matchId,
      match.hostToken.token,
    );
    expect(lineage.effectiveHead?.branchId).toBe(committed.activatedBranchId);
    expect(committed.activatedBranchId).not.toBe(committed.priorBranchId);
    expect(
      lineage.transitions.some(
        (row) =>
          row.fromBranchId === committed.priorBranchId &&
          row.toBranchId === committed.activatedBranchId,
      ),
    ).toBe(true);
    // The replacement head restores the host's Movement activation.
    await expect(match.hostPage.getByTestId('phase-name')).toHaveText(
      'Movement',
      { timeout: 30_000 },
    );
    await expect(pass(match.hostPage)).toBeEnabled({ timeout: 20_000 });
    await expect(pass(match.guestPage)).toHaveCount(0);
    // The other player reads it at once, and in the log after a reload.
    const { guestPage } = match;
    const notice = guestPage.getByTestId('intent-notice-toast');
    await expect(notice).toHaveText(
      'The game master went back to Round 1, Movement.',
    );
    await guestPage.reload();
    await (await showEventLogToggle(guestPage)).click();
    await expect(
      guestPage
        .getByTestId('event-log-content')
        .getByText('Back to Round 1, Movement (GM)', { exact: true }),
    ).toBeVisible();
    // The log retains the rewind without announcing it again. The guest's
    // earlier order survived the rewind and earns its own reload receipt.
    await expect(notice).toHaveText(
      guestChoseOrder ? ['Order accepted. End Phase'] : [],
    );
    await expect(guestPage.getByTestId('intent-error-toast')).toHaveCount(0);
  });
});

test('E2E-41 stale branch command rejects @rewind-pack @E2E-41', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const checkpoint = await holdAfterMovementCheckpoint(
      match.hostPage,
      match.guestPage,
      match.matchId,
    );
    // The head the host's own client would have named before the rewind,
    // read from what the server actually sent this socket.
    const priorHead = viewerHeadFromFrames(match.hostTap.received);
    const committed = await previewThenCommit(
      request,
      match.matchId,
      match.hostToken.token,
      checkpoint,
    );
    expectOpeningViewerHead(priorHead);
    // The host seat is replayed onto the replacement generation.
    await expect
      .poll(
        () => {
          const now = viewerHeadFromFrames(match.hostTap.received);
          return (
            now !== undefined &&
            now.streamGeneration !== priorHead?.streamGeneration
          );
        },
        { timeout: 30_000, message: 'host seat rejoined the replacement' },
      )
      .toBe(true);
    const unitId = await unitIdOnSide(match.hostPage, 'player');
    // Rewinding past the Hold restores the host's activation, so GoProne is
    // a legal own command and only the stale viewer head can refuse it.
    await expect(pass(match.hostPage)).toBeEnabled({ timeout: 20_000 });
    await expect(pass(match.guestPage)).toHaveCount(0);
    const eventsBefore = storeCensus(match.matchId).events;
    const guestReceived = match.guestTap.received.length;
    const intentId = `rewind-e2e41-${crypto.randomUUID()}`;
    match.hostTap.inject(
      intentFrame(
        match.matchId,
        match.hostToken.playerId,
        intentId,
        { kind: 'GoProne', unitId },
        priorHead,
      ),
    );
    // WHAT: the raw refusal frame for this intent id. WHY: found after the
    // poll rather than assigned inside it, so the type stays narrow.
    const findRefusal = (): string | undefined =>
      match.hostTap.received.find(
        (raw) => parseError(raw)?.intentId === intentId,
      );
    await expect
      .poll(() => findRefusal() !== undefined, { timeout: 20_000 })
      .toBe(true);
    const raw = findRefusal() ?? '';
    const refusal = parseError(raw);
    expect(refusal?.code).toBe('STALE_BRANCH');
    expect(refusal?.recoveryAction).toBe(RESYNC_ACTION);
    // Private: a socket refusal names no head, branch or authority count.
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual([
      'code',
      'intentId',
      'kind',
      'matchId',
      'reason',
      'recoveryAction',
      'ts',
    ]);
    for (const branchId of [
      committed.activatedBranchId,
      committed.priorBranchId,
    ]) {
      expect(raw.includes(branchId)).toBe(false);
    }
    expect(
      match.guestTap.received
        .slice(guestReceived)
        .some((frame) => frame.includes(intentId)),
    ).toBe(false);
    expect(storeCensus(match.matchId).events).toBe(eventsBefore);
  });
});

test('E2E-42 all contexts converge on new head @rewind-pack @E2E-42', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const spectatorPage = await openContextPage(browser);
  let identityIds: string[] = [];
  try {
    const launched = await launchOneVersusOne({
      request,
      hostPage,
      guestPage,
      hostName: 'Rewind Pack Host',
      guestName: 'Rewind Pack Guest',
      hostPassword: REWIND_HOST_PASSWORD,
      guestPassword: REWIND_GUEST_PASSWORD,
    });
    identityIds = [...launched.identityIds];
    const { guestToken } = launched;
    const spectator = await seedIdentity(
      request,
      'Rewind Pack Spectator',
      SPECTATOR_PASSWORD,
    );
    identityIds.push(spectator.id);
    await spectatorPage.goto(
      `/multiplayer/spectate/${launched.match.matchId}`,
      {
        timeout: 60_000,
        waitUntil: 'domcontentloaded',
      },
    );
    await spectatorPage.getByLabel('Vault Password').fill(SPECTATOR_PASSWORD);
    const { token: spectatorToken } = await captureAuthToken(
      spectatorPage,
      () => spectatorPage.getByRole('button', { name: 'Watch match' }).click(),
    );
    await expect(
      spectatorPage.getByTestId('networked-game-surface'),
    ).toBeVisible({ timeout: 30_000 });
    const committed = await previewThenCommit(
      request,
      launched.match.matchId,
      launched.hostToken.token,
      await holdAfterMovementCheckpoint(
        hostPage,
        guestPage,
        launched.match.matchId,
      ),
    );
    const heads = await Promise.all(
      [launched.hostToken.token, guestToken.token, spectatorToken.token].map(
        (token) => readLineage(request, launched.match.matchId, token),
      ),
    );
    // Only the host is told how many events the battle holds.
    heads.forEach((lineage, index) => {
      expect(lineage.effectiveHead?.branchId).toBe(committed.activatedBranchId);
      expect(lineage.effectiveHead?.revision).toEqual(
        index === 0 ? expect.any(Number) : undefined,
      );
    });
  } finally {
    await deleteIdentities(request, identityIds).catch(() => undefined);
    await hostPage.context().close();
    await guestPage.context().close();
    await spectatorPage.context().close();
  }
});

test('E2E-43 fog restores after rewind @rewind-pack @E2E-43', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const hostUnitId = await unitIdOnSide(match.hostPage, 'player');
    await expect(pass(match.hostPage)).toBeEnabled({ timeout: 20_000 });
    const checkpointGuest = await tokenProjection(match.guestPage, hostUnitId);
    const checkpointHost = await tokenProjection(match.hostPage, hostUnitId);
    const checkpointRevision = storeCensus(match.matchId).headRevision;
    // Plot and declare a real walk on the host's map (v4 movement), then
    // wait for the authority's broadcast to move the host token there.
    const destination = await plotHostedWalk(match.hostPage);
    const [, q, r] = /^hex-(-?\d+)-(-?\d+)$/.exec(destination) ?? [];
    const revealed = `${q},${r}`;
    expect(revealed).not.toBe(checkpointHost.position);
    await match.hostPage.getByTestId('movement-lock-in-btn').click();
    await expect
      .poll(
        async () =>
          (await tokenProjection(match.hostPage, hostUnitId)).position,
        { timeout: 20_000, message: 'declared move reached the host map' },
      )
      .toBe(revealed);
    expect(storeCensus(match.matchId).headRevision).toBeGreaterThan(
      checkpointRevision,
    );
    // Rewind to the pre-move checkpoint, not merely the last event.
    await previewThenCommit(
      request,
      match.matchId,
      match.hostToken.token,
      checkpointRevision,
    );
    await expect
      .poll(
        async () =>
          (await tokenProjection(match.guestPage, hostUnitId)).position,
        { timeout: 20_000, message: 'guest projection restored' },
      )
      .toBe(checkpointGuest.position);
    await expect
      .poll(
        async () =>
          (await tokenProjection(match.hostPage, hostUnitId)).position,
        { timeout: 20_000, message: 'host projection restored' },
      )
      .toBe(checkpointHost.position);
    const restoredHost = await tokenProjection(match.hostPage, hostUnitId);
    const restoredGuest = await tokenProjection(match.guestPage, hostUnitId);
    expect(restoredGuest.position).not.toBe(revealed);
    expect(restoredGuest.fogStatus).toBe(checkpointGuest.fogStatus);
    expect(restoredHost.fogStatus).toBe(checkpointHost.fogStatus);
    // The restored head hands the activation back to the host.
    await expect(pass(match.hostPage)).toBeEnabled({ timeout: 20_000 });
  });
});

test('E2E-44 offline player catches up after rewind @rewind-pack @E2E-44', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const checkpoint = await holdAfterMovementCheckpoint(
      match.hostPage,
      match.guestPage,
      match.matchId,
    );
    const cas = await rewindCas(
      request,
      match.matchId,
      match.hostToken.token,
      checkpoint,
    );
    const preview = await postRewind(
      request,
      match.matchId,
      match.hostToken.token,
      'rewind-preview',
      cas,
    );
    expect(preview.status(), await preview.text()).toBe(200);
    const previous = viewerHeadFromFrames(match.guestTap.received);
    expectOpeningViewerHead(previous);
    const { commit, reconnectOffset } = await match.guestTap.withReconnectHeld(
      async () => {
        await expect(
          match.hostPage.getByTestId('match-pause-overlay'),
        ).toBeVisible({ timeout: 30_000 });
        const receivedBeforeCommit = match.guestTap.received.length;
        const response = await postRewind(
          request,
          match.matchId,
          match.hostToken.token,
          'rewind-commit',
          cas,
        );
        // The disconnected guest cannot have received the live rewind push.
        expect(match.guestTap.received).toHaveLength(receivedBeforeCommit);
        return { commit: response, reconnectOffset: receivedBeforeCommit };
      },
    );
    expect(commit.status(), await commit.text()).toBe(200);
    const body = (await commit.json()) as {
      readonly kind?: string;
      readonly activatedBranchId?: string;
      readonly priorBranchId?: string;
    };
    expect(body.kind).toBe('committed');
    await expect(
      match.guestPage.getByTestId('networked-game-surface'),
    ).toBeVisible({ timeout: 60_000 });
    await expect
      .poll(
        () => {
          const received = match.guestTap.received.slice(reconnectOffset);
          const replacement = viewerHeadFromFrames(received);
          if (
            !replacement ||
            replacement.streamGeneration === previous?.streamGeneration
          )
            return false;
          const frames = received.map(
            (raw) =>
              JSON.parse(raw) as { kind: string; replacesStream?: boolean },
          );
          const start = frames.findIndex(
            (frame) => frame.kind === 'ReplayStart' && frame.replacesStream,
          );
          return (
            start >= 0 &&
            frames.slice(start + 1).some((frame) => frame.kind === 'ReplayEnd')
          );
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    const lineage = await readLineage(
      request,
      match.matchId,
      match.hostToken.token,
    );
    expect(lineage.effectiveHead?.branchId).toBe(body.activatedBranchId);
    expect(lineage.effectiveHead?.branchId).not.toBe(body.priorBranchId);
    // Movement stays the same, but the guest has gone from acting to
    // waiting. Check the restored board as well as the replay on the wire.
    await expect(match.guestPage.getByTestId('phase-name')).toHaveText(
      'Movement',
      { timeout: 30_000 },
    );
    const waiting = battleAdvance(match.guestPage);
    await expect(waiting).toBeVisible({ timeout: 30_000 });
    await expect(waiting).toHaveAccessibleName('Waiting for Rewind Pack Host');
    await expect(waiting).toBeDisabled();
    await expect(pass(match.hostPage)).toBeEnabled({ timeout: 20_000 });
    await expect(pass(match.guestPage)).toHaveCount(0);
  });
});

test('E2E-76 rewind confirmation prevents accidental invalidation @rewind-pack @E2E-76', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const eventsBefore = storeCensus(match.matchId).events;
    // The guest's opened battle menu never offers the GM control.
    await openBattleDetails(match.guestPage, 'Match Details');
    await expect(
      match.guestPage.getByTestId('networked-surface-side'),
    ).toBeVisible();
    await expect(
      match.guestPage.getByTestId('networked-gm-rewind-controls'),
    ).toHaveCount(0);
    const previewBtn = await openGmRewindControls(match.hostPage);
    await expect(previewBtn).toBeEnabled();
    const headPath =
      '/api/matches/' + encodeURIComponent(match.matchId) + '/head';
    const [head] = await Promise.all([
      match.hostPage.waitForResponse(
        (response) =>
          response.request().method() === 'GET' &&
          new URL(response.url()).pathname === headPath,
        { timeout: 60_000 },
      ),
      previewBtn.click(),
    ]);
    const dialog = match.hostPage.getByTestId('gm-rewind-preview-dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    // The UI reads the current journal head before it asks for a preview.
    await requireRewindHead(head);
    const assertChrome = async (): Promise<void> => {
      await expect(
        match.hostPage.getByTestId('gm-rewind-preview-blast-radius'),
      ).toBeVisible();
      await expect(
        match.hostPage.getByTestId('gm-rewind-preview-actions'),
      ).toBeVisible();
      const confirm = match.hostPage.getByTestId('gm-rewind-confirm');
      const cancel = match.hostPage.getByTestId('gm-rewind-cancel');
      const point = match.hostPage.getByTestId('gm-rewind-point');
      const impact = dialog.getByTestId('gm-rewind-preview-blast-radius');
      await expect(
        match.hostPage.getByTestId('networked-surface-side'),
      ).toBeHidden();
      await expect(match.hostPage.getByTestId('compact-menu')).toBeHidden();
      await expect(
        match.hostPage.getByTestId('compact-unit-controls'),
      ).toBeHidden();
      const viewport = match.hostPage.viewportSize()!;
      const panel = (await dialog.boundingBox())!;
      expect(panel.width * panel.height).toBeLessThanOrEqual(
        viewport.width * viewport.height * 0.3,
      );
      await expect(impact).toBeInViewport({ ratio: 1 });
      await expect(point).toBeInViewport({ ratio: 1 });
      const warning = (await impact.boundingBox())!;
      for (const control of [
        cancel,
        confirm,
        dialog.getByTestId('gm-rewind-private-reason'),
      ]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const bounds = (await control.boundingBox())!;
        expect(bounds.y).toBeGreaterThanOrEqual(warning.y + warning.height - 1);
        expect(bounds.height).toBeGreaterThanOrEqual(44);
      }
      const overlay = match.hostPage.getByTestId('gm-rewind-preview-overlay');
      await expect(overlay).toBeVisible();
      expect(await overlay.boundingBox()).toEqual({
        x: 0,
        y: 0,
        ...match.hostPage.viewportSize(),
      });
      await expect(confirm).toBeFocused();
      // A click outside the dialog cannot reach the map or cancel a preview.
      await overlay.click({ position: { x: 4, y: 4 } });
      await expect(dialog).toBeVisible();
      await expect(confirm).toBeVisible();
      await expect(cancel).toBeVisible();
      await expect(confirm).toBeFocused();
      await match.hostPage.keyboard.press('Tab');
      await expect(point).toBeFocused();
      await match.hostPage.keyboard.press('Tab');
      await expect(
        match.hostPage.getByTestId('gm-rewind-private-reason'),
      ).toBeFocused();
      await match.hostPage.keyboard.press('Tab');
      await expect(cancel).toBeFocused();
      await match.hostPage.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
    };
    await assertChrome();
    for (const [width, height] of [
      [375, 812],
      [320, 568],
      [568, 320],
    ]) {
      await match.hostPage.setViewportSize({ width, height });
      await assertChrome();
    }
    await match.hostPage.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(storeCensus(match.matchId).events).toBe(eventsBefore);
    await expect(previewBtn).toBeHidden();
    await expect(match.hostPage.getByTestId('compact-menu')).toBeFocused();
    await expect(await openGmRewindControls(match.hostPage)).toBeEnabled();
  });
});
