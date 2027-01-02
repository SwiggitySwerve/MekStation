import { expect, type Locator, type Page, test } from '@playwright/test';

import { loadStock, storedEquipment } from './helpers/customizerStock';

test.use({
  serviceWorkers: 'block',
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 844 },
});

async function inspectLarger(
  page: Page,
  panel: Locator,
  name: string,
  step: number,
) {
  const normal = panel.locator('svg[data-sculpt="candidate"]');
  const mark = normal.locator('[data-highlighted=true]');
  await expect(mark).toBeVisible();
  const id = await mark.getAttribute('data-instance-id');
  const opener = panel.getByRole('button', { name: 'Enlarge Model' });
  await expect(opener).toBeVisible();
  await opener.focus();
  await opener.press('Enter');
  const modal = page.getByRole('dialog', { name, exact: true });
  const big = modal.locator('svg[data-sculpt="candidate"]');
  await expect(big).toBeVisible();
  await expect(big).toHaveAttribute(
    'data-miniature-asset',
    (await normal.getAttribute('data-miniature-asset'))!,
  );
  const diameter = (el: Locator) =>
    el.evaluate((node) =>
      Math.min(
        node.getBoundingClientRect().width,
        node.getBoundingClientRect().height,
      ),
    );
  expect(await diameter(big)).toBeGreaterThan((await diameter(normal)) * 1.4);
  const target = big.locator('[data-highlighted=true]');
  await expect(target).toHaveAttribute('data-instance-id', id!);
  const x = await target.locator('circle').first().getAttribute('cx');
  const bounds = await big.boundingBox();
  if (!bounds) throw new Error('Expected an enlarged model');
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2 + 30,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.up();
  await expect(modal.getByRole('slider')).not.toHaveValue('143');
  const angle = Number(await modal.getByRole('slider').inputValue());
  const turn = modal.getByRole('button', { name: 'Rotate Right' });
  await expect(turn).toBeInViewport({ ratio: 1 });
  await turn.tap();
  await expect(modal.getByRole('slider')).toHaveValue(String(angle + step));
  await expect(target.locator('circle').first()).not.toHaveAttribute('cx', x!);
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect(target).toHaveAttribute('data-instance-id', id!);
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({ path: test.info().outputPath('enlarged.png') });
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(panel.getByRole('slider')).toHaveValue(String(angle + step));
  await expect(mark).toHaveAttribute('data-instance-id', id!);
}

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('larger Workshop view follows the selected fit, with one short variant label @game', async ({
  page,
}) => {
  await page.goto('/gameplay/miniatures');
  await page.getByRole('link', { name: 'Choose Model' }).tap();
  await page.getByRole('searchbox').fill('Peacekeeper PKP-1A');
  const panel = page.getByRole('region', { name: 'Model Comparison' });
  const model = panel.locator(
    'svg[data-miniature-asset="peacekeeper-95t-original"]',
  );
  await expect(model.locator('image')).toBeVisible({ timeout: 30000 });
  await panel.getByText('Equipment', { exact: true }).tap();
  await model.scrollIntoViewIfNeeded();
  await expect(panel.getByText('Workshop', { exact: true })).toBeInViewport({
    ratio: 1,
  });
  const stock = panel.getByRole('combobox', { name: 'Stock variant' });
  await expect(stock.locator('option:checked')).toHaveText('PKP-1A');
  await expect(panel.getByText('1 of 3', { exact: true })).toBeInViewport({
    ratio: 1,
  });
  await expect(panel.getByRole('button', { name: 'Internals' })).toBeInViewport(
    { ratio: 1 },
  );
  await panel.getByRole('button', { name: /ER PPC.*Left Arm/ }).tap();
  await inspectLarger(page, panel, 'Peacekeeper PKP-1A', 60);
  await expect(stock).toHaveValue('peacekeeper-pkp-1a');
  await panel.getByRole('button', { name: 'Compare Current Map' }).click();
  await expect(
    panel.getByRole('button', { name: 'Enlarge Model' }),
  ).toHaveCount(0);
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('larger Customizer view preserves the fitted Loadout identity, angle and saved equipment @customizer', async ({
  page,
}) => {
  const route = await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
  const before = await storedEquipment(page, route);
  const panel = page.getByTestId('customizer-model-panel');
  await page.getByTestId('customizer-model-toggle').tap();
  const svg = panel.locator(
    'svg[data-miniature-asset="archangel-l2r2-original"]',
  );
  await expect(svg.locator('image')).toBeVisible({ timeout: 30000 });
  await expect(
    panel.getByText('Highlight a fitted weapon via Loadout.'),
  ).toBeVisible();
  const choose = async () => {
    await page
      .getByRole('button', { name: 'Expand loadout', exact: true })
      .tap();
    await page
      .getByRole('button', { name: /^Select Heavy PPC.* in Left Arm$/ })
      .tap();
    await page
      .getByRole('button', { name: 'Close loadout', exact: true })
      .tap();
  };
  await choose();
  const marker = svg.locator('[data-highlighted=true]');
  await expect(marker).toContainText(/Heavy PPC.*Left Arm/);
  const id = await marker.getAttribute('data-instance-id');
  expect(
    before.some(
      (item) => item.instanceId === id && item.location === 'Left Arm',
    ),
  ).toBe(true);
  await inspectLarger(page, panel, 'Archangel C-ANG-OA Dominus', 30);
  await choose();
  await expect(marker).toHaveCount(0);
  expect(await storedEquipment(page, route)).toEqual(before);
});
