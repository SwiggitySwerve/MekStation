/**
 * A tap on one battle control must never meet another. Two people play; the
 * guest's phone is measured closed, with the movement tools or Match Details
 * open, and while the host asks whether they are still there.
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
  battleAdvance,
  closeBattlePanel,
  openBattleDetails,
  openOrders,
} from './helpers/sharedBattle';

const PASSWORD = 'OverlapPassword123!';
const SIZES = [
  [320, 568],
  [340, 720],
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

/** Each pair of controls, or of the map key and a control, that share a spot. */
const overlaps = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    // The key looks again a tenth of a second after the board rests.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const root = document.querySelector('[data-battle-root]')!;
    // Match Details is a solid sheet: a tap never reaches what it covers.
    const sheet = root.querySelector('[data-battle-panel="details"]');
    const parts = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], summary, [data-testid="map-mark-key"]',
      ),
    ]
      .filter((part) =>
        part.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        }),
      )
      .map((part) => {
        // Only what a scrolling panel shows of its buttons can be tapped.
        let { left, top, right, bottom } = part.getBoundingClientRect();
        for (
          let box = part.parentElement;
          box && root.contains(box);
          box = box.parentElement
        ) {
          if (getComputedStyle(box).overflowY === 'visible') continue;
          const clip = box.getBoundingClientRect();
          left = Math.max(left, clip.left);
          top = Math.max(top, clip.top);
          right = Math.min(right, clip.right);
          bottom = Math.min(bottom, clip.bottom);
        }
        const name =
          part.dataset.testid ??
          part.getAttribute('aria-label') ??
          part.textContent!.trim();
        return {
          name,
          sheet: !!sheet?.contains(part),
          left,
          top,
          right,
          bottom,
        };
      })
      .filter((part) => part.right > part.left && part.bottom > part.top);
    return parts.flatMap((a, index) =>
      parts.slice(index + 1).flatMap((b) => {
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return across > 0.5 && down > 0.5 && a.sheet === b.sheet
          ? [
              `${a.name} and ${b.name}: ${Math.round(across)} x ${Math.round(down)}`,
            ]
          : [];
      }),
    );
  });

async function measure(page: Page, state: string, orders = false) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const at = `${state} at ${width} x ${height}`;
    expect.soft(await overlaps(page), at).toEqual([]);
    if (orders)
      await expect
        .soft(page.getByRole('button', { name: 'Shut Down' }), at)
        .toBeInViewport({ ratio: 1 });
  }
}

test('no battle control lies over another on a phone', async ({
  browser,
  request,
}) => {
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
    await measure(cal, 'Movement tools');
    await closeBattlePanel(cal);
    await openBattleDetails(cal, 'Match Details');
    await measure(cal, 'Match Details');
    await closeBattlePanel(cal);

    await openBattleDetails(dana, 'Match Details');
    await dana.getByRole('button', { name: 'Check on Cal' }).click();
    const here = cal.getByRole('button', { name: 'I Am Here' });
    await expect(here).toBeVisible({ timeout: 20_000 });
    await measure(cal, 'I Am Here', true);
    await here.click();
    await expect(here).toHaveCount(0);
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});
