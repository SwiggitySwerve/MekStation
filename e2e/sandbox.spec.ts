/**
 * The sandbox in the real app: choose two units, fight, reset, go back to the
 * setup, and finish a battle that Games must never list.
 *
 * @tags @game
 */
import { test, expect, type Locator, Page } from '@playwright/test';

import { beginPlayerMovement } from './helpers/interactiveQuickSkirmish';
import {
  battleMenu,
  battlePanel,
  declineActivation,
} from './helpers/sharedBattle';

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
      // Without the spare copies that wait to be called.
      units: session!.units
        .filter((unit) => !unit.id.includes('-spare-'))
        .map((unit) => unit.unitRef),
      events: session!.events.length,
      status: session!.currentState.status,
    };
  });

async function openMenu(page: Page): Promise<void> {
  await battleMenu(page).click();
  await expect(battlePanel(page)).toHaveAttribute('data-battle-panel', 'menu');
}

/** The sandbox's own panel, opened from the battle menu. */
async function openSandbox(page: Page): Promise<void> {
  await openMenu(page);
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await expect(battlePanel(page)).toHaveAttribute(
    'data-battle-panel',
    'sandbox',
  );
}

/** One of the tools of the panel's one row. */
async function sandboxAction(page: Page, name: string): Promise<void> {
  await openSandbox(page);
  await page.getByRole('button', { name, exact: true }).click();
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

  await sandboxAction(page, 'Reset Battle');
  await page.getByTestId('sandbox-reset-confirm').click();
  await expect
    .poll(async () => (await battle(page)).events)
    .toBe(opened.events);

  await sandboxAction(page, 'Change Setup');
  await page.getByTestId('sandbox-change-setup-confirm').click();
  await expect(page).toHaveURL(/\/gameplay\/sandbox$/);
  await expect(page.getByTestId('player-selected-units')).toContainText(
    'Atlas AS7-D',
  );
});

test('keeps a finished battle on its page and lists none in Games', async ({
  page,
}) => {
  // Other tests of the same run may have left battles there.
  const listed = async () =>
    (await page.request.get('/api/matches')).json() as Promise<unknown>;
  const before = await listed();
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
    'Change Setup',
    'New Map',
    'Reset Battle',
  ]);
  // The menu is still open, and offers neither to concede nor the three again.
  await expect(page.getByTestId('concede-button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset Battle' })).toHaveCount(
    1,
  );
  await next.getByRole('button', { name: 'Reset Battle' }).click();
  await expect.poll(async () => (await battle(page)).status).toBe('active');

  await page.goto('/gameplay/games');
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  await expect(page.locator('a[href*="/gameplay/games/sandbox"]')).toHaveCount(
    0,
  );
  expect(await listed()).toEqual(before);
});

test('shows Battle Value and keeps a choice over a reload', async ({
  page,
}) => {
  await page.goto('/gameplay/sandbox');
  const total = page.getByTestId('player-battle-value');
  await expect(total).toHaveText(/^Battle Value [\d,]+$/);
  // A side with a unit has its catalog folded.
  await page
    .getByTestId('player-unit-picker')
    .getByRole('button', { name: 'Add Another Unit' })
    .click();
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
  // With or without warnings, but not "Not Playable".
  await expect(page.getByTestId('map-checks')).toHaveText(/^Playable/);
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

test('fights on a map of a planet, with another climate', async ({ page }) => {
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  await expect(fight).toBeEnabled();
  const planet = page.getByRole('combobox', { name: 'Planet' });
  await planet.fill('Tharkad');
  await page.getByRole('option', { name: /^Tharkad/ }).click();
  await expect(page.getByLabel('Date')).toHaveValue('3025-01-01');
  await expect(page.getByText('Climate now follows the planet.')).toBeVisible();

  const climate = page.getByRole('combobox', { name: 'Climate' });
  await climate.click();
  // An entry that is off says why, and does nothing.
  const airless = page.getByRole('option', { name: /^Airless/ });
  await expect(airless).toContainText('This world has no airless climate.');
  await airless.click({ force: true });
  await expect(climate).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('option', { name: 'Cold' }).click();
  await expect(climate).toHaveText('Cold');
  await expect(fight).toBeEnabled();

  // What each hex of the picture is, by its words.
  const pictured = await page
    .getByRole('img', { name: 'Map preview' })
    .locator('[data-testid^="hex-"]')
    .evaluateAll((hexes) =>
      hexes.map((hex) => ({
        at: hex.getAttribute('data-testid')!.replace('hex-', ''),
        level: Number(/Level (-?\d+)/.exec(hex.textContent!)![1]),
        woods: /Woods/.test(hex.textContent!),
      })),
    );
  expect(pictured).toHaveLength(217);
  const stored = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('mekstation.sandbox.setup')!).map as {
          place: unknown;
          recipe: { site: { climate: string } };
        },
    );
  const { place, recipe } = await stored();
  expect(place).toEqual({ system: 'tharkad', date: '3025-01-01' });
  expect(recipe.site.climate).toBe('cold');
  await page.reload();
  await expect(planet).toHaveValue('Tharkad');
  await expect(climate).toHaveText('Cold');
  expect((await stored()).recipe).toEqual(recipe);
  await expect(fight).toBeEnabled();

  await fight.click();
  await expect(page.locator('[data-battle-root]')).toBeVisible({
    timeout: 30_000,
  });
  const fought = await page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    const created = session!.events[0]!.payload as {
      hexTerrain: readonly {
        coordinate: { q: number; r: number };
        elevation: number;
        features: readonly { type: string }[];
      }[];
    };
    return created.hexTerrain.map((hex) => ({
      at: `${hex.coordinate.q}-${hex.coordinate.r}`,
      level: hex.elevation,
      woods: hex.features.some(({ type }) => type.endsWith('_woods')),
    }));
  });
  const battle = new Map(fought.map((hex) => [hex.at, hex]));
  for (const hex of pictured)
    // Plain ground at level 0 may be left out of the battle's list.
    expect(
      battle.get(hex.at) ?? { at: hex.at, level: 0, woods: false },
    ).toEqual(hex);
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
      const good = page.getByRole('button', { name: 'Good', exact: true });
      await expect(good).toBeEnabled();
      // Where Good stands under the map, on a map without a warning.
      const under = async () =>
        (await good.boundingBox())!.y -
        (await page.getByTestId('map-column').boundingBox())!.y;
      await page.getByLabel('Woods').selectOption('more');
      await page.getByLabel('Hills').selectOption('more');
      await page.getByLabel('Map Number').fill('27');
      await expect(page.getByTestId('map-checks')).toContainText(/^Playable: /);
      await expect(good).toBeEnabled();
      const before = await under();
      await page.getByLabel('Woods').selectOption('usual');
      await page.getByLabel('Hills').selectOption('usual');
      await page.getByLabel('Map Number').fill('1');
      await expect(page.getByTestId('map-checks')).toContainText(
        'Playable, 1 Warning',
      );
      // A warning moves no button.
      expect(Math.abs((await under()) - before)).toBeLessThan(1);
      await page
        .getByTestId('map-column')
        .evaluate((column) => column.scrollIntoView());
      await expectMarkingInView(page);
      // On a phone each side shows its own Battle Value, and the bar is one row.
      const values = page.getByTestId('sandbox-battle-values');
      const bar = page.locator('[data-action-bar]');
      await expect(
        page.getByRole('button', { name: 'Fight', exact: true }),
      ).toBeEnabled();
      if (hasTouch) {
        await expect(values).toBeHidden();
        expect((await bar.boundingBox())!.height).toBeLessThan(80);
      } else await expect(values).toBeVisible();
    });
  });
}

