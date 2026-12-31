/**
 * The sandbox in the real app: choose two units, fight, reset, go back to the
 * setup, and finish a battle that Games must never list.
 *
 * @tags @game
 */
import { test, expect, type Locator, Page } from '@playwright/test';

import { battleMenu, battlePanel } from './helpers/sharedBattle';

test.setTimeout(90_000);

/** Puts one chosen unit on each side in place of the first visit's pair. */
async function startSandboxBattle(page: Page): Promise<void> {
  await page.goto('/gameplay/sandbox');
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  // A first visit can fight at once.
  await expect(fight).toBeEnabled();
  await expect(page.getByRole('img', { name: 'Map preview' })).toBeVisible();
  for (const [side, title, unit, first] of [
    ['player', 'Your Units', 'Atlas AS7-D', 'Hunchback HBK-4G'],
    ['opponent', 'Enemy Units', 'Locust LCT-1V', 'Centurion CN9-A'],
  ]) {
    await page.getByRole('button', { name: `Remove ${first}` }).click();
    await page.getByLabel(`Search units for ${title}`).fill(unit);
    await page
      .getByTestId(`${side}-catalog-list`)
      .getByRole('button', { name: `Add ${unit}`, exact: true })
      .click();
  }
  await fight.click();
  await expect(page).toHaveURL(/\/gameplay\/games\/sandbox$/);
  await expect(page.locator('[data-battle-root]')).toBeVisible({
    timeout: 30_000,
  });
}

/** The battle as the store has it. */
const battle = (page: Page) =>
  page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    return {
      units: session!.units.map((unit) => unit.unitRef),
      events: session!.events.length,
      status: session!.currentState.status,
    };
  });

async function openMenu(page: Page): Promise<void> {
  await battleMenu(page).click();
  await expect(battlePanel(page)).toHaveAttribute('data-battle-panel', 'menu');
}

test('fights the chosen units, resets and goes back to the setup', async ({
  page,
}) => {
  await startSandboxBattle(page);
  const opened = await battle(page);
  expect(opened.units).toEqual(['atlas-as7-d', 'locust-lct-1v']);

  // Play one step, so that Reset has something to take back.
  await page.getByTestId('sp-advance-phase-button').click();
  await expect
    .poll(async () => (await battle(page)).events)
    .toBeGreaterThan(opened.events);

  await openMenu(page);
  await page.getByRole('button', { name: 'Reset Battle' }).click();
  await page.getByTestId('sandbox-reset-confirm').click();
  await expect
    .poll(async () => (await battle(page)).events)
    .toBe(opened.events);

  await openMenu(page);
  await page.getByRole('button', { name: 'Change Setup' }).click();
  await page.getByTestId('sandbox-change-setup-confirm').click();
  await expect(page).toHaveURL(/\/gameplay\/sandbox$/);
  await expect(page.getByTestId('player-selected-units')).toContainText(
    'Atlas AS7-D',
  );
});

test('keeps a finished battle on its page and lists none in Games', async ({
  page,
}) => {
  await startSandboxBattle(page);
  await openMenu(page);
  await page.getByTestId('concede-button').click();
  await page.getByTestId('concede-confirm').click();
  await expect.poll(async () => (await battle(page)).status).toBe('completed');
  await expect(page).toHaveURL(/\/gameplay\/games\/sandbox$/);
  await expect(page.getByTestId('game-completed')).toHaveCount(0);

  // Nothing can be lost any more: the next steps stand there and act at once.
  const next = page.getByTestId('sandbox-finished-actions');
  await expect(next.getByRole('button')).toHaveText([
    'Reset Battle',
    'New Map',
    'Change Setup',
  ]);
  // The menu is still open, and no longer offers to concede.
  await expect(page.getByTestId('concede-button')).toHaveCount(0);
  await next.getByRole('button', { name: 'Reset Battle' }).click();
  await expect.poll(async () => (await battle(page)).status).toBe('active');

  await page.goto('/gameplay/games');
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  await expect(page.locator('a[href*="/gameplay/games/sandbox"]')).toHaveCount(
    0,
  );
  await expect(page.locator('[data-testid^="game-card-"]')).toHaveCount(0);
});

