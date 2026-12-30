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
import { expectNoOverlap } from './helpers/layout';
import { clearBoardPercent, expectClearBoard } from './helpers/mobileBattle';
import {
  battleAdvance,
  battlePanel,
  battlePhase,
  closeBattlePanel,
  expectQuestionInset,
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
const RESTORE = [
  ['dana-piranha', 'piranha-2', 'player', { q: 0, r: 1 }],
  ['cal-annihilator', 'annihilator-anh-1e', 'opponent', { q: 0, r: 0 }],
] as const;

/** Dana hosts, with Bea on the same side and the computer beside Cal, or
 * plays Cal alone. */
async function createMatch(
  request: APIRequestContext,
  units: typeof UNITS | typeof DUEL | typeof RESTORE = UNITS,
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
        gunnery: units === RESTORE ? 1 : 4,
        piloting: units === RESTORE ? 1 : 5,
      })),
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { roomCode: string }).roomCode;
}

const smallPhones = [
  { width: 320, height: 568 },
  { width: 568, height: 320 },
] as const;
const pausePhones = [...smallPhones, { width: 390, height: 844 }];

async function checkPausedBoard(page: Page) {
  const board = page.getByTestId('networked-map-viewport');
  await expect(board).toHaveAttribute('inert', '');
  await expect(board.getByTestId('compact-controls')).toBeHidden();
  await expect(board.locator('[data-map-toolbar]:visible')).toHaveCount(0);
  await expect(page.getByTestId('match-pause-overlay')).toBeInViewport({
    ratio: 1,
  });
}

