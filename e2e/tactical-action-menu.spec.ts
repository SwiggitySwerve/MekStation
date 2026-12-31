/**
 * Tactical action menu — Wave 7.2 PR-D end-to-end spec.
 *
 * Verifies the action dock mounts at the bottom of the battle screen,
 * and surfaces phase-appropriate commands grouped by category.
 *
 * The demo is a live version 4 battle on the shared edge controls. The
 * dock lives in the Orders panel, which a wide board shows for as long as a
 * unit moves; irreversible orders move to the battle menu. Each test reaches
 * them through the visible controls and reads the store only.
 *
 * Covers task 4.3's flows at the surface level:
 *   - Movement-phase dock inside the Orders panel
 *   - Command counts, visibility and the confirmation of irreversible orders
 *   - The orders menu of a hex or unit, by right click and by key
 *
 * @tags @smoke @game @wave-7-2
 */

import { test, expect, type Page } from '@playwright/test';

import { readDemoTurn } from './fixtures/game';
import { beginPlayerMovement } from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance,
  battleMenu,
  battlePanel,
  closeBattlePanel,
  leaveOrders,
} from './helpers/sharedBattle';
import { GameSessionPage } from './pages/game.page';

/** Lead movement with the Atlas. Its orders stand on a wide board at once. */
async function showMovementOrders(page: Page): Promise<void> {
  await beginPlayerMovement(page);
  await expect(battlePanel(page)).toHaveAttribute(
    'data-battle-panel',
    'orders',
  );
  await expect(page.getByTestId('compact-orders')).toHaveCount(0);
}

/** Open the battle menu, which hosts the irreversible orders. */
async function openBattleMenu(page: Page): Promise<void> {
  await battleMenu(page).click();
  await expect(battlePanel(page)).toHaveAttribute('data-battle-panel', 'menu');
}