/** Hexes of the battle's board, and where its two units stand on the screen. */
const boardBattle = (page: Page) =>
  page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    const { units, turn } = session!.currentState;
    const { mapRadius, mapHalfWidth } = session!.config;
    const middle = (side: string) => {
      const id = session!.units.find(
        (unit) => unit.side === side && !unit.id.includes('-spare-'),
      )!.id;
      const box = document
        .querySelector(`[data-testid="unit-token-${id}"]`)!
        .getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    return {
      recorded: [mapRadius, mapHalfWidth],
      drawn: Array.from(
        document.querySelectorAll('[data-testid^="hex-"]'),
      ).filter((hex) =>
        /^hex-(-?\d+)-(-?\d+)$/.test(hex.getAttribute('data-testid')!),
      ).length,
      turn,
      positions: Object.values(units).map((unit) => unit.position),
      player: middle('player'),
      enemy: middle('opponent'),
    };
  });

/** Chooses map number 4 of a shape in the setup and returns its Fight button. */
async function chooseShapedMap(
  page: Page,
  phone: boolean,
  shape: 'Long' | 'Wide' = 'Long',
  landform: 'Valley' | 'Mountain Side' | 'Canyon' | 'Mountain Climb' = 'Valley',
): Promise<Locator> {
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  if (phone) await page.getByRole('button', { name: /^Valley, River/ }).click();
  await page.getByLabel('Map Shape').selectOption(shape);
  if (landform !== 'Valley') {
    await page.getByRole('combobox', { name: 'Landform' }).click();
    await page.getByRole('option', { name: landform }).click();
  }
  if (landform === 'Mountain Side')
    await page.getByLabel('Mountain On').selectOption('Left');
  if (landform === 'Canyon') {
    await page.getByLabel('Canyon Runs').selectOption('Across');
    await page.getByLabel('Floor').selectOption('Wide');
  }
  if (landform === 'Mountain Climb')
    await page.getByLabel('Your Side').selectOption('Top');
  await expect(
    page.getByText(
      `The forces start ${shape === 'Long' ? 34 : 16} hexes apart.`,
    ),
  ).toBeVisible();
  await page.getByLabel('Map Number').fill('4');
  await expect(page.getByTestId('map-checks')).toHaveText(/^Playable/);
  // The report of the map before stays while the new one is drawn.
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  await expect(fight).toBeEnabled();
  return fight;
}

const WINDOWS = [
  [390, 844, true],
  [1440, 900, false],
] as const;
/** Both rectangles, the long one drawn from left to right. */
const RECTANGLES = [
  {
    shape: 'Long',
    landform: 'Valley',
    summary: 'Valley, River, Long',
    board: { recorded: [19, 11], drawn: 877 },
  },
  {
    shape: 'Wide',
    landform: 'Mountain Side',
    summary: 'Mountain Side, No Water, Wide, Mountain Left',
    board: { recorded: [10, 20], drawn: 851 },
  },
] as const;
for (const { shape, landform, summary, board } of RECTANGLES)
  for (const [width, height, hasTouch] of WINDOWS) {
    test.describe(`a ${shape} ${landform} map at ${width} x ${height}`, () => {
      test.use({ viewport: { width, height }, hasTouch });

      test('is chosen, fought on for a turn and reset', async ({ page }) => {
        const fight = await chooseShapedMap(page, hasTouch, shape, landform);
        if (hasTouch)
          await expect(
            page.getByRole('button', { name: summary }),
          ).toBeVisible();
        // The picture lies as the battle will: wider than high. The map before
        // it may show until the new one is drawn.
        await expect
          .poll(async () => {
            const picture = (await page
              .getByRole('img', { name: 'Map preview' })
              .boundingBox())!;
            return picture.width / picture.height;
          })
          .toBeGreaterThan(1.2);

        await fight.click();
        await expect(page.locator('[data-battle-root]')).toBeVisible({
          timeout: 30_000,
        });
        const opened = await boardBattle(page);
        expect(opened).toMatchObject(board);
        expect(opened.turn).toBe(1);
        // The player's force stands left of the enemy on a long map, and below it
        // on a wide one.
        const across = opened.enemy.x - opened.player.x;
        const up = opened.player.y - opened.enemy.y;
        const [ahead, aside] = shape === 'Long' ? [across, up] : [up, across];
        expect(ahead).toBeGreaterThan(0);
        expect(Math.abs(aside)).toBeLessThan(
          shape === 'Long' ? ahead / 2 : ahead,
        );

        // A whole turn: take the first move if asked, hold the unit in place and
        // end each step with the yellow button.
        const steps = [
          page.getByRole('button', { name: 'Go first', exact: true }),
          declineActivation(page),
          page.getByTestId('sp-advance-phase-button'),
          // A phone keeps Hold Position behind this button.
          page.getByTestId('compact-orders'),
        ];
        await expect
          .poll(
            async () => {
              for (const step of steps)
                if ((await step.isVisible()) && (await step.isEnabled())) {
                  // It may go while the computer plays.
                  await step.click({ timeout: 2_000 }).catch(() => {});
                  break;
                }
              return (await boardBattle(page)).turn;
            },
            { timeout: 60_000 },
          )
          .toBe(2);

        await sandboxAction(page, 'Reset Battle');
        await page.getByTestId('sandbox-reset-confirm').click();
        await expect.poll(async () => (await boardBattle(page)).turn).toBe(1);
        const again = await boardBattle(page);
        expect(again).toMatchObject(board);
        expect(again.positions).toEqual(opened.positions);
      });
    });
  }

test.describe('a great long map on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('keeps its size over a reload, in the battle and after a reset', async ({
    page,
  }) => {
    const fight = await chooseShapedMap(page, true);
    const size = page.getByLabel('Size', { exact: true });
    await size.selectOption('47 × 33');
    await expect(
      page.getByText('The forces start 42 hexes apart.'),
    ).toBeVisible();
    await expect(fight).toBeEnabled();
    await page.reload();
    await page
      .getByRole('button', { name: /^Valley, River, Long, 47 by 33/ })
      .click();
    await expect(size.locator('option:checked')).toHaveText('47 × 33');
    await expect(fight).toBeEnabled();

    await fight.click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    const opened = await boardBattle(page);
    expect(opened.recorded).toEqual([23, 16]);
    await sandboxAction(page, 'Reset Battle');
    await page.getByTestId('sandbox-reset-confirm').click();
    await expect(battlePanel(page)).toBeHidden();
    const again = await boardBattle(page);
    expect(again.recorded).toEqual([23, 16]);
    expect(again.positions).toEqual(opened.positions);
  });
});

test.describe('a canyon on a long map on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('runs as chosen after a reload and in the battle', async ({ page }) => {
    const fight = await chooseShapedMap(page, true, 'Long', 'Canyon');
    const summary = page.getByRole('button', {
      name: /Canyon, .*, Long, Across, Wide Floor$/,
    });
    await expect(summary).toBeVisible();
    await page.reload();
    await summary.click();
    await expect(page.getByLabel('Canyon Runs')).toHaveValue('across');
    await expect(page.getByLabel('Floor')).toHaveValue('wide');
    await expect(fight).toBeEnabled();
    await fight.click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    expect(await boardBattle(page)).toMatchObject({
      recorded: [19, 11],
      drawn: 877,
    });
  });
});

test.describe('a mountain climb on a long map on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('gives the player the top, in the setup and in the battle', async ({
    page,
  }) => {
    const fight = await chooseShapedMap(page, true, 'Long', 'Mountain Climb');
    await expect(
      page.getByRole('button', {
        name: /Mountain Climb, .*Long, Your Side Top$/,
      }),
    ).toBeVisible();
    await expect(page.getByTestId('map-checks')).toContainText(
      /You hold the top, 1\d levels above the enemy\. The way up costs a 'Mech \d+ and a wheeled vehicle \d+ movement points\./,
    );
    await expect(page.getByTestId('map-checks')).not.toContainText(
      'levels lower',
    );
    await fight.click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    expect(await boardBattle(page)).toMatchObject({
      recorded: [19, 11],
      drawn: 877,
    });
    // The levels under the units of each side.
    const [player, enemy] = await page.evaluate(() => {
      const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
      const { hexTerrain } = session!.events[0]!.payload as unknown as {
        hexTerrain: {
          coordinate: { q: number; r: number };
          elevation: number;
        }[];
      };
      return ['player', 'opponent'].map((side) => {
        const { id } = session!.units.find(
          (unit) => unit.side === side && !unit.id.includes('-spare-'),
        )!;
        const { q, r } = session!.currentState.units[id]!.position;
        // Flat clear hexes are not stored.
        return (
          hexTerrain.find(
            ({ coordinate }) => coordinate.q === q && coordinate.r === r,
          )?.elevation ?? 0
        );
      });
    });
    expect(player! - enemy!).toBeGreaterThanOrEqual(8);
  });
});

