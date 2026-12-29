import { expect, test, type Locator } from '@playwright/test';

import { expectContentFits, expectTouchTargets } from './helpers/compactLayout';
import {
  expectGuideClear,
  expectGuidedNamesClear,
  logButton,
} from './helpers/guideLayout';
import { expectNoOverlap } from './helpers/layout';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });
test.setTimeout(120_000);

async function expectGuidedNotice(messages: Locator) {
  const page = messages.page();
  const view = page.getByTestId('map-view-toggle');
  await expectNoOverlap(
    [
      { label: 'Notification', locator: messages },
      { label: 'View', locator: view },
      {
        label: 'Team size',
        locator: page.getByRole('combobox', { name: 'Team size' }),
      },
      {
        label: 'Back',
        locator: page.getByRole('link', { name: 'Back to gameplay' }),
      },
    ],
    'Guided battle',
  );
  await expectContentFits(messages);
  await expectTouchTargets(messages);
  await expectGuidedNamesClear(messages);
  if (page.viewportSize()!.width === 320)
    await expectGuideClear(page, 'connection notice');
  await view.click({ trial: true });
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 1440, height: 900 },
]) {
  test.describe(`Battle notifications at ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width === 320 });

    for (const [name, route, board] of [
      ['solo', '/gameplay/games/demo', 'compact-status'],
      ['guided', '/gameplay/demo', 'demo-board'],
      ['replay', '/gameplay/games/demo/replay', 'replay-controls'],
    ] as const) {
      test(`${name} replaces the offline row when the connection returns`, async ({
        page,
        context,
      }, info) => {
        await page.goto(route, {
          waitUntil: 'domcontentloaded',
          timeout: 60_000,
        });
        await expect(page.getByTestId(board)).toBeVisible({ timeout: 30_000 });
        if (name === 'replay') {
          await expect(page.getByTestId('hex-map-container')).toBeVisible();
        }
        await page.evaluate(() => document.fonts.ready);
        const messages = page.getByRole('list', { name: 'Battle messages' });
        const warning = messages
          .locator('[data-battle-message="recovery"]')
          .filter({ hasText: 'No internet connection' });
        const appToasts = page.getByTestId('toast-container');
        try {
          await context.setOffline(true);
          await expect(warning).toHaveCount(1);
          await expect(warning).toBeInViewport({ ratio: 1 });
          await expect(appToasts).toHaveCount(0);
          const dismiss = warning.getByRole('button', {
            name: 'Dismiss notification',
          });
          await dismiss.click({ trial: true });
          if (name === 'guided') await expectGuidedNotice(messages);
          await page.screenshot({
            path: info.outputPath(`offline-${name}-${viewport.width}.png`),
          });
        } finally {
          await context.setOffline(false);
        }
        await expect(messages.getByText('Back online')).toBeInViewport({
          ratio: 1,
        });
        await expect(page.getByText('No internet connection')).toHaveCount(0);
        await expect(appToasts).toHaveCount(0);
        if (name === 'guided') await expectGuidedNotice(messages);
        await page.screenshot({
          path: info.outputPath(`online-${name}-${viewport.width}.png`),
        });
        if (name === 'guided' && viewport.width === 320) {
          await page.setViewportSize({ width: 320, height: 460 });
          try {
            await context.setOffline(true);
            await expect(warning).toBeVisible();
            await expectGuidedNotice(messages);
            await warning
              .getByRole('button', { name: 'Dismiss notification' })
              .tap();
            await expect(messages).toHaveCount(0);
            await logButton(page).click({ trial: true });
          } finally {
            await context.setOffline(false);
          }
        }
      });
    }
  });
}
