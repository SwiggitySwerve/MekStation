/**
 * The sandbox in the real app: choose two units, fight, reset, go back to the
 * setup, and finish a battle that Games must never list.
 *
 * @tags @game
 */
import { test, expect, type Page } from '@playwright/test';

import { battleMenu, battlePanel } from './helpers/sharedBattle';

test.setTimeout(90_000);

/** Picks one unit for each side and starts the battle. */
async function startSandboxBattle(page: Page): Promise<void> {
  await page.goto('/gameplay/sandbox');
  const fight = page.getByRole('button', { name: 'Fight', exact: true });
  await expect(fight).toBeDisabled();
  for (const [side, title, unit] of [
    ['player', 'Your Units', 'Atlas AS7-D'],
    ['opponent', 'Enemy Units', 'Locust LCT-1V'],
  ]) {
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

  await page.goto('/gameplay/games');
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  await expect(page.locator('a[href*="/gameplay/games/sandbox"]')).toHaveCount(
    0,
  );
  await expect(page.locator('[data-testid^="game-card-"]')).toHaveCount(0);
});