for (const [width, height, hasTouch] of WINDOWS) {
  test.describe(`directions of a long map at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test('names its left edge west, and records it as south', async ({
      page,
    }) => {
      const fight = await chooseShapedMap(page, hasTouch);
      await fight.click();
      await expect(page.locator('[data-battle-root]')).toBeVisible({
        timeout: 30_000,
      });
      // The middle of the recorded south edge lies level with the middle of
      // the board, at its left.
      const centre = (hex: string) =>
        page.getByTestId(hex).evaluate((node) => {
          const box = node.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        });
      const [south, middle] = [
        await centre('hex--9-19'),
        await centre('hex-0-0'),
      ];
      expect(south.x).toBeLessThan(middle.x);
      expect(Math.abs(south.y - middle.y)).toBeLessThan(
        (middle.x - south.x) / 4,
      );

      // Withdraw waits for the player's turn to move.
      await page.getByTestId('sp-advance-phase-button').click();
      const first = page.getByRole('button', { name: 'Go first', exact: true });
      const withdraw = page.getByTestId('withdraw-disclosure-toggle');
      const menu = page.locator('[data-battle-panel="menu"]');
      await expect
        .poll(
          async () => {
            if (await first.isVisible())
              await first.click({ timeout: 2_000 }).catch(() => {});
            else if (!(await menu.isVisible()))
              await battleMenu(page)
                .click({ timeout: 2_000 })
                .catch(() => {});
            return withdraw.isVisible();
          },
          { timeout: 30_000 },
        )
        .toBe(true);
      await withdraw.click();
      const left = page
        .getByTestId('withdraw-edge-picker')
        .locator('[data-arm="left"]');
      await expect(left).toHaveAccessibleName('West');
      await expect(left).toHaveText('W');
      await left.click();
      await expect(page.getByText('Withdraw west?')).toBeVisible();
      await page
        .getByRole('button', { name: 'Withdraw unit toward west edge' })
        .click();
      await expect(page.getByTestId('withdraw-status')).toContainText(
        'Withdrawing west',
      );
      const recorded = await page.evaluate(() =>
        window
          .__ZUSTAND_STORES__!.gameplay.getState()
          .session!.events.filter(
            (event) => event.type === 'withdrawal_declared',
          )
          .map((event) => (event.payload as { edge?: string }).edge),
      );
      expect(recorded).toEqual(['south']);
      await page.getByTestId('event-log-toggle').click();
      await expect(page.getByTestId('event-log-list')).toContainText(
        'Withdrawing west',
      );
    });

    test('names each facing by where its arrow points', async ({ page }) => {
      const fight = await chooseShapedMap(page, hasTouch);
      await fight.click();
      await expect(page.locator('[data-battle-root]')).toBeVisible({
        timeout: 30_000,
      });
      await page.getByTestId('sp-advance-phase-button').click();
      const first = page.getByRole('button', { name: 'Go first', exact: true });
      const dial = page.getByTestId('facing-picker-trigger');
      await expect(first.or(dial).first()).toBeVisible({ timeout: 30_000 });
      if (await first.isVisible()) await first.click();
      await expect(dial).toBeVisible({ timeout: 30_000 });
      if ((await dial.getAttribute('aria-expanded')) === 'false')
        await dial.click();
      const right = page.getByRole('button', {
        name: 'Turn right',
        exact: true,
      });
      const arrow = dial.getByTestId('facing-picker-glyph');
      const seen: Record<string, string> = {};
      for (let turn = 0; turn < 6; turn += 1) {
        const facing = (await arrow.getAttribute('data-facing'))!;
        // Clockwise screen degrees from up.
        const angle =
          (Number(await arrow.getAttribute('data-heading')) * Math.PI) / 180;
        const across = Math.sin(angle);
        const points =
          (Math.cos(angle) > 0 ? 'N' : 'S') +
          (Math.abs(across) < 0.3 ? '' : across > 0 ? 'E' : 'W');
        await expect(page.getByTestId('facing-picker-selection')).toHaveText(
          points,
        );
        seen[facing] = points;
        await right.click();
        await expect(arrow).not.toHaveAttribute('data-facing', facing);
      }
      // The order keeps the number of the facing.
      expect(seen).toEqual({
        0: 'NE',
        1: 'SE',
        2: 'S',
        3: 'SW',
        4: 'NW',
        5: 'N',
      });
    });
  });
}

/** The middle of a hex on the screen. */
const hexCentre = (page: Page, q: number, r: number) =>
  page
    .getByTestId(`hex-${q}-${r}`)
    .locator(':scope > path[data-terrain]')
    .evaluate((node: SVGGraphicsElement) => {
      const box = node.getBBox();
      const { x, y } = new DOMPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      ).matrixTransform(node.getScreenCTM()!);
      return { x, y };
    });

for (const [width, height, hasTouch] of WINDOWS) {
  test.describe(`a wide map at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test('lies level, and moves and turns a unit where it is clicked', async ({
      page,
    }) => {
      const fight = await chooseShapedMap(page, hasTouch, 'Wide');
      await fight.click();
      await expect(page.locator('[data-battle-root]')).toBeVisible({
        timeout: 30_000,
      });
      await beginPlayerMovement(page);
      const unit = await page.evaluate(() => {
        const { session, ui } = window.__ZUSTAND_STORES__!.gameplay.getState();
        const id = ui.selectedUnitId!;
        const { position, facing } = session!.currentState.units[id];
        return { id, position, facing };
      });
      const { q, r } = unit.position;
      const start = await hexCentre(page, q, r);
      const beside = await hexCentre(page, q + 1, r);
      expect(beside.x).toBeGreaterThan(start.x);
      expect(Math.abs(beside.y - start.y)).toBeLessThan(
        (beside.x - start.x) / 2,
      );

      // A hex above the unit: toward the enemy, and clear of the controls.
      const goal = await page.evaluate((from) => {
        for (const cell of document.querySelectorAll(
          '[data-reachable="true"][data-movement-option-costs*="walk:"]',
        )) {
          const [, q, r] =
            /^hex-(-?\d+)-(-?\d+)$/.exec(
              cell.getAttribute('data-testid') ?? '',
            ) ?? [];
          const ground = cell.querySelector<SVGGraphicsElement>(
            ':scope > path[data-terrain]',
          );
          if (!q || !ground) continue;
          const box = ground.getBBox();
          const { x, y } = new DOMPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          ).matrixTransform(ground.getScreenCTM()!);
          if (y < from.y - 10 && cell.contains(document.elementFromPoint(x, y)))
            return { q: Number(q), r: Number(r), x, y };
        }
        return null;
      }, start);
      expect(goal).not.toBeNull();
      if (hasTouch) await page.touchscreen.tap(goal!.x, goal!.y);
      else await page.mouse.click(goal!.x, goal!.y);
      const planned = () =>
        page.evaluate(() => {
          const move = window
            .__ZUSTAND_STORES__!.gameplay.getState()
            .movementIntent.items.find((item) => item.kind === 'locomotion');
          return move?.kind === 'locomotion'
            ? { to: move.legs.at(-1)?.to.hex, facing: move.finalFacing }
            : null;
        });
      await expect
        .poll(async () => (await planned())?.to)
        .toEqual({ q: goal!.q, r: goal!.r });

      const dial = page.getByTestId('facing-picker-trigger');
      const right = page.getByRole('button', {
        name: 'Turn right',
        exact: true,
      });
      if (!(await dial.isVisible()))
        await page.getByTestId('compact-orders').click();
      await expect(dial).toBeVisible();
      if (!(await right.isVisible())) await dial.click();
      const before = (await planned())!.facing;
      await right.click();
      const facing = (before + 1) % 6;
      await expect.poll(async () => (await planned())?.facing).toBe(facing);
      // A wide board opens with its facings half way between the six sides.
      const arrow = dial.getByTestId('facing-picker-glyph');
      await expect(arrow).toHaveAttribute('data-facing', String(facing));
      const aside =
        Number(await arrow.getAttribute('data-heading')) -
        [-30, 30, 90, 150, 210, 270][facing];
      // The tilt of the board moves an arrow by up to 8 degrees.
      expect(Math.cos((aside * Math.PI) / 180)).toBeGreaterThan(0.98);
      await expect(page.getByTestId('facing-picker-selection')).toHaveText(
        ['NW', 'NE', 'E', 'SE', 'SW', 'W'][facing],
      );

      // The turn may cost more than a walk allows.
      const run = page.getByTestId('budget-option-run');
      if (!(await run.isVisible()))
        await page.getByTestId('compact-orders').click();
      await run.click();
      const commit = page.getByTestId('movement-lock-in-btn');
      if (!(await commit.isVisible()))
        await page.getByTestId('compact-orders').click();
      await commit.click();
      await expect
        .poll(() =>
          page.evaluate((id) => {
            const { position, facing } =
              window.__ZUSTAND_STORES__!.gameplay.getState().session!
                .currentState.units[id];
            return { position, facing };
          }, unit.id),
        )
        .toEqual({ position: { q: goal!.q, r: goal!.r }, facing });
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
    // GENERATOR_VERSION of the app, which a browser test may not import.
    generatorVersion: 2,
  }),
).toString('base64url')}`;

test('keeps the settings open on a wide screen for a map that fails', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  // Once the first map is drawn: until then the form, menu and all, is made
  // anew under the pointer.
  await expect(page.getByRole('img', { name: 'Map preview' })).toBeVisible();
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
  await sandboxAction(page, 'Reset Battle');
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

  test('shows each question of the menu and the panel alone and complete', async ({
    page,
  }) => {
    await page.goto('/gameplay/sandbox');
    await page.getByRole('button', { name: 'Fight', exact: true }).click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    await openMenu(page);
    // Read row by row, the flask is the menu's first entry.
    const first = await battlePanel(page)
      .locator('button:visible')
      .evaluateAll(
        (entries) =>
          entries
            .map((entry) => ({ entry, box: entry.getBoundingClientRect() }))
            .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)[0]!.entry
            .ariaLabel,
      );
    expect(first).toBe('Sandbox');
    // The phone's menu is short: every button must still be in view.
    for (const name of ['Help', 'Sandbox', 'Back to Gameplay', 'Concede Match'])
      await expect(
        page.getByRole('button', { name, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    const answerAndCancel = async () => {
      const question = battlePanel(page).locator('[data-takes-over]');
      await expect(question.getByRole('button')).toHaveCount(2);
      for (const answer of await question.getByRole('button').all())
        await expect(answer).toBeInViewport({ ratio: 1 });
      await question.getByRole('button', { name: 'Cancel' }).click();
    };
    await page
      .getByRole('button', { name: 'Back to Gameplay', exact: true })
      .click();
    await answerAndCancel();
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    const cross = page.getByTestId('compact-panel-close');
    for (const name of ['Reset Battle', 'New Map', 'Change Setup']) {
      await page.getByRole('button', { name, exact: true }).click();
      // The question's Cancel is the one cross: no heading stands over it.
      await expect(cross).toBeHidden();
      await answerAndCancel();
      await expect(cross).toBeVisible();
    }
    // Escape leaves the question, and the panel stays.
    await page
      .getByRole('button', { name: 'Reset Battle', exact: true })
      .click();
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Reset Battle', exact: true }),
    ).toBeFocused();
  });

  test('shows the automatic resets whole, in place of the menu', async ({
    page,
  }) => {
    await page.goto('/gameplay/sandbox');
    await page.getByRole('button', { name: 'Fight', exact: true }).click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    await sandboxAction(page, 'Automatic Resets');
    const form = battlePanel(page).getByRole('group', {
      name: 'Automatic Resets',
    });
    // The phone's menu is three rows high; the form must not be cut to that.
    for (const control of [
      form.getByRole('button', { name: 'Close Automatic Resets' }),
      form.getByRole('checkbox', { name: 'Damage' }),
      form.getByRole('checkbox', { name: 'Heat' }),
      form.getByRole('checkbox', { name: 'Ammo' }),
      form.getByRole('combobox', {
        name: 'When Any Unit Is Destroyed or Ejects',
      }),
    ])
      await expect(control).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole('button', { name: 'Help', exact: true }),
    ).toBeHidden();
    // The three boxes share one line.
    const tops = await form
      .locator('label:has(input[type="checkbox"])')
      .evaluateAll((labels) =>
        labels.map((label) => label.getBoundingClientRect().top),
      );
    expect(new Set(tops).size).toBe(1);
    // Clearly more room between two boxes than from a box to its word.
    const spans = await form
      .locator('label:has(input[type="checkbox"])')
      .evaluateAll((labels) =>
        labels.map((label) => {
          const box = label.querySelector('input')!.getBoundingClientRect();
          const word = label.querySelector('span')!.getBoundingClientRect();
          return {
            left: box.left,
            right: word.right,
            gap: word.left - box.right,
          };
        }),
      );
    for (const [index, span] of spans.slice(1).entries())
      expect(span.left - spans[index]!.right).toBeGreaterThanOrEqual(
        span.gap * 2,
      );
    // The choice stands left, on a line to itself, and the X on the right edge
    // of the boxes and of the field.
    const choice = form.getByRole('combobox', {
      name: 'When Any Unit Is Destroyed or Ejects',
    });
    await expect(choice).toHaveCSS('text-align', /left|start/);
    const field = (await choice.boundingBox())!;
    expect(field.width).toBeGreaterThan(180);
    const cross = (await form
      .getByRole('button', { name: 'Close Automatic Resets' })
      .locator('svg')
      .boundingBox())!;
    expect(
      Math.abs(cross.x + cross.width - (field.x + field.width)),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(spans.at(-1)!.right - (field.x + field.width)),
    ).toBeLessThanOrEqual(2);

    await form.getByRole('checkbox', { name: 'Damage' }).check();
    await form.getByRole('button', { name: 'Close Automatic Resets' }).click();
    // Back in the battle, where the bar now says that resets are on.
    await expect(battlePanel(page)).toBeHidden();
    const sign = page.getByTestId('sandbox-resets-sign');
    await expect(sign).toHaveAccessibleName('Automatic Resets: On');
    await sign.click();
    await expect(form).toBeVisible();
    await form.getByRole('button', { name: 'Close Automatic Resets' }).click();

    // The narrowest phone: the bar with the sign stays on the screen.
    await page.setViewportSize({ width: 320, height: 640 });
    for (const control of [
      sign,
      page.getByTestId('compact-menu'),
      page.getByTestId('compact-status'),
    ])
      await expect(control).toBeInViewport({ ratio: 1 });
    const target = (await sign.boundingBox())!;
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [360, 740],
  [320, 640],
]) {
  test.describe(`at ${width} wide`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 500 });

    test('keeps Reset Battle on the place of the yellow button', async ({
      page,
    }) => {
      await page.goto('/gameplay/sandbox');
      await page.getByRole('button', { name: 'Fight', exact: true }).click();
      const yellow = page.getByTestId('sp-advance-phase-button');
      await expect(yellow).toBeVisible({ timeout: 30_000 });
      const was = (await yellow.boundingBox())!;

      await openMenu(page);
      await page.getByTestId('concede-button').click();
      await page.getByTestId('concede-confirm').click();
      const next = page.getByTestId('sandbox-finished-actions');
      await expect(next).toBeVisible();
      const reset = (await next
        .getByRole('button', { name: 'Reset Battle' })
        .boundingBox())!;
      // Same right and bottom edge and height: a press there resets.
      expect(Math.round(reset.x + reset.width)).toBe(
        Math.round(was.x + was.width),
      );
      expect(Math.round(reset.y + reset.height)).toBe(
        Math.round(was.y + was.height),
      );
      expect(Math.round(reset.height)).toBe(Math.round(was.height));

      const boxes = [];
      for (const button of await next.getByRole('button').all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        boxes.push((await button.boundingBox())!);
      }
      for (const [at, box] of boxes.slice(1).entries())
        expect(Math.round(box.x - boxes[at]!.x - boxes[at]!.width)).toBe(8);
      // The roster button in the other corner stays whole.
      const roster = page.getByRole('button', { name: 'Forces, team roster' });
      if (width < 500) {
        const { x, width: wide } = (await roster.boundingBox())!;
        expect(x + wide).toBeLessThan(boxes[0]!.x);
      }
      await expectTurnsClear(page);
    });
  });
}

test('keeps Fight and the Battle Values on the bottom edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gameplay/sandbox');
  await expect(page.getByTestId('sandbox-battle-values')).toHaveText(
    /^Battle Value [\d,]+ against [\d,]+$/,
  );
  const bar = page.locator('[data-action-bar]');
  const bottom = async () => {
    const box = (await bar.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  expect(await bottom()).toBe(900);
  await page.locator('main').evaluate((main) => main.scrollTo(0, 1e6));
  expect(await bottom()).toBe(900);
});

test.describe('on a narrow phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('keeps name, tonnage and Battle Value each on one line', async ({
    page,
  }) => {
    await page.goto('/gameplay/sandbox');
    const picker = page.getByTestId('player-unit-picker');
    await picker.getByRole('button', { name: 'Add Another Unit' }).click();
    await page
      .getByLabel('Search units for Your Units')
      .fill('Warhammer WHM-6R');
    await page
      .getByTestId('player-catalog-list')
      .getByRole('button', { name: 'Add Warhammer WHM-6R', exact: true })
      .click();
    const row = page.getByTestId('player-selected-unit-warhammer-whm-6r');
    const name = row.getByText('Warhammer WHM-6R', { exact: true });
    // One line of 14px text, and none of it cut.
    expect((await name.boundingBox())!.height).toBeLessThanOrEqual(22);
    expect(
      await name.evaluate((line) => line.scrollWidth <= line.clientWidth),
    ).toBe(true);
    for (const part of await row.getByTestId('unit-fact').all())
      expect((await part.boundingBox())!.height).toBeLessThanOrEqual(18);
    for (const label of [
      'Battle Miniature',
      'Replace Warhammer WHM-6R',
      'Remove Warhammer WHM-6R',
    ]) {
      const box = (await row
        .getByRole('button', { name: label })
        .boundingBox())!;
      expect(Math.round(box.width)).toBe(44);
      expect(Math.round(box.height)).toBe(44);
    }

    // The place is kept, and the list says whose it is.
    await row.getByRole('button', { name: 'Replace Warhammer WHM-6R' }).click();
    await expect(page.getByTestId('player-replacing')).toContainText(
      'Replacing Warhammer WHM-6R',
    );
    await expect(page.getByTestId('player-replacing')).toBeInViewport();
  });
});

/** The arrows that turn the map stay whole and pressable beside the buttons. */
async function expectTurnsClear(page: Page): Promise<void> {
  const arrows = page
    .getByTestId('isometric-rotation-controls')
    .getByRole('button');
  await expect(arrows).toHaveCount(2);
  for (const arrow of await arrows.all()) await arrow.click({ trial: true });
}

/** Whether the focus is on the menu button, and the new battle was said. */
async function expectNewBattle(page: Page): Promise<void> {
  await expect(page.getByTestId('compact-menu')).toBeFocused();
  await expect(
    page.getByRole('status').filter({ hasText: 'New battle.' }),
  ).toHaveCount(1);
}

test('puts the focus on the menu button after Fight, Reset and New Map', async ({
  page,
}) => {
  await startSandboxBattle(page);
  await expectNewBattle(page);
  for (const [name, testId] of [
    ['Reset Battle', 'sandbox-reset-confirm'],
    ['New Map', 'sandbox-new-map-confirm'],
  ]) {
    await sandboxAction(page, name!);
    await page.getByTestId(testId!).click();
    await expectNewBattle(page);
  }
});

test.describe('on a phone held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('shows the whole menu, each question and the finished buttons', async ({
    page,
  }) => {
    await page.goto('/gameplay/sandbox');
    await page.getByRole('button', { name: 'Fight', exact: true }).click();
    await expect(page.locator('[data-battle-root]')).toBeVisible({
      timeout: 30_000,
    });
    await openMenu(page);
    for (const name of ['Help', 'Sandbox', 'Back to Gameplay', 'Concede Match'])
      await expect(
        page.getByRole('button', { name, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    const answerAndCancel = async () => {
      const question = battlePanel(page).locator('[data-takes-over]');
      await expect(question.getByRole('button')).toHaveCount(2);
      for (const answer of await question.getByRole('button').all())
        await expect(answer).toBeInViewport({ ratio: 1 });
      await question.getByRole('button', { name: 'Cancel' }).click();
    };
    for (const name of ['Back to Gameplay', 'Concede Match']) {
      await page.getByRole('button', { name, exact: true }).click();
      await answerAndCancel();
    }
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    for (const name of ['Reset Battle', 'New Map', 'Change Setup']) {
      await page.getByRole('button', { name, exact: true }).click();
      await answerAndCancel();
    }
    await openMenu(page);
    await page.getByTestId('concede-button').click();
    await page.getByTestId('concede-confirm').click();
    const next = page.getByTestId('sandbox-finished-actions');
    await expect(next.getByRole('button')).toHaveCount(3);
    for (const button of await next.getByRole('button').all())
      await expect(button).toBeInViewport({ ratio: 1 });
    await expectTurnsClear(page);
  });
});

test('keeps the marking buttons inside the card on a 360 px phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  await expect(fight).toBeEnabled();
  // A second map brings Previous Map, the fourth button.
  const newMap = page.getByRole('button', { name: 'New Map', exact: true });
  await newMap.click();
  await expect(
    page.getByRole('button', { name: 'Previous Map' }),
  ).toBeVisible();
  const note = (await page.getByLabel('Note').boundingBox())!;
  const last = (await newMap.boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(note.x + note.width + 1);
});

test('takes a unit away and brings it back on a chosen hex', async ({
  page,
}) => {
  await startSandboxBattle(page);
  const where = (id: string) =>
    page.evaluate((unitId) => {
      const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
      const unit = session!.currentState.units[unitId];
      return unit && { ...unit.position, gone: !!unit.hasRetreated };
    }, id);
  await openSandbox(page);
  await page
    .getByRole('button', { name: 'Take Away Locust LCT-1V', exact: true })
    .click();
  // Where the board stands on the screen, once it has stood still.
  const board = () => page.getByTestId('hex-grid').boundingBox();
  let was = await board();
  await expect
    .poll(async () => {
      const last = was;
      was = await board();
      return JSON.stringify(was) === JSON.stringify(last);
    })
    .toBe(true);
  await page
    .getByRole('button', { name: 'Choose Hex for Locust LCT-1V' })
    .click();
  // The panel is out of the way, and the round bar says what a tap does.
  await expect(battlePanel(page)).toBeHidden();
  await expect(
    page.getByText(
      'Choose a hex for Locust LCT-1V. Outlined hexes can take it.',
    ),
  ).toBeVisible();
  const marks = page.getByTestId(/^arrival-hex--?\d/);
  await expect(marks.first()).toBeAttached();
  // One in the middle of them, clear of the round bar and the screen's edges.
  const marked = marks.nth(Math.floor((await marks.count()) / 2));
  const [q, r] = (await marked.getAttribute('data-testid'))!
    .replace('arrival-hex-', '')
    .split(',')
    .map(Number);
  expect(await board()).toEqual(was);
  // The outlines lie under the names of the units.
  expect(
    await page
      .getByTestId('tabletop-labels')
      .evaluate(
        (labels) =>
          !!(
            document
              .querySelector('[data-testid="arrival-hex-layer"]')!
              .compareDocumentPosition(labels) &
            Node.DOCUMENT_POSITION_FOLLOWING
          ),
      ),
  ).toBe(true);
  await marked.click({ force: true });
  await expect
    .poll(() => where('opponent-0-locust-lct-1v-spare-1'))
    .toEqual({ q, r, gone: false });
  await expect(page.getByText(/^Choose a hex for Locust/)).toHaveCount(0);
});

/** A battle on a generated map, whose panel has all seven tools. */
async function fightOnGeneratedMap(page: Page, size?: string): Promise<void> {
  await page.goto('/gameplay/sandbox');
  await page.getByRole('tab', { name: 'Generated Maps' }).click();
  // A phone folds the field away, at this number already.
  const number = page.getByLabel('Map Number');
  await expect(number).toHaveValue('2');
  if (size) {
    const sizes = page.getByLabel('Size', { exact: true });
    if (!(await sizes.isVisible()))
      await page
        .getByRole('button', { name: /, (Tiny|Small|Medium|Large)/ })
        .click();
    await sizes.selectOption({ label: size });
  }
  await page.getByRole('button', { name: 'Fight', exact: true }).click();
  await expect(page.locator('[data-battle-root]')).toBeVisible({
    timeout: 30_000,
  });
}

const TOOLS = [
  'Automatic Resets',
  'Reset Battle',
  'New Map',
  'Change Setup',
  'Game Master Tools',
  'Good',
  'Bad',
];

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [844, 390],
  [1440, 900],
]) {
  test.describe(`the sandbox panel at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 900 });

    test('shows seven whole tools on one row and cuts nothing', async ({
      page,
    }) => {
      await fightOnGeneratedMap(page);
      await openSandbox(page);
      const panel = battlePanel(page);
      await expect(panel.locator('header')).toContainText('SandboxMap 2');
      const boxes = [];
      for (const name of TOOLS) {
        const tool = panel.locator(
          `[data-sandbox-tools] [aria-label="${name}"]`,
        );
        await expect(tool).toBeInViewport({ ratio: 1 });
        const box = (await tool.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        boxes.push(box);
      }
      expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
      const frame = (await panel.boundingBox())!;
      expect(boxes[0]!.x).toBeGreaterThanOrEqual(frame.x);
      expect(boxes.at(-1)!.x + boxes.at(-1)!.width).toBeLessThanOrEqual(
        frame.x + frame.width + 0.5,
      );
      expect(
        await panel
          .locator('[data-battle-scroll]')
          .evaluate((body) => body.scrollWidth <= body.clientWidth),
      ).toBe(true);
      // Title, first picture and names share one left edge.
      const left = async (part: Locator) => (await part.boundingBox())!.x;
      const edge = await left(panel.locator('header h2'));
      expect(
        Math.abs((await left(panel.locator('[data-tool] svg').first())) - edge),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(
          (await left(panel.locator('[data-sandbox-place] > span').first())) -
            edge,
        ),
      ).toBeLessThanOrEqual(1);
      if (width === 1440) {
        // Below the tools at the left edge.
        const zoom = (await page
          .getByRole('button', { name: 'Reset map view' })
          .boundingBox())!;
        expect(frame.y).toBeGreaterThanOrEqual(zoom.y + zoom.height);
      }
      // With the round bar and the corner buttons, 70% of the map stays clear.
      if (width === 844)
        expect(
          (frame.width * frame.height) / (width * height),
        ).toBeLessThanOrEqual(0.26);
    });
  });
}

