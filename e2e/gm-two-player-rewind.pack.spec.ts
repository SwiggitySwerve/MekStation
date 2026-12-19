/**
 * Rewind pack (E2E-40 / 41 / 42 / 43 / 44 / 76).
 *
 * Strict expected failures until adopt-combat-journal-cutover-and-gm-rewind:
 * the combat stream is never journaled (finding #48), so preview/commit
 * answer 404 no-authoritative-history and STALE_BRANCH is unreachable.
 * Bare group name `rewind` stays free.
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
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @tags @rewind-pack @E2E-40 @E2E-41 @E2E-42 @E2E-43 @E2E-44 @E2E-76
 */

import { expect, test } from '@playwright/test';

import { openGmRewindControls } from './helpers/gmRewindControls';
import {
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
  rewindCas,
  storeCensus,
  tokenProjection,
  unitIdOnSide,
  withRewindMatch,
  type IMatchToken,
} from './helpers/gmTwoPlayerRewind';
import { plotHostedWalk } from './helpers/hostedMovementBudget';
import { openBattleDetails } from './helpers/sharedBattle';

const SPECTATOR_PASSWORD = 'RewindPackSpec123!';

test('E2E-40 combat rewind creates replacement branch @rewind-pack @E2E-40', async ({
  browser,
  request,
}) => {
  test.fail(
    true,
    'E2E-40 combat rewind creates replacement branch @until-journal-cutover',
  );
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const cas = await holdAfterMovementCheckpoint(
      match.hostPage,
      match.guestPage,
      match.matchId,
    );
    const committed = await previewThenCommit(
      request,
      match.matchId,
      match.hostToken.token,
      cas,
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
  });
});

test('E2E-41 stale branch command rejects @rewind-pack @E2E-41', async ({
  browser,
  request,
}) => {
  test.fail(true, 'E2E-41 stale branch command rejects @until-journal-cutover');
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const cas = await holdAfterMovementCheckpoint(
      match.hostPage,
      match.guestPage,
      match.matchId,
    );
    const committed = await previewThenCommit(
      request,
      match.matchId,
      match.hostToken.token,
      cas,
    );
    const unitId = await unitIdOnSide(match.hostPage, 'player');
    // Rewinding past the Hold restores the host's activation, so GoProne is
    // a legal own command and only the stale expected branch can refuse it.
    await expect(pass(match.hostPage)).toBeEnabled({ timeout: 20_000 });
    await expect(pass(match.guestPage)).toHaveCount(0);
    const eventsBefore = storeCensus(match.matchId).events;
    const intentId = `rewind-e2e41-${crypto.randomUUID()}`;
    match.hostTap.inject(
      intentFrame(
        match.matchId,
        match.hostToken.playerId,
        intentId,
        { kind: 'GoProne', unitId },
        { ...cas, expectedBranchId: committed.priorBranchId },
      ),
    );
    // WHAT: the refusal frame for this intent id. WHY: found after the
    // poll rather than assigned inside it, so the type stays narrow.
    const findRefusal = (): ReturnType<typeof parseError> =>
      match.hostTap.received
        .map((raw) => parseError(raw))
        .find((frame) => frame?.intentId === intentId) ?? null;
    await expect
      .poll(() => findRefusal() !== null, { timeout: 20_000 })
      .toBe(true);
    const refusal = findRefusal();
    expect(refusal?.code).toBe('STALE_BRANCH');
    expect(refusal?.branchId).toBe(committed.activatedBranchId);
    expect(refusal?.recoveryAction).toBe(RESYNC_ACTION);
    expect(storeCensus(match.matchId).events).toBe(eventsBefore);
  });
});

