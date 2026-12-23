/**
 * The campaign Options page: a changed option is saved and still there after a
 * reload, and the page fits a desktop and a phone screen.
 *
 * @tags @subsystem:economy
 */
import { expect, test } from '@playwright/test';

import { seedSavedCampaign } from './helpers/campaignFlow';

for (const [screen, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(
    `changed options survive a reload on a ${screen}`,
    { tag: ['@subsystem:economy'] },
    async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await seedSavedCampaign(page, 'Options');
      await page.getByRole('group', { name: 'Command' }).click();
      await page.getByRole('link', { name: 'Options', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/${id}/options$`));

      const taxRate = page.getByLabel('Tax Rate (%)');
      await expect(page.getByLabel('Pay Salaries')).toBeVisible();
      await expect(taxRate).toHaveCount(0);
      await page.getByLabel('Salaries By Role').check();
      await expect(taxRate).toHaveValue('10');

      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().includes(`/api/campaigns/${id}`) &&
          response.ok() &&
          response.request().postData()?.includes('"taxRate":7') === true,
        { timeout: 30_000 },
      );
      await taxRate.fill('7');
      await taxRate.press('Tab');
      await saved;
      await page.reload();

      await expect(page.getByLabel('Salaries By Role')).toBeChecked();
      await expect(taxRate).toHaveValue('7');
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`options-${screen}.png`),
        fullPage: true,
      });
    },
  );