test.describe('Tactical Action Menu @smoke @game @wave-7-2', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const session = new GameSessionPage(page);
    await session.navigate('demo');
    await session.waitForGameLoaded();
    await expect(page.getByTestId('desktop-battle')).toBeVisible();
    await expect(battleAdvance(page)).toContainText('Roll Initiative');
  });

  test('TacticalActionDock mounts inside the bottom-dock slot', async ({
    page,
  }) => {
    // The dock stays mounted and lends its controls to the edge menu.
    // With no plotted route the toolbar itself takes no map space.
    const dock = page.locator('[data-testid="tactical-action-dock"]');
    await expect(dock).toHaveCount(1);
    await expect(dock).toBeHidden();

    await showMovementOrders(page);
    await expect(dock).toHaveCount(1);
    const panel = battlePanel(page);
    const toolbar = panel.getByRole('toolbar', {
      name: 'Tactical action dock',
    });
    await expect(toolbar).toHaveCount(1);
    await expect(
      toolbar.getByRole('group', { name: 'Movement intent composer' }),
    ).toHaveCount(1);
    const hold = page
      .getByTestId('compact-hold')
      .getByRole('button', { name: /^Hold Position/ });
    await expect(hold).toBeInViewport({ ratio: 1 });
    await expect(hold).toBeEnabled();
    // Every posture is on the board, with nothing to open first.
    await expect(
      panel.getByRole('button', { name: 'More movement options' }),
    ).toHaveCount(0);
    const postures = panel
      .getByTestId('movement-posture-palette')
      .getByRole('button');
    await expect(postures).not.toHaveCount(0);
    for (const posture of await postures.all()) {
      await expect(posture).toBeInViewport({ ratio: 1 });
      await expect(posture).toHaveAccessibleName(/, \d+ MP/);
      await expect(posture).toHaveAttribute('title', /^\S.* · /);
    }

    // Escape leaves the orders where they are, and the dock stays mounted.
    await leaveOrders(page);
    await expect(dock).toHaveCount(1);
    // Another panel takes their place and gives it back when it closes.
    await openBattleMenu(page);
    await expect(postures.first()).toBeHidden();
    await closeBattlePanel(page);
    await expect(battleMenu(page)).toBeFocused();
    await expect(postures.first()).toBeVisible();
  });

  test('dock renders command groups by category', async ({ page }) => {
    // While the Atlas owes its move, Eject is an available irreversible
    // order: the dock groups it under utility and hands it to the menu.
    await beginPlayerMovement(page);
    await openBattleMenu(page);

    const groups = battlePanel(page).locator('[data-testid^="command-group-"]');
    expect(await groups.count()).toBeGreaterThanOrEqual(1);
    const danger = battlePanel(page).getByTestId(
      'command-group-utility-danger',
    );
    await expect(danger).toBeVisible();
    await expect(danger).toHaveAccessibleName(
      'Irreversible orders, each asks for confirmation',
    );
    // Every grouped button names its own category.
    const buttons = page.locator(
      '[data-testid^="command-group-"] [data-testid^="command-btn-"]',
    );
    const count = await buttons.count();
    expect(count).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const group = await button.evaluate(
        (node) =>
          node
            .closest('[data-testid^="command-group-"]')
            ?.getAttribute('data-testid') ?? '',
      );
      const category = await button.getAttribute('data-command-category');
      expect(group.startsWith(`command-group-${category}`), group).toBe(true);
    }
  });

  test('command buttons carry data-command-id + data-command-category', async ({
    page,
  }) => {
    await beginPlayerMovement(page);
    await openBattleMenu(page);
    const panel = battlePanel(page);

    const eject = panel.getByTestId('command-btn-utility.eject');
    await expect(eject).toBeVisible();
    await expect(eject).toHaveAttribute('data-command-id', 'utility.eject');
    await expect(eject).toHaveAttribute('data-command-category', 'utility');
    await expect(eject).toHaveAttribute('data-command-danger', 'true');
    await expect(
      panel.getByTestId('command-group-utility-danger'),
    ).toBeVisible();

    // The demo is a live engine session, so Concede is the session's own
    // control in the menu; the registry copy is suppressed, never doubled.
    await expect(page.getByTestId('command-btn-utility.concede')).toHaveCount(
      0,
    );
    const concede = panel.getByTestId('concede-button');
    await expect(concede).toBeVisible();
    await expect(concede).toHaveAccessibleName('Concede Match');

    // Concede asks first; cancelling records nothing.
    const before = (await readDemoTurn(page)).eventCount;
    await concede.click();
    await expect(panel.getByTestId('concede-confirm-text')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(panel.getByTestId('concede-cancel')).toBeFocused();
    await panel.getByTestId('concede-cancel').click();
    await expect(page.getByTestId('concede-confirm-text')).toBeHidden();
    await expect(concede).toBeFocused();

    for (const [width, height] of [
      [1280, 720],
      [390, 844],
      [740, 360],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
      for (const [trigger, name] of [
        [eject, 'Eject?'],
        [concede, 'Concede match?'],
      ] as const) {
        await trigger.click();
        const review = panel.getByRole('group', { name, exact: true });
        await expect(page.getByRole('dialog')).toHaveCount(0);
        const cancel = review.getByRole('button', { name: 'Cancel' });
        await expect(cancel).toBeFocused();
        await expect(cancel).toBeInViewport({ ratio: 1 });
        // Crossing the map on the way to the answer must not take it away.
        const map = (await page.getByTestId('hex-grid').boundingBox())!;
        for (const part of [0.3, 0.4, 0.5])
          await page.mouse.move(
            map.x + map.width * part,
            map.y + map.height * part,
          );
        const confirm = review.getByRole('button', {
          name: /^(Confirm Eject|Concede Match)$/,
        });
        await confirm.click({ trial: true });
        await expect(confirm).toBeInViewport({ ratio: 1 });
        await cancel.click();
        await expect(review).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
    }

    // The smallest phones show the whole question and two thumb-sized answers.
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
      await concede.click();
      const review = panel.getByRole('group', {
        name: 'Concede match?',
        exact: true,
      });
      await expect(review).toBeInViewport({ ratio: 1 });
      for (const name of ['Cancel', 'Concede Match']) {
        const answer = review.getByRole('button', { name, exact: true });
        await expect(answer).toBeInViewport({ ratio: 1 });
        const box = (await answer.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await review.getByRole('button', { name: 'Cancel' }).click();
      await expect(review).toHaveCount(0);
    }
    expect((await readDemoTurn(page)).eventCount).toBe(before);
  });

  test('a right click or the menu key offers the orders on the map', async ({
    page,
  }) => {
    await beginPlayerMovement(page);
    const hex = await page.evaluate(() => {
      const host =
        window.__ZUSTAND_STORES__!.gameplay.getState().interactiveSession!;
      const unitId = host.getActiveUnitId()!;
      const { q, r } = host.getState().units[unitId].position;
      return `${q},${r}`;
    });
    const menu = page.getByRole('menu', { name: /^Orders for / });
    const items = menu.getByRole('menuitem');

    // The acting unit's menu carries the dock's own movement orders.
    await page
      .locator(`[data-token-map-position="${hex}"]`)
      .first()
      .click({ button: 'right' });
    await expect(menu).toHaveAttribute('data-side', 'own');
    await expect(menu.getByRole('menuitem', { name: /^Evade/ })).toBeVisible();
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // The menu key opens the same menu at the keyboard's hex.
    await page.getByTestId('hex-grid').focus();
    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeVisible();
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Escape');

    // An order from the menu is the composer's own: it is drafted there, and
    // nothing is committed yet.
    const before = (await readDemoTurn(page)).eventCount;
    await page
      .locator(`[data-token-map-position="${hex}"]`)
      .first()
      .click({ button: 'right' });
    await menu.getByRole('menuitem', { name: /^Evade/ }).click();
    await expect(menu).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          window
            .__ZUSTAND_STORES__!.gameplay.getState()
            .movementIntent.items.map((item) => item.kind),
        ),
      )
      .toEqual(['posture']);
    expect((await readDemoTurn(page)).eventCount).toBe(before);
  });
});
