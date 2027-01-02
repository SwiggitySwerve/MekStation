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
test('enlargement keeps the failed weapon warning and recovers in the Workshop @game', async ({
  page,
}, info) => {
  const weapons = /\/miniature-weapons\/[^/?]+\.studio\.glb(?:\?.*)?$/;
  let blocked = 0;
  await page.route(weapons, (route) => {
    blocked++;
    return route.fulfill({ status: 503 });
  });
  await page.goto('/gameplay/miniatures');
  const panel = page.getByRole('region', { name: 'Model Comparison' });
  const message = 'Weapon models unavailable. The body is shown without them.';
  await expect(panel.getByText(message)).toBeVisible({ timeout: 30000 });
  expect(blocked).toBeGreaterThan(0);
  const opener = panel.getByRole('button', { name: 'Enlarge Model' });
  await opener.focus();
  await opener.press('Enter');
  const modal = page.getByRole('dialog');
  await expect(
    modal.locator('svg[data-sculpt="candidate"] image'),
  ).toBeVisible();
  const warning = modal.getByRole('alert');
  await page.screenshot({ path: info.outputPath('enlarged-missing.png') });
  await expect(warning).toHaveText(new RegExp('Weapon models unavailable'));
  await expect(warning.getByText(message)).toBeInViewport({ ratio: 1 });
  await page.unroute(weapons);
  const retry = modal.getByRole('button', { name: 'Retry Weapons' });
  const angle = modal.getByRole('slider');
  await modal.getByRole('button', { name: 'Rotate Right' }).press('Enter');
  const rotated = await angle.inputValue();
  for (const succeed of [false, true]) {
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route(weapons, async (route) => {
      await pending;
      if (succeed) await route.continue();
      else await route.fulfill({ status: 503 });
    });
    const request = page.waitForRequest(weapons);
    try {
      await retry.press('Enter');
      await request;
      await expect(modal).toBeVisible();
      await expect(modal.getByRole('status')).toBeVisible();
      await expect(modal.locator(':focus')).toHaveCount(1);
    } finally {
      resume();
    }
    if (succeed) {
      await expect(page.getByText(message)).toHaveCount(0, { timeout: 30000 });
    } else {
      await expect(retry).toBeVisible();
      await expect(warning).toContainText(message);
    }
    await expect(modal.getByRole('status')).toHaveCount(0);
    await expect(modal.locator(':focus')).toHaveCount(1);
    await expect(angle).toHaveValue(rotated);
    await page.unroute(weapons);
  }
  await expect(
    modal.locator('svg[data-sculpt="candidate"] image'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(
    panel.getByRole('group', { name: 'Weapon Shapes' }),
  ).toBeVisible();
  await expect(panel.getByRole('slider')).toHaveValue(rotated);
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('closing while stock is loading keeps focus on the visible studio opener @game', async ({
  page,
}, info) => {
  const stock = /\/data\/units\/battlemechs\/.*\/Atlas%20AS7-D\.json(?:\?.*)?$/;
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let retrying = false;
  await page.route(stock, async (route) => {
    if (!retrying) return route.fulfill({ status: 503 });
    await pending;
    await route.continue();
  });
  await page.goto('/gameplay/miniatures');
  const panel = page.getByRole('region', { name: 'Model Comparison' });
  const opener = panel.getByRole('button', { name: 'Enlarge Model' });
  await expect(panel.getByText(/Stock weapons cannot be verified/)).toBeVisible(
    { timeout: 30000 },
  );
  await expect(opener).toBeVisible();
  await panel
    .getByRole('combobox', { name: 'Force Paint' })
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(opener).toBeInViewport({ ratio: 1 });
  await opener.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText(
    'Stock weapons cannot be verified.',
  );
  retrying = true;
  try {
    const request = page.waitForRequest(stock);
    await dialog
      .getByRole('button', { name: 'Retry', exact: true })
      .press('Enter');
    await request;
    await expect(dialog.getByText('Loading stock equipment…')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(opener).toHaveAttribute('aria-disabled', 'true');
    await page.screenshot({
      path: info.outputPath('pending-stock-closed.png'),
    });
    const figure = await panel.locator('figure').first().boundingBox();
    const button = await opener.boundingBox();
    if (!figure || !button)
      throw new Error('Expected a studio and opener during recovery');
    expect(button.y, 'Enlarge stays inside the studio').toBeGreaterThanOrEqual(
      figure.y,
    );
    expect(button.y + button.height).toBeLessThanOrEqual(
      figure.y + figure.height,
    );
    await expect(opener).toBeInViewport({ ratio: 1 });
    expect(
      await opener.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(left + width / 2, top + height / 2),
        );
      }),
    ).toBe(true);
  } finally {
    resume();
  }
  await expect(panel.getByRole('group', { name: 'Weapon Shapes' })).toBeVisible(
    { timeout: 30000 },
  );
  await expect(opener).toBeEnabled();
  await expect(opener).toBeFocused();
  await opener.press('Enter');
  await expect(
    dialog.locator('svg[data-sculpt="candidate"] image'),
  ).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

for (const surface of ['Workshop', 'Customizer'] as const) {
  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  test(
    'landscape enlargement improves inspection in ' +
      surface +
      (surface === 'Workshop' ? ' @game' : ' @customizer'),
    async ({ page }, info) => {
      await page.setViewportSize({ width: 844, height: 390 });
      const workshop = surface === 'Workshop';
      if (workshop) {
        await page.goto('/gameplay/miniatures');
      } else {
        await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
        await page.getByTestId('customizer-model-toggle').tap();
        await page.getByTestId('toast-container').waitFor({ state: 'hidden' });
      }
      const viewer = workshop
        ? page.getByRole('region', { name: 'Model Comparison' })
        : page.getByTestId('customizer-model-panel');
      const normal = viewer.locator('svg[data-sculpt="candidate"]');
      await expect(normal.locator('image')).toBeVisible({ timeout: 30000 });
      const diameter = (image: Locator) =>
        image.evaluate((el) =>
          Math.min(
            el.getBoundingClientRect().height,
            el.getBoundingClientRect().width,
          ),
        );
      for (const [width, height] of [
        [844, 390],
        [568, 320],
        [1024, 580],
      ]) {
        await page.setViewportSize({ width, height });
        const opener = viewer.getByRole('button', { name: 'Enlarge Model' });
        await opener.tap();
        const dialog = page.getByRole('dialog');
        const large = dialog.locator('svg[data-sculpt="candidate"]');
        await expect(large.locator('image')).toBeVisible();
        await page.screenshot({
          path: info.outputPath('wide-' + surface + '-' + width + '.png'),
        });
        expect(
          await diameter(large),
          'Enlargement at ' + width,
        ).toBeGreaterThan(await diameter(normal));
        await expect(large).toBeInViewport({ ratio: 1 });
        const turn = dialog.getByRole('button', { name: 'Rotate Right' });
        await expect(turn).toBeInViewport({ ratio: 1 });
        await expect(
          dialog.getByRole('button', { name: 'Close dialog' }),
        ).toBeInViewport({ ratio: 1 });
        expect(
          await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
        const slider = dialog.getByRole('slider');
        await expect(slider).toBeInViewport({ ratio: 1 });
        expect
          .soft(
            await slider.evaluate((el) => el.getBoundingClientRect().width),
            'Space to drag at ' + width,
          )
          .toBeGreaterThanOrEqual(88);
        const original = await slider.inputValue();
        await turn.tap();
        await expect(dialog.getByRole('slider')).not.toHaveValue(original);
        await dialog.getByRole('button', { name: 'Close dialog' }).tap();
        await expect(dialog).toHaveCount(0);
        await expect(opener).toBeFocused();
      }
    },
  );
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
