import { expect, test, type Page } from '@playwright/test';

import {
  showForce,
  closeBattleRoster,
  expectBattleRoster,
  expectSharedDesktopBattle,
} from './helpers/battleRail';
import {
  beginPlayerMovement,
  readBattleDraft as draft,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import {
  closeBattlePanel,
  expectPanelClosed,
  mapTools,
} from './helpers/sharedBattle';

const SIZE = { width: 1024, height: 768 };
const SEED = 987;
/** Eight stock demo designs from the Quick Game picker; repeats are legal. */
const EIGHT_UNITS = [
  /Atlas AS7-D/i,
  /Marauder MAD-3R/i,
  /Wolverine WVR-6R/i,
  /Locust LCT-1V/i,
  /Hunchback HBK-4G/i,
  /Shadow Hawk SHD-2H/i,
  /Wolverine WVR-6R/i,
  /Hunchback HBK-4G/i,
] as const;

/** What the rail shows as selected or acting, read from its buttons. */
const railMarks = (page: Page) =>
  page
    .getByTestId('tactical-turn-rail')
    .locator('button[data-testid^="rail-unit-"]')
    .evaluateAll((buttons) =>
      buttons
        .filter(
          (b) =>
            b.getAttribute('aria-current') === 'true' ||
            b.getAttribute('aria-pressed') === 'true',
        )
        .map(
          (b) =>
            b.getAttribute('data-testid') +
            ':' +
            b.getAttribute('aria-current') +
            ':' +
            b.getAttribute('aria-pressed'),
        ),
    );

async function expectFullMap(page: Page) {
  const map = page.getByTestId('hex-map-container');
  await expect
    .poll(async () => {
      const box = await map.boundingBox();
      return (
        box && { width: Math.round(box.width), height: Math.round(box.height) }
      );
    })
    .toEqual(SIZE);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('eight-unit desktop roster opens from the shared phase pill over a full-width map at 1024x768 @game', async ({
  page,
}, info) => {
  await page.setViewportSize(SIZE);
  await startInteractiveQuickSkirmish(page, EIGHT_UNITS, SEED);
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await beginPlayerMovement(page);
  await expectFullMap(page);
  // Only the root keeps a desktop name; every edge control is shared.
  await expectSharedDesktopBattle(page);

  // Both teams live behind the phase pill, not over the board.
  const rail = page.getByTestId('tactical-turn-rail');
  await expect(rail).toHaveCount(1);
  await expect(rail).toBeHidden();
  const before = await draft(page);
  const marks = await railMarks(page);
  const pill = page.getByTestId('compact-focus');
  const focus = await pill.textContent();
  const root = page.getByTestId('desktop-battle');
  const focusedUnit = await root.getAttribute('data-focus-unit');

  // Keyboard opens the turn order; both forces, the active cell and every
  // cell (by pointer after scrolling, and by Tab) are reachable.
  const { panel } = await expectBattleRoster(page);
  const cells = (side: string) =>
    rail
      .getByTestId(`rail-force-${side}-list`)
      .locator('button[data-testid^="rail-unit-"]');
  await showForce(rail, 'allied');
  await expect(cells('allied')).toHaveCount(EIGHT_UNITS.length);
  await showForce(rail, 'opposing');
  await expect(cells('opposing').first()).toBeVisible();
  await rail.getByTestId('rail-force-opposing').getByRole('button').click();
  await expect(rail.getByTestId('rail-force-pending-list')).toBeVisible();
  await expect(rail.locator('button[aria-current="true"]')).toHaveCount(1);
  await expectFullMap(page);
  await page.screenshot({
    path: info.outputPath('floating-roster.png'),
    animations: 'disabled',
  });
  // Reading and tabbing the roster neither selects nor stages anything.
  expect(await railMarks(page)).toEqual(marks);
  await expect(pill).toHaveText(focus ?? '');
  await expect(page.getByTestId('record-sheet-panel')).toBeHidden();
  expect(await draft(page)).toEqual(before);
  await closeBattleRoster(page);
  await expectFullMap(page);

  // The name pill opens the allies. Arrow keys move between them and a click
  // moves the camera focus to that ally without staging or committing orders.
  await pill.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toHaveAttribute('data-battle-panel', 'team');
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('compact-status')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(panel).toBeInViewport({ ratio: 1 });
  const allies = panel.locator('button[data-unit-id]');
  await expect(allies).toHaveCount(EIGHT_UNITS.length);
  const stop = panel.locator('button[data-unit-id][tabindex="0"]');
  await expect(stop).toHaveCount(1);
  await expect(stop).toBeFocused();
  const ids = await allies.evaluateAll((all) =>
    all.map((b) => b.getAttribute('data-unit-id')!),
  );
  const idle = await allies.evaluateAll((all) =>
    all
      .filter((b) => b.getAttribute('aria-current') !== 'true')
      .map((b) => b.getAttribute('data-unit-id')!),
  );
  const start = ids.indexOf((await stop.getAttribute('data-unit-id'))!);
  await page.keyboard.press('ArrowDown');
  await expect(allies.nth((start + 1) % ids.length)).toBeFocused();
  await page.keyboard.press('End');
  await expect(allies.last()).toBeFocused();
  await expect(allies.last()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Home');
  await expect(allies.first()).toBeFocused();
  await expect(allies.first()).toBeInViewport({ ratio: 1 });
  // A waiting ally, so the move is a camera focus change, not the activation.
  const targetId = idle.find((id) => id !== focusedUnit)!;
  expect(targetId).toBeTruthy();
  const target = panel.locator(`button[data-unit-id="${targetId}"]`);
  await target.click();
  await expect(root).toHaveAttribute('data-focus-unit', targetId);
  const focused = await draft(page);
  expect(focused.events).toBe(before.events);
  expect(focused.items).toEqual(before.items);
  expect(focused.attack).toEqual(before.attack);
  if ((await panel.getAttribute('data-battle-panel')) === 'team')
    await page.keyboard.press('Escape');
  await expectPanelClosed(page);
  await expect(pill).toBeFocused();
  await expectFullMap(page);

  // Map tools float over the board; the map keeps its full size.
  const tools = await mapTools(page, 'View');
  await expect(tools).toHaveAttribute('data-battle-panel', 'map');
  await expectFullMap(page);
  await expect(rail).toBeHidden();
  await page.screenshot({
    path: info.outputPath('floating-roster-map.png'),
    animations: 'disabled',
  });
  await closeBattlePanel(page);
  await expect(page.getByTestId('compact-map')).toBeFocused();
  await expectFullMap(page);

  // Nothing above committed an order.
  expect((await draft(page)).events).toBe(before.events);
});
