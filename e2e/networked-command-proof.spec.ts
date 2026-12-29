import type { Locator } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { expectBattleRoot, openBattleDetails } from './helpers/sharedBattle';
import { assertNoMekStationLoading } from './helpers/wait';

/**
 * The control is wholly inside the viewport and its centre point hits the
 * control itself, so no clipping dock or overlay covers it.
 */
async function expectFullyInViewAndHittable(
  control: Locator,
  name: string,
): Promise<void> {
  await expect(control, name).toBeVisible();
  const box = await control.boundingBox();
  expect(box, name + ' has a box').not.toBeNull();
  const viewport = control.page().viewportSize();
  expect(viewport, 'viewport size').not.toBeNull();
  if (!box || !viewport) return;
  expect(box.width, name + ' width').toBeGreaterThan(0);
  expect(box.height, name + ' height').toBeGreaterThan(0);
  expect(box.x, name + ' left edge').toBeGreaterThanOrEqual(0);
  expect(box.y, name + ' top edge').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, name + ' right edge').toBeLessThanOrEqual(
    viewport.width,
  );
  expect(box.y + box.height, name + ' bottom edge').toBeLessThanOrEqual(
    viewport.height,
  );
  const hitsCentre = await control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return hit !== null && element.contains(hit);
  });
  expect(hitsCentre, name + ' centre is hittable').toBe(true);
}

test.describe('Networked command browser proof', () => {
  test('keeps host GM intervention, guest intent, redacted result, reconnect, and replay consistent', async ({
    page,
  }, testInfo) => {
    await page.goto('/e2e/networked-command-proof');
    await assertNoMekStationLoading(page);
    await page.getByTestId('network-proof-reset').click();
    await expectBattleRoot(page);
    await openBattleDetails(page, 'Match Details');

    await expect(page.getByTestId('networked-game-surface')).toBeVisible();
    await expect(
      page.getByTestId('network-command-authority-summary'),
    ).toContainText('Host tactical authority');
    await expect(
      page.getByTestId('network-command-authority-private'),
    ).toContainText('You see private details');
    await expect(
      page.getByTestId('networked-gm-rewind-controls'),
    ).toBeVisible();

    await page.getByTestId('networked-gm-rewind-preview-btn').click();
    await expect(
      page.getByTestId('network-proof-preview-status'),
    ).toContainText('Preview ready');

    await page.getByTestId('gm-rewind-confirm').click();
    await page.getByTestId('gm-rewind-cancel').click();
    await openBattleDetails(page, 'Match Details');
    await expect(page.getByTestId('network-command-result-feed')).toContainText(
      'Atlas armor corrected by the host GM.',
    );
    const replayCountBefore = await page
      .getByTestId('network-proof-replay-event-count')
      .innerText();

    await page.getByTestId('network-proof-role-guest').click();
    await openBattleDetails(page, 'Match Details');
    await expect(
      page.getByTestId('network-command-authority-summary'),
    ).toContainText('Guest public mirror');
    await expect(
      page.getByTestId('network-command-authority-public-only'),
    ).toContainText('You see public results');
    await expect(page.getByTestId('networked-gm-rewind-controls')).toHaveCount(
      0,
    );
    await expect(page.locator('body')).not.toContainText('GM-private');
    await expect(
      page.getByTestId('network-command-authority-private'),
    ).toHaveCount(0);
    await expect(page.getByTestId('network-command-authority-path')).toHaveText(
      'Host checks orders',
    );
    await expect(page.getByTestId('network-command-result-feed')).toContainText(
      'Atlas armor corrected by the host GM.',
    );
    await expect(
      page.getByTestId('network-command-result-feed'),
    ).not.toContainText('Hidden GM adjudication');
    await expect(
      page.getByTestId('network-command-result-feed'),
    ).not.toContainText('Secret objective');

    // Reviewing and cancelling a concession leaves the guest's orders unchanged.
    const intentLog = page.getByTestId('network-proof-intent-log');
    const concedeEntries = intentLog
      .locator('li')
      .filter({ hasText: 'pid_guest:concede' });
    const confirmConcede = page.getByTestId('concede-button-confirm');
    const cancelConcede = page.getByTestId('concede-button-cancel');
    const intentLogBefore = await intentLog.innerText();
    await expect(concedeEntries).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('guest-before-concede.png'),
    });

    await page.getByTestId('concede-button').click();
    await expect(confirmConcede).toBeVisible();
    await expect(confirmConcede).toHaveAccessibleName('Concede Match');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const confirmation = page.getByRole('group', { name: 'Concede Match?' });
    await expectFullyInViewAndHittable(
      confirmation.getByText('Concede Match?', { exact: true }),
      'concede title',
    );
    await expectFullyInViewAndHittable(confirmConcede, 'concede confirm');
    await expectFullyInViewAndHittable(cancelConcede, 'concede cancel');
    await expect(cancelConcede).toHaveAccessibleName('Cancel');
    await expect(concedeEntries).toHaveCount(0);
    await expect(intentLog).toHaveText(intentLogBefore);
    await page.screenshot({
      path: testInfo.outputPath('guest-concede-confirmation.png'),
    });

    await cancelConcede.click();
    await expect(confirmConcede).toHaveCount(0);
    await expect(concedeEntries).toHaveCount(0);
    await expect(intentLog).toHaveText(intentLogBefore);

    await page.getByTestId('concede-button').click();
    await expectFullyInViewAndHittable(confirmConcede, 'concede confirm');
    await confirmConcede.click();
    await expect(confirmConcede).toHaveCount(0);
    await expect(intentLog).toContainText('pid_guest:concede');
    await expect(concedeEntries).toHaveCount(1);
    await page.screenshot({
      path: testInfo.outputPath('guest-after-concede.png'),
    });

    await page.reload();
    await assertNoMekStationLoading(page);
    await expectBattleRoot(page);
    await openBattleDetails(page, 'Match Details');
    await expect(page.getByTestId('networked-game-surface')).toBeVisible();
    await expect(
      page.getByTestId('network-command-authority-summary'),
    ).toContainText('Guest public mirror');
    await expect(
      page.getByTestId('network-proof-replay-event-count'),
    ).toHaveText(replayCountBefore);
    await expect(page.getByTestId('network-command-result-feed')).toContainText(
      'Atlas armor corrected by the host GM.',
    );
    await expect(
      page.getByTestId('network-command-result-feed'),
    ).not.toContainText('Hidden GM adjudication');
    await expect(
      page.getByTestId('network-command-result-feed'),
    ).not.toContainText('Secret objective');
    await expect(concedeEntries).toHaveCount(1);
  });
});
