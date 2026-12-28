/**
 * Two people on one side of a hosted match. Each orders only their own
 * 'Mech, a forged order for the other's is refused, the host corrects a value,
 * and takes over for a player who dropped out until that player returns. When
 * nobody of a side is there, the battle waits longer than the old minute until
 * the others agree on the computer. In a match for two the host corrects a shot and a kick at a tank.
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { chooseBattleValue } from './helpers/battleChoices';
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
  advanceToMovement,
  completePhase,
  enabledOnce,
} from './helpers/gmTwoPlayerTurns';
import {
  battleAdvance,
  battlePanel,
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
const DUEL = [
  ['dana-atlas', 'atlas-as7-d', 'player', { q: 0, r: 1 }],
  ['cal-tank', 'vehicles:demolisher-ii-heavy-tank', 'opponent', { q: 0, r: 0 }],
] as const;

/** Dana hosts, with Bea on the same side and the computer beside Cal, or
 * plays Cal alone. */
async function createMatch(
  request: APIRequestContext,
  units: typeof UNITS | typeof DUEL = UNITS,
): Promise<string> {
  const auth = await request.post('/api/multiplayer/auth/token', {
    data: { password: PASSWORD },
  });
  expect(auth.status(), await auth.text()).toBe(200);
  const { token } = (await auth.json()) as { token: string };
  const created = await request.post('/api/multiplayer/matches', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      displayName: 'Dana',
      ...(units === UNITS
        ? { layout: '2v2', aiSlots: ['bravo-2'] }
        : { layout: '1v1' }),
      config: { mapRadius: 5, turnLimit: 5 },
      unitBootstrap: units.map(([unitId, unitRef, side, startHex]) => ({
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

async function checkInitiativeCover(page: Page) {
  const board = page.getByTestId('networked-map-viewport');
  await expect(board).toHaveAttribute('inert', '');
  const covered = await board.evaluate((map: HTMLElement) => {
    const card = map.querySelector('[aria-label="Initiative order"]')!;
    const { x, y, width, height } = card.getBoundingClientRect();
    // Include the inert board in hit testing for this synchronous read.
    map.inert = false;
    try {
      return !!document
        .elementFromPoint(x + width / 2, y + height / 2)
        ?.closest('[data-testid="match-pause-overlay"]');
    } finally {
      map.inert = true;
    }
  });
  expect(
    covered,
    `pause covers initiative at ${page.viewportSize()?.width}px`,
  ).toBe(true);
}

/** The same moment on a phone and on a desk. */
async function picture(
  page: Page,
  info: TestInfo,
  name: string,
  check?: (page: Page) => Promise<void>,
) {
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
    await check?.(page);
  }
}

test('each player commands their own unit and the host can take over', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(300_000);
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
    // The board is inert during a pause, but that alone does not stop the
    // initiative card from painting over the dialog. Check both screen sizes.
    const winner = (await goFirst(dana).isVisible()) ? dana : cal;
    await bea.goto('about:blank');
    const pause = winner.getByTestId('match-pause-overlay');
    await expect(pause).toBeVisible();
    await picture(winner, info, 'paused-initiative', checkInitiativeCover);
    await bea.goto(`/multiplayer/lobby/${room}`);
    await expect(pause).toHaveCount(0, { timeout: 20_000 });
    await expect(goFirst(winner)).toBeEnabled();
    if (await goFirst(dana).isVisible()) await goFirst(dana).click();
    else await defer(cal).click();

    // Dana's 'Mech is up: Dana can order it, Bea can only look.
    await expect(pass(dana)).toBeEnabled({ timeout: 20_000 });
    await expect(battleAdvance(bea)).toHaveAccessibleName('Waiting for Dana');
    await expect(pass(bea)).toHaveCount(0);
    // Only Dana is given the move: a wide board stands its speeds in the
    // panel, with no button to open them.
    await expect(dana.getByTestId('movement-step')).toHaveCount(1);
    await expect(bea.getByTestId('movement-step')).toHaveCount(0);
    await expect(bea.getByTestId('compact-orders')).toHaveCount(0);
    await expect(
      bea.locator(
        '[data-testid^="budget-option-"], [data-testid^="posture-action-"]',
      ),
    ).toHaveCount(0);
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
    await picture(dana, info, 'match-details');

    // Two teammates give up only together, and the other side reads nothing.
    await dana.getByRole('button', { name: 'Propose to Concede' }).click();
    await expect(dana.getByTestId('concede-button')).toBeHidden();
    await expect(
      dana.getByTestId('concede-button-confirm'),
    ).toHaveAccessibleName('Send Proposal');
    await picture(dana, info, 'propose-to-concede');
    await dana.getByTestId('concede-button-confirm').click();
    await expect(
      dana.getByText('You want to concede. Waiting for Bea’s vote.'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(bea.getByText('Dana wants to concede.')).toBeVisible();
    await expect(cal.getByText(/want(s)? to concede/)).toHaveCount(0);
    await picture(dana, info, 'proposed');
    await picture(bea, info, 'agree-or-decline');
    await bea.getByRole('button', { name: 'Decline' }).click();
    await expect(dana.getByText(/want(s)? to concede/)).toHaveCount(0, {
      timeout: 20_000,
    });
    await closeBattlePanel(dana);
    await openBattleDetails(dana, 'Match Details');

    // The host corrects a teammate's 'Mech, and the opponent reads it too.
    const fix = dana.getByTestId('networked-gm-correction');
    await dana.setViewportSize({ width: 390, height: 844 });
    await fix
      .getByRole('button', { name: 'Correct a Value', exact: true })
      .click();
    // The form comes into view and has the focus, without scrolling to it.
    await expect(fix.getByRole('group')).toBeFocused();
    await expect(fix.getByLabel('Armor', { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await expect(fix.getByTestId('gm-correction-apply')).toBeInViewport({
      ratio: 1,
    });
    await expect(fix.getByTestId('gm-correction-status')).toBeInViewport({
      ratio: 1,
    });
    await dana.screenshot({
      path: info.outputPath('correct-a-value-opened-390.png'),
    });
    await chooseBattleValue(
      fix.getByLabel('Unit', { exact: true }),
      'bea-locust',
    );
    await chooseBattleValue(
      fix.getByLabel('Location', { exact: true }),
      'left_arm',
    );
    await fix.getByLabel('Armor', { exact: true }).fill('2');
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

    // Bea drops out while their 'Mech is up. Only the teammate may take over.
    await bea.goto('about:blank');
    const takeOver = dana.getByRole('button', { name: 'Take Over For Bea' });
    await expect(dana.getByText('Bea lost the connection.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(takeOver).toHaveCount(0);
    await picture(dana, info, 'lost-connection');
    // A proposal made during grace stays open until someone acts, even
    // after Bea no longer has to agree. Dana can still withdraw it.
    const paused = dana.getByTestId('match-pause-overlay');
    await paused.getByRole('button', { name: 'Propose to Concede' }).click();
    await dana.getByTestId('concede-button-confirm').click();
    const withdraw = paused.getByRole('button', { name: 'Take Back' });
    await expect(withdraw).toBeVisible();
    await expect(takeOver).toBeVisible({ timeout: 40_000 });
    await expect(withdraw).toBeVisible();
    await expect(
      paused.getByRole('button', { name: 'Concede', exact: true }),
    ).toBeEnabled();
    await picture(dana, info, 'proposal-after-grace');
    await withdraw.click();
    await expect(withdraw).toHaveCount(0);
    await expect(cal.getByTestId('match-pause-overlay')).toBeVisible();
    await expect(cal.getByRole('button', { name: /For Bea/ })).toHaveCount(0);
    await picture(dana, info, 'take-over');
    await picture(cal, info, 'waiting-for-player');
    await takeOver.click();
    await expect(dana.getByTestId('unit-control-notice')).toContainText(
      'Bea is away. You now command',
    );
    await expect(pass(dana)).toBeEnabled();
    await expect(dana.getByText('Your command is awaiting')).toHaveCount(0);
    await picture(dana, info, 'taken-over');

    // Bea is back at once, but commands again from the next phase.
    await bea.goto(`/multiplayer/lobby/${room}`);
    await expect(bea.getByTestId('unit-control-notice')).toContainText(
      'You regain Locust next phase.',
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
    await expect(log).toContainText('player is away');
    await expect(log).toContainText('player is back', { timeout: 20_000 });
    await picture(dana, info, 'battle-log');
    await closeBattlePanel(dana);

    // Cal is alone on their side and stays away longer than a minute. Nobody
    // loses, and the two others have to agree on the computer.
    await cal.goto('about:blank');
    const left = Date.now();
    const wait = dana.getByTestId('match-pause-overlay');
    await expect(wait).toContainText('Waiting for Cal to come back.', {
      timeout: 20_000,
    });
    await picture(dana, info, 'nobody-loses');
    await expect
      .poll(() => Date.now() - left, { timeout: 90_000, intervals: [1000] })
      .toBeGreaterThan(65_000);
    await expect(wait).toBeVisible();
    const computer = { name: 'Let The Computer Play For Cal' };
    await wait.getByRole('button', computer).click();
    await expect(wait).toContainText('Waiting for Bea to agree.');
    const asked = bea.getByTestId('match-pause-overlay');
    await expect(asked).toContainText('Dana chose the computer.');
    await picture(dana, info, 'waiting-for-answer');
    await picture(bea, info, 'asked-to-agree');
    await asked
      .getByRole('button', { name: 'Agree to Computer Control for Cal' })
      .click();
    await expect(wait).toHaveCount(0, { timeout: 20_000 });
    const takeover = bea
      .getByTestId('unit-control-notice')
      .filter({ hasText: 'Cal is away. The computer now commands' });
    await expect(takeover).toBeAttached();
    // An unanswered order on this device takes priority over team news.
    if (!(await takeover.isVisible())) {
      await bea
        .getByRole('button', { name: /Show \d+ unread message/ })
        .click();
    }
    await expect(takeover).toBeVisible();
    const closeNews = bea.getByRole('button', { name: 'Close messages' });
    if (await closeNews.isVisible()) await closeNews.click();

    // Back on their page, Cal commands again from the next phase.
    await cal.goto(`/multiplayer/lobby/${room}`);
    const news = cal.getByTestId('unit-control-notice');
    await expect(news).toContainText('The computer commands', {
      timeout: 30_000,
    });
    await picture(cal, info, 'computer-stands-in');
    const passes = [pass(dana), pass(bea), battleAdvance(dana)];
    await expect
      .poll(
        async () => {
          if ((await news.innerText()).includes('Welcome back.')) return true;
          for (const button of passes)
            if (await enabledOnce(button)) {
              await button.click();
              break;
            }
          return false;
        },
        { timeout: 60_000, intervals: [500] },
      )
      .toBe(true);

    // Bea looks away without closing the page, and one press brings them back.
    // They can be asked once the battle waits for their order.
    // The other initiative choice also ends in "go first".
    const others = [
      goFirst(dana),
      goFirst(cal),
      pass(dana),
      pass(cal),
      battleAdvance(dana),
    ];
    await expect
      .poll(
        async () => {
          if (await enabledOnce(pass(bea))) return true;
          for (const button of others) {
            if (await enabledOnce(button)) {
              await button.click({ timeout: 2000 });
              break;
            }
          }
          return false;
        },
        { timeout: 60_000, intervals: [500] },
      )
      .toBe(true);
    await openBattleDetails(dana, 'Match Details');
    await dana.getByRole('button', { name: 'Check on Bea' }).click();
    // They are asked first, and are away after thirty seconds of silence.
    await expect(bea.getByRole('button', { name: 'I Am Here' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      dana.getByText('Waiting for Bea to respond.').first(),
    ).toBeVisible();
    await picture(bea, info, 'are-you-there');
    await expect(wait).toHaveCount(0);
    const back = bea.getByRole('button', { name: 'I Am Back' });
    await expect(back).toBeVisible({ timeout: 45_000 });
    await picture(bea, info, 'marked-as-away');
    await back.click();
    await expect(wait).toHaveCount(0, { timeout: 20_000 });
  } finally {
    await Promise.all([dana, bea, cal].map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});

/** One laser and one kick at a tank, or nothing when they end the battle. */
async function tankDuel(
  browser: Browser,
  request: APIRequestContext,
  ids: string[],
) {
  const [dana, cal] = await Promise.all(
    [0, 1].map(() => openContextPage(browser)),
  );
  const socket = tapErrorFrames(dana);
  await socket.install();
  const ended = () =>
    socket.received.some((frame) => frame.includes('game_ended'));
  try {
    let room = '';
    for (const [page, name, slotId] of [
      [dana, 'Dana', 'alpha-1'],
      [cal, 'Cal', 'bravo-1'],
    ] as const) {
      ids.push((await seedIdentity(request, name, PASSWORD)).id);
      room ||= await createMatch(request, DUEL);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/multiplayer/lobby/${room}`);
      await connectLobby(page, PASSWORD);
      await markReady(page, slotId);
    }
    await dana.getByRole('button', { name: /^launch match$/i }).click();
    await advanceToMovement(dana, cal);

    const joined = JSON.parse(socket.sent[0]) as {
      matchId: string;
      playerId: string;
    };
    // The host puts the tank in front of the Atlas, in the next hex.
    for (const [unitId, , , position] of DUEL) {
      const facing = unitId === 'dana-atlas' ? 0 : 3;
      const seen = socket.received.length;
      sendOrder({ tap: socket, ...joined }, crypto.randomUUID(), {
        kind: 'GmCorrection',
        correction: {
          family: 'position-facing',
          unitId,
          position,
          facing,
          secondaryFacing: facing,
        },
      });
      await expect
        .poll(() => socket.received.slice(seen).join(''))
        .toContain('gm_correction_applied');
    }
    await completePhase(dana, cal);
    const order = async (intent: Record<string, unknown>) => {
      await expect(pass(dana)).toBeEnabled({ timeout: 20_000 });
      const seen = socket.received.length;
      sendOrder({ tap: socket, ...joined }, crypto.randomUUID(), {
        ...intent,
        attackerId: 'dana-atlas',
        targetId: 'cal-tank',
      });
      await expect
        .poll(() => socket.received.slice(seen).join(''))
        .toContain('attack_declared');
    };
    // One laser and one kick. The dice fall as they may.
    await order({
      kind: 'Attack',
      weaponIds: ['atlas-as7-d-medium-laser-1'],
    });
    await completePhase(dana, cal);
    await order({
      kind: 'Physical',
      attackType: 'kick',
      limb: 'leftLeg',
    });
    await completePhase(dana, cal);
    if (!ended()) {
      expect(socket.frames).toEqual([]);
      return { dana, cal, socket };
    }
  } catch (error) {
    if (!ended()) throw error;
  }
  await Promise.all([dana, cal].map((page) => page.context().close()));
  return undefined;
}

test('the host corrects a shot and a kick at a tank, and the guest still has both after a reload', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const ids: string[] = [];
  // The dice can kill the tank's crew, which ends the battle before the kick.
  // Then the two start another match.
  let match: Awaited<ReturnType<typeof tankDuel>>;
  try {
    for (let tries = 0; !match && tries < 3; tries++)
      match = await tankDuel(browser, request, ids);
    if (!match) throw new Error('The tank was lost in three matches running.');
    const { dana, cal, socket } = match;
    const tank = async () => {
      await cal.getByTestId('unit-token-cal-tank').click();
      await expect(battlePanel(cal)).toBeVisible();
      const text = await battlePanel(cal).innerText();
      await closeBattlePanel(cal);
      return text;
    };
    const asRolled = await tank();

    // The host turns each of the two around.
    await openBattleDetails(dana, 'Match Details');
    const fix = dana.getByTestId('networked-gm-correction');
    await fix
      .getByRole('button', { name: 'Correct a Value', exact: true })
      .click();
    await chooseBattleValue(fix.getByLabel('Correction', { exact: true }), {
      label: 'Attack',
    });
    const attacks = fix.getByLabel('Attack', { exact: true });
    await attacks.click();
    const choices = fix.getByRole('group', { name: 'Attack choices' });
    await expect(choices.getByRole('button')).toHaveText([
      /kick/i,
      /Medium Laser/,
    ]);
    await attacks.click();
    for (const made of ['Medium Laser', 'kick']) {
      await attacks.click();
      await choices.getByRole('button').filter({ hasText: made }).click();
      const result = fix.getByLabel('Result', { exact: true });
      const hit = (await result.getAttribute('value')) === 'hit';
      await chooseBattleValue(result, hit ? 'miss' : 'hit');
      // Neither attack does 7, so the two rulings never cancel out.
      if (!hit) {
        await chooseBattleValue(fix.getByLabel('Location', { exact: true }), {
          label: 'Front',
        });
        await fix.getByLabel('Points Lost', { exact: true }).fill('7');
      }
      await expect(fix.getByTestId('gm-attack-changes')).toContainText('→');
      await picture(dana, info, 'correct-' + made.replace(' ', '-'));
      await fix.getByTestId('gm-correction-apply').click();
      await expect(fix.getByTestId('gm-correction-status')).toHaveText(
        'Corrected. Every player sees the new value.',
      );
    }

    const rulings = async () => {
      await cal.getByTestId('compact-menu').click();
      await cal.getByTestId('event-log-toggle').click();
      const rows = cal
        .getByTestId('event-log-content')
        .getByRole('listitem')
        .filter({ hasText: /(Medium Laser|Kick) \(GM\)/ });
      await expect(rows).toHaveCount(2, { timeout: 20_000 });
      const text = await rows.allInnerTexts();
      await closeBattlePanel(cal);
      return text;
    };
    const told = await rulings();
    await expect.poll(tank).not.toBe(asRolled);
    const corrected = await tank();
    await cal.reload();
    await expect(cal.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    expect(await rulings()).toEqual(told);
    await expect.poll(tank).toBe(corrected);
    await picture(cal, info, 'guest-reloaded');
    expect(socket.frames).toEqual([]);
  } finally {
    if (match)
      await Promise.all(
        [match.dana, match.cal].map((page) => page.context().close()),
      );
    await deleteIdentities(request, ids);
  }
});