test('opens the game master tools from the sandbox panel', async ({ page }) => {
  await startSandboxBattle(page);
  await openSandbox(page);
  await page.getByRole('link', { name: 'Game Master Tools' }).click();
  await expect(page).toHaveURL(/mode=gm/);
  await expect(battlePanel(page)).toHaveAttribute('data-gm-tools', 'true');
});

/** Puts two more units on each side, so that the panel's list scrolls. */
async function fightWithThreeASide(page: Page): Promise<void> {
  await page.goto('/gameplay/sandbox');
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  await expect(fight).toBeEnabled();
  for (const [side, title] of [
    ['player', 'Your Units'],
    ['opponent', 'Enemy Units'],
  ] as const)
    for (const unit of ['Locust LCT-1V', 'Atlas AS7-D']) {
      const search = page.getByLabel(`Search units for ${title}`);
      if (!(await search.isVisible())) {
        const add = page.getByRole('button', {
          name: /^Add (Another )?Unit$/,
        });
        await (side === 'player' ? add.first() : add.last()).click();
      }
      await search.fill(unit);
      await page
        .getByTestId(`${side}-catalog-list`)
        .getByRole('button', { name: `Add ${unit}`, exact: true })
        .click();
    }
  await fight.click();
  await expect(page.locator('[data-battle-root]')).toBeVisible({
    timeout: 30_000,
  });
}

