/**
 * The campaign Options page: an option found by search, a group price and a
 * dependent option are saved, kept over a reload and reset after a question,
 * on a desktop and on a phone screen.
 *
 * @tags @subsystem:economy
 */
import { expect, test, type Page } from '@playwright/test';

import { seedSavedCampaign } from './helpers/campaignFlow';
import { sentText } from './helpers/sentBody';

/** Does `change`, then waits for a campaign save whose body passes `holds`. */
async function saved(
  page: Page,
  id: string,
  holds: (body: string) => boolean,
  change: () => Promise<unknown>,
): Promise<void> {
  const response = page.waitForResponse(
    (one) =>
      one.request().method() === 'PUT' &&
      one.url().includes(`/api/campaigns/${id}`) &&
      one.ok() &&
      holds(sentText(one.request()) ?? ''),
    { timeout: 30_000 },
  );
  await change();
  await response;
}

for (const [screen, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(
    `changed options survive a reload on a ${screen}`,
    { tag: ['@subsystem:economy'] },
    async ({ page }) => {
      test.slow();
      await page.setViewportSize(viewport);
      const id = await seedSavedCampaign(page, 'Options');
      // A phone folds all pages into one button and shows both groups open.
      if (screen === 'phone')
        await page.getByRole('button', { name: /^Section: Dashboard/ }).click();
      else await page.getByRole('group', { name: 'Command' }).click();
      await page.getByRole('link', { name: 'Options', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/${id}/options$`));

      const section = (slug: string) =>
        page.getByTestId(`option-section-${slug}`);
      const open = (slug: string) => section(slug).locator('summary').click();
      const search = page.getByRole('textbox', { name: 'Search options' });
      const refund = page.getByLabel('Refund On Cancelled Orders', {
        exact: true,
      });
      await expect(section('buying-parts')).toBeVisible();
      await expect(refund).toBeHidden();

      // Found by search, changed, counted on the closed section and kept.
      await search.fill('cancelled order');
      await saved(
        page,
        id,
        (body) => body.includes('"cancelledOrderRefundMultiplier":0.25'),
        async () => {
          await refund.fill('0.25');
          await refund.press('Enter');
        },
      );
      await search.fill('');
      await expect(refund).toBeHidden();
      await expect(section('buying-parts')).toContainText('1 changed');
      await page.reload();
      await expect(section('buying-parts')).toContainText('1 changed');
      await open('buying-parts');
      await expect(refund).toHaveValue('0.25');

      // A group price moves the example price and can be reset.
      await open('prices');
      const clanDropShips = page.getByLabel(
        'Price multiplier: DropShips, Clan',
        { exact: true },
      );
      const example = page.getByTestId('price-example-units');
      await clanDropShips.focus();
      await expect(example).toHaveText(
        'Example: Union C: 286,160,000 C-bills, unchanged',
      );
      await saved(
        page,
        id,
        (body) => body.includes('"dropShip|clan":{"multiplier":2}'),
        async () => {
          await clanDropShips.fill('2');
          await clanDropShips.press('Enter');
        },
      );
      await expect(example).toHaveText(
        'Example: Union C: 286,160,000 C-bills becomes 572,320,000 C-bills',
      );
      await expect(section('prices')).toContainText('1 changed');
      const reset = page.getByRole('button', { name: 'Reset Prices' });
      const question = page.getByTestId('delete-confirm-dialog');
      await reset.click();
      await expect(question).toContainText('1 changed setting goes back');
      await question.getByRole('button', { name: 'Cancel' }).click();
      await expect(clanDropShips).toHaveValue('2');
      await reset.click();
      await saved(
        page,
        id,
        (body) => body !== '' && !body.includes('"dropShip|clan"'),
        () => page.getByTestId('confirm-reset-btn').click(),
      );
      await expect(clanDropShips).toHaveValue('1');
      await expect(section('prices').locator('summary')).not.toContainText(
        'changed',
      );

      // An option that needs another one says so until that one is on.
      await open('pay-and-upkeep');
      const taxRate = page.getByLabel('Tax Rate (%)', { exact: true });
      const byRole = page.getByRole('checkbox', { name: 'Salaries By Role' });
      await expect(page.getByLabel('Pay Salaries')).toBeVisible();
      await expect(taxRate).toBeDisabled();
      await expect(taxRate).toHaveAccessibleDescription(
        /Turn on Salaries By Role/,
      );
      await byRole.check();
      await expect(taxRate).toHaveValue('10');
      await saved(
        page,
        id,
        (body) => body.includes('"taxRate":7'),
        async () => {
          await taxRate.fill('7');
          await taxRate.press('Tab');
        },
      );
      await page.reload();
      await open('pay-and-upkeep');
      await expect(byRole).toBeChecked();
      await expect(taxRate).toHaveValue('7');
      await open('prices');
      await expect(clanDropShips).toHaveValue('1');

      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
    },
  );
