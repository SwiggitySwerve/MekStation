/**
 * Two people on one side of a hosted match. Each orders only their own
 * 'Mech, a forged order for the other's is refused, the host corrects a value,
 * and takes over for a player who dropped out until that player returns.
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from '@playwright/test';

import {
  connectLobby,
  defer,
  deleteIdentities,
  goFirst,
  markReady,
  openContextPage,
  pass,
  seedIdentity,
  tapErrorFrames,
} from './helpers/gmTwoPlayerMatchFlow';
import { sendOrder } from './helpers/gmTwoPlayerOrders';
import {
  battleAdvance,
  closeBattlePanel,
  openBattleDetails,
} from './helpers/sharedBattle';

const PASSWORD = 'OwnMechPassword123!';
const UNITS = [
  ['dana-atlas', 'atlas-as7-d', 'player', { q: -2, r: 0 }],
  ['bea-locust', 'locust-lct-1v', 'player', { q: -2, r: 1 }],
  ['cal-marauder', 'marauder-mad-3r', 'opponent', { q: 2, r: 0 }],
  ['computer-atlas', 'atlas-as7-d', 'opponent', { q: 2, r: -1 }],
] as const;

/** Dana hosts, with Bea on the same side and the computer beside Cal. */
async function createMatch(request: APIRequestContext): Promise<string> {
  const auth = await request.post('/api/multiplayer/auth/token', {
    data: { password: PASSWORD },
  });
  expect(auth.status(), await auth.text()).toBe(200);
  const { token } = (await auth.json()) as { token: string };
  const created = await request.post('/api/multiplayer/matches', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      displayName: 'Dana',
      layout: '2v2',
      aiSlots: ['bravo-2'],
      config: { mapRadius: 5, turnLimit: 5 },
      unitBootstrap: UNITS.map(([unitId, unitRef, side, startHex]) => ({
        unitId,
        unitRef,
        side,
        startHex,
        pilotRef: `${unitId}-pilot`,
        gunnery: 4,
        piloting: 5,
      })),
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { roomCode: string }).roomCode;
}