test.describe('the view under the sandbox panel at 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('stays still while taking away, asking and choosing a hex', async ({
    page,
  }) => {
    await fightWithThreeASide(page);
    /** Where a hex stands on the screen, once the map has stood still. */
    const hex = async () => {
      const read = () => page.getByTestId('hex-0-0').boundingBox();
      let now = await read();
      await expect
        .poll(
          async () => {
            const last = now;
            now = await read();
            return JSON.stringify(now) === JSON.stringify(last);
          },
          { intervals: [300] },
        )
        .toBe(true);
      return now!;
    };
    await openSandbox(page);
    const was = await hex();
    const still = async () => {
      const now = await hex();
      expect(Math.abs(now.x - was.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(now.y - was.y)).toBeLessThanOrEqual(2);
    };
    await page
      .getByRole('button', { name: /^Take Away Locust/ })
      .first()
      .click();
    await still();
    await page
      .getByRole('button', { name: 'Reset Battle', exact: true })
      .click();
    await still();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page
      .getByRole('button', { name: 'Automatic Resets', exact: true })
      .click();
    await still();
    await page.getByRole('button', { name: 'Close Automatic Resets' }).click();
    await openSandbox(page);
    const again = await hex();
    was.x = again.x;
    was.y = again.y;
    await page
      .getByRole('button', { name: /^Choose Hex for/ })
      .first()
      .click();
    await expect(page.getByTestId('arrival-hex-layer')).toBeAttached();
    await still();
  });
});

