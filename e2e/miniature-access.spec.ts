import { expect, type Locator, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

/** Intersection alone does not detect the sticky model above a control. */
async function unobstructed(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      control.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return [2, height / 2, height - 2].every((y) =>
          el.contains(document.elementFromPoint(left + width / 2, top + y)),
        );
      }),
    )
    .toBe(true);
}

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('a short landscape Workshop leaves room to use paint and stock controls @game', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto('/gameplay/miniatures');
  const viewer = page.getByRole('region', { name: 'Model Comparison' });
  const model = viewer.locator('svg[data-sculpt="candidate"]');
  await expect(model.locator('image')).toBeVisible({ timeout: 30_000 });
  const zoom = viewer.getByRole('button', { name: 'Enlarge Model' });
  await expect(zoom).toBeVisible();
  await zoom.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await unobstructed(zoom);
  await expect(
    viewer.getByRole('group', { name: 'Weapon Shapes' }),
  ).toBeVisible({ timeout: 30_000 });
  const paint = viewer.getByRole('combobox', { name: 'Force Paint' });
  const appearance = viewer.getByRole('combobox', { name: 'Battle Miniature' });
  await paint.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: info.outputPath('paint-landscape.png') });
  await unobstructed(paint);
  await expect(model).not.toBeInViewport();
  await expect(zoom).not.toBeInViewport();
  await paint.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(appearance).toBeFocused();
  await unobstructed(appearance);
  const stock = viewer.getByRole('combobox', { name: 'Stock variant' });
  await stock.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await unobstructed(stock);
  await stock.click({ trial: true });
  await page.screenshot({ path: info.outputPath('stock-landscape.png') });
  await viewer.getByRole('button', { name: 'Next Design' }).focus();
  await page.keyboard.press('Tab');
  const summary = viewer.locator('summary').filter({ hasText: 'Equipment' });
  await expect(summary).toBeFocused();
  await unobstructed(summary);
  await page.keyboard.press('Enter');
  await expect(summary.locator('..')).toHaveAttribute('open', '');
});
