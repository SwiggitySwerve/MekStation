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
test.describe('touch Workshop', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test('a wrapped design caption leaves the Appearance target in reach @game', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 710 });
    await page.goto('/gameplay/miniatures');
    await page.getByRole('link', { name: 'Choose Model' }).tap();
    await page
      .getByRole('searchbox')
      .fill('rock-hound-am-prm-rh7-rock-possum-prospectormech');
    const panel = page.getByRole('region', { name: 'Model Comparison' });
    await expect(
      panel.locator('svg[data-miniature-asset="rock-hound-original"] image'),
    ).toBeVisible({ timeout: 30000 });
    await expect(panel.locator('figcaption')).toContainText('Rock Possum');
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const paint = panel.getByRole('link', { name: 'Paint', exact: true });
    await paint.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await paint.tap();
    const appearance = panel.getByRole('group', { name: 'Appearance' });
    await expect(appearance).toBeFocused();
    const rotation = panel.getByRole('group', {
      name: 'Rotation',
      exact: true,
    });
    await expect(rotation).toBeInViewport({ ratio: 1 });
    const controls = await rotation.boundingBox();
    const group = await appearance.boundingBox();
    if (!controls || !group) throw new Error('Missing rotation or appearance');
    await page.screenshot({ path: info.outputPath('long-caption-paint.png') });
    expect(
      group.y,
      'Paint destination below the wrapped caption and model',
    ).toBeGreaterThanOrEqual(controls.y + controls.height);
    await unobstructed(
      appearance.getByRole('combobox', { name: 'Battle Miniature' }),
    );
  });

  test('a phone opens Equipment with the stock selector and Paint clear of the model @game', async ({
    page,
  }, info) => {
    await page.goto('/gameplay/miniatures');
    await page.getByRole('link', { name: 'Choose Model' }).tap();
    await page.getByRole('searchbox').fill('Peacekeeper PKP-1A');
    const panel = page.getByRole('region', { name: 'Model Comparison' });
    const studio = panel.locator(
      'svg[data-miniature-asset="peacekeeper-95t-original"]',
    );
    await expect(studio.locator('image')).toBeVisible({ timeout: 30000 });
    const summary = panel.locator('summary').filter({ hasText: 'Equipment' });
    await summary.tap();
    await expect(summary.locator('..')).toHaveAttribute('open', '');
    await studio.scrollIntoViewIfNeeded();
    const stock = panel.getByRole('combobox', { name: 'Stock variant' });
    await expect(stock).toHaveValue('peacekeeper-pkp-1a');
    const paint = panel.getByRole('link', { name: 'Paint', exact: true });
    const next = panel.getByRole('button', { name: 'Next Design' });
    const previous = panel.getByRole('button', { name: 'Previous Design' });
    await page.screenshot({ path: info.outputPath('variant-visible.png') });
    for (const control of [
      stock,
      previous,
      next,
      paint,
      panel.getByRole('button', { name: 'Internals' }),
      summary,
    ]) {
      await unobstructed(control);
    }
    await next.tap();
    await expect(stock).not.toHaveValue('peacekeeper-pkp-1a');
    await previous.tap();
    await expect(stock).toHaveValue('peacekeeper-pkp-1a');
    await paint.tap();
    await expect(
      panel.getByRole('group', { name: 'Appearance' }),
    ).toBeFocused();
    await unobstructed(
      panel.getByRole('combobox', { name: 'Battle Miniature' }),
    );
  });
});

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