test('E2E-42 all contexts converge on new head @rewind-pack @E2E-42', async ({
  browser,
  request,
}) => {
  test.fail(
    true,
    'E2E-42 all contexts converge on new head @until-journal-cutover',
  );
  test.setTimeout(240_000);
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const spectatorPage = await openContextPage(browser);
  const guestTokenWait = guestPage.waitForResponse(
    (response) =>
      response.url().includes('/api/multiplayer/auth/token') &&
      response.request().method() === 'POST' &&
      response.status() === 200,
    { timeout: 30_000 },
  );
  let identityIds: string[] = [];
  try {
    const launched = await launchOneVersusOne({
      browser,
      request,
      hostPage,
      guestPage,
      hostName: 'Rewind Pack Host',
      guestName: 'Rewind Pack Guest',
      hostPassword: REWIND_HOST_PASSWORD,
      guestPassword: REWIND_GUEST_PASSWORD,
    });
    identityIds = [...launched.identityIds];
    const guestToken = (await (await guestTokenWait).json()) as IMatchToken;
    const spectator = await seedIdentity(
      request,
      'Rewind Pack Spectator',
      SPECTATOR_PASSWORD,
    );
    identityIds.push(spectator.id);
    const spectatorTokenWait = spectatorPage.waitForResponse(
      (response) =>
        response.url().includes('/api/multiplayer/auth/token') &&
        response.request().method() === 'POST' &&
        response.status() === 200,
      { timeout: 30_000 },
    );
    await spectatorPage.goto(`/multiplayer/spectate/${launched.match.matchId}`);
    await spectatorPage
      .getByPlaceholder('Vault password')
      .fill(SPECTATOR_PASSWORD);
    await spectatorPage.getByRole('button', { name: 'Watch match' }).click();
    await expect(
      spectatorPage.getByTestId('networked-game-surface'),
    ).toBeVisible({ timeout: 30_000 });
    const spectatorToken = (await (
      await spectatorTokenWait
    ).json()) as IMatchToken;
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
    for (const lineage of heads) {
      expect(lineage.effectiveHead?.branchId).toBe(committed.activatedBranchId);
      expect(lineage.effectiveHead?.revision).toBe(
        heads[0]?.effectiveHead?.revision,
      );
    }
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
  test.fail(true, 'E2E-43 fog restores after rewind @until-journal-cutover');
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
    await previewThenCommit(request, match.matchId, match.hostToken.token, {
      ...rewindCas(match.matchId),
      targetRevision: checkpointRevision,
    });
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
    expect(restoredGuest.position).toBe(checkpointGuest.position);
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
  test.fail(
    true,
    'E2E-44 offline player catches up after rewind @until-journal-cutover',
  );
  test.setTimeout(240_000);
  await withRewindMatch(browser, request, async (match) => {
    const cas = await holdAfterMovementCheckpoint(
      match.hostPage,
      match.guestPage,
      match.matchId,
    );
    const preview = await postRewind(
      request,
      match.matchId,
      match.hostToken.token,
      'rewind-preview',
      cas,
    );
    expect(preview.status(), await preview.text()).toBe(200);
    const commitStarted = postRewind(
      request,
      match.matchId,
      match.hostToken.token,
      'rewind-commit',
      cas,
    );
    await match.guestPage.reload({ waitUntil: 'domcontentloaded' });
    const commit = await commitStarted;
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
        () =>
          match.guestTap.received.some((raw) => {
            try {
              const parsed: unknown = JSON.parse(raw);
              if (typeof parsed !== 'object' || parsed === null) return false;
              const kind = (parsed as { kind?: unknown }).kind;
              return kind === 'ReplayEnd' || kind === 'MatchResumed';
            } catch {
              return false;
            }
          }),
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
    // The reconnected guest renders the live head: Movement, host acting.
    await expect(match.guestPage.getByTestId('phase-name')).toHaveText(
      'Movement',
      { timeout: 30_000 },
    );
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
    await openBattleDetails(match.guestPage, 'Match details');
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
      ),
      previewBtn.click(),
    ]);
    const dialog = match.hostPage.getByTestId('gm-rewind-preview-dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    // The UI reads the current journal head before it asks for a preview.
    // Exercise the controls and the refusal before marking the known gap.
    if (head.status() !== 200) {
      expect(head.status()).toBe(404);
      expect(await head.json()).toEqual({ error: 'no head' });
      await expect(dialog.getByTestId('gm-rewind-refusal')).toBeVisible();
      await expect(dialog.getByTestId('gm-rewind-confirm')).toHaveCount(0);
      expect(storeCensus(match.matchId).events).toBe(eventsBefore);
    }
    test.fail(
      true,
      'E2E-76 rewind confirmation prevents accidental invalidation @until-journal-cutover',
    );
    expect(head.status(), 'Rewind needs a journal head').toBe(200);
    const assertChrome = async (): Promise<void> => {
      await expect(
        match.hostPage.getByTestId('gm-rewind-preview-blast-radius'),
      ).toBeVisible();
      await expect(
        match.hostPage.getByTestId('gm-rewind-preview-actions'),
      ).toBeVisible();
      const confirm = match.hostPage.getByTestId('gm-rewind-confirm');
      const cancel = match.hostPage.getByTestId('gm-rewind-cancel');
      await expect(confirm).toBeVisible();
      await expect(cancel).toBeVisible();
      await expect(confirm).toBeFocused();
      await match.hostPage.keyboard.press('Tab');
      await expect(cancel).toBeFocused();
      await match.hostPage.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
    };
    await assertChrome();
    await match.hostPage.setViewportSize({ width: 375, height: 812 });
    await assertChrome();
    await match.hostPage.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(storeCensus(match.matchId).events).toBe(eventsBefore);
    await expect(previewBtn).toBeVisible();
    await expect(previewBtn).toBeEnabled();
  });
});