test('shows Battle Value and keeps a choice over a reload', async ({
  page,
}) => {
  await page.goto('/gameplay/sandbox');
  const total = page.getByTestId('player-battle-value');
  await expect(total).toHaveText(/^[\d,]+ BV$/);
  await expect(
    page.getByTestId('player-catalog-list').getByRole('button').first(),
  ).toContainText('BV');
  await page.getByRole('button', { name: 'Remove Hunchback HBK-4G' }).click();
  await page.reload();
  await expect(page.getByTestId('player-empty-roster-msg')).toBeVisible();
  await expect(page.getByTestId('opponent-selected-units')).toContainText(
    'Centurion CN9-A',
  );
});

test('generates a map, keeps its rating over a reload and fights on it', async ({
  page,
}) => {
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  await expect(page.getByTestId('map-checks')).toContainText('Playable:');
  await page.getByLabel('Map Number').fill('4');
  await expect(fight).toBeEnabled();
  await page.getByRole('button', { name: 'Bad', exact: true }).click();
  await page.reload();
  await expect(page.getByLabel('Map Number')).toHaveValue('4');
  await expect(
    page.getByRole('button', { name: 'Bad', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  await fight.click();
  await expect(page.locator('[data-battle-root]')).toBeVisible({
    timeout: 30_000,
  });
  // The battle's ground has the heights of the generated valley.
  const levels = await page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    const created = session!.events[0]!.payload as {
      hexTerrain: readonly { elevation: number }[];
    };
    return new Set(created.hexTerrain.map((hex) => hex.elevation)).size;
  });
  expect(levels).toBeGreaterThan(1);
});

/**
 * The map, the result, Good, Bad and New Map stand wholly between the app's
 * header and the Fight bar.
 */
async function expectMarkingInView(page: Page): Promise<void> {
  const top = (await page.locator('header').first().boundingBox())!;
  const bar = (await page.locator('[data-action-bar]').boundingBox())!;
  for (const part of [
    page.getByRole('img', { name: 'Map preview' }),
    page.getByTestId('map-checks'),
    page.getByRole('button', { name: 'Good', exact: true }),
    page.getByRole('button', { name: 'Bad', exact: true }),
    page.getByRole('button', { name: 'New Map', exact: true }),
  ]) {
    const box = (await part.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
  }
  // The row stays inside its card: New Map ends where the note field does.
  const right = async (part: Locator) => {
    const box = (await part.boundingBox())!;
    return box.x + box.width;
  };
  expect(
    await right(page.getByRole('button', { name: 'New Map', exact: true })),
  ).toBeLessThanOrEqual((await right(page.getByLabel('Note'))) + 1);
}

for (const [width, height, hasTouch] of [
  [390, 844, true],
  [1440, 900, false],
] as const) {
  test.describe(`marking maps at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test('marks ten maps without scrolling', async ({ page }) => {
      await page.goto('/gameplay/sandbox');
      await page.getByRole('tab', { name: 'Generated Maps' }).click();
      const fight = page.getByRole('button', { name: 'Fight', exact: true });
      await expect(fight).toBeEnabled();
      const map = page.getByTestId('map-column');
      await map.evaluate((column) => column.scrollIntoView());
      const at = (await map.boundingBox())!.y;
      const bad = page.getByRole('button', { name: 'Bad', exact: true });
      for (let n = 1; n <= 10; n++) {
        await expectMarkingInView(page);
        await bad.click();
        // The fill is there at once, with no colour change to wait for.
        expect(
          await bad.evaluate((b) => getComputedStyle(b).transitionProperty),
        ).toBe('none');
        await page
          .getByRole('button', { name: 'New Map', exact: true })
          .click();
        await expect(fight).toBeEnabled();
        await expect(bad).toHaveAttribute('aria-pressed', 'false');
        expect((await map.boundingBox())!.y).toBe(at);
      }
      await expect(
        page.getByText('Saved, 10 maps rated on this device'),
      ).toBeVisible();
    });

    test('keeps a warned map and its buttons in view', async ({ page }) => {
      await page.goto('/gameplay/sandbox');
      await page.getByRole('tab', { name: 'Generated Maps' }).click();
      if (hasTouch)
        await page.getByRole('button', { name: /^Valley, River/ }).click();
      await page.getByLabel('Woods').selectOption('more');
      await page.getByLabel('Hills').selectOption('more');
      await page.getByLabel('Map Number').fill('27');
      await expect(page.getByTestId('map-checks')).toContainText(
        'Playable, 1 Warning',
      );
      await page
        .getByTestId('map-column')
        .evaluate((column) => column.scrollIntoView());
      await expectMarkingInView(page);
    });
  });
}

/** A code of a map no try of which can be played: swamp everywhere. */
const FAILING_CODE = `mekmap1-${Buffer.from(
  JSON.stringify({
    site: {
      version: 1,
      climate: 'temperate',
      latitude: 'temperate',
      celsius: 15,
      landform: 'valley',
      water: 'river',
      relief: 1,
      moisture: 1,
      plants: 'woods',
      vegetation: 1,
      groundCover: [{ terrain: 'swamp', share: 1 }],
      settlement: 'none',
      style: 'open',
      airless: false,
      sources: {},
    },
    seed: 1,
    radius: 8,
    generatorVersion: 1,
  }),
).toString('base64url')}`;

test('keeps the settings open on a wide screen for a map that fails', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  await page.getByRole('button', { name: 'More Map Actions' }).click();
  await page.getByRole('menuitem', { name: 'Use Map Code' }).click();
  await page.getByRole('textbox', { name: 'Map Code' }).fill(FAILING_CODE);
  await page.getByRole('button', { name: 'Use Code' }).click();
  await expect(page.getByTestId('map-checks')).toContainText('start hexes');
  await expect(page.getByLabel('Map Number')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Fight', exact: true }),
  ).toBeDisabled();
});

test('stays in full screen over a reset', async ({ page }) => {
  await startSandboxBattle(page);
  await page.getByRole('button', { name: 'Enter fullscreen' }).click();
  const full = () => page.evaluate(() => !!document.fullscreenElement);
  await expect.poll(full).toBe(true);
  await openMenu(page);
  await page.getByRole('button', { name: 'Reset Battle' }).click();
  await page.getByTestId('sandbox-reset-confirm').click();
  await expect(page.locator('[data-battle-root]')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Exit fullscreen' }),
  ).toBeVisible();
  expect(await full()).toBe(true);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('folds a side that has a unit', async ({ page }) => {
    await page.goto('/gameplay/sandbox');
    const catalog = page.getByTestId('player-catalog');
    await expect(page.getByTestId('player-selected-units')).toBeVisible();
    await expect(catalog).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Fight', exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await page
      .getByTestId('player-unit-picker')
      .getByRole('button', { name: 'Add Another Unit' })
      .click();
    await expect(catalog).toBeVisible();
  });

  test('shows each question of the menu alone and complete', async ({
    page,
  }) => {
    await page.goto('/gameplay/sandbox');
    await page.getByRole('button', { name: 'Fight', exact: true }).click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    await openMenu(page);
    // The phone's menu is short: every button must still be in view.
    for (const name of [
      'Help',
      'Reset Battle',
      'New Map',
      'Change Setup',
      'Back to Gameplay',
      'Concede Match',
    ])
      await expect(
        page.getByRole('button', { name, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    for (const name of [
      'Reset Battle',
      'New Map',
      'Change Setup',
      'Back to Gameplay',
    ]) {
      await page.getByRole('button', { name, exact: true }).click();
      const question = battlePanel(page).locator('[data-takes-over]');
      await expect(question.getByRole('button')).toHaveCount(2);
      for (const answer of await question.getByRole('button').all())
        await expect(answer).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByRole('button', { name: 'Help', exact: true }),
      ).toBeHidden();
      await question.getByRole('button', { name: 'Cancel' }).click();
      await expect(
        page.getByRole('button', { name: 'Help', exact: true }),
      ).toBeVisible();
    }
  });
});