test.describe('the list of the sandbox panel at 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('never cuts the tool row after a press, with rows 44px apart', async ({
    page,
  }) => {
    await fightWithThreeASide(page);
    await openSandbox(page);
    const panel = battlePanel(page);
    const rows = panel.getByRole('region', { name: 'Enemy' }).locator('li');
    const tops = await rows.evaluateAll((each) =>
      each.map((row) => row.getBoundingClientRect().top),
    );
    expect(Math.round(tops[1]! - tops[0]!)).toBe(44);
    // The last row, so that the list has scrolled to reach it.
    await rows.last().getByRole('button').click();
    await expect(panel.getByRole('region', { name: 'Lost' })).toBeVisible();
    await expect(panel.locator('[data-tool="sandbox-resets"]')).toBeInViewport({
      ratio: 1,
    });
    await expect
      .poll(() =>
        panel
          .locator('[data-battle-scroll]')
          .evaluate((list) => list.scrollTop),
      )
      .toBe(0);
    await expect(panel.getByRole('button', { name: /^Respawn/ })).toBeFocused();
  });
});

for (const [width, height, hasTouch, inARow] of [
  [390, 844, true, 2],
  [1440, 900, false, 6],
] as const) {
  test.describe(`many maps at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test('rates one of 24 maps, opens it and fights on it', async ({
      page,
    }) => {
      await page.goto('/gameplay/sandbox');
      await page.getByRole('tab', { name: 'Generated Maps' }).click();
      await page.getByRole('button', { name: 'Many Maps' }).click();
      const fight = page.getByRole('button', { name: 'Fight', exact: true });
      // The sheet has no Fight and no reason for it.
      await expect(fight).toBeHidden();
      await expect(page.getByText('Open one map to fight on it.')).toBeHidden();
      const values = page.getByTestId('sandbox-battle-values');
      // The one in the bar; a phone has another among the marked maps.
      const line = page
        .locator('[data-action-bar]')
        .getByRole('button', { name: 'Options: No Resets' });
      const bar = page.locator('[data-action-bar]');
      if (hasTouch) {
        await expect(values).toBeHidden();
        await expect(line).toBeHidden();
        // While the maps are made the bar alone counts them.
        await expect(bar).toContainText(/\d+ of 24|Next 24/);
      } else {
        await expect(values).toBeVisible();
        await expect(line).toBeVisible();
      }
      await expect(page.getByTestId('sheet-sum')).toHaveText(
        /^24 maps(, \d+ with warnings)?(, \d+ without a playable map)?$/,
        { timeout: 90_000 },
      );
      if (hasTouch) {
        await expect(bar).not.toContainText('24 maps');
        await expect(
          bar.getByRole('button', { name: 'Next 24' }),
        ).toBeInViewport({ ratio: 1 });
        expect((await bar.boundingBox())!.height).toBeLessThan(80);
      }
      const pictures = page.getByTestId('map-tile');
      await expect(pictures).toHaveCount(24);
      const boxes = await pictures.evaluateAll((tiles) =>
        tiles.map((tile) => {
          const { x, y, width } = tile.getBoundingClientRect();
          return { x, y, width };
        }),
      );
      expect(boxes.filter((box) => box.y === boxes[0]!.y)).toHaveLength(inARow);
      if (hasTouch) expect(boxes[0]!.width).toBeGreaterThanOrEqual(160);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);

      const first = pictures.first();
      const name = (await first.getByTestId('map-tile-number').textContent())!;
      const bad = first.getByRole('button', { name: `Bad, ${name}` });
      const target = (await bad.boundingBox())!;
      if (hasTouch)
        expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(
          44,
        );
      /** How far down the sheet the first map stands, however it is scrolled. */
      const at = () =>
        first.evaluate(
          (tile) =>
            tile.getBoundingClientRect().y -
            tile.closest('[data-testid="many-maps"]')!.getBoundingClientRect()
              .y,
        );
      const before = await at();
      await bad.click();
      await expect(bad).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByText(/^1 bad$/).filter({ visible: true }),
      ).toBeVisible();
      // A mark moves no map.
      expect(Math.abs((await at()) - before)).toBeLessThan(1);

      await first.getByRole('button', { name: `Open ${name}` }).click();
      await expect(page.getByLabel('Map Number')).toHaveValue(
        name.replace('Map ', ''),
      );
      await expect(
        page.getByRole('button', { name: 'Bad', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('heading', { name })).toBeFocused();
      await expect(page.getByTestId('map-column')).toBeInViewport();
      if (hasTouch) await expect(values).toBeHidden();
      else await expect(values).toBeVisible();
      await expect(line).toBeVisible();

      // The finished sheet is still there, at the map that was opened.
      await page.getByRole('button', { name: 'Many Maps' }).click();
      const opened = page.getByRole('button', { name: `Open ${name}` });
      await expect(opened).toBeFocused();
      await expect(opened).toBeInViewport();
      // Its ring shows also after a touch.
      await expect(opened).toHaveCSS('box-shadow', /0px 0px 0px 2px/);
      await expect(pictures).toHaveCount(24);
      // Two marked maps stand side by side.
      await pictures
        .nth(1)
        .getByRole('button', { name: /^Good, Map/ })
        .click();
      await page.getByText(/^Marked Maps \(2\)$/).click();
      const compared = page.getByTestId('compared-map');
      await expect(compared).toHaveCount(2);
      const options = page
        .getByTestId('marked-maps')
        .getByRole('button', { name: 'Options: No Resets' });
      if (hasTouch) {
        // Over the choice of the two maps.
        expect((await options.boundingBox())!.y).toBeLessThan(
          (await page.getByLabel('First Map').boundingBox())!.y,
        );
      } else await expect(options).toBeHidden();
      // At the top of the list, Fight on This Map stands above the bar.
      await page
        .getByTestId('marked-maps')
        .evaluate((list) => list.scrollIntoView());
      if (!hasTouch)
        for (const map of await compared.all()) {
          const button = map.getByRole('button', {
            name: 'Fight on This Map',
          });
          await expect(button).toBeEnabled();
          const box = (await button.boundingBox())!;
          expect(box.y + box.height).toBeLessThanOrEqual(
            (await bar.boundingBox())!.y,
          );
        }
      expect((await compared.first().boundingBox())!.y).toBe(
        (await compared.last().boundingBox())!.y,
      );
      await opened.click();
      await fight.click();
      await expect(page.locator('[data-battle-root]')).toBeVisible({
        timeout: 30_000,
      });
    });

    test('goes on to the next 24 without moving the page', async ({ page }) => {
      await page.goto('/gameplay/sandbox');
      await page.getByRole('tab', { name: 'Generated Maps' }).click();
      await page.getByRole('button', { name: 'Many Maps' }).click();
      const sum = page.getByTestId('sheet-sum');
      await expect(sum).toHaveText(/^24 maps/, { timeout: 90_000 });
      const sheet = page.getByTestId('many-maps');
      // Where the next button is pressed: over the sheet, or a phone's bar.
      const next = (
        hasTouch ? page.locator('[data-action-bar]') : sheet
      ).getByRole('button', { name: 'Next 24' });
      await sum.evaluate((line) => line.scrollIntoView());
      // Next takes no press just after the last map: it was meant for Stop.
      await page.waitForTimeout(600);
      const at = async () => (await sheet.boundingBox())!.y;
      const before = await at();
      // Pressed where it stands: a locator's press may scroll the page first.
      const box = (await next.first().boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      if (hasTouch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect(sheet.getByTestId('map-tile')).not.toHaveCount(24);
      expect(Math.abs((await at()) - before)).toBeLessThan(1);
      await expect(sum).toHaveText(/^24 maps/, { timeout: 90_000 });
      if (hasTouch) return;
      await page.waitForTimeout(600);
      // The button under the sheet hands the focus to the one over it.
      await sheet.getByRole('button', { name: 'Next 24' }).last().click();
      await expect(
        sheet.getByRole('button', { name: /^(Stop|Next 24)$/ }).first(),
      ).toBeFocused();
    });

    test('folds both catalogues and sets the resets beside Fight', async ({
      page,
    }) => {
      await page.goto('/gameplay/sandbox');
      const fight = page.getByRole('button', { name: 'Fight', exact: true });
      await expect(fight).toBeEnabled();
      for (const side of ['player', 'opponent'])
        await expect(page.getByTestId(`${side}-catalog`)).toBeHidden();
      if (!hasTouch)
        for (const tab of ['Preset Maps', 'Generated Maps'])
          await expect(page.getByRole('tab', { name: tab })).toBeInViewport({
            ratio: 1,
          });
      const none = page.getByRole('button', { name: 'Options: No Resets' });
      await expect(none).toBeInViewport({ ratio: 1 });
      await expect(fight).toBeInViewport({ ratio: 1 });

      // The line opens the form here and starts nothing.
      await none.click();
      const dialog = page.getByRole('dialog', { name: 'Battle Options' });
      await expect(
        dialog.getByRole('checkbox', {
          name: 'Computer Finishes Crippled Units',
        }),
      ).toBeChecked();
      await dialog.getByRole('checkbox', { name: 'Damage' }).check();
      await dialog
        .getByLabel('When Any Unit Is Destroyed or Ejects')
        .selectOption('restart');
      await dialog.getByRole('button', { name: 'Close dialog' }).click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(/\/gameplay\/sandbox$/);
      const line = page.getByRole('button', {
        name: 'Options: Damage Each Round, Restart on Unit Loss',
      });
      await page.reload();
      await expect(line).toBeInViewport({ ratio: 1 });
      // Inside the button's height, with nothing of its words cut off.
      const whole = () =>
        line.evaluate((button) => ({
          height: button.getBoundingClientRect().height,
          cut:
            button.scrollHeight > button.clientHeight ||
            button.scrollWidth > button.clientWidth,
        }));
      expect((await whole()).height).toBeLessThan(48);
      expect((await whole()).cut).toBe(false);

      // The battle has them, and the setup page shows what it changes there.
      await fight.click();
      await page.getByTestId('sandbox-resets-sign').click({ timeout: 30_000 });
      const form = battlePanel(page).getByRole('group', {
        name: 'Automatic Resets',
      });
      await expect(
        form.getByRole('checkbox', { name: 'Damage' }),
      ).toBeChecked();
      await form.getByRole('checkbox', { name: 'Heat' }).check();
      await page.goto('/gameplay/sandbox');
      await expect(
        page.getByRole('button', {
          name: 'Options: Damage and Heat Each Round, Restart on Unit Loss',
        }),
      ).toBeVisible();
    });
  });
}

for (const [width, height, hasTouch] of [
  [390, 844, true],
  [1440, 900, false],
] as const) {
  test.describe(`computer battles at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test('counts them while the page stays usable, and keeps them on Stop', async ({
      page,
    }) => {
      await page.goto('/gameplay/sandbox');
      await page.getByRole('tab', { name: 'Generated Maps' }).click();
      const start = page.getByRole('button', {
        name: 'Test With Computer Battles',
      });
      await expect(start).toBeEnabled({ timeout: 30_000 });
      await start.click();
      await expect(page.getByText(/^[1-9]\d* of 100$/)).toBeVisible({
        timeout: 60_000,
      });
      const good = page.getByRole('button', { name: 'Good', exact: true });
      await good.click();
      await expect(good).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: 'Stop', exact: true }).click();
      const result = page.getByTestId('map-battles-result');
      await expect(result).toContainText(/Stopped after \d+ of 100 battles\./);
      await expect(result).toContainText(
        /South won \d+, north \d+, \d+ drawn\. Median [\d.]+ turns\./,
      );
      await expect(result).toContainText('No clear side.');

      // A result belongs to its map.
      await page.getByRole('button', { name: 'New Map', exact: true }).click();
      await expect(result).toHaveCount(0);
      await expect(start).toBeVisible();
    });
  });
}