/** The same moment on a phone and on a desk. */
async function picture(page: Page, info: TestInfo, name: string) {
  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await expect(page.locator('[data-battle-root]')).toBeVisible();
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}-${size.width}.png`),
    });
  }
}

test('each player commands their own unit and the host can take over', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const ids: string[] = [];
  const [dana, bea, cal] = await Promise.all(
    [0, 1, 2].map(() => openContextPage(browser)),
  );
  const beaSocket = tapErrorFrames(bea);
  await beaSocket.install();
  try {
    let room = '';
    // The newest identity is the active one, so each player connects before
    // the next is made. The lobby seats them in this order.
    for (const [page, name, slotId] of [
      [dana, 'Dana', 'alpha-1'],
      [bea, 'Bea', 'alpha-2'],
      [cal, 'Cal', 'bravo-1'],
    ] as const) {
      ids.push((await seedIdentity(request, name, PASSWORD)).id);
      room ||= await createMatch(request);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/multiplayer/lobby/${room}`);
      await connectLobby(page, PASSWORD);
      await markReady(page, slotId);
    }
    await dana.getByRole('button', { name: /^launch match$/i }).click();
    await battleAdvance(dana).click({ timeout: 30_000 });

    // The winner's side chooses; the players' side goes first either way.
    await expect
      .poll(
        async () =>
          (await goFirst(dana).isVisible()) || (await defer(cal).isVisible()),
      )
      .toBe(true);
    if (await goFirst(dana).isVisible()) await goFirst(dana).click();
    else await defer(cal).click();

    // Dana's 'Mech is up: Dana can order it, Bea can only look.
    await expect(pass(dana)).toBeEnabled({ timeout: 20_000 });
    await expect(battleAdvance(bea)).toHaveAccessibleName('Waiting for Dana');
    await expect(pass(bea)).toHaveCount(0);
    await expect(bea.getByTestId('compact-orders')).toHaveCount(0);
    await expect(bea.locator('#networked-action-refusal')).toContainText(
      'Dana commands the active unit.',
    );
    await picture(bea, info, 'teammate-turn');
    await picture(dana, info, 'own-turn');

    // The same order sent past the screen is refused by the server.
    const joined = JSON.parse(beaSocket.sent[0]) as {
      matchId: string;
      playerId: string;
    };
    sendOrder({ tap: beaSocket, ...joined }, 'forged-pass', {
      kind: 'Pass',
      unitId: 'dana-atlas',
    });
    await expect
      .poll(() => beaSocket.frames)
      .toContainEqual(
        expect.objectContaining({
          code: 'INVALID_INTENT',
          intentId: 'forged-pass',
        }),
      );
    await expect(pass(dana)).toBeEnabled();

    // Looking at the teammate's 'Mech names who commands it.
    await dana.getByTestId('unit-token-bea-locust').click();
    await expect(dana.getByText('Bea commands this unit.')).toBeVisible();
    await picture(dana, info, 'look-at-teammate');
    await closeBattlePanel(dana);
    await openBattleDetails(dana, 'Match Details');
    await expect(dana.getByTestId('concede-button')).toBeDisabled();
    await picture(dana, info, 'match-details');

    // The host corrects a teammate's 'Mech, and the opponent reads it too.
    const fix = dana.getByTestId('networked-gm-correction');
    await fix.getByRole('button', { name: 'Correct a Value' }).click();
    await fix.getByLabel('Unit', { exact: true }).selectOption('bea-locust');
    await fix.getByLabel('Location').selectOption('left_arm');
    await fix.getByLabel('Armor').fill('2');
    await picture(dana, info, 'correct-a-value');
    await fix.getByTestId('gm-correction-apply').click();
    await expect(fix.getByTestId('gm-correction-status')).toHaveText(
      'Corrected. Every player sees the new value.',
    );
    await cal.getByTestId('compact-menu').click();
    await cal.getByTestId('event-log-toggle').click();
    await expect(cal.getByTestId('event-log-content')).toContainText(
      /Left Arm: armor 2, structure \d+ \(GM\)/,
    );
    await closeBattlePanel(cal);
    await closeBattlePanel(dana);

    await pass(dana).click();
    await expect(pass(cal)).toBeEnabled({ timeout: 20_000 });
    await pass(cal).click();
    await expect(pass(bea)).toBeEnabled({ timeout: 20_000 });
    await expect(pass(dana)).toHaveCount(0);

    // Bea drops out while their 'Mech is up. Only the host may take over.
    await bea.goto('about:blank');
    const takeOver = dana.getByRole('button', { name: 'Take Over For Bea' });
    await expect(takeOver).toBeVisible({ timeout: 20_000 });
    await expect(cal.getByTestId('match-pause-overlay')).toBeVisible();
    await expect(cal.getByRole('button', { name: /For Bea/ })).toHaveCount(0);
    await picture(dana, info, 'take-over');
    await picture(cal, info, 'waiting-for-player');
    await takeOver.click();
    await expect(dana.getByTestId('unit-control-notice')).toContainText(
      'Bea lost connection. You now command',
    );
    await expect(pass(dana)).toBeEnabled();
    await picture(dana, info, 'taken-over');

    // Bea is back at once, but commands again from the next phase.
    await bea.goto(`/multiplayer/lobby/${room}`);
    await expect(bea.getByTestId('unit-control-notice')).toContainText(
      'You take over again at the start of the next phase.',
      { timeout: 30_000 },
    );
    await expect(pass(bea)).toHaveCount(0);
    await picture(bea, info, 'back-before-phase');
    await pass(dana).click();
    await expect(battleAdvance(dana)).toBeEnabled({ timeout: 20_000 });
    await battleAdvance(dana).click();
    await expect(bea.getByTestId('unit-control-notice')).toContainText(
      'Welcome back. You command',
      { timeout: 20_000 },
    );
    await picture(bea, info, 'back-in-command');
    await dana.getByTestId('compact-menu').click();
    await dana.getByTestId('event-log-toggle').click();
    // Rows wait for the computer's move to finish on the map.
    const log = dana.getByTestId('event-log-content');
    await expect(log).toContainText('player lost connection');
    await expect(log).toContainText('player is back', { timeout: 20_000 });
    await picture(dana, info, 'battle-log');
  } finally {
    await Promise.all([dana, bea, cal].map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});
