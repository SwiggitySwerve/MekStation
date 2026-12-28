/**
 * A tap on one battle control must never meet another. Two people play; the
 * guest's phone is measured closed, with the movement tools or Match Details
 * open, with a move drafted, and while the host asks whether they are still there.
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

import {
  connectLobby,
  defer,
  deleteIdentities,
  goFirst,
  markReady,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  controlOverlaps,
  expectClearBoard,
  expectUndoClear,
  showPad,
  showUnitActions,
} from './helpers/mobileBattle';
import {
  battleAdvance,
  closeBattlePanel,
  openBattleDetails,
  openOrders,
} from './helpers/sharedBattle';

const PASSWORD = 'OverlapPassword123!';
const SIZES = [
  [320, 568],
  [340, 720],
  [360, 640],
  [360, 800],
  [390, 844],
  [568, 320],
  [667, 375],
  [844, 390],
] as const;

async function createDuel(request: APIRequestContext): Promise<string> {
  const auth = await request.post('/api/multiplayer/auth/token', {
    data: { password: PASSWORD },
  });
  expect(auth.status(), await auth.text()).toBe(200);
  const { token } = (await auth.json()) as { token: string };
  const unit = (unitId: string, unitRef: string, side: string, r: number) => ({
    unitId,
    unitRef,
    side,
    startHex: { q: 0, r },
    pilotRef: `${unitId}-pilot`,
    gunnery: 4,
    piloting: 5,
  });
  const created = await request.post('/api/multiplayer/matches', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      displayName: 'Dana',
      layout: '1v1',
      config: { mapRadius: 7, turnLimit: 5 },
      unitBootstrap: [
        unit('dana-griffin', 'griffin-grf-1n', 'player', 3),
        unit('cal-marauder', 'marauder-mad-3r', 'opponent', -3),
      ],
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { roomCode: string }).roomCode;
}

async function measure(page: Page, state: string, equipment = false) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const at = `${state} at ${width} x ${height}`;
    expect.soft(await controlOverlaps(page), at).toEqual([]);
    if (state !== 'Match Details') await expectClearBoard(page, state);
    if (state === 'I Am Here') {
      // Every pointer or key event answers this question. Stay hands-off
      // while testing each size, then acknowledge it once on the last one.
      await expect(
        page.getByRole('button', { name: 'I Am Here' }),
        at,
      ).toBeInViewport({ ratio: 1 });
    }
    if (state.startsWith('Drafted')) await expectUndoClear(page, state);
    if (equipment) {
      const shutdown = page.getByRole('button', { name: 'Shut Down' });
      await expect(shutdown, at).toBeHidden();
      await showUnitActions(page);
      await expect(shutdown, at).toBeInViewport({ ratio: 1 });
      await shutdown.click({ trial: true });
      expect
        .soft(await controlOverlaps(page), at + ' with equipment')
        .toEqual([]);
      await expectClearBoard(page, state + ' with equipment');
      await closeBattlePanel(page);
      await expect(shutdown, at).toBeHidden();
    }
  }
}

test('no battle control lies over another on a phone', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const ids: string[] = [];
  const pages = await Promise.all(
    [0, 1].map(async () =>
      (
        await browser.newContext({
          hasTouch: true,
          isMobile: true,
          reducedMotion: 'reduce',
          viewport: { width: 390, height: 844 },
        })
      ).newPage(),
    ),
  );
  const [dana, cal] = pages;
  try {
    let room = '';
    for (const [page, name, slotId] of [
      [dana, 'Dana', 'alpha-1'],
      [cal, 'Cal', 'bravo-1'],
    ] as const) {
      ids.push((await seedIdentity(request, name, PASSWORD)).id);
      room ||= await createDuel(request);
      await page.goto(`/multiplayer/lobby/${room}`);
      await connectLobby(page, PASSWORD);
      await markReady(page, slotId);
    }
    await dana.getByRole('button', { name: /^launch match$/i }).click();
    await battleAdvance(dana).click({ timeout: 30_000 });
    // Cal moves first, whoever wins.
    await expect
      .poll(
        async () =>
          (await goFirst(cal).isVisible()) || (await defer(dana).isVisible()),
      )
      .toBe(true);
    if (await goFirst(cal).isVisible()) await goFirst(cal).click();
    else await defer(dana).click();
    await expect(cal.getByTestId('movement-bands')).toBeVisible({
      timeout: 20_000,
    });

    await measure(cal, 'Closed', true);
    await openOrders(cal);
    await expect(cal.locator('[data-posture-action]')).not.toHaveCount(0);
    await measure(cal, 'Movement tools');
    await closeBattlePanel(cal);

    // With a hex drafted, Undo and then Lock In join the bottom row.
    await showPad(cal);
    await cal.getByRole('button', { name: 'Step forward' }).tap();
    await measure(cal, 'Drafted with the pad open');
    await openOrders(cal);
    await measure(cal, 'Drafted with the speeds open');
    await cal.locator('[data-budget-mode]').first().tap();
    await expect(cal.getByTestId('movement-lock-in-btn')).toBeEnabled();
    await measure(cal, 'Drafted with a speed chosen');
    await closeBattlePanel(cal);
    await measure(cal, 'Drafted with the speeds closed');
    await cal.getByTestId('undo-step').tap();
    await expect(cal.getByTestId('undo-step')).toHaveCount(0);

    await openBattleDetails(cal, 'Match Details');
    await measure(cal, 'Match Details');
    await closeBattlePanel(cal);

    await openBattleDetails(dana, 'Match Details');
    await dana.getByRole('button', { name: 'Check on Cal' }).click();
    const here = cal.getByRole('button', { name: 'I Am Here' });
    await expect(here).toBeVisible({ timeout: 20_000 });
    await measure(cal, 'I Am Here');
    await here.click();
    await expect(here).toHaveCount(0);
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});