for (const [width, height, hasTouch] of [
  [390, 844, true],
  [1440, 900, false],
] as const) {
  test.describe(`a large map at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test('takes a click and the keyboard on hexes that were out of view', async ({
      page,
    }) => {
      await fightOnGeneratedMap(page, 'Large, Radius 17');
      const grid = page.getByTestId('hex-grid');
      const [x, y] = [width / 2, height / 2];
      const touch = await page.context().newCDPSession(page);
      const send = (
        type: 'touchStart' | 'touchMove' | 'touchEnd',
        touchPoints: { x: number; y: number; id?: number }[],
      ) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
      // Closer, so that much of the map is out of view.
      if (hasTouch) {
        for (let apart = 40; apart <= 120; apart += 10)
          await send(apart === 40 ? 'touchStart' : 'touchMove', [
            { x: x - apart, y, id: 1 },
            { x: x + apart, y, id: 2 },
          ]);
        await send('touchEnd', []);
      } else
        for (let n = 0; n < 2; n++)
          await page.getByRole('button', { name: 'Zoom in' }).click();
      /** The hexes of which some part is on the screen. */
      const inView = () =>
        page.locator('g[data-hex][data-elevation]').evaluateAll((cells) =>
          cells
            .filter((cell) => {
              const box = cell.getBoundingClientRect();
              return (
                box.right > 0 &&
                box.bottom > 0 &&
                box.left < window.innerWidth &&
                box.top < window.innerHeight
              );
            })
            .map((cell) => cell.getAttribute('data-hex')!),
        );
      const enemy = () =>
        page.evaluate(() => {
          const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
          const { q, r } = Object.entries(session!.currentState.units).find(
            ([id, unit]) => id.startsWith('opponent') && !unit.hasRetreated,
          )?.[1].position ?? { q: NaN, r: NaN };
          return `${q},${r}`;
        });
      /** Takes the enemy away, and gives the hexes that can have it back. */
      const chooseHex = async (): Promise<string[]> => {
        await openSandbox(page);
        await page
          .getByRole('button', { name: /^Take Away Centurion/ })
          .click();
        await page
          .getByRole('button', { name: /^Choose Hex for Centurion/ })
          .click();
        const marks = page.getByTestId(/^arrival-hex--?\d/);
        await expect(marks.first()).toBeAttached();
        return marks.evaluateAll((all) =>
          all.map((mark) => mark.dataset.testid!.replace('arrival-hex-', '')),
        );
      };

      /** One drag of the map to the left, by finger or mouse. */
      const drag = async (): Promise<void> => {
        const steps = Array.from({ length: 13 }, (_, step) => ({
          x: x + 150 - step * 25,
          y,
        }));
        for (const [step, at] of steps.entries()) {
          if (hasTouch)
            await send(step === 0 ? 'touchStart' : 'touchMove', [at]);
          else await page.mouse.move(at.x, at.y);
          if (!hasTouch && step === 0) await page.mouse.down();
        }
        if (hasTouch) await send('touchEnd', []);
        else await page.mouse.up();
      };
      /** The hex in the middle, once the map has stood still. */
      const middle = async (): Promise<string> => {
        let now = '';
        await expect
          .poll(
            async () => {
              const last = now;
              now = await page.evaluate(
                ([left, top]) =>
                  document
                    .elementFromPoint(left!, top!)
                    ?.closest<SVGElement>('[data-hex]')?.dataset.hex ?? '',
                [x, y],
              );
              return now !== '' && now === last;
            },
            { intervals: [300] },
          )
          .toBe(true);
        return now;
      };

      // By pointer: drag to a hex that was out of view, and press it.
      let open = await chooseHex();
      let first = await inView();
      expect(first.length).toBeLessThan(919);
      let goal = await middle();
      for (let n = 0; n < 8 && first.includes(goal); n++) {
        await drag();
        goal = await middle();
      }
      expect(first).not.toContain(goal);
      expect(open).toContain(goal);
      if (hasTouch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect.poll(enemy).toBe(goal);

      // By keyboard: the cursor walks out of the view, and the map follows.
      open = await chooseHex();
      first = await inView();
      await grid.focus();
      const cursor = async () =>
        /Hex (-?\d+,-?\d+)\. Elevation/.exec(
          (await page.getByText(/^Hex -?\d+,-?\d+\. Elevation/).textContent())!,
        )![1]!;
      await page.keyboard.press('ArrowDown');
      goal = await cursor();
      for (let n = 0; n < 34; n++) {
        if (!first.includes(goal) && open.includes(goal)) break;
        await page.keyboard.press('ArrowDown');
        goal = await cursor();
      }
      expect(first).not.toContain(goal);
      await expect(
        page.getByTestId('tabletop-keyboard-cursor'),
      ).toBeInViewport();
      expect(await inView()).toContain(goal);
      await page.keyboard.press('Enter');
      await expect.poll(enemy).toBe(goal);
    });
  });
}