async function checkInitiativeCover(page: Page) {
  await checkPausedBoard(page);
  const board = page.getByTestId('networked-map-viewport');
  await expect(board.locator('[aria-label="Initiative order"]')).toBeHidden();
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
  checkPhones?: readonly { width: number; height: number }[],
) {
  const desktop = { width: 1440, height: 900 };
  const phones = checkPhones ?? [{ width: 390, height: 844 }];
  for (const size of [...phones, desktop]) {
    await page.setViewportSize(size);
    await expect(page.locator('[data-battle-root]')).toBeVisible();
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}-${size.width}.png`),
    });
    await check?.(page);
    if (checkPhones && size !== desktop) await expectClearBoard(page, name);
  }
}

function pauseOptions(page: Page) {
  return page
    .getByTestId('match-pause-overlay')
    .getByRole('button', { name: 'Pause Options' });
}

/** One heading and one decision, with a separate line for a closed network.
 * A vote may also need to name the voter and the outstanding agreement. */
async function pausePicture(
  page: Page,
  info: TestInfo,
  name: string,
  check: (page: Page) => Promise<void> = checkPausedBoard,
) {
  const pause = page.getByTestId('match-pause-overlay');
  const toggle = pauseOptions(page);
  const leave = pause.getByRole('link', { name: 'Back to Multiplayer' });
  await picture(
    page,
    info,
    name,
    async (page) => {
      await check(page);
      const width = page.viewportSize()!.width;
      const height = await pause.evaluate(
        (el) => el.getBoundingClientRect().height,
      );
      const limit =
        name === 'waiting-for-answer'
          ? 164
          : name === 'asked-to-agree'
            ? 140
            : 120;
      expect(height, name + ' at ' + width).toBeLessThanOrEqual(limit);
      expect(
        await pause
          .locator('[data-battle-scroll]')
          .evaluate((el) => el.scrollHeight - el.clientHeight),
        name + ' at ' + width,
      ).toBe(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(leave).toBeHidden();
      await expect(pause.locator('[data-wheel-rim]')).toBeHidden();
      await expect(pause.getByTestId('home-door-control')).toBeHidden();
      if (name === 'take-over' || name === 'proposal-after-grace') {
        await expect(pause.getByText('Home Network Closed')).toBeVisible();
        const prompt = pause
          .getByText('Bea is away', { exact: true })
          .locator('..');
        await expect(prompt).toContainText('Choose a substitute');
        await expect(prompt).toBeVisible();
        expect(
          await prompt.evaluate(
            (el) =>
              el.getBoundingClientRect().height /
              parseFloat(getComputedStyle(el).lineHeight),
          ),
        ).toBeLessThanOrEqual(2);
      }
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(leave).toBeVisible();
      const reopen = pause.getByRole('button', { name: 'Let Friends Back In' });
      const vote = pause.getByTestId('concession-notice');
      if (name === 'proposal-after-grace') {
        await expect(vote).toBeInViewport({ ratio: 1 });
        await expect(pause.getByText('Bea is away')).toBeInViewport({
          ratio: 1,
        });
        await expect(reopen.locator('..')).toBeInViewport({ ratio: 1 });
      } else if (await reopen.isVisible())
        await expect(reopen).toBeInViewport({ ratio: 1 });
      // The shared rim trims the opening view after ResizeObserver runs.
      const clipped = () =>
        pause.locator('[data-battle-scroll]').evaluate((body) => {
          const view = body.getBoundingClientRect();
          return Array.from(body.querySelectorAll('button, a, summary, select'))
            .filter((item) => {
              const box = item.getBoundingClientRect();
              return (
                box.height > 0 &&
                box.top < view.bottom - 0.5 &&
                box.bottom > view.bottom + 0.5
              );
            })
            .map((item) => item.getAttribute('aria-label') ?? item.textContent);
        });
      await expect
        .poll(clipped, { message: name + ' at ' + width })
        .toEqual([]);
      const pinnedGap = await pause.evaluate((window) => {
        const decision = window.querySelector('[data-pause-decision] button');
        const toggle = window.querySelector('button[data-pause-options]')!;
        return (
          decision &&
          decision.getBoundingClientRect().top -
            toggle.getBoundingClientRect().bottom
        );
      });
      if (pinnedGap !== null)
        expect.soft(pinnedGap, name + ' at ' + width).toBeGreaterThanOrEqual(4);
      await page.screenshot({
        animations: 'disabled',
        path: info.outputPath(name + '-options-' + width + '.png'),
      });
      if (width < 1440) await expectClearBoard(page, name + ' options');
      // Follow the actual tab order through any network controls and the
      // concession action to the exit, including for a player marked away.
      const concede = pause.getByRole('button', { name: /Concede/ });
      let reached = false;
      for (let tab = 0; tab < 10; tab++) {
        await page.keyboard.press('Tab');
        const focused = pause.locator(':focus');
        if (await reopen.and(focused).count())
          await expect(reopen).toBeInViewport({ ratio: 1 });
        if (await leave.and(focused).count()) break;
        if (await concede.and(focused).count()) {
          reached = true;
          await expect(concede).toBeInViewport({ ratio: 1 });
        }
      }
      expect(reached).toBe(true);
      await expect(leave).toBeFocused();
      await expect(leave).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(leave).toBeHidden();
      expect(
        await pause.evaluate((el) => el.getBoundingClientRect().height),
      ).toBe(height);
    },
    pausePhones,
  );
}

async function launchTeamMatch(
  request: APIRequestContext,
  ids: string[],
  dana: Page,
  bea: Page,
  cal: Page,
): Promise<string> {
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
  return room;
}

test('unanimous team concession ends the match only after the last vote is confirmed', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const ids: string[] = [];
  const seats = await Promise.all(
    [0, 1, 2].map(() => openContextPage(browser)),
  );
  const [dana, bea, cal] = seats;
  const phones = pausePhones;
  try {
    await launchTeamMatch(request, ids, dana, bea, cal);
    for (const page of seats) {
      await expect(page.getByTestId('networked-game-surface')).toBeVisible({
        timeout: 30_000,
      });
    }
    await openBattleDetails(dana, 'Match Details');
    await dana.getByRole('button', { name: 'Propose to Concede' }).click();
    await dana.getByRole('button', { name: 'Send Proposal' }).click();
    const pending = dana.getByTestId('concession-notice');
    await expect(pending).toContainText('Waiting for Bea’s vote.', {
      timeout: 20_000,
    });

    // Bea answers from the round bar without opening Match Details.
    const vote = bea.getByTestId('concession-notice');
    await expect(vote).toContainText('Dana wants to concede.');
    const agree = vote.getByRole('button', { name: 'Agree to Concede' });
    await picture(
      bea,
      info,
      'team-vote',
      async () => {
        await expect(agree).toBeInViewport({ ratio: 1 });
        await expect(
          vote.getByRole('button', { name: 'Decline' }),
        ).toBeInViewport({ ratio: 1 });
      },
      phones,
    );
    await agree.click();
    const review = vote.getByRole('group', { name: 'Agree to Concede?' });
    const cancel = review.getByRole('button', { name: 'Cancel' });
    const confirm = review.getByRole('button', { name: 'Confirm Vote' });
    await expect(review).toHaveAccessibleDescription(
      'If all teammates agree, your side loses at once.',
    );
    await expect(cancel).toBeFocused();
    await picture(
      bea,
      info,
      'team-vote-confirm',
      async () => {
        await expect(review).toBeInViewport({ ratio: 1 });
        await expectQuestionInset(review);
        await expect(cancel).toBeInViewport({ ratio: 1 });
        await expect(confirm).toBeInViewport({ ratio: 1 });
      },
      phones,
    );
    await cancel.click();
    await expect(agree).toBeFocused();
    await expect(pending).toBeVisible();
    await expect(cal.getByTestId('concession-notice')).toHaveCount(0);
    await expect(cal.getByText(/wants? to concede/)).toHaveCount(0);
    for (const page of seats) {
      await expect(page.getByTestId('match-result')).toHaveCount(0);
    }

    await bea.setViewportSize(phones[0]);
    await agree.click();
    await confirm.click();
    for (const page of seats) {
      const status = battlePhase(page);
      await expect(status.getByTestId('phase-name')).toHaveText(
        page === cal ? 'You won' : 'You lost',
        { timeout: 20_000 },
      );
      await expect(status).toHaveAttribute('title', 'Bravo wins');
      await expect(status.locator('[data-icon-name="trophy"]')).toHaveCount(
        page === cal ? 1 : 0,
      );
      await expect(status.locator('[data-icon-name="defeat"]')).toHaveCount(
        page === cal ? 0 : 1,
      );
      const result = page.getByTestId('match-result');
      await expect(result).toBeVisible();
      await expect(result).toContainText(
        page === cal ? 'Opponent conceded' : 'You conceded',
      );
      await expect(page.getByTestId('concession-notice')).toHaveCount(0);
      await expect(battleAdvance(page)).toHaveCount(0);
      await expect(pass(page)).toHaveCount(0);
      await expect(page.getByTestId('compact-orders')).toHaveCount(0);
    }
    await picture(bea, info, 'team-conceded', undefined, phones);
  } finally {
    await Promise.all(seats.map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});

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
    const room = await launchTeamMatch(request, ids, dana, bea, cal);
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
    await pausePicture(winner, info, 'paused-initiative', checkInitiativeCover);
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
    // Nothing is to be said yet: the line takes no room until it has words.
    await expect(fix.getByTestId('gm-correction-status')).toBeEmpty();
    await dana.screenshot({
      path: info.outputPath('correct-a-value-opened-390.png'),
    });
    // The adjustment is in the browser's top layer. Both the preceding
    // field and Back must still take their own tap while it is open.
    const backToDetails = fix.getByRole('button', {
      name: 'Back to Match Details',
    });
    const phone = dana.locator('[data-phone-battle]');
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [568, 320],
      [320, 480],
      [480, 320],
      [360, 640],
      [640, 360],
      [844, 390],
    ]) {
      await dana.setViewportSize({ width, height });
      const armor = fix.getByTestId('gm-adjust-armor');
      const structure = fix.getByTestId('gm-adjust-structure');
      await expect(armor).toBeInViewport({ ratio: 1 });
      await expect(structure).toBeInViewport({ ratio: 1 });
      const before = await phone.evaluate(clearBoardPercent);
      await armor.click();
      const stepper = fix.getByRole('group', { name: 'Adjust Armor' });
      await expect(stepper).toBeInViewport({ ratio: 1 });
      await expectNoOverlap(
        [
          { label: 'Back', locator: backToDetails },
          { label: 'Armor', locator: armor },
          { label: 'Adjust Armor', locator: stepper },
        ],
        'Correct a Value at ' + width,
      );
      await expectClearBoard(dana, 'Adjust Armor');
      expect(await phone.evaluate(clearBoardPercent)).toBeLessThan(before);
      await backToDetails.click({ trial: true });
      await structure.click();
      await expect(stepper).toBeHidden();
      await expect(
        fix.getByRole('group', { name: 'Adjust Structure' }),
      ).toBeInViewport({ ratio: 1 });
      await expectClearBoard(dana, 'Adjust Structure');
      await armor.click({ trial: true });
      await structure.click();
    }
    await dana.setViewportSize({ width: 390, height: 844 });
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
    await expect(fix.getByTestId('gm-correction-status')).toBeInViewport({
      ratio: 1,
    });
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
    await expect(dana.getByText('Bea is away')).toBeVisible({
      timeout: 20_000,
    });
    await expect(takeOver).toHaveCount(0);
    await pausePicture(dana, info, 'lost-connection', async (page) => {
      await checkPausedBoard(page);
      await expect(
        page.getByText('Choose a substitute after 20 s'),
      ).toBeInViewport({ ratio: 1 });
    });
    // A proposal made during grace stays open until someone acts, even
    // after Bea no longer has to agree. Dana can still withdraw it.
    const paused = dana.getByTestId('match-pause-overlay');
    await pauseOptions(dana).click();
    await paused.getByRole('button', { name: 'Propose to Concede' }).click();
    await dana.getByTestId('concede-button-confirm').click();
    const withdraw = paused.getByRole('button', { name: 'Take Back' });
    await expect(withdraw).toBeVisible();
    await pauseOptions(dana).click();
    await expect(takeOver).toBeVisible({ timeout: 40_000 });
    await pauseOptions(dana).click();
    await expect(withdraw).toBeVisible();
    await expect(
      paused.getByRole('button', { name: 'Concede', exact: true }),
    ).toBeEnabled();
    await pauseOptions(dana).click();
    await pausePicture(dana, info, 'proposal-after-grace');
    await pauseOptions(dana).click();
    await withdraw.click();
    await expect(withdraw).toHaveCount(0);
    await pauseOptions(dana).click();
    await expect(cal.getByTestId('match-pause-overlay')).toBeVisible();
    await expect(cal.getByRole('button', { name: /For Bea/ })).toHaveCount(0);
    await expect(paused).not.toContainText(/No time limit|resumes next phase/);
    await pausePicture(dana, info, 'take-over');
    await pausePicture(cal, info, 'waiting-for-player');
    await takeOver.click();
    await expect(dana.getByTestId('unit-control-notice')).toContainText(
      'Bea is away. You now command',
    );
    await expect(pass(dana)).toBeEnabled();
    await expect(dana.getByText('Your command is awaiting')).toHaveCount(0);
    await picture(
      dana,
      info,
      'taken-over',
      async (page) => {
        await expect(page.getByTestId('home-door-control')).toBeHidden();
        await expect(page.getByTestId('unit-control-notice')).toBeVisible();
      },
      pausePhones,
    );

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
    await expect(wait).toContainText('Cal is away', {
      timeout: 20_000,
    });
    await pausePicture(dana, info, 'nobody-loses');
    await expect
      .poll(() => Date.now() - left, { timeout: 90_000, intervals: [1000] })
      .toBeGreaterThan(65_000);
    await expect(wait).toBeVisible();
    const computer = { name: 'Let The Computer Play For Cal' };
    await wait.getByRole('button', computer).click();
    await expect(wait).toContainText('Waiting for Bea to agree.');
    const asked = bea.getByTestId('match-pause-overlay');
    await expect(asked).toContainText('Dana chose the computer.');
    await pausePicture(dana, info, 'waiting-for-answer');
    await pausePicture(bea, info, 'asked-to-agree', async (page) => {
      await checkPausedBoard(page);
      await expect(asked.getByText('Dana chose the computer.')).toBeInViewport({
        ratio: 1,
      });
      await expect(
        asked.getByRole('button', {
          name: 'Agree to Computer Control for Cal',
        }),
      ).toBeInViewport({ ratio: 1 });
    });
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
    await picture(
      cal,
      info,
      'computer-stands-in',
      async () => {
        const layout = await news.evaluate((row) => {
          const icon = row.querySelector('svg')!.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(row.querySelector('span')!.lastChild!);
          const lines = Array.from(text.getClientRects());
          const bar = row
            .closest('[data-battle-window="round"]')!
            .getBoundingClientRect();
          return {
            inset: icon.left - bar.left,
            starts: [...new Set(lines.map((r) => r.left - icon.right))],
          };
        });
        expect.soft(layout).toEqual({ inset: 8, starts: [8] });
      },
      pausePhones,
    );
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
      dana
        .getByText('Bea will be marked away after 30 s without a reply.')
        .first(),
    ).toBeVisible();
    await picture(bea, info, 'are-you-there');
    await expect(wait).toHaveCount(0);
    const back = bea.getByRole('button', { name: 'I Am Back' });
    await expect(back).toBeVisible({ timeout: 45_000 });
    await pausePicture(bea, info, 'marked-as-away');
    await back.click();
    await expect(wait).toHaveCount(0, { timeout: 20_000 });
  } finally {
    await Promise.all([dana, bea, cal].map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});

/** Set up adjacent opponents and resolve their attacks with the server's dice. */
async function playDuel(
  browser: Browser,
  request: APIRequestContext,
  ids: string[],
  units: typeof DUEL | typeof RESTORE,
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
      room ||= await createMatch(request, units);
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
    const correct = async (correction: Record<string, unknown>) => {
      const seen = socket.received.length;
      sendOrder({ tap: socket, ...joined }, crypto.randomUUID(), {
        kind: 'GmCorrection',
        correction,
      });
      await expect
        .poll(() => socket.received.slice(seen).join(''))
        .toContain('gm_correction_applied');
    };
    for (const [unitId, , side, position] of units) {
      const facing = side === 'player' ? 0 : 3;
      await correct({
        family: 'position-facing',
        unitId,
        position,
        facing,
        secondaryFacing: facing,
      });
    }
    const attackerId = units[0][0];
    const targetId = units[1][0];
    if (units === RESTORE) {
      // Expose the limbs and side torsos. Small hits can break a part
      // while leaving the location intact. No critical is manufactured.
      for (const location of [
        'left_torso',
        'right_torso',
        'left_arm',
        'right_arm',
        'left_leg',
        'right_leg',
      ]) {
        await correct({
          family: 'damage',
          unitId: targetId,
          location,
          armor: 0,
          structure: 16,
        });
      }
    }
    await completePhase(dana, cal);
    const order = async (intent: Record<string, unknown>) => {
      await expect(pass(dana)).toBeEnabled({ timeout: 20_000 });
      const seen = socket.received.length;
      sendOrder({ tap: socket, ...joined }, crypto.randomUUID(), {
        ...intent,
        attackerId,
        targetId,
      });
      await expect
        .poll(() => socket.received.slice(seen).join(''))
        .toContain('attack_declared');
    };
    await order({
      kind: 'Attack',
      weaponIds:
        units === DUEL
          ? ['atlas-as7-d-medium-laser-1']
          : Array.from(
              { length: 12 },
              (_, index) => 'piranha-2-er-micro-laser-' + (index + 1),
            ),
    });
    await completePhase(dana, cal);
    if (units === DUEL) {
      // The hosted board uses counters. Keep the front arc under the
      // adjacent tank, and its remaining text clear of the Atlas name.
      const arcs = dana.getByTestId('firing-arc-overlay');
      await expect(arcs.getByTestId('firing-arc-fill-0,0')).toBeVisible();
      await expect(arcs.getByTestId('firing-arc-label-0,0')).toHaveCount(0);
      const front = arcs.locator('[data-arc-label="FRONT"] rect');
      await expect(front.first()).toBeVisible();
      await expectNoOverlap(
        [
          {
            label: 'Atlas',
            locator: dana
              .locator(
                '[data-testid="tabletop-label"][data-unit-id="dana-atlas"] rect',
              )
              .first(),
          },
          ...(await front.all()).map((locator, i) => ({
            label: 'Front ' + i,
            locator,
          })),
        ],
        'Melee counter labels',
      );
      await order({
        kind: 'Physical',
        attackType: 'kick',
        limb: 'leftLeg',
      });
      await completePhase(dana, cal);
    }
    if (!ended()) {
      expect(socket.frames).toEqual([]);
      return { dana, cal, socket };
    }
  } catch (error) {
    if (!ended()) {
      await Promise.all([dana, cal].map((page) => page.context().close()));
      throw error;
    }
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
  let match: Awaited<ReturnType<typeof playDuel>>;
  try {
    for (let tries = 0; !match && tries < 3; tries++)
      match = await playDuel(browser, request, ids, DUEL);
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

    const checkReview = async (page: Page) => {
      const review = page.getByRole('button', { name: /^Review \d+ shots?$/ });
      const action = page.getByTestId(
        page === dana ? 'gm-correction-apply' : 'concede-button-confirm',
      );
      for (const control of [review, action]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        await control.click({ trial: true });
      }
      await expectNoOverlap(
        [
          { label: 'Review', locator: review },
          { label: 'Match Details', locator: battlePanel(page) },
        ],
        'Live shot review',
      );
    };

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
      /Kick · (?:Hit|Miss)/,
      /Medium Laser/,
    ]);
    await expect(attacks).toHaveText('1 of 2');
    await expect(fix.getByLabel('Result', { exact: true })).toBeHidden();
    const choice = choices.locator('button[aria-pressed="true"]');
    const inset = await choice.evaluate((button) => {
      const check = button.querySelector('svg')!.getBoundingClientRect();
      const start = button.getBoundingClientRect().left;
      return (
        start + parseFloat(getComputedStyle(button).paddingLeft) - check.right
      );
    });
    expect(inset, 'Clear space after the check').toBeGreaterThanOrEqual(4);
    await attacks.click();
    for (const made of ['Medium Laser', 'kick']) {
      await attacks.click();
      await choices.getByRole('button').filter({ hasText: made }).click();
      if (made === 'kick')
        await expect(attacks).toContainText(/Kick · (?:Hit|Miss)/);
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
      const changes = fix.getByTestId('gm-attack-changes');
      await expect(changes).toContainText(/(?:armor|structure) \d+/);
      await expect(changes).not.toContainText('→');
      await picture(
        dana,
        info,
        'correct-' + made.replace(' ', '-'),
        checkReview,
        pausePhones,
      );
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
    await openBattleDetails(cal, 'Match Details');
    await cal.getByTestId('concede-button').click();
    await picture(cal, info, 'guest-concede', checkReview, pausePhones);
    await cal.getByTestId('concede-button-cancel').click();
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

/** Choose a real break in a surviving location. A fall can make a leg or
 * gyro hit irreversible, so look for a gun, heat sink or arm actuator. */
function destroyedPart(socket: ReturnType<typeof tapErrorFrames>) {
  const events = socket.received.flatMap((raw) => {
    const { event } = JSON.parse(raw) as {
      event?: {
        type: string;
        payload: {
          unitId: string;
          location: string;
          componentName: string;
          componentType: string;
          destroyed: boolean;
        };
      };
    };
    return event?.payload?.unitId === RESTORE[1][0] ? [event] : [];
  });
  const lost = new Set(
    events
      .filter(({ type }) => type === 'location_destroyed')
      .map(({ payload }) => payload.location),
  );
  return events.find(
    ({ type, payload }) =>
      type === 'critical_hit_resolved' &&
      payload.destroyed &&
      !lost.has(payload.location) &&
      (payload.componentType === 'weapon' ||
        payload.componentType === 'heat_sink' ||
        payload.location.endsWith('_arm')),
  )?.payload.componentName;
}

test('the host restores a destroyed component and the guest sees the repair', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const ids: string[] = [];
  let match: Awaited<ReturnType<typeof playDuel>>;
  let part: string | undefined;
  try {
    // Only the setup depends on the dice. Never retry a missing UI control,
    // a refused correction or an absent broadcast.
    for (let tries = 0; tries < 4; tries++) {
      match = await playDuel(browser, request, ids, RESTORE);
      if (!match) continue;
      part = destroyedPart(match.socket);
      if (part) break;
      await Promise.all(
        [match.dana, match.cal].map((page) => page.context().close()),
      );
      match = undefined;
    }
    if (!match || !part)
      throw new Error('No repairable component in four volleys.');
    const { dana, cal, socket } = match;
    await openBattleDetails(dana, 'Match Details');
    const fix = dana.getByTestId('networked-gm-correction');
    await fix
      .getByRole('button', { name: 'Correct a Value', exact: true })
      .click();
    await chooseBattleValue(fix.getByLabel('Correction', { exact: true }), {
      label: 'Critical Hit',
    });
    const field = fix.getByTestId('gm-value-equipment');
    const apply = fix.getByTestId('gm-correction-apply');
    await expect(apply).toBeDisabled();
    await field.click();
    const choice = fix
      .getByRole('group', { name: 'Critical Hit choices' })
      .getByRole('button')
      .filter({ hasText: part })
      .first();
    const hitSequence = Number(await choice.getAttribute('value'));
    expect(hitSequence).toBeGreaterThan(0);
    await choice.click();
    await expect(field).toContainText(part);
    await expect(apply).toBeEnabled();
    for (const size of [
      { width: 1440, height: 900 },
      { width: 568, height: 320 },
      { width: 320, height: 568 },
    ]) {
      await dana.setViewportSize(size);
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect(apply).toBeInViewport({ ratio: 1 });
      if (size.width <= 568) {
        await expectClearBoard(dana, 'Correct a critical hit');
      }
      await dana.screenshot({
        animations: 'disabled',
        path: info.outputPath(`restore-component-${size.width}.png`),
      });
    }
    const seen = socket.received.length;
    await apply.click();
    await expect(fix.getByTestId('gm-correction-status')).toHaveText(
      'Corrected. Every player sees the new value.',
    );
    const repairs = socket.received.slice(seen).flatMap((raw) => {
      const { event } = JSON.parse(raw);
      return event?.type === 'gm_correction_applied' ? [event.payload] : [];
    });
    expect(repairs).toEqual([
      expect.objectContaining({
        family: 'equipment',
        unitId: RESTORE[1][0],
        componentName: part,
        hitSequence,
        slots: expect.arrayContaining([
          expect.objectContaining({ slotIndex: expect.any(Number) }),
        ]),
      }),
    ]);
    await cal.getByTestId('compact-menu').click();
    await cal.getByTestId('event-log-toggle').click();
    await expect(cal.getByTestId('event-log-content')).toContainText(
      part + ': hit taken back (GM)',
      { timeout: 20_000 },
    );
    expect(socket.frames).toEqual([]);
  } finally {
    if (match)
      await Promise.all(
        [match.dana, match.cal].map((page) => page.context().close()),
      );
    await deleteIdentities(request, ids);
  }
});
