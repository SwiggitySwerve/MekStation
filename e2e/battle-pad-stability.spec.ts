/**
 * @spec docs/features/playing-a-battle.md#the-battle-screen
 */
import { expect, test, type Locator } from '@playwright/test';

import {
  beginPlayerMovement,
  readBattleDraft,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import {
  expectClearBoard,
  expectOpenPadCorners,
  showPad,
} from './helpers/mobileBattle';

async function square(button: Locator) {
  await expect(button).toBeInViewport({ ratio: 1 });
  const box = await button.boundingBox();
  expect(box).toMatchObject({ width: 44, height: 44 });
  return box!;
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 568, height: 320 },
  { width: 1440, height: 900 },
]) {
  test(`the movement pad folds in place and stays under the first step at ${viewport.width}px @game`, async ({
    page,
  }, info) => {
    const wide = viewport.width === 1440;
    await page.setViewportSize(viewport);
    await startInteractiveQuickSkirmish(page, undefined, 987);
    await beginPlayerMovement(page);
    await expect(page.getByTestId('movement-bands')).toBeVisible();
    const centre = page.getByTestId('facing-picker-trigger');
    const forward = page.getByTestId('step-forward');
    const choice = page.getByTestId(
      wide ? 'posture-action-HULL_DOWN' : 'compact-orders',
    );
    const board = page.getByTestId('map-viewport-sizer');
    await forward.click({ trial: true });
    const start = await square(centre);
    const next = await square(forward);
    const beside = await square(choice);
    const camera = await board.getAttribute('viewBox');
    expect(camera).toBeTruthy();
    const before = await readBattleDraft(page);
    await showPad(page, false);
    await expect(forward).toHaveCount(0);
    expect(await square(centre)).toEqual(start);
    expect(await square(choice)).toEqual(beside);
    await expectOpenPadCorners(page);
    await expect(board).toHaveAttribute('viewBox', camera!);
    await page.screenshot({ path: info.outputPath('folded.png') });
    await showPad(page);
    expect(await square(forward)).toEqual(next);
    expect(await readBattleDraft(page)).toEqual(before);

    await forward.click();
    await expect(page.getByTestId('undo-step')).toBeVisible();
    expect(await square(centre)).toEqual(start);
    expect(await square(forward)).toEqual(next);
    expect(await square(choice)).toEqual(beside);
    await page.screenshot({ path: info.outputPath('first-step.png') });
    if (!wide) {
      await expectClearBoard(page, 'First step');
      return;
    }
    const walk = page.getByTestId('budget-option-walk');
    const speed = await square(walk);
    for (const opener of ['compact-unit', 'compact-map', 'compact-menu']) {
      await page.getByTestId(opener).click();
      await expect(page.getByTestId('compact-panel')).toHaveAttribute(
        'data-battle-panel',
        opener.slice('compact-'.length),
      );
      expect(await square(choice)).toEqual(beside);
      expect(await square(walk)).toEqual(speed);
      expect(await square(centre)).toEqual(start);
      await walk.click({ trial: true });
      await choice.click({ trial: true });
      await page.screenshot({ path: info.outputPath(`${opener}.png`) });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('compact-panel')).toHaveAttribute(
        'data-battle-panel',
        'orders',
      );
    }
  });
}
